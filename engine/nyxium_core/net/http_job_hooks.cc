#include "nyxium_core/net/http_job_hooks.h"

#include <algorithm>
#include <sstream>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/fingerprint/fonts_navigator_coherent.h"

namespace nyxium::net {
namespace {

using QueryPairs = std::vector<std::pair<std::string, std::string>>;

std::vector<std::string> SplitPipeTokens(std::string_view raw) {
  std::vector<std::string> items;
  size_t pos = 0;
  while (pos <= raw.size()) {
    size_t bar = raw.find('|', pos);
    if (bar == std::string_view::npos) bar = raw.size();
    const std::string tok = base::TrimAscii(raw.substr(pos, bar - pos));
    if (!tok.empty()) items.push_back(tok);
    pos = bar + 1U;
  }
  return items;
}

void UpsertHeader(std::vector<std::pair<std::string, std::string>>& headers,
                  std::string_view name,
                  std::string_view value) {
  const std::string target = base::ToLowerAscii(name);
  for (auto& [k, v] : headers) {
    if (base::ToLowerAscii(k) == target) {
      v = std::string(value);
      return;
    }
  }
  headers.emplace_back(std::string(name), std::string(value));
}

std::string RewriteRuleIfMatched(std::string_view url, std::string_view rule_spec) {
  if (rule_spec.empty()) return std::string(url);
  for (const auto& rule : SplitPipeTokens(rule_spec)) {
    size_t arrow = rule.find("=>");
    size_t sep_len = 2U;
    if (arrow == std::string::npos) {
      arrow = rule.find('=');
      sep_len = 1U;
    }
    if (arrow == std::string::npos || arrow == 0U) continue;
    const std::string_view pat(rule.data(), arrow);
    const std::string_view rep(rule.data() + arrow + sep_len, rule.size() - arrow - sep_len);
    if (rep.find("://") == std::string_view::npos) continue;
    if (url.find(pat) != std::string_view::npos || base::MatchesWildcardOrPipe(pat, url)) {
      std::string out(url);
      const size_t pos = out.find(pat);
      if (pos != std::string::npos) {
        // If rule replaces a scheme-less host/path fragment with a full URL (`scheme://...`),
        // strip the original `scheme://...` prefix up through `pat` so we never emit `https://http://...`.
        if (pat.find("://") == std::string_view::npos && rep.find("://") != std::string_view::npos) {
          out.replace(0U, pos + pat.size(), rep);
        } else {
          out.replace(pos, pat.size(), rep);
        }
        return out;
      }
      return std::string(rep);
    }
  }
  return std::string(url);
}

std::string NormalizePlatformOsHint(std::string_view raw) {
  const std::string low = base::ToLowerAscii(base::TrimAscii(raw));
  if (low == "macintel" || low.starts_with("mac") || low == "darwin") return "macos";
  if (low == "iphone" || low == "ipad" || low == "ipod" || low == "ios") return "ios";
  if (low == "android") return "android";
  if (low.starts_with("linux")) return "linux";
  if (low.starts_with("win")) return "windows";
  return base::TrimAscii(raw);
}

std::string_view SelectGoogleValidationSecret(std::string_view platform_os) {
  const std::string os = base::ToLowerAscii(platform_os);
  if (os == "macos") return "J8y6fWo9hzGnNImkEui7i/RyWO0=";
  if (os == "linux") return "nyxium-linux-validation-salt-v1";
  if (os == "android") return "QlL3t1pdNbd++egomvP2w1HwO+8=";
  return "Mlh0w3o4mtkqhwvc8Z4V2nYNhc8=";
}

}  // namespace

std::string ApplyUrlParameterOverrides(const base::ScopedProfileStorage& storage,
                                       const base::ContextScope& ctx,
                                       std::string_view url) {
  const std::string rem_spec = storage.GetString(ctx, "nyx.url_parameters.remove", "");
  const std::string edit_spec = storage.GetString(ctx, "nyx.url_parameters.edit", "");
  const std::string add_spec = storage.GetString(ctx, "nyx.url_parameters.add", "");
  if (rem_spec.empty() && edit_spec.empty() && add_spec.empty()) {
    return std::string(url);
  }

  // Always split fragment FIRST so `#frag?x=1` never causes unsigned underflow.
  const size_t hash_pos = url.find('#');
  const std::string_view before_hash =
      (hash_pos == std::string_view::npos) ? url : url.substr(0, hash_pos);
  const std::string_view fragment =
      (hash_pos == std::string_view::npos) ? std::string_view{} : url.substr(hash_pos);

  const size_t q_pos = before_hash.find('?');
  const std::string_view base =
      (q_pos == std::string_view::npos) ? before_hash : before_hash.substr(0, q_pos);
  const std::string_view query =
      (q_pos == std::string_view::npos) ? std::string_view{} : before_hash.substr(q_pos + 1U);

  QueryPairs params;
  if (!query.empty()) {
    size_t pos = 0;
    while (pos <= query.size()) {
      size_t amp = query.find('&', pos);
      if (amp == std::string_view::npos) amp = query.size();
      const std::string_view pair = query.substr(pos, amp - pos);
      pos = amp + 1U;
      if (pair.empty()) continue;
      const size_t eq = pair.find('=');
      if (eq == std::string_view::npos) {
        params.emplace_back(std::string(pair), "");
      } else {
        params.emplace_back(std::string(pair.substr(0, eq)), std::string(pair.substr(eq + 1U)));
      }
    }
  }

  for (const auto& rem : SplitPipeTokens(rem_spec)) {
    params.erase(std::remove_if(params.begin(), params.end(),
                                [&](const auto& kv) { return kv.first == rem; }),
                 params.end());
  }
  for (const auto& ep : SplitPipeTokens(edit_spec)) {
    const size_t eq = ep.find('=');
    if (eq == std::string::npos) continue;
    const std::string k = ep.substr(0, eq);
    const std::string v = ep.substr(eq + 1U);
    for (auto& kv : params) {
      if (kv.first == k) kv.second = v;
    }
  }
  for (const auto& ap : SplitPipeTokens(add_spec)) {
    const size_t eq = ap.find('=');
    if (eq == std::string::npos) continue;
    const std::string k = ap.substr(0, eq);
    const std::string v = ap.substr(eq + 1U);
    const auto it = std::find_if(params.begin(), params.end(),
                                 [&](const auto& kv) { return kv.first == k; });
    if (it == params.end()) {
      params.emplace_back(k, v);
    }
  }

  if (params.empty()) {
    return std::string(base) + std::string(fragment);
  }
  std::ostringstream oss;
  oss << base << '?';
  for (size_t i = 0; i < params.size(); ++i) {
    if (i > 0U) oss << '&';
    oss << params[i].first << '=' << params[i].second;
  }
  oss << fragment;
  return oss.str();
}

std::vector<std::pair<std::string, std::string>> BuildGoogleValidationHeaders(
    std::string_view platform_os,
    std::string_view user_agent) {
  const std::string_view secret = SelectGoogleValidationSecret(platform_os);
  return {
      {"X-Browser-Validation", base::Sha1Base64(std::string(secret) + std::string(user_agent))},
      {"X-Browser-Channel", "stable"},
      {"X-Browser-Copyright", "Copyright 2026 Google LLC. All Rights reserved."},
      {"X-Browser-Year", "2026"},
  };
}

UrlHookOutcome ProcessOutgoingHttpRequest(const base::ScopedProfileStorage& storage,
                                          const base::ContextScope& ctx,
                                          const HttpRequestEnvelope& input,
                                          const DnsResolveFn& dns_fn,
                                          const UrlPolicyOptions& policy) {
  UrlHookOutcome out;
  out.request = input;

  const auto check_egress = [&](std::string_view target_url) -> bool {
    const SsrfDecision ssrf = ValidateDestinationUrl(target_url, policy, dns_fn);
    if (!ssrf.allowed) {
      out.blocked = true;
      out.block_reason = ssrf.reason;
      return false;
    }
    if (policy.enforce_port_protect &&
        IsPortBlockedByPortProtect(storage, ctx, ssrf.normalized_host, ssrf.port)) {
      out.blocked = true;
      out.block_reason = "port_protect";
      return false;
    }
    const std::string blocked_spec = storage.GetString(ctx, "nyx.url_blocked", "");
    if (!blocked_spec.empty() && base::MatchesWildcardOrPipe(blocked_spec, target_url)) {
      out.blocked = true;
      out.block_reason = "url_blocked_rule";
      return false;
    }
    return true;
  };

  if (!check_egress(out.request.url)) {
    return out;
  }

  const std::string redirect_spec = storage.GetString(ctx, "nyx.url.domain_redirect", "");
  const std::string after_redir = RewriteRuleIfMatched(out.request.url, redirect_spec);
  if (after_redir != out.request.url) {
    out.redirected = true;
    out.request.url = after_redir;
  }

  const std::string custom_spec = storage.GetString(ctx, "nyx.url.custom", "");
  out.request.url = RewriteRuleIfMatched(out.request.url, custom_spec);
  out.request.url = ApplyUrlParameterOverrides(storage, ctx, out.request.url);

  // Enforce SSRF & url_blocked AFTER URL rewriting to close redirect-to-internal bypasses.
  if (!check_egress(out.request.url)) {
    return out;
  }

  const std::string referer = storage.GetString(ctx, "nyx.referer", "");
  if (!referer.empty()) {
    out.request.referrer = referer;
    UpsertHeader(out.request.headers, "Referer", referer);
  }

  const std::string rem_headers = storage.GetString(ctx, "nyx.remove.header.value", "");
  if (!rem_headers.empty()) {
    out.request.headers.erase(
        std::remove_if(out.request.headers.begin(), out.request.headers.end(),
                       [&](const auto& kv) {
                         return base::MatchesWildcardOrPipe(rem_headers, kv.first);
                       }),
        out.request.headers.end());
  }

  std::string platform_os = storage.GetString(ctx, "nyx.navigator.os.platform_os", "");
  if (platform_os.empty()) {
    platform_os = NormalizePlatformOsHint(storage.GetString(ctx, "nyx.navigator.platform", ""));
  }
  std::string effective_ua = out.request.user_agent;
  if (effective_ua.empty()) {
    effective_ua = storage.GetString(ctx, "nyx.navigator.user_agent", "");
  }
  if (effective_ua.empty()) {
    effective_ua = storage.GetString(ctx, "nyx.navigator.useragent.useragent", "");
  }

  if (fp::ShouldStripClientHintsHeader(effective_ua, platform_os)) {
    out.request.headers.erase(
        std::remove_if(out.request.headers.begin(), out.request.headers.end(),
                       [](const auto& kv) {
                         return base::ToLowerAscii(kv.first).starts_with("sec-ch-ua");
                       }),
        out.request.headers.end());
  }

  const auto [host, unused_port] = ExtractHostAndPortFromUrl(out.request.url);
  (void)unused_port;
  const std::string nofake_domains =
      storage.GetString(ctx, "nyx.header.domain_nofake.languages", "");
  const std::string spoofed_langs = storage.GetString(ctx, "chrome.languages", "");
  if (!spoofed_langs.empty() &&
      (nofake_domains.empty() || !base::MatchesWildcardOrPipe(nofake_domains, host))) {
    UpsertHeader(out.request.headers, "Accept-Language", spoofed_langs);
  }

  if (host == "google.com" || host.ends_with(".google.com")) {
    for (const auto& [name, val] : BuildGoogleValidationHeaders(platform_os, effective_ua)) {
      UpsertHeader(out.request.headers, name, val);
    }
  }
  return out;
}

std::string FilterIncomingResponseBody(std::string_view request_url, std::string_view body) {
  std::string out(body);
  const auto [host, unused_port] = ExtractHostAndPortFromUrl(request_url);
  (void)unused_port;
  if (host != "iphey.com" && !host.ends_with(".iphey.com")) {
    return out;
  }
  constexpr std::string_view kWatchdog = "{timeout:3e4}";
  size_t pos = 0;
  while ((pos = out.find(kWatchdog, pos)) != std::string::npos) {
    out.replace(pos, kWatchdog.size(), "{timeout:0}");
    pos += 11U;
  }
  return out;
}

}  // namespace nyxium::net
