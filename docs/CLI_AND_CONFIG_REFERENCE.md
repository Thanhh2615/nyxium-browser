# Nyxium CLI Switches & Configuration Reference (`154.0.8037.57-nyx.1`)

Complete specification of Nyxium's 40 canonical browser switches, strict JSON profile schema, deterministic hardware/text anchor tables, sealed one-shot setters, and native scoped storage encoding.

---

## 1. Canonical `--nyx-*` Browser CLI Switches (`engine/nyxium_core/base/nyxium_switches.h`)

All 40 browser switches use the `--nyx-*` prefix and map directly to `ScopedProfileStorage` overrides inside the native engine.

### 1.1 IPC, Automation & Loopback Isolation
| CLI Flag | C++ Constant | Value / Format | Description |
| :--- | :--- | :--- | :--- |
| `--nyx-ipc-port` | `kSwitchIpcPort` | `int` (`1..65535`) | Local loopback IPC server port queried on startup for live config sync. |
| `--nyx-ipc-token` | `kSwitchIpcToken` | `string` (`>=32` chars) | Constant-time bearer secret authenticating `getconfig` Win32 IPC requests. |
| `--nyx-automation-port` | `kSwitchAutomationPort` | `int` (`1..65535`) | Loopback CDP/automation control port (paired strictly with token). |
| `--nyx-automation-token` | `kSwitchAutomationToken` | `string` (`>=32` chars) | Constant-time bearer secret required for isolated automation dispatch. |
| `--nyx-closed-loopback-ports` | `kSwitchClosedLoopbackPorts` | `csv ints` (`p1,p2,...`) | Explicit port restrictions blocking local loopback probing (`1..65535`). |

### 1.2 Network, SSRF Guard, Proxy & DNS
| CLI Flag | C++ Constant | Value / Format | Description |
| :--- | :--- | :--- | :--- |
| `--nyx-port-protect` | `kSwitchPortProtect` | boolean flag | Enables restricted port blocking and strict local IP protection. |
| `--nyx-proxy-bypass-list` | `kSwitchProxyBypassList` | `csv` / `;`-separated | Host/wildcard rules bypassing upstream proxy forwarding. |
| `--nyx-akamai-bypass-dns` | `kSwitchAkamaiBypassDns` | boolean flag | Activates edge DNS bypass resolution plan inside `ResolveDnsPlan`. |
| `--nyx-quic-over-socks5` | `kSwitchQuicOverSocks5` | boolean flag | Enables SOCKS5 UDP encapsulation signaling (`quic_over_socks5`). |
| `--nyx-webrtc-ip` | `kSwitchWebRtcIp` | IPv4/IPv6 string | Sets explicit proxied public WebRTC address override. |
| `--nyx-webrtc-policy` | `kSwitchWebRtcPolicy` | `disable_non_proxied_udp` \| `default_public_interface_only` | Controls peer connection UDP/STUN routing posture. |
| `--nyx-ipv6` | `kSwitchIpv6Spoof` | IPv6 string | Overrides reported WebRTC IPv6 address. |
| `--nyx-max-time-cookie` | `kSwitchMaxTimeCookie` | boolean flag | Enforces `<= 400`-day cookie lifetime clamp (`kMaxCookieAgeSeconds`). |
| `--nyx-auto-rotate-proxy` | `kSwitchAutoRotateProxy` | boolean flag | Signals runtime proxy rotation monitor enablement. |

### 1.3 Hardware, Typography & Media Surfaces
| CLI Flag | C++ Constant | Value / Format | Description |
| :--- | :--- | :--- | :--- |
| `--nyx-text-gamma` | `kSwitchTextGamma` | `double` (`[1.0, 2.6]`) | Sets Windows ClearType gamma parameter (Windows OS only). |
| `--nyx-text-contrast` | `kSwitchTextContrast` | `double` (`[0.0, 1.0]`) | Sets Windows ClearType contrast parameter (Windows OS only). |
| `--nyx-gpu-host` | `kSwitchGpuHost` | boolean flag | Forces `host` passthrough GPU anchor mode. |
| `--nyx-gpu-anchor` | `kSwitchGpuAnchor` | `anchorId` string | Binds deterministic `CHROMIUM_GPU_ANCHORS` identifier. |
| `--nyx-media-catalogue` | `kSwitchMediaCatalogue` | string | Selects deterministic media device enumeration catalog. |
| `--nyx-enable-video-stream-spoofing` | `kSwitchVideoStreamSpoofing` | boolean flag | Enables virtual camera video frame stream substitution. |
| `--nyx-fake-video-capture-file` | `kSwitchFakeVideoCaptureFile` | file path | Supplies synthetic video capture media source path. |
| `--nyx-geolocation` | `kSwitchGeolocation` | `lat,lon[,acc]` | Injects scoped geolocation coordinates when enabled. |

### 1.4 Platform Hardening & Browser UI Policy
| CLI Flag | C++ Constant | Value / Format | Description |
| :--- | :--- | :--- | :--- |
| `--nyx-hide-inspector` | `kSwitchHideInspector` | boolean flag | Hides DevTools / automation instrumentation signals. |
| `--nyx-mobile` | `kSwitchMobile` | boolean flag | Activates mobile device emulation behavior in `ResolveDeviceIdentity`. |
| `--nyx-disable-machine-id` | `kSwitchDisableMachineId` | boolean flag | Suppresses host `MachineGuid`; synthesizes deterministic UUID, hostname, MAC. |
| `--nyx-disable-ai-mode` | `kSwitchDisableAiMode` | boolean flag | Disables ambient browser AI assistant panels and telemetry hooks. |
| `--nyx-disable-autofill` | `kSwitchDisableAutofill` | boolean flag | Suppresses browser credential/form autofill prompts. |
| `--nyx-disable-avatar` | `kSwitchDisableAvatar` | boolean flag | Disables profile avatar/account badges in chrome toolbar. |
| `--nyx-disable-popup` | `kSwitchDisablePopup` | boolean flag | Enables strict background popup blocking. |
| `--nyx-disable-popup-passkey` | `kSwitchDisablePopupPasskey` | boolean flag | Suppresses native passkey / WebAuthn UI popups during automation. |
| `--nyx-disable-window-hello` | `kSwitchDisableWindowHello` | boolean flag | Disables OS Windows Hello biometric modal prompts. |
| `--nyx-disable-window-open` | `kSwitchDisableWindowOpen` | boolean flag | Blocks script-initiated `window.open` spawn vectors. |
| `--nyx-enable-memory-saving` | `kSwitchEnableMemorySaving` | boolean flag | Activates tab discard / memory-saver policy. |
| `--nyx-auto-accept-ext` | `kSwitchAutoAcceptExt` | boolean flag | Streamlines pre-configured extension loading. |
| `--nyx-remove-extension-dialog` | `kSwitchRemoveExtensionDialog` | boolean flag | Suppresses developer-mode / install extension nag modals. |
| `--nyx-keep-alive` | `kSwitchKeepAlive` | boolean flag | Prevents idle background worker/profile suspension. |
| `--nyx-sync` | `kSwitchSync` | boolean flag | Enables profile cloud-state sync coordination flag. |
| `--nyx-lang` | `kSwitchLang` | BCP-47 string | Primary UI / Accept-Language locale override (e.g. `en-US`, `vi-VN`). |
| `--nyx-popup-mode` | `kSwitchPopupMode` | `native` \| `block` \| `allow` | Popup dispatch handling mode. |
| `--nyx-clipboard-mode` | `kSwitchClipboardMode` | `native` \| `block` \| `isolate` | Clipboard read/write isolation posture. |

---

## 2. `NyxiumProfile` JSON Schema (`control_plane/src/config/profile_schema.ts`)

`parseProfilePayload(raw, opts)` normalizes external payloads with strict type validation and finite-number coercion (handling both raw numbers and stringified numbers while rejecting empty strings, `NaN`, or out-of-range inputs).

| Field | Type / Enum | Bounds / Rule | Default |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Regex `^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`; no `.`, `/`, `\`, `..`, or Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`). | Required |
| `name` | `string` | Non-empty trimmed string. | Required |
| `engineVersion` | `string` | Non-empty string. | `"154.0.8037.57-nyx.1"` |
| `seed` | `string` | Non-empty deterministic seed string. | `id` |
| `proxy.protocol` | `"http" \| "https" \| "socks5"` | Lowercase enum. | Optional (`undefined`) |
| `proxy.host` | `string` | No spaces, `\`, `/`, `@`, `#`, `?`, or control chars; must pass SSRF guard unless `allowPrivateProxyForTesting`. | Required if `proxy` set |
| `proxy.port` | `integer` | `[1, 65535]`. | Required if `proxy` set |
| `proxy.username` / `password` | `string` | Non-empty if present; redacted before logging, never passed on CLI. | Optional |
| `proxy.rotationUrl` | `string` | `http:` or `https:` URL without `\` or control chars; passes SSRF guard unless testing. | Optional |
| `fingerprint.os` | `"windows" \| "macos" \| "linux"` | Must match `userAgent`, `platform`, `gpuAnchor`, and `textVariation`. | Required |
| `fingerprint.cpuArch` | `"x64" \| "arm64"` | Defaults to `"x64"` in schema parser (`presets` sets `"arm64"` for macOS). | `"x64"` |
| `fingerprint.cpuCores` | `integer` | `[1, 128]`. | `8` |
| `fingerprint.deviceMemoryGb` | `integer` | `[1, 256]`. | `8` |
| `fingerprint.noiseStrategy` | `"zero-pixel-noise" \| "noise-pro" \| "noise-brave"` | `"zero-pixel-noise"` preserves bit-exact Canvas & Audio buffers. | `"zero-pixel-noise"` |
| `fingerprint.screen.width` / `height` | `integer` | Width `[320, 7680]`, Height `[240, 4320]`. | `1920` / `1080` |
| `fingerprint.screen.colorDepth` | `integer` | `[8, 48]`. | `24` |
| `fingerprint.screen.deviceScaleFactor` | `number` | `[1, 5]`. | `1` |
| `fingerprint.textVariation.weight` | `number` | `[0, 1000]`. | `10` |
| `fingerprint.textVariation.clearTypeGamma` | `number` | `[1.0, 2.6]` (Windows ClearType only). | Optional |
| `fingerprint.textVariation.clearTypeContrast` | `number` | `[0.0, 1.0]` (Windows ClearType only). | Optional |
| `fingerprint.webrtcPolicy` | `"default_public_interface_only" \| "disable_non_proxied_udp"` | Enum; fallback invalid inputs normalize to `"disable_non_proxied_udp"`. | `"disable_non_proxied_udp"` |
| `policy.hideInspector` / `disableAiMode` / `disableMachineId` | `boolean` | Accepts boolean, `0`/`1`, or `"true"`/`"false"`/`"yes"`/`"no"`. | `true` |
| `policy.popupMode` | `"native" \| "block" \| "allow"` | Enum (`presets` defaults `"block"`). | `"native"` |
| `policy.clipboardMode` | `"native" \| "block" \| "isolate"` | Enum (`presets` defaults `"isolate"`). | `"native"` |
| `policy.maxCookieAgeDays` | `integer` | `[1, 400]` (`presets` defaults `400`). | Optional |

---

## 3. Deterministic Hardware & Text Anchor Tables

### 3.1 `CHROMIUM_GPU_ANCHORS` (`real_variation.ts` & `canvas_gpu_variation.cc`)

| Key | Anchor ID | OS / Arch | `webglVendor` | `webglRenderer` |
| :--- | :--- | :--- | :--- | :--- |
| `windows-intel` | `windows-d3d11-intel-79dfeb5b4f99` | `windows` / `x64` | `Google Inc. (Intel)` | `ANGLE (Intel, Intel(R) UHD Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| `windows-nvidia` | `windows-d3d11-nvidia-0947761dfbe9` | `windows` / `x64` | `Google Inc. (NVIDIA)` | `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| `windows-qualcomm` | `windows-d3d11-qualcomm-6388f9914f3f` | `windows` / `arm64` | `Google Inc. (Qualcomm)` | `ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| `macos-apple` | `macos-metal-apple-850a91233555` | `macos` / `arm64` | `Google Inc. (Apple)` | `ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)` |
| `linux-nvidia` | `linux-vulkan-nvidia-adf287b8f0ee` | `linux` / `x64` | `Google Inc. (NVIDIA)` | `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Vulkan 1.3.280, Vulkan)` |
| `host` | `host` | `host` / `any` | `Google Inc. (Host)` | `ANGLE (Host, Host GPU Adapter, Native)` |

- `CORE_COUNTS` distribution array: `[8, 8, 8, 12, 12, 12, 16, 16, 20, 24]`.
- Every anchor emits `74` `webgl_param.*` keys (`62` base parameters + `12` vertex/fragment shader precision pairs) and `36` camelCase WebGPU limits.

### 3.2 `TEXT_BUCKETS` (`real_variation.ts` & `fonts_navigator_coherent.cc`)

- **Windows (`6` buckets, total weight = `90`; `windows-g22-c100` forbidden):**
  - `windows-system` (`25`, `system`, `rgb`)
  - `windows-g18-c0` (`13`, `cleartype`, `rgb`, `gamma=1.8`, `contrast=0.0`)
  - `windows-g18-c50` (`13`, `cleartype`, `rgb`, `gamma=1.8`, `contrast=0.5`)
  - `windows-g18-c100` (`13`, `cleartype`, `rgb`, `gamma=1.8`, `contrast=1.0`)
  - `windows-g22-c0` (`13`, `cleartype`, `rgb`, `gamma=2.2`, `contrast=0.0`)
  - `windows-g22-c50` (`13`, `cleartype`, `rgb`, `gamma=2.2`, `contrast=0.5`)
- **Linux (`7` buckets, total weight = `100`):**
  - `linux-slight-gray` (`16`), `linux-slight-rgb` (`14`), `linux-full-gray` (`13`), `linux-full-rgb` (`13`), `linux-none-gray` (`14`), `linux-none-rgb` (`12`), `linux-medium-gray` (`18`)
- **macOS:** `[]` (empty — native CoreText rendering; specifying any `textVariation` fails coherence checks).

---

## 4. Sealed One-Shot Setters & Disk `.nyx` Codec

### 4.1 14 Sealed Configuration Setters (`one_shot_setter_registry.cc`)

| Setter Name | Backing Scoped Key | Setter Name | Backing Scoped Key |
| :--- | :--- | :--- | :--- |
| `setNavigatorPlatform` | `nyx.navigator.platform` | `setWebGLVendor` | `nyx.webgl.vendor` |
| `setNavigatorOscpu` | `nyx.navigator.oscpu` | `setWebGLRenderer` | `nyx.webgl.renderer` |
| `setNavigatorHardwareConcurrency` | `nyx.navigator.hardware_concurrency` | `setWebRTCIPv4` | `nyx.webrtc.ipv4` |
| `setNavigatorAppVersion` | `nyx.navigator.app_version` | `setWebRTCIPv6` | `nyx.webrtc.ipv6` |
| `setNavigatorUserAgent` | `nyx.navigator.user_agent` | `setFontList` | `nyx.fonts.list` |
| `setScreenDimensions` | `nyx.screen.dimensions` | `setSpeechVoices` | `nyx.speech.voices` |
| `setScreenColorDepth` | `nyx.screen.color_depth` | `setTimezone` | `chrome.timezone` |

### 4.2 Scoped `.nyx` Config Codec (`crypto_codec.h` & `scoped_storage.cc`)

- `ScopedProfileStorage::LoadProfileFromDirectory` checks `config.nyx` followed by `network.nyx` inside `userDataDir` whenever loopback IPC is absent.
- Each serialized line is encoded with `EncodeConfigLine`: a hexadecimal-encoded string rotated by `7` hex characters (`RotateHexChunk7ForDecode`) encoding `<key>:<value>` separated by ASCII `:` (`0x3A`).
- Canonical native storage keys read directly without legacy fallbacks: `nyx.canvas.noise_strategy`, `nyx.clientrects.seed`, `nyx.port_protect`, `nyx.proxy.{mode,type,host,port}`, `nyx.dns.{mode,domain}`, `nyx.ssl.{ja4_profile,ja4,random_number}`, `nyx.url_parameters.{remove,edit,add}`, `nyx.url_blocked`, `nyx.url.domain_redirect`, `nyx.url.custom`, `nyx.referer`, `nyx.remove.header.value`, `nyx.navigator.os.platform_os`, `nyx.navigator.useragent.useragent`, `nyx.header.domain_nofake.languages`, `nyx.device.{disable_machine_id,machine_guid,hostname,mac_address}`, `nyx.mobile`, `nyx.hide_inspector`, `nyx.disable_*`, `chrome.proxy.{user,pass}`, `chrome.languages`, `chrome.timezone`.
