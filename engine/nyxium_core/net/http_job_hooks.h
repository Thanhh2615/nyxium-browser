#pragma once

#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"
#include "nyxium_core/net/ssrf_guard.h"

namespace nyxium::net {

struct HttpRequestEnvelope {
  std::string url;
  std::string referrer;
  std::string user_agent;
  std::vector<std::pair<std::string, std::string>> headers;
};

struct UrlHookOutcome {
  bool blocked = false;
  bool redirected = false;
  std::string block_reason;
  HttpRequestEnvelope request;
};

std::string ApplyUrlParameterOverrides(const base::ScopedProfileStorage& storage,
                                       const base::ContextScope& ctx,
                                       std::string_view url);

std::vector<std::pair<std::string, std::string>> BuildGoogleValidationHeaders(
    std::string_view platform_os,
    std::string_view user_agent);

UrlHookOutcome ProcessOutgoingHttpRequest(const base::ScopedProfileStorage& storage,
                                          const base::ContextScope& ctx,
                                          const HttpRequestEnvelope& input,
                                          const DnsResolveFn& dns_fn = nullptr,
                                          const UrlPolicyOptions& policy = {});

std::string FilterIncomingResponseBody(std::string_view request_url, std::string_view body);

}  // namespace nyxium::net
