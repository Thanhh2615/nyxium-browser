#include "nyxium_core/net/ssrf_guard.h"

#include <algorithm>
#include <array>
#include <charconv>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"

namespace nyxium::net {
namespace {

constexpr int64_t kMaxCookieAgeSeconds = 400LL * 24LL * 3600LL;
constexpr std::array<uint16_t, 14> kRestrictedPorts = {{
    22, 23, 25, 135, 137, 138, 139, 445, 3306, 3389, 5432, 5900, 6379, 9222,
}};

bool ParseIpv4Token(std::string_view tok, uint64_t& out_part) {
  if (tok.empty()) return false;
  int base = 10;
  if (tok.size() > 2U && tok[0] == '0' && (tok[1] == 'x' || tok[1] == 'X')) {
    base = 16;
    tok = tok.substr(2U);
  } else if (tok.size() > 1U && tok[0] == '0') {
    base = 8;
  }
  if (tok.empty()) return false;
  uint64_t val = 0;
  const auto [ptr, ec] = std::from_chars(tok.data(), tok.data() + tok.size(), val, base);
  if (ec != std::errc{} || ptr != tok.data() + tok.size()) {
    return false;
  }
  out_part = val;
  return true;
}

std::optional<uint32_t> ParseFlexibleIpv4(std::string_view s) {
  std::array<std::string_view, 4> parts{};
  size_t count = 0;
  size_t pos = 0;
  while (pos <= s.size()) {
    size_t dot = s.find('.', pos);
    if (dot == std::string_view::npos) dot = s.size();
    if (count >= 4U) return std::nullopt;
    parts[count++] = s.substr(pos, dot - pos);
    pos = dot + 1U;
  }
  if (count == 0U) return std::nullopt;
  std::array<uint64_t, 4> nums{};
  for (size_t i = 0; i < count; ++i) {
    if (!ParseIpv4Token(parts[i], nums[i])) return std::nullopt;
  }
  if (count == 1U) {
    if (nums[0] > 0xFFFFFFFFULL) return std::nullopt;
    return static_cast<uint32_t>(nums[0]);
  }
  if (count == 2U) {
    if (nums[0] > 0xFFULL || nums[1] > 0xFFFFFFULL) return std::nullopt;
    return static_cast<uint32_t>((nums[0] << 24U) | nums[1]);
  }
  if (count == 3U) {
    if (nums[0] > 0xFFULL || nums[1] > 0xFFULL || nums[2] > 0xFFFFULL) return std::nullopt;
    return static_cast<uint32_t>((nums[0] << 24U) | (nums[1] << 16U) | nums[2]);
  }
  for (size_t i = 0; i < 4U; ++i) {
    if (nums[i] > 0xFFULL) return std::nullopt;
  }
  return static_cast<uint32_t>((nums[0] << 24U) | (nums[1] << 16U) | (nums[2] << 8U) | nums[3]);
}

bool ParseHexGroup(std::string_view tok, uint16_t& out) {
  if (tok.empty() || tok.size() > 4U) return false;
  uint32_t val = 0;
  const auto [ptr, ec] = std::from_chars(tok.data(), tok.data() + tok.size(), val, 16);
  if (ec != std::errc{} || ptr != tok.data() + tok.size() || val > 0xFFFFU) return false;
  out = static_cast<uint16_t>(val);
  return true;
}

std::optional<std::array<uint8_t, 16>> ParseIpv6Bytes(std::string_view raw) {
  const size_t pct = raw.find('%');
  if (pct != std::string_view::npos) {
    raw = raw.substr(0, pct);
  }
  if (raw.empty() || raw.find(':') == std::string_view::npos) {
    return std::nullopt;
  }
  const size_t dcolon = raw.find("::");
  std::string_view left_sv = (dcolon == std::string_view::npos) ? raw : raw.substr(0, dcolon);
  std::string_view right_sv =
      (dcolon == std::string_view::npos) ? std::string_view{} : raw.substr(dcolon + 2U);
  if (dcolon != std::string_view::npos && right_sv.find("::") != std::string_view::npos) {
    return std::nullopt;
  }

  auto parse_half = [](std::string_view part, std::vector<uint16_t>& words) -> bool {
    if (part.empty()) return true;
    size_t pos = 0;
    while (pos <= part.size()) {
      size_t col = part.find(':', pos);
      const bool last = (col == std::string_view::npos);
      if (last) col = part.size();
      const std::string_view tok = part.substr(pos, col - pos);
      if (tok.empty()) return false;
      if (last && tok.find('.') != std::string_view::npos) {
        const auto ip4 = ParseFlexibleIpv4(tok);
        if (!ip4.has_value()) return false;
        words.push_back(static_cast<uint16_t>((*ip4 >> 16U) & 0xFFFFU));
        words.push_back(static_cast<uint16_t>(*ip4 & 0xFFFFU));
      } else {
        uint16_t w = 0;
        if (!ParseHexGroup(tok, w)) return false;
        words.push_back(w);
      }
      if (last) break;
      pos = col + 1U;
    }
    return true;
  };

  std::vector<uint16_t> left;
  std::vector<uint16_t> right;
  if (!parse_half(left_sv, left) || !parse_half(right_sv, right)) {
    return std::nullopt;
  }

  std::array<uint16_t, 8> words{};
  if (dcolon == std::string_view::npos) {
    if (left.size() != 8U) return std::nullopt;
    for (size_t i = 0; i < 8U; ++i) words[i] = left[i];
  } else {
    if (left.size() + right.size() >= 8U) return std::nullopt;
    const size_t zeros = 8U - left.size() - right.size();
    for (size_t i = 0; i < left.size(); ++i) words[i] = left[i];
    for (size_t i = 0; i < right.size(); ++i) words[left.size() + zeros + i] = right[i];
  }

  std::array<uint8_t, 16> bytes{};
  for (size_t i = 0; i < 8U; ++i) {
    bytes[i * 2U] = static_cast<uint8_t>((words[i] >> 8U) & 0xFFU);
    bytes[i * 2U + 1U] = static_cast<uint8_t>(words[i] & 0xFFU);
  }
  return bytes;
}

bool IsForbiddenIpv4U32(uint32_t ip) {
  const uint8_t b0 = static_cast<uint8_t>((ip >> 24U) & 0xFFU);
  const uint8_t b1 = static_cast<uint8_t>((ip >> 16U) & 0xFFU);
  const uint8_t b2 = static_cast<uint8_t>((ip >> 8U) & 0xFFU);
  const uint8_t b3 = static_cast<uint8_t>(ip & 0xFFU);

  if (b0 == 0U || b0 == 127U || b0 == 10U) return true;
  if (b0 == 100U && (b1 >= 64U && b1 <= 127U)) return true;  // CGNAT 100.64.0.0/10
  if (b0 == 169U && b1 == 254U) return true;                 // Link-local
  if (b0 == 172U && (b1 >= 16U && b1 <= 31U)) return true;   // RFC1918
  if (b0 == 192U && b1 == 168U) return true;                 // RFC1918
  if (b0 == 192U && b1 == 88U && b2 == 99U) return true;     // 6to4 relay
  if (b0 == 192U && b1 == 0U && b2 == 0U && b3 != 9U && b3 != 10U) return true;
  if (b0 == 192U && b1 == 0U && b2 == 2U) return true;       // TEST-NET-1
  if (b0 == 198U && (b1 == 18U || b1 == 19U)) return true;   // Benchmark 198.18.0.0/15
  if (b0 == 198U && b1 == 51U && b2 == 100U) return true;   // TEST-NET-2 198.51.100.0/24
  if (b0 == 203U && b1 == 0U && b2 == 113U) return true;    // TEST-NET-3 203.0.113.0/24
  if (b0 >= 224U) return true;                               // Multicast + Reserved 240.0.0.0/4
  return false;
}

uint32_t ReadU32BE(const std::array<uint8_t, 16>& b, size_t off) {
  return (static_cast<uint32_t>(b[off]) << 24U) | (static_cast<uint32_t>(b[off + 1U]) << 16U) |
         (static_cast<uint32_t>(b[off + 2U]) << 8U) | static_cast<uint32_t>(b[off + 3U]);
}

bool IsForbiddenIpv6Bytes(const std::array<uint8_t, 16>& b) {
  bool all_zero = true;
  for (size_t i = 0; i < 15U; ++i) {
    if (b[i] != 0U) {
      all_zero = false;
      break;
    }
  }
  if (all_zero && (b[15] == 0U || b[15] == 1U)) return true;  // :: and ::1
  if ((b[0] & 0xFEU) == 0xFCU) return true;                    // ULA fc00::/7
  if (b[0] == 0xFEU && (b[1] & 0xC0U) == 0x80U) return true;   // Link-local fe80::/10
  if (b[0] == 0xFFU) return true;                              // Multicast ff00::/8
  if (b[0] == 0x01U && b[1] == 0U && b[2] == 0U && b[3] == 0U &&
      b[4] == 0U && b[5] == 0U && b[6] == 0U && b[7] == 0U) {
    return true;  // Discard 0100::/64
  }
  if (b[0] == 0x20U && b[1] == 0x01U && b[2] == 0x0DU && b[3] == 0xB8U) {
    return true;  // RFC3849 doc range 2001:db8::/32
  }
  if (b[0] == 0x3FU && b[1] == 0xFFU && (b[2] & 0xF0U) == 0x00U) {
    return true;  // 3fff::/20
  }

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  bool first_80_zero = true;
  for (size_t i = 0; i < 10U; ++i) {
    if (b[i] != 0U) {
      first_80_zero = false;
      break;
    }
  }
  if (first_80_zero && ((b[10] == 0xFFU && b[11] == 0xFFU) || (b[10] == 0U && b[11] == 0U))) {
    if (IsForbiddenIpv4U32(ReadU32BE(b, 12U))) return true;
  }

  // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
  if (b[0] == 0x00U && b[1] == 0x64U && b[2] == 0xFFU && b[3] == 0x9BU) {
    const bool nat64_well_known = (b[4] == 0U && b[5] == 0U && b[6] == 0U && b[7] == 0U &&
                                   b[8] == 0U && b[9] == 0U && b[10] == 0U && b[11] == 0U);
    const bool nat64_local = (b[4] == 0U && b[5] == 1U);
    if (nat64_well_known || nat64_local) {
      if (IsForbiddenIpv4U32(ReadU32BE(b, 12U))) return true;
    }
  }

  // 6to4 2002::/16
  if (b[0] == 0x20U && b[1] == 0x02U) {
    if (IsForbiddenIpv4U32(ReadU32BE(b, 2U))) return true;
  }

  // Teredo 2001:0000::/32 (server IPv4 at [4..8], bitwise-inverted client IPv4 at [12..16])
  if (b[0] == 0x20U && b[1] == 0x01U && b[2] == 0x00U && b[3] == 0x00U) {
    const uint32_t server_v4 = ReadU32BE(b, 4U);
    const uint32_t client_v4 = ~ReadU32BE(b, 12U);
    if (IsForbiddenIpv4U32(server_v4) || IsForbiddenIpv4U32(client_v4)) return true;
  }

  return false;
}

std::string StripUrlControlChars(std::string_view url) {
  std::string out;
  out.reserve(url.size());
  for (char ch : url) {
    if (ch != '\t' && ch != '\r' && ch != '\n') {
      out.push_back(ch);
    }
  }
  return base::TrimAscii(out);
}

bool HasControlOrSpace(std::string_view s) {
  for (unsigned char ch : s) {
    if (ch <= 0x20U || ch == 0x7FU) {
      return true;
    }
  }
  return false;
}

std::string StripIpBrackets(std::string_view s) {
  std::string t = base::TrimAscii(s);
  if (t.empty()) return t;
  if (t.front() == '[') {
    const size_t close = t.find(']');
    if (close == std::string::npos || close <= 1U) {
      return {};
    }
    const std::string_view inner(t.data() + 1U, close - 1U);
    if (inner.find('[') != std::string_view::npos) {
      return {};
    }
    const std::string_view rest(t.data() + close + 1U, t.size() - close - 1U);
    if (!rest.empty()) {
      if (rest.front() != ':' || rest.size() < 2U) {
        return {};
      }
      for (size_t i = 1U; i < rest.size(); ++i) {
        if (rest[i] < '0' || rest[i] > '9') {
          return {};
        }
      }
    }
    return std::string(inner);
  }
  if (t.find('[') != std::string::npos || t.find(']') != std::string::npos) {
    return {};
  }
  const size_t colon = t.find(':');
  if (colon != std::string::npos && t.find(':', colon + 1U) == std::string::npos) {
    t = t.substr(0, colon);
  }
  while (!t.empty() && t.back() == '.') {
    t.pop_back();
  }
  return t;
}

}  // namespace

bool IsLocalhostDomain(std::string_view host) {
  std::string low = base::ToLowerAscii(base::TrimAscii(host));
  while (!low.empty() && low.back() == '.') {
    low.pop_back();
  }
  return low == "localhost" || low.ends_with(".localhost") ||
         low == "localhost.localdomain";
}

bool IsValidIpLiteral(std::string_view ip_literal) {
  const std::string clean = StripIpBrackets(ip_literal);
  if (clean.empty()) return false;
  if (clean.find(':') != std::string::npos) {
    return ParseIpv6Bytes(clean).has_value();
  }
  return ParseFlexibleIpv4(clean).has_value();
}

bool IsForbiddenIp(std::string_view ip_literal) {
  const std::string clean = StripIpBrackets(ip_literal);
  if (clean.empty()) return false;
  if (clean.find(':') != std::string::npos) {
    const auto ip6 = ParseIpv6Bytes(clean);
    return ip6.has_value() && IsForbiddenIpv6Bytes(*ip6);
  }
  if (const auto ip4 = ParseFlexibleIpv4(clean)) {
    return IsForbiddenIpv4U32(*ip4);
  }
  return false;
}

std::pair<std::string, uint16_t> ExtractHostAndPortFromUrl(std::string_view raw_url) {
  const std::string url = StripUrlControlChars(raw_url);
  const size_t scheme_end = url.find("://");
  const size_t start = (scheme_end == std::string::npos) ? 0U : scheme_end + 3U;
  const size_t slash = url.find('/', start);
  const size_t bslash = url.find('\\', start);
  const size_t q = url.find('?', start);
  const size_t hash = url.find('#', start);
  const size_t end = std::min({slash, bslash, q, hash});
  std::string_view authority =
      (end == std::string::npos) ? std::string_view(url).substr(start)
                                 : std::string_view(url).substr(start, end - start);

  if (HasControlOrSpace(authority)) {
    return {std::string{}, uint16_t{0}};
  }

  const size_t at = authority.rfind('@');
  if (at != std::string_view::npos) {
    authority = authority.substr(at + 1U);
  }

  std::string_view host_part = authority;
  uint16_t port = 0;
  if (!authority.empty() && authority.front() == '[') {
    const size_t close = authority.find(']');
    if (close == std::string_view::npos || close <= 1U ||
        authority.substr(1U, close - 1U).find('[') != std::string_view::npos ||
        (close + 1U < authority.size() && authority[close + 1U] != ':')) {
      return {std::string{}, uint16_t{0}};
    }
    host_part = authority.substr(0, close + 1U);
    if (close + 1U < authority.size() && authority[close + 1U] == ':') {
      unsigned p = 0;
      const std::string_view psv = authority.substr(close + 2U);
      const auto [ptr, ec] = std::from_chars(psv.data(), psv.data() + psv.size(), p);
      if (ec != std::errc{} || ptr != psv.data() + psv.size() || p == 0U || p > 65535U) {
        return {std::string{}, uint16_t{0}};
      }
      port = static_cast<uint16_t>(p);
    }
  } else {
    if (authority.find('[') != std::string_view::npos ||
        authority.find(']') != std::string_view::npos) {
      return {std::string{}, uint16_t{0}};
    }
    const size_t colon = authority.rfind(':');
    if (colon != std::string_view::npos && authority.find(':') == colon) {
      host_part = authority.substr(0, colon);
      unsigned p = 0;
      const std::string_view psv = authority.substr(colon + 1U);
      const auto [ptr, ec] = std::from_chars(psv.data(), psv.data() + psv.size(), p);
      if (ec != std::errc{} || ptr != psv.data() + psv.size() || p == 0U || p > 65535U) {
        return {std::string{}, uint16_t{0}};
      }
      port = static_cast<uint16_t>(p);
    }
  }

  if (port == 0) {
    const std::string low = base::ToLowerAscii(url);
    if (low.starts_with("https://") || low.starts_with("wss://")) port = 443;
    else if (low.starts_with("http://") || low.starts_with("ws://")) port = 80;
  }
  return {base::ToLowerAscii(host_part), port};
}

bool IsPortBlockedByPortProtect(const base::ScopedProfileStorage& storage,
                                const base::ContextScope& ctx,
                                std::string_view host,
                                uint16_t port) {
  const bool active = storage.IsSwitchTrueOrPresent(base::kSwitchPortProtect) ||
                      storage.GetBool(ctx, "nyx.port_protect").value_or(false);
  if (!active) {
    return false;
  }
  const std::string clean = base::ToLowerAscii(StripIpBrackets(host));
  if (IsLocalhostDomain(clean) || IsForbiddenIp(host)) {
    return true;
  }
  return std::find(kRestrictedPorts.begin(), kRestrictedPorts.end(), port) !=
         kRestrictedPorts.end();
}

SsrfDecision ValidateDestinationUrl(std::string_view url,
                                    const UrlPolicyOptions& opts,
                                    const DnsResolveFn& dns_fn) {
  SsrfDecision d;
  const std::string clean_url = StripUrlControlChars(url);
  for (unsigned char ch : clean_url) {
    if (ch < 0x20U || ch == 0x7FU) {
      d.allowed = false;
      d.reason = "invalid_url";
      return d;
    }
  }
  const std::string low_url = base::ToLowerAscii(clean_url);
  const bool is_http = low_url.starts_with("http://") || low_url.starts_with("https://");
  const bool is_file = low_url.starts_with("file://");
  const bool is_safe_internal = low_url.starts_with("about:") || low_url.starts_with("chrome://") ||
                                low_url.starts_with("chrome-extension://");

  if (is_file) {
    d.allowed = opts.allow_file_access;
    d.reason = d.allowed ? "" : "file_access_disabled";
    return d;
  }
  if (is_safe_internal) {
    d.allowed = true;
    return d;
  }
  if (!is_http) {
    d.allowed = false;
    d.reason = "unsupported_scheme";
    return d;
  }

  auto [host, port] = ExtractHostAndPortFromUrl(clean_url);
  d.normalized_host = host;
  d.port = port;
  const std::string bare = StripIpBrackets(host);
  if (bare.empty()) {
    d.allowed = false;
    d.reason = "empty_host";
    return d;
  }

  if (!opts.allow_private_network) {
    if (IsLocalhostDomain(bare) || IsForbiddenIp(host)) {
      d.allowed = false;
      d.reason = "ssrf_forbidden_host";
      return d;
    }
    if (dns_fn) {
      const auto resolved_ips = dns_fn(bare);
      if (resolved_ips.empty()) {
        d.allowed = false;
        d.reason = "ssrf_dns_lookup_empty";
        return d;
      }
      for (const auto& resolved : resolved_ips) {
        if (resolved.empty() || IsForbiddenIp(resolved) ||
            IsLocalhostDomain(StripIpBrackets(resolved))) {
          d.allowed = false;
          d.reason = "ssrf_forbidden_dns_ip";
          return d;
        }
      }
    }
  }

  d.allowed = true;
  return d;
}

bool ShouldBypassProxy(std::string_view host, const std::vector<std::string>& bypass_rules) {
  const std::string low_host = base::ToLowerAscii(StripIpBrackets(host));
  for (const auto& rule : bypass_rules) {
    const std::string low_rule = base::ToLowerAscii(base::TrimAscii(rule));
    if (low_rule == "<local>" && (IsLocalhostDomain(low_host) || IsForbiddenIp(low_host))) {
      return true;
    }
    if (base::MatchesWildcardOrPipe(low_rule, low_host)) {
      return true;
    }
  }
  return false;
}

ProxyConnectionConfig ResolveProxyConfig(const base::ScopedProfileStorage& storage,
                                         const base::ContextScope& ctx) {
  ProxyConnectionConfig cfg;
  cfg.mode = storage.GetString(ctx, "nyx.proxy.mode", "direct");
  cfg.type = storage.GetString(ctx, "nyx.proxy.type", "http");
  cfg.host = storage.GetString(ctx, "nyx.proxy.host", "");
  const auto p = storage.GetInt64(ctx, "nyx.proxy.port").value_or(0);
  cfg.port = static_cast<uint16_t>(base::ClampInt64ToInt(p, 0, 65535));
  cfg.username = storage.GetString(ctx, "chrome.proxy.user", "");
  cfg.password = storage.GetString(ctx, "chrome.proxy.pass", "");
  cfg.quic_over_socks5 = storage.IsSwitchTrueOrPresent(base::kSwitchQuicOverSocks5);
  if (const auto bypass = storage.GetSwitchValue(base::kSwitchProxyBypassList)) {
    std::string cur;
    for (char ch : *bypass) {
      if (ch == ',' || ch == ';') {
        if (!cur.empty()) {
          cfg.bypass_rules.push_back(cur);
          cur.clear();
        }
      } else if (ch != ' ') {
        cur.push_back(ch);
      }
    }
    if (!cur.empty()) {
      cfg.bypass_rules.push_back(cur);
    }
  }
  return cfg;
}

std::optional<std::string> BuildBasicProxyAuthHeader(const ProxyConnectionConfig& cfg) {
  if (cfg.username.empty() && cfg.password.empty()) {
    return std::nullopt;
  }
  return "Basic " + base::Base64Encode(cfg.username + ":" + cfg.password);
}

int64_t ClampCookieMaxAgeSeconds(const base::ScopedProfileStorage& storage,
                                   const base::ContextScope& ctx,
                                   int64_t requested_max_age_seconds) {
  const bool enabled = storage.IsSwitchTrueOrPresent(base::kSwitchMaxTimeCookie) ||
                       storage.GetBool(ctx, "nyx.max_time_cookie").value_or(false);
  return enabled ? std::min(requested_max_age_seconds, kMaxCookieAgeSeconds)
                 : requested_max_age_seconds;
}

DnsResolutionPlan ResolveDnsPlan(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx) {
  DnsResolutionPlan plan;
  plan.akamai_bypass_enabled = storage.IsSwitchTrueOrPresent(base::kSwitchAkamaiBypassDns);
  const std::string mode =
      base::ToLowerAscii(storage.GetString(ctx, "nyx.dns.mode", ""));
  const std::string domain = storage.GetString(ctx, "nyx.dns.domain", "");
  if (mode == "custom" || mode == "doh" || !domain.empty()) {
    plan.custom_doh_enabled = true;
    plan.custom_domain = domain;
    if (!domain.empty()) {
      plan.doh_template = domain;
    }
  }
  return plan;
}

}  // namespace nyxium::net
