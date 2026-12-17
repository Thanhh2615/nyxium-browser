#include "nyxium_core/base/nyxium_switches.h"

#include <array>

namespace nyxium::base {
namespace {

constexpr std::array<std::string_view, 40> kAllNyxiumSwitches = {{
    kSwitchIpcPort,
    kSwitchIpcToken,
    kSwitchAutomationPort,
    kSwitchAutomationToken,
    kSwitchClosedLoopbackPorts,
    kSwitchPortProtect,
    kSwitchProxyBypassList,
    kSwitchAkamaiBypassDns,
    kSwitchQuicOverSocks5,
    kSwitchWebRtcIp,
    kSwitchWebRtcPolicy,
    kSwitchIpv6Spoof,
    kSwitchMaxTimeCookie,
    kSwitchTextGamma,
    kSwitchTextContrast,
    kSwitchGpuHost,
    kSwitchGpuAnchor,
    kSwitchMediaCatalogue,
    kSwitchVideoStreamSpoofing,
    kSwitchFakeVideoCaptureFile,
    kSwitchGeolocation,
    kSwitchHideInspector,
    kSwitchMobile,
    kSwitchDisableMachineId,
    kSwitchDisableAiMode,
    kSwitchDisableAutofill,
    kSwitchDisableAvatar,
    kSwitchDisablePopup,
    kSwitchDisablePopupPasskey,
    kSwitchDisableWindowHello,
    kSwitchDisableWindowOpen,
    kSwitchEnableMemorySaving,
    kSwitchAutoAcceptExt,
    kSwitchRemoveExtensionDialog,
    kSwitchAutoRotateProxy,
    kSwitchKeepAlive,
    kSwitchSync,
    kSwitchLang,
    kSwitchPopupMode,
    kSwitchClipboardMode,
}};

}  // namespace

std::span<const std::string_view> GetAllNyxiumSwitches() {
  return kAllNyxiumSwitches;
}

}  // namespace nyxium::base
