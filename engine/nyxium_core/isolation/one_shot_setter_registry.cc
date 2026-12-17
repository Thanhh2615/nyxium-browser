#include "nyxium_core/isolation/one_shot_setter_registry.h"

#include <array>

namespace nyxium::iso {
namespace {

struct SetterMapping {
  std::string_view setter_name;
  std::string_view storage_key;
};

constexpr std::array<std::string_view, 14> kSealedSetterNames = {
    "setNavigatorPlatform",
    "setNavigatorOscpu",
    "setNavigatorHardwareConcurrency",
    "setNavigatorAppVersion",
    "setNavigatorUserAgent",
    "setScreenDimensions",
    "setScreenColorDepth",
    "setWebGLVendor",
    "setWebGLRenderer",
    "setWebRTCIPv4",
    "setWebRTCIPv6",
    "setFontList",
    "setSpeechVoices",
    "setTimezone",
};

constexpr std::array<SetterMapping, 14> kSetterKeyMap = {{
    {"setNavigatorPlatform", "nyx.navigator.platform"},
    {"setNavigatorOscpu", "nyx.navigator.oscpu"},
    {"setNavigatorHardwareConcurrency", "nyx.navigator.hardware_concurrency"},
    {"setNavigatorAppVersion", "nyx.navigator.app_version"},
    {"setNavigatorUserAgent", "nyx.navigator.user_agent"},
    {"setScreenDimensions", "nyx.screen.dimensions"},
    {"setScreenColorDepth", "nyx.screen.color_depth"},
    {"setWebGLVendor", "nyx.webgl.vendor"},
    {"setWebGLRenderer", "nyx.webgl.renderer"},
    {"setWebRTCIPv4", "nyx.webrtc.ipv4"},
    {"setWebRTCIPv6", "nyx.webrtc.ipv6"},
    {"setFontList", "nyx.fonts.list"},
    {"setSpeechVoices", "nyx.speech.voices"},
    {"setTimezone", "chrome.timezone"},
}};

std::string_view ResolveStorageKey(std::string_view setter_name) {
  for (const auto& entry : kSetterKeyMap) {
    if (entry.setter_name == setter_name) {
      return entry.storage_key;
    }
  }
  return {};
}

}  // namespace

std::span<const std::string_view> GetAllSealedSetterNames() {
  return kSealedSetterNames;
}

std::string OneShotSetterRegistry::CompositeScopeKey(const base::ContextScope& ctx) {
  return ctx.profile_id + "|" + std::to_string(ctx.user_context_id);
}

std::string OneShotSetterRegistry::ConsumedMarkerKey(uint32_t user_context_id,
                                                     std::string_view setter_name) {
  return "setter_" + std::string(setter_name) + "_d_" + std::to_string(user_context_id);
}

bool OneShotSetterRegistry::IsSealed(const base::ContextScope& ctx) const {
  const std::string skey = CompositeScopeKey(ctx);
  std::lock_guard<std::mutex> lock(mu_);
  return active_turns_.find(skey) == active_turns_.end();
}

bool OneShotSetterRegistry::IsTurnActive(const base::ContextScope& ctx,
                                         uint64_t turn_token) const {
  if (turn_token == 0ULL) return false;
  const std::string skey = CompositeScopeKey(ctx);
  std::lock_guard<std::mutex> lock(mu_);
  const auto it = active_turns_.find(skey);
  return it != active_turns_.end() && it->second == turn_token;
}

uint64_t OneShotSetterRegistry::BeginPrivilegedInitTurn(const base::ContextScope& ctx) {
  const std::string skey = CompositeScopeKey(ctx);
  std::lock_guard<std::mutex> lock(mu_);
  if (active_turns_.find(skey) != active_turns_.end()) {
    return 0ULL;
  }
  next_token_ += 0x517CC1B727220A95ULL;
  if (next_token_ == 0ULL) next_token_ = 1ULL;
  active_turns_[skey] = next_token_;
  return next_token_;
}

bool OneShotSetterRegistry::EndPrivilegedInitTurn(const base::ContextScope& ctx,
                                                  uint64_t turn_token) {
  const std::string skey = CompositeScopeKey(ctx);
  std::lock_guard<std::mutex> lock(mu_);
  const auto it = active_turns_.find(skey);
  if (it == active_turns_.end() || it->second != turn_token) {
    return false;
  }
  active_turns_.erase(it);
  return true;
}

bool OneShotSetterRegistry::IsConsumed(const base::ContextScope& ctx,
                                       std::string_view setter_name) const {
  const std::string ckey =
      CompositeScopeKey(ctx) + "|" + ConsumedMarkerKey(ctx.user_context_id, setter_name);
  std::lock_guard<std::mutex> lock(mu_);
  return consumed_.find(ckey) != consumed_.end();
}

bool OneShotSetterRegistry::IsExposedOnGlobal(const base::ContextScope& ctx,
                                              std::string_view setter_name) const {
  if (ResolveStorageKey(setter_name).empty()) {
    return false;
  }
  const std::string skey = CompositeScopeKey(ctx);
  const std::string ckey =
      skey + "|" + ConsumedMarkerKey(ctx.user_context_id, setter_name);
  std::lock_guard<std::mutex> lock(mu_);
  if (active_turns_.find(skey) == active_turns_.end()) {
    return false;
  }
  return consumed_.find(ckey) == consumed_.end();
}

bool OneShotSetterRegistry::InvokeSetter(base::ScopedProfileStorage& storage,
                                         const base::ContextScope& ctx,
                                         std::string_view setter_name,
                                         std::string_view value,
                                         std::optional<uint64_t> turn_token) {
  const std::string_view storage_key = ResolveStorageKey(setter_name);
  if (storage_key.empty()) {
    return false;
  }

  const std::string skey = CompositeScopeKey(ctx);
  const std::string marker = ConsumedMarkerKey(ctx.user_context_id, setter_name);
  const std::string ckey = skey + "|" + marker;
  {
    std::lock_guard<std::mutex> lock(mu_);
    const auto it = active_turns_.find(skey);
    if (it == active_turns_.end()) {
      return false;
    }
    if (turn_token.has_value() && (*turn_token == 0ULL || it->second != *turn_token)) {
      return false;
    }
    if (consumed_.find(ckey) != consumed_.end()) {
      return false;
    }
    consumed_.insert(ckey);
  }

  std::unordered_map<std::string, std::string> batch{
      {std::string(storage_key), std::string(value)},
      {marker, "1"},
  };
  if (setter_name == "setWebRTCIPv4") {
    batch["webrtc.public_ip"] = std::string(value);
  } else if (setter_name == "setWebRTCIPv6") {
    batch["webrtc.ipv6"] = std::string(value);
  } else if (setter_name == "setNavigatorUserAgent") {
    batch["nyx.navigator.useragent.useragent"] = std::string(value);
    batch["useragent.useragent"] = std::string(value);
  }
  if (!storage.SetBatch(ctx, "*", 0U, batch)) {
    std::lock_guard<std::mutex> lock(mu_);
    consumed_.erase(ckey);
    return false;
  }
  return true;
}

}  // namespace nyxium::iso
