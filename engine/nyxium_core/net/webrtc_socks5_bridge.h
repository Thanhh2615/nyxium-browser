#pragma once

#include <cstdint>
#include <optional>
#include <shared_mutex>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::net {

enum class WebRtcPolicyMode {
  kDefault,
  kDisable,
  kDisableUdp,
  kDisableStun,
  kSocks5Udp,
  kRelayOnly,
};

struct WebRtcRoutingDecision {
  WebRtcPolicyMode mode = WebRtcPolicyMode::kDefault;
  bool allow_udp = true;
  bool allow_stun = true;
  bool force_proxy = false;
  bool default_address_only = false;
  bool obfuscate_host_addresses = false;
  std::string stun_server = "stun3.l.google.com.";
  std::string spoofed_public_ip;
  std::string spoofed_local_ip;
  std::string spoofed_ipv6;
  std::vector<std::string> preserved_proxied_addrs;
};

class WebRtcSocks5Bridge {
 public:
  void SetContextProxied(const base::ContextScope& ctx, bool proxied);
  bool IsContextProxied(const base::ContextScope& ctx) const;

  // Blocks RFC1918/link-local/CGNAT direct UDP; permits only loopback or own interface.
  bool StaysOnHost(std::string_view remote_ip) const;

  // Supports both IPv4 & IPv6 ATYP=3 domain relays cleanly behind proxy.
  bool ValidateSocks5UdpSend(std::string_view local_socket_ip,
                             std::string_view dest_fqdn_or_ip,
                             bool force_proxy) const;

  void RegisterProxiedMdns(const base::ContextScope& ctx,
                           std::string_view mdns_host,
                           std::string_view actual_ip);
  std::optional<std::string> ResolveProxiedMdns(const base::ContextScope& ctx,
                                                std::string_view mdns_host) const;

  void RecordProxiedAddress(const base::ContextScope& ctx, std::string_view addr);
  std::vector<std::string> PreservedProxiedAddresses(const base::ContextScope& ctx) const;

  std::pair<int, int> GetEphemeralPortRange(const base::ScopedProfileStorage& storage,
                                            const base::ContextScope& ctx) const;

  WebRtcRoutingDecision EvaluatePeerConnection(const base::ScopedProfileStorage& storage,
                                               const base::ContextScope& ctx) const;

 private:
  static std::string ScopeKey(const base::ContextScope& ctx);

  mutable std::shared_mutex mutex_;
  std::unordered_map<std::string, bool> proxied_contexts_;
  std::unordered_map<std::string, std::unordered_map<std::string, std::string>> mdns_maps_;
  std::unordered_map<std::string, std::vector<std::string>> proxied_addrs_;
};

}  // namespace nyxium::net
