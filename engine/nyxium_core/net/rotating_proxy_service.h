#pragma once

#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::net {

using ProxiedHttpGetFn = std::function<std::optional<std::string>(std::string_view url)>;

struct GeoIpResult {
  bool ok = false;
  std::string ip;
  std::string country_code;
  std::string timezone;
  std::string latitude;
  std::string longitude;
};

class RotatingProxyService {
 public:
  RotatingProxyService(base::ScopedProfileStorage& storage,
                       base::ContextScope ctx,
                       std::string user_data_dir,
                       ProxiedHttpGetFn http_get);

  static std::string LookupAcceptLanguageForCountry(std::string_view country_code);
  static GeoIpResult ParseGeoIpJson(std::string_view ip, std::string_view body);

  std::string PollOnce();

  bool IsCircuitBreakerOpen() const { return circuit_open_; }
  int Phase1Failures() const { return failures_; }
  int Phase2Failures() const { return phase2_failures_; }
  int CurrentIntervalSeconds() const;
  const std::string& LastKnownIp() const { return current_ip_; }

 private:
  std::optional<std::string> FetchCurrentExitIp();
  GeoIpResult FetchGeoIpMetadata(std::string_view ip);

  base::ScopedProfileStorage& storage_;
  base::ContextScope ctx_;
  std::string user_data_dir_;
  ProxiedHttpGetFn http_get_;
  std::string current_ip_;
  int failures_ = 0;
  int phase2_failures_ = 0;
  bool circuit_open_ = false;
  uint64_t poll_count_ = 0;
};

}  // namespace nyxium::net
