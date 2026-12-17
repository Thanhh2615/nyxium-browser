#ifndef NYXIUM_CORE_PLATFORM_POLICY_SWITCHES_H_
#define NYXIUM_CORE_PLATFORM_POLICY_SWITCHES_H_

#include <string>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::plat {

struct BrowserPolicySnapshot {
  bool hide_inspector = false;
  bool disable_ai_mode = false;
  bool disable_autofill = false;
  bool disable_avatar = false;
  bool disable_popup = false;
  bool disable_popup_passkey = false;
  bool disable_window_hello = false;
  bool disable_window_open = false;
  bool enable_memory_saving = false;
  bool auto_accept_ext = false;
  bool remove_extension_dialog = false;
  bool auto_rotate_proxy = false;
  bool keep_alive = false;
  bool sync_mode = false;
  std::string lang = "en-US";
  std::string popup_mode = "native";
  std::string clipboard_mode = "native";
};

BrowserPolicySnapshot ResolvePolicySnapshot(const base::ScopedProfileStorage& storage,
                                            const base::ContextScope& ctx);

std::vector<std::string> SerializeCommandLineSwitches(const BrowserPolicySnapshot& policy,
                                                      const base::ScopedProfileStorage& storage,
                                                      const base::ContextScope& ctx);

}  // namespace nyxium::plat

#endif  // NYXIUM_CORE_PLATFORM_POLICY_SWITCHES_H_
