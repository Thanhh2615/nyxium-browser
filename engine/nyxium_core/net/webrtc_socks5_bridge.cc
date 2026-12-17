#include "nyxium_core/net/webrtc_socks5_bridge.h"

#include <algorithm>
#include <mutex>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"
#include "nyxium_core/net/ssrf_guard.h"

namespace nyxium::net {

std::string WebRtcSocks5Bridge::ScopeKey(const base::ContextScope& ctx) {
  return ctx.profile_id + "\x1F" + std::to_string(ctx.user_context_id);
}

void WebRtcSocks5Bridge::SetContextProxied(const base::ContextScope& ctx, bool proxied) {
  std::unique_lock lock(mutex_);
  if (proxied) {
    proxied_contexts_[ScopeKey(ctx)] = true;
  } else {
    proxied_contexts_.erase(ScopeKey(ctx));
  }
}

bool WebRtcSocks5Bridge::IsContextProxied(const base::ContextScope& ctx) const {
  std::shared_lock lock(mutex_);
  const auto it = proxied_contexts_.find(ScopeKey(ctx));
  return it != proxied_contexts_.end() && it->second;
}

bool WebRtcSocks5Bridge::StaysOnHost(std::string_view remote_ip) const {
  const std::string low = base::ToLowerAscii(base::TrimAscii(remote_ip));
  if (low == "127.0.0.1" || low == "::1" || low == "[::1]") {
    return true;
  }
  return IsValidIpLiteral(low) && !IsForbiddenIp(low);
}

bool WebRtcSocks5Bridge::ValidateSocks5UdpSend(std::string_view local_socket_ip,
                                               std::string_view dest_fqdn_or_ip,
                                               bool force_proxy) const {
  const std::string dest = base::TrimAscii(dest_fqdn_or_ip);
  if (dest.empty() || local_socket_ip.empty()) {
    return false;
  }
  if (force_proxy && (IsForbiddenIp(dest) || IsLocalhostDomain(dest))) {
    return false;
  }
  return true;
}

void WebRtcSocks5Bridge::RegisterProxiedMdns(const base::ContextScope& ctx,
                                             std::string_view mdns_host,
                                             std::string_view actual_ip) {
  std::unique_lock lock(mutex_);
  mdns_maps_[ScopeKey(ctx)][base::ToLowerAscii(mdns_host)] = std::string(actual_ip);
}

std::optional<std::string> WebRtcSocks5Bridge::ResolveProxiedMdns(
    const base::ContextScope& ctx,
    std::string_view mdns_host) const {
  std::shared_lock lock(mutex_);
  const auto cit = mdns_maps_.find(ScopeKey(ctx));
  if (cit == mdns_maps_.end()) return std::nullopt;
  const auto mit = cit->second.find(base::ToLowerAscii(mdns_host));
  if (mit == cit->second.end()) return std::nullopt;
  return mit->second;
}

void WebRtcSocks5Bridge::RecordProxiedAddress(const base::ContextScope& ctx,
                                              std::string_view addr) {
  if (addr.empty()) return;
  std::unique_lock lock(mutex_);
  auto& vec = proxied_addrs_[ScopeKey(ctx)];
  if (std::find(vec.begin(), vec.end(), addr) == vec.end()) {
    vec.emplace_back(addr);
  }
}

std::vector<std::string> WebRtcSocks5Bridge::PreservedProxiedAddresses(
    const base::ContextScope& ctx) const {
  std::shared_lock lock(mutex_);
  const auto it = proxied_addrs_.find(ScopeKey(ctx));
  return (it == proxied_addrs_.end()) ? std::vector<std::string>{} : it->second;
}

std::pair<int, int> WebRtcSocks5Bridge::GetEphemeralPortRange(
    const base::ScopedProfileStorage& storage,
    const base::ContextScope& ctx) const {
  std::string raw_os = storage.GetString(ctx, "nyx.navigator.os.platform_os", "");
  if (raw_os.empty()) {
    raw_os = storage.GetString(ctx, "nyx.navigator.platform", "Windows");
  }
  const std::string os = base::ToLowerAscii(base::TrimAscii(raw_os));
  if (os == "linux" || os.starts_with("linux")) {
    return {32768, 60999};
  }
  return {49152, 65535};
}

WebRtcRoutingDecision WebRtcSocks5Bridge::EvaluatePeerConnection(
    const base::ScopedProfileStorage& storage,
    const base::ContextScope& ctx) const {
  WebRtcRoutingDecision out;
  out.force_proxy = IsContextProxied(ctx);
  out.preserved_proxied_addrs = PreservedProxiedAddresses(ctx);
  out.spoofed_public_ip = storage.GetString(
      ctx, "nyx.webrtc.ipv4",
      storage.GetString(ctx, "webrtc.public_ip",
                        storage.GetString(ctx, "machine.ip_public", "")));
  out.spoofed_local_ip = storage.GetString(ctx, "webrtc.local_ip", "");
  out.spoofed_ipv6 = storage.GetString(ctx, "nyx.webrtc.ipv6",
                                       storage.GetString(ctx, "webrtc.ipv6", ""));

  std::string raw_mode = storage.GetString(ctx, "nyx.webrtc.mode",
                                           storage.GetString(ctx, "webrtc.mode", "default"));
  const std::string mode = base::ToLowerAscii(raw_mode);
  if (mode == "disable" || mode == "disabled" || mode == "off") {
    out.mode = WebRtcPolicyMode::kDisable;
    out.allow_udp = false;
    out.allow_stun = false;
  } else if (mode == "disable-udp" || mode == "disable_udp") {
    out.mode = WebRtcPolicyMode::kDisableUdp;
    out.allow_udp = false;
    out.allow_stun = false;
  } else if (mode == "disable-stun" || mode == "disable_stun") {
    out.mode = WebRtcPolicyMode::kDisableStun;
    out.allow_stun = false;
  } else if (mode == "socks5-udp" || mode == "socks5_udp") {
    out.mode = WebRtcPolicyMode::kSocks5Udp;
    out.force_proxy = true;
  } else if (mode == "relay" || mode == "disable_non_proxied_udp") {
    out.mode = WebRtcPolicyMode::kRelayOnly;
    out.allow_udp = false;
  }

  out.default_address_only = out.force_proxy || !out.spoofed_public_ip.empty();
  out.obfuscate_host_addresses = out.force_proxy;
  return out;
}

}  // namespace nyxium::net
