#pragma once

#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::net {

struct UrlPolicyOptions {
  bool allow_private_network = false;
  bool allow_file_access = false;
  bool enforce_port_protect = true;
};

struct SsrfDecision {
  bool allowed = false;
  std::string reason;
  std::string normalized_host;
  uint16_t port = 0;
};

struct ProxyConnectionConfig {
  std::string mode = "direct";
  std::string type = "http";  // http | https | socks4 | socks5
  std::string host;
  uint16_t port = 0;
  std::string username;
  std::string password;
  bool quic_over_socks5 = false;
  std::vector<std::string> bypass_rules;
};

struct DnsResolutionPlan {
  bool custom_doh_enabled = false;
  bool akamai_bypass_enabled = false;
  std::string doh_template = "https://dns.google/dns-query{?dns}";
  std::string fallback_resolver = "8.8.8.8:53";
  std::string custom_domain;
};

using DnsResolveFn = std::function<std::vector<std::string>(std::string_view host)>;

bool IsLocalhostDomain(std::string_view host);
bool IsValidIpLiteral(std::string_view ip_literal);
bool IsForbiddenIp(std::string_view ip_literal);
bool IsPortBlockedByPortProtect(const base::ScopedProfileStorage& storage,
                                const base::ContextScope& ctx,
                                std::string_view host,
                                uint16_t port);

SsrfDecision ValidateDestinationUrl(std::string_view url,
                                    const UrlPolicyOptions& opts = {},
                                    const DnsResolveFn& dns_fn = nullptr);

std::pair<std::string, uint16_t> ExtractHostAndPortFromUrl(std::string_view url);

bool ShouldBypassProxy(std::string_view host, const std::vector<std::string>& bypass_rules);
ProxyConnectionConfig ResolveProxyConfig(const base::ScopedProfileStorage& storage,
                                         const base::ContextScope& ctx);
std::optional<std::string> BuildBasicProxyAuthHeader(const ProxyConnectionConfig& cfg);
int64_t ClampCookieMaxAgeSeconds(const base::ScopedProfileStorage& storage,
                                   const base::ContextScope& ctx,
                                   int64_t requested_max_age_seconds);
DnsResolutionPlan ResolveDnsPlan(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx);

}  // namespace nyxium::net
