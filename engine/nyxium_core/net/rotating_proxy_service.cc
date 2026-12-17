#include "nyxium_core/net/rotating_proxy_service.h"

#include <algorithm>
#include <array>
#include <cctype>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/net/ssrf_guard.h"

namespace nyxium::net {
namespace {

struct LocaleEntry {
  std::string_view country_code;
  std::string_view accept_language;
};

constexpr std::array<LocaleEntry, 20> kCountryLocales = {{
    {"US", "en-US,en;q=0.9"},
    {"GB", "en-GB,en;q=0.9"},
    {"CA", "en-CA,en;q=0.9,fr-CA;q=0.8"},
    {"AU", "en-AU,en;q=0.9"},
    {"VN", "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7"},
    {"JP", "ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7"},
    {"KR", "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7"},
    {"DE", "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7"},
    {"FR", "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7"},
    {"ES", "es-ES,es;q=0.9,en;q=0.8"},
    {"IT", "it-IT,it;q=0.9,en;q=0.8"},
    {"NL", "nl-NL,nl;q=0.9,en;q=0.8"},
    {"BR", "pt-BR,pt;q=0.9,en;q=0.8"},
    {"RU", "ru-RU,ru;q=0.9,en;q=0.8"},
    {"PL", "pl-PL,pl;q=0.9,en;q=0.8"},
    {"IN", "en-IN,en;q=0.9,hi;q=0.8"},
    {"ID", "id-ID,id;q=0.9,en;q=0.8"},
    {"TH", "th-TH,th;q=0.9,en;q=0.8"},
    {"SG", "en-SG,en;q=0.9,zh-CN;q=0.8"},
    {"TW", "zh-TW,zh;q=0.9,en;q=0.8"},
}};

bool LooksLikeStrictIp(std::string_view s) {
  if (s.empty() || s.size() > 45U || IsForbiddenIp(s)) {
    return false;
  }
  const bool has_dot = s.find('.') != std::string_view::npos;
  const bool has_colon = s.find(':') != std::string_view::npos;
  if (!has_dot && !has_colon) return false;
  // Reject IPv4 with `:port` (e.g. "1.2.3.4:80") cleanly.
  if (has_dot && has_colon && s.find(':') == s.rfind(':')) return false;
  for (unsigned char ch : s) {
    if (!std::isxdigit(ch) && ch != '.' && ch != ':') return false;
  }
  return true;
}

bool IsValidCountryCode(std::string_view cc) {
  return cc.size() == 2U && std::isalpha(static_cast<unsigned char>(cc[0])) != 0 &&
         std::isalpha(static_cast<unsigned char>(cc[1])) != 0;
}

bool IsValidTimezone(std::string_view tz) {
  if (tz.size() < 3U || tz.size() > 64U) return false;
  if (tz.front() == '/' || tz.back() == '/') return false;
  if (tz.find('/') == std::string_view::npos) return false;
  if (tz.find("..") != std::string_view::npos || tz.find("//") != std::string_view::npos) {
    return false;
  }
  for (unsigned char ch : tz) {
    const bool ok = (std::isalnum(ch) != 0) || ch == '/' || ch == '_' || ch == '+' || ch == '-';
    if (!ok) return false;
  }
  return true;
}

bool IsSafeCoordinate(std::string_view coord) {
  if (coord.empty() || coord.size() > 24U || coord == "null") return false;
  bool seen_digit = false;
  bool seen_dot = false;
  for (size_t i = 0; i < coord.size(); ++i) {
    const char ch = coord[i];
    if (ch >= '0' && ch <= '9') {
      seen_digit = true;
    } else if (ch == '.') {
      if (seen_dot) return false;
      seen_dot = true;
    } else if (ch == '+' || ch == '-') {
      if (i != 0U) return false;
    } else {
      return false;
    }
  }
  return seen_digit;
}

}  // namespace

RotatingProxyService::RotatingProxyService(base::ScopedProfileStorage& storage,
                                           base::ContextScope ctx,
                                           std::string user_data_dir,
                                           ProxiedHttpGetFn http_get)
    : storage_(storage),
      ctx_(std::move(ctx)),
      user_data_dir_(std::move(user_data_dir)),
      http_get_(std::move(http_get)) {}

std::string RotatingProxyService::LookupAcceptLanguageForCountry(std::string_view country_code) {
  std::string upper(country_code);
  std::transform(upper.begin(), upper.end(), upper.begin(), [](unsigned char c) {
    return static_cast<char>(std::toupper(c));
  });
  for (const auto& entry : kCountryLocales) {
    if (entry.country_code == upper) {
      return std::string(entry.accept_language);
    }
  }
  return "en-US,en;q=0.9";
}

GeoIpResult RotatingProxyService::ParseGeoIpJson(std::string_view ip, std::string_view body) {
  GeoIpResult res;
  res.ip = std::string(ip);
  const auto fields = base::ParseFlatJsonObject(body);
  if (const auto it = fields.find("countryCode"); it != fields.end()) {
    res.country_code = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("country_code");
      it != fields.end() && res.country_code.empty()) {
    res.country_code = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("country");
      it != fields.end() && res.country_code.empty()) {
    res.country_code = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("timezone"); it != fields.end()) {
    res.timezone = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("lat"); it != fields.end()) {
    res.latitude = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("latitude"); it != fields.end() && res.latitude.empty()) {
    res.latitude = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("lon"); it != fields.end()) {
    res.longitude = base::TrimAscii(it->second);
  }
  if (const auto it = fields.find("longitude"); it != fields.end() && res.longitude.empty()) {
    res.longitude = base::TrimAscii(it->second);
  }
  if (!IsSafeCoordinate(res.latitude)) res.latitude.clear();
  if (!IsSafeCoordinate(res.longitude)) res.longitude.clear();

  if (!IsValidCountryCode(res.country_code) || !IsValidTimezone(res.timezone)) {
    res.ok = false;
    return res;
  }
  std::transform(res.country_code.begin(), res.country_code.end(), res.country_code.begin(),
                 [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
  res.ok = true;
  return res;
}

int RotatingProxyService::CurrentIntervalSeconds() const {
  if (circuit_open_ || phase2_failures_ >= 8) return 60;
  if (phase2_failures_ >= 4) return 30;
  return 15;
}

std::optional<std::string> RotatingProxyService::FetchCurrentExitIp() {
  if (!http_get_) return std::nullopt;
  for (const char* url : {"https://api.ipify.org", "https://icanhazip.com"}) {
    if (!ValidateDestinationUrl(url).allowed) continue;
    if (const auto body = http_get_(url)) {
      const std::string trimmed = base::TrimAscii(*body);
      if (LooksLikeStrictIp(trimmed)) return trimmed;
    }
  }
  return std::nullopt;
}

GeoIpResult RotatingProxyService::FetchGeoIpMetadata(std::string_view ip) {
  if (!http_get_ || ip.empty()) return {};
  const std::array<std::string_view, 2> urls = {
      "https://get.geojs.io/v1/ip/geo.json",
      "https://ipinfo.io/json",
  };
  for (const auto url : urls) {
    if (!ValidateDestinationUrl(url).allowed) continue;
    if (const auto body = http_get_(url)) {
      const GeoIpResult parsed = ParseGeoIpJson(ip, *body);
      if (parsed.ok) return parsed;
    }
  }
  return {};
}

std::string RotatingProxyService::PollOnce() {
  ++poll_count_;
  const auto fetched_ip = FetchCurrentExitIp();
  if (!fetched_ip.has_value()) {
    ++failures_;
    if (failures_ >= 4) circuit_open_ = true;
    return "probe_failed:" + std::to_string(failures_);
  }

  circuit_open_ = false;
  failures_ = 0;

  if (*fetched_ip == current_ip_) {
    return "unchanged:" + current_ip_;
  }

  const GeoIpResult geo = FetchGeoIpMetadata(*fetched_ip);
  if (!geo.ok) {
    ++phase2_failures_;
    return "geoip_failed:" + *fetched_ip;
  }
  phase2_failures_ = 0;

  std::unordered_map<std::string, std::string> updates = {
      {"machine.ip_public", *fetched_ip},
      {"webrtc.public_ip", *fetched_ip},
      {"chrome.timezone", geo.timezone},
      {"chrome.geolocation.latitude", geo.latitude},
      {"chrome.geolocation.longitude", geo.longitude},
      {"chrome.languages", LookupAcceptLanguageForCountry(geo.country_code)},
  };
  if (!storage_.WriteScopedNetworkSnapshot(ctx_, user_data_dir_, updates, "*", 0U)) {
    return "storage_write_failed:" + *fetched_ip;
  }
  current_ip_ = *fetched_ip;
  return "updated:" + current_ip_;
}

bool IsValidCountryCode(std::string_view cc) {
  return cc.size() == 2U && std::isalpha(static_cast<unsigned char>(cc[0])) != 0 &&
         std::isalpha(static_cast<unsigned char>(cc[1])) != 0;
}

bool IsValidTimezone(std::string_view tz) {
  if (tz.size() < 3U || tz.size() > 64U) return false;
  if (tz.front() == '/' || tz.back() == '/') return false;
  if (tz.find('/') == std::string_view::npos) return false;
  if (tz.find("..") != std::string_view::npos || tz.find("//") != std::string_view::npos) {
    return false;
  }
  for (unsigned char ch : tz) {
    const bool ok = (std::isalnum(ch) != 0) || ch == '/' || ch == '_' || ch == '+' || ch == '-';
    if (!ok) return false;
  }
  return true;
}

bool IsSafeCoordinate(std::string_view coord) {
  if (coord.empty() || coord.size() > 24U || coord == "null") return false;
  bool seen_digit = false;
  bool seen_dot = false;
  for (size_t i = 0; i < coord.size(); ++i) {
    const char ch = coord[i];
    if (ch >= '0' && ch <= '9') {
      seen_digit = true;
    } else if (ch == '.') {
      if (seen_dot) return false;
      seen_dot = true;
    } else if (ch == '+' || ch == '-') {
      if (i != 0U) return false;
    } else {
      return false;
    }
  }
  return seen_digit;
}

}  // namespace nyxium::net
