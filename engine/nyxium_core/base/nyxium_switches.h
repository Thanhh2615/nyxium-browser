#pragma once

#include <span>
#include <string_view>

namespace nyxium::base {

inline constexpr std::string_view kSwitchIpcPort = "nyx-ipc-port";
inline constexpr std::string_view kSwitchIpcToken = "nyx-ipc-token";
inline constexpr std::string_view kSwitchAutomationPort = "nyx-automation-port";
inline constexpr std::string_view kSwitchAutomationToken = "nyx-automation-token";
inline constexpr std::string_view kSwitchClosedLoopbackPorts = "nyx-closed-loopback-ports";
inline constexpr std::string_view kSwitchPortProtect = "nyx-port-protect";
inline constexpr std::string_view kSwitchProxyBypassList = "nyx-proxy-bypass-list";
inline constexpr std::string_view kSwitchAkamaiBypassDns = "nyx-akamai-bypass-dns";
inline constexpr std::string_view kSwitchQuicOverSocks5 = "nyx-quic-over-socks5";
inline constexpr std::string_view kSwitchWebRtcIp = "nyx-webrtc-ip";
inline constexpr std::string_view kSwitchWebRtcPolicy = "nyx-webrtc-policy";
inline constexpr std::string_view kSwitchIpv6Spoof = "nyx-ipv6";
inline constexpr std::string_view kSwitchMaxTimeCookie = "nyx-max-time-cookie";
inline constexpr std::string_view kSwitchTextGamma = "nyx-text-gamma";
inline constexpr std::string_view kSwitchTextContrast = "nyx-text-contrast";
inline constexpr std::string_view kSwitchGpuHost = "nyx-gpu-host";
inline constexpr std::string_view kSwitchGpuAnchor = "nyx-gpu-anchor";
inline constexpr std::string_view kSwitchMediaCatalogue = "nyx-media-catalogue";
inline constexpr std::string_view kSwitchVideoStreamSpoofing = "nyx-enable-video-stream-spoofing";
inline constexpr std::string_view kSwitchFakeVideoCaptureFile = "nyx-fake-video-capture-file";
inline constexpr std::string_view kSwitchGeolocation = "nyx-geolocation";
inline constexpr std::string_view kSwitchHideInspector = "nyx-hide-inspector";
inline constexpr std::string_view kSwitchMobile = "nyx-mobile";
inline constexpr std::string_view kSwitchDisableMachineId = "nyx-disable-machine-id";
inline constexpr std::string_view kSwitchDisableAiMode = "nyx-disable-ai-mode";
inline constexpr std::string_view kSwitchDisableAutofill = "nyx-disable-autofill";
inline constexpr std::string_view kSwitchDisableAvatar = "nyx-disable-avatar";
inline constexpr std::string_view kSwitchDisablePopup = "nyx-disable-popup";
inline constexpr std::string_view kSwitchDisablePopupPasskey = "nyx-disable-popup-passkey";
inline constexpr std::string_view kSwitchDisableWindowHello = "nyx-disable-window-hello";
inline constexpr std::string_view kSwitchDisableWindowOpen = "nyx-disable-window-open";
inline constexpr std::string_view kSwitchEnableMemorySaving = "nyx-enable-memory-saving";
inline constexpr std::string_view kSwitchAutoAcceptExt = "nyx-auto-accept-ext";
inline constexpr std::string_view kSwitchRemoveExtensionDialog = "nyx-remove-extension-dialog";
inline constexpr std::string_view kSwitchAutoRotateProxy = "nyx-auto-rotate-proxy";
inline constexpr std::string_view kSwitchKeepAlive = "nyx-keep-alive";
inline constexpr std::string_view kSwitchSync = "nyx-sync";
inline constexpr std::string_view kSwitchLang = "nyx-lang";
inline constexpr std::string_view kSwitchPopupMode = "nyx-popup-mode";
inline constexpr std::string_view kSwitchClipboardMode = "nyx-clipboard-mode";

std::span<const std::string_view> GetAllNyxiumSwitches();

}  // namespace nyxium::base
