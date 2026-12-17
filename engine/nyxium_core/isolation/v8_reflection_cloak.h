#ifndef NYXIUM_CORE_ISOLATION_V8_REFLECTION_CLOAK_H_
#define NYXIUM_CORE_ISOLATION_V8_REFLECTION_CLOAK_H_

#include <mutex>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace nyxium::iso {

struct CloakDescriptor {
  std::string function_name;
  bool is_native_stub = true;
};

class V8ReflectionCloak {
 public:
  void RegisterNativeOverride(std::string_view path, std::string_view js_name);

  std::string FormatFunctionToString(std::string_view fn_or_path) const;

  std::vector<std::string> SanitizeStackTrace(const std::vector<std::string>& raw_frames) const;

  std::vector<std::string> SanitizeOwnKeys(const std::vector<std::string>& raw_keys) const;

  bool IsInspectorOrSandboxLeakProbed(std::string_view property_name) const;

 private:
  mutable std::mutex mu_;
  std::unordered_map<std::string, CloakDescriptor> registry_;
};

}  // namespace nyxium::iso

#endif  // NYXIUM_CORE_ISOLATION_V8_REFLECTION_CLOAK_H_
