#include "nyxium_core/platform/policy_switches.h"

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"

namespace nyxium::plat {
namespace {

bool ResolveFlag(const base::ScopedProfileStorage& storage,
                 const base::ContextScope& ctx,
                 std::string_view sw,
                 std::string_view key) {
  return storage.IsSwitchTrueOrPresent(sw) || storage.GetBool(ctx, key).value_or(false);
}

std::string NormalizePopupMode(std::string_view raw) {
  const std::string low = base::ToLowerAscii(base::TrimAscii(raw));
  if (low == "block" || low == "allow") return low;
  return "native";
}

std::string NormalizeClipboardMode(std::string_view raw) {
  const std::string low = base::ToLowerAscii(base::TrimAscii(raw));
  if (low == "block" || low == "isolate") return low;
  return "native";
}

}  // namespace

BrowserPolicySnapshot ResolvePolicySnapshot(const base::ScopedProfileStorage& storage,
                                            const base::ContextScope& ctx) {
  BrowserPolicySnapshot p;
  p.hide_inspector = ResolveFlag(storage, ctx, base::kSwitchHideInspector, "nyx.hide_inspector");
  p.disable_ai_mode = ResolveFlag(storage, ctx, base::kSwitchDisableAiMode, "nyx.disable_ai_mode");
  p.disable_autofill = ResolveFlag(storage, ctx, base::kSwitchDisableAutofill, "nyx.disable_autofill");
  p.disable_avatar = ResolveFlag(storage, ctx, base::kSwitchDisableAvatar, "nyx.disable_avatar");
  p.disable_popup = ResolveFlag(storage, ctx, base::kSwitchDisablePopup, "nyx.disable_popup");
  p.disable_popup_passkey =
      ResolveFlag(storage, ctx, base::kSwitchDisablePopupPasskey, "nyx.disable_popup_passkey");
  p.disable_window_hello =
      ResolveFlag(storage, ctx, base::kSwitchDisableWindowHello, "nyx.disable_window_hello");
  p.disable_window_open =
      ResolveFlag(storage, ctx, base::kSwitchDisableWindowOpen, "nyx.disable_window_open");
  p.enable_memory_saving =
      ResolveFlag(storage, ctx, base::kSwitchEnableMemorySaving, "nyx.enable_memory_saving");
  p.auto_accept_ext = ResolveFlag(storage, ctx, base::kSwitchAutoAcceptExt, "nyx.auto_accept_ext");
  p.remove_extension_dialog = ResolveFlag(
      storage, ctx, base::kSwitchRemoveExtensionDialog, "nyx.remove_extension_dialog");
  p.auto_rotate_proxy =
      ResolveFlag(storage, ctx, base::kSwitchAutoRotateProxy, "nyx.auto_rotate_proxy");
  p.keep_alive = ResolveFlag(storage, ctx, base::kSwitchKeepAlive, "nyx.keep_alive");
  p.sync_mode = ResolveFlag(storage, ctx, base::kSwitchSync, "nyx.sync");

  if (const auto lang = storage.GetSwitchValue(base::kSwitchLang)) {
    p.lang = *lang;
  } else if (const std::string cfg_lang = storage.GetString(ctx, "nyx.lang", "");
             !cfg_lang.empty()) {
    p.lang = cfg_lang;
  }

  if (const auto pm = storage.GetSwitchValue(base::kSwitchPopupMode)) {
    p.popup_mode = NormalizePopupMode(*pm);
  } else {
    p.popup_mode = NormalizePopupMode(storage.GetString(ctx, "nyx.popup_mode", "native"));
  }

  if (const auto cm = storage.GetSwitchValue(base::kSwitchClipboardMode)) {
    p.clipboard_mode = NormalizeClipboardMode(*cm);
  } else {
    p.clipboard_mode = NormalizeClipboardMode(storage.GetString(ctx, "nyx.clipboard_mode", "native"));
  }

  return p;
}

std::vector<std::string> SerializeCommandLineSwitches(const BrowserPolicySnapshot& policy,
                                                      const base::ScopedProfileStorage& storage,
                                                      const base::ContextScope& ctx) {
  std::vector<std::string> flags;
  if (policy.hide_inspector) flags.emplace_back("--nyx-hide-inspector");
  if (policy.disable_ai_mode) flags.emplace_back("--nyx-disable-ai-mode");
  if (policy.disable_autofill) flags.emplace_back("--nyx-disable-autofill");
  if (policy.disable_avatar) flags.emplace_back("--nyx-disable-avatar");
  if (policy.disable_popup) flags.emplace_back("--nyx-disable-popup");
  if (policy.disable_popup_passkey) flags.emplace_back("--nyx-disable-popup-passkey");
  if (policy.disable_window_hello) flags.emplace_back("--nyx-disable-window-hello");
  if (policy.disable_window_open) flags.emplace_back("--nyx-disable-window-open");
  if (policy.enable_memory_saving) flags.emplace_back("--nyx-enable-memory-saving");
  if (policy.auto_accept_ext) flags.emplace_back("--nyx-auto-accept-ext");
  if (policy.remove_extension_dialog) flags.emplace_back("--nyx-remove-extension-dialog");
  if (policy.auto_rotate_proxy) flags.emplace_back("--nyx-auto-rotate-proxy");
  if (policy.keep_alive) flags.emplace_back("--nyx-keep-alive");
  if (policy.sync_mode) flags.emplace_back("--nyx-sync");
  if (storage.IsSwitchTrueOrPresent(base::kSwitchDisableMachineId) ||
      storage.GetBool(ctx, "nyx.device.disable_machine_id").value_or(false)) {
    flags.emplace_back("--nyx-disable-machine-id");
  }
  if (!policy.lang.empty()) flags.emplace_back("--nyx-lang=" + policy.lang);
  if (policy.popup_mode != "native") flags.emplace_back("--nyx-popup-mode=" + policy.popup_mode);
  if (policy.clipboard_mode != "native") {
    flags.emplace_back("--nyx-clipboard-mode=" + policy.clipboard_mode);
  }
  return flags;
}

}  // namespace nyxium::plat
