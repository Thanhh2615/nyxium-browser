#include "nyxium_core/isolation/v8_reflection_cloak.h"

#include <array>

#include "nyxium_core/base/crypto_codec.h"

namespace nyxium::iso {
namespace {

constexpr std::array<std::string_view, 6> kInternalStackMarkers = {
    "nyxium::",
    "nyx_internal_",
    "__pwInitScripts",
    "utility_world",
    "SetPropertyNative",
    "OneShotSetterRegistry",
};

constexpr std::array<std::string_view, 8> kLeakProbePrefixes = {
    "__playwright__binding__",
    "__pw_",
    "$cdc_",
    "$wdc_",
    "__nightmare",
    "__webdriver",
    "__fxdriver",
    "__selenium",
};

}  // namespace

void V8ReflectionCloak::RegisterNativeOverride(std::string_view path, std::string_view js_name) {
  if (path.empty()) return;
  std::lock_guard<std::mutex> lock(mu_);
  registry_[std::string(path)] = CloakDescriptor{std::string(js_name), true};
}

std::string V8ReflectionCloak::FormatFunctionToString(std::string_view fn_or_path) const {
  std::string_view name = fn_or_path;
  std::string owned;
  {
    std::lock_guard<std::mutex> lock(mu_);
    const auto it = registry_.find(std::string(fn_or_path));
    if (it != registry_.end() && !it->second.function_name.empty()) {
      owned = it->second.function_name;
      name = owned;
    }
  }
  return "function " + std::string(name) + "() { [native code] }";
}

std::vector<std::string> V8ReflectionCloak::SanitizeStackTrace(
    const std::vector<std::string>& raw_frames) const {
  std::vector<std::string> sanitized;
  sanitized.reserve(raw_frames.size());
  for (const auto& frame : raw_frames) {
    bool hide = false;
    for (const auto marker : kInternalStackMarkers) {
      if (frame.find(marker) != std::string::npos) {
        hide = true;
        break;
      }
    }
    if (!hide) {
      sanitized.push_back(frame);
    }
  }
  return sanitized;
}

std::vector<std::string> V8ReflectionCloak::SanitizeOwnKeys(
    const std::vector<std::string>& raw_keys) const {
  std::vector<std::string> clean;
  clean.reserve(raw_keys.size());
  for (const auto& key : raw_keys) {
    if (!IsInspectorOrSandboxLeakProbed(key)) {
      clean.push_back(key);
    }
  }
  return clean;
}

bool V8ReflectionCloak::IsInspectorOrSandboxLeakProbed(std::string_view property_name) const {
  const std::string low = base::ToLowerAscii(property_name);
  for (const auto prefix : kLeakProbePrefixes) {
    if (low.find(prefix) != std::string::npos) {
      return true;
    }
  }
  return false;
}

}  // namespace nyxium::iso
