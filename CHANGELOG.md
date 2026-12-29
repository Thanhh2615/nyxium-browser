# Changelog

All notable changes to **Nyxium Antidetect Browser** are documented in this file.

## [1.1.2] - 2026-12-29

### Fixed
- **Release Asset Filter (`control_plane/src/runtime/browser_engine.ts`):** Excluded `core`, `cpp`, `sdk`, `headers`, `source`, and `symbols` archives in `isEngineAssetName()` so **Engine & Mobile** never picks `Nyxium-Core-CPP-Windows-x64-*.zip` over `NyxiumEngine-win-x64-*.zip`.

## [1.1.1] - 2026-12-29

### Fixed
- **Default `welcome.html` Start Page (`control_plane/src/runtime/process_orchestrator.ts`):** When launching a profile without an explicit `startUrl`, Nyxium now opens the sibling `welcome.html` Live Runtime Console first (`file:///.../welcome.html?profile=...&os=...&gpu=...&noise=...&webrtc=...&switches=...`), falling back to `chrome://newtab` when absent while keeping external caller-supplied `file://` URLs strictly rejected.

## [1.1.0] - 2026-12-29

### Added
- **Desktop Browser Engine Manager (`control_plane/src/runtime/browser_engine.ts`):** Detects bundled `..\nyxium-desktop\nyxium.exe`, downloaded engines under `LOCALAPPDATA\Nyxium\Engine`, and installed Chromium-compatible browsers (Chrome, Edge, Brave, Chromium). Adds authenticated Control Center endpoints (`/api/browser-engine/status`, `/release`, `/select`, `/clear`, `/download`) with GitHub Releases scanning, direct `.zip` URL downloads, streaming progress, zip-slip protection, and dynamic switching via `NyxiumProcessOrchestrator.setBrowserExecutablePath()`.
- **Mobile Link Hub (`control_plane/src/runtime/mobile_link.ts`):** Adds Control Center **Engine & Mobile** view and `GET /api/mobile/links` surfacing live iOS metadata from `ios/project.yml`, sideload/Actions/Releases/Repo links, LAN IPv4 addresses, copy action, and one-click QR LAN `.nyxpack` transfer trigger.
- **External HTTPS Bridge in WebView2 Host (`desktop_manager/NyxiumManager.cs`):** Routes `nyxium-open-external` messages and non-local `https://` navigations/popups to the system browser while preserving strict `127.0.0.1:<port>` origin isolation for the Control Center UI.
- **Fingerprint Runtime Enrichment & Window-Fit Watcher:** Bridges measured GPU anchor profiles (`gpu_anchor_profiles.ts`), OS font lists (`os_font_lists.ts`), deterministic screen geometry (`screen_geometry.ts`), runtime telemetry (`runtime_telemetry.ts`), and CDP window-fit bounds enforcement (`window_fit.ts`).
- **Release Packaging Automation (`scripts/package_release.ps1`):** Builds and packages `NyxiumManager-win-x64-v<version>.zip`, `NyxiumEngine-win-x64-v<version>.zip`, `Nyxium-Core-CPP-Windows-x64-v<version>.zip`, and `SHA256SUMS.txt` with MSVC `/W4 /WX` verification and clean staging.

### Fixed
- **Direct Profile HTTP/3 (QUIC) Preservation (`process_orchestrator.ts`, `privacy_extension_builder.ts`):** Stopped routing direct profiles (no upstream proxy and `tlsFragmentEnabled === false`) through a TCP-only loopback HTTP `CONNECT` proxy relay that silently downgraded `h3` (QUIC) to `h2` (TCP) and caused `nyxium.exe` to trigger Google `/sorry/index` on 100% of direct runs (`15/15` via relay vs `0/10` direct `h3`). Direct profiles now preserve native HTTP/3 and native Chromium DoH while enforcing Ad-Block (`standard` / `strict` / custom domains) via MV3 `declarativeNetRequest` `block` rules inside `nyxium_ext`.
- **W3C Telemetry, GPU & Win11 Geometry Parity (`runtime_telemetry.ts`, `profile_runtime_config.ts`, `gpu_anchor_profiles.ts`, `screen_geometry.ts`):** Set `battery.chargingTime` to `Infinity` when discharging (verified live in `chrome.dll`), capped `network.downlink` to Chromium's `<= 10.0` Mbps (`0.05` Mbps steps), stopped emitting desktop-absent `downlinkmax`/`type` keys, corrected Intel `0x00009A49` WebGPU architecture from `gen-9` to `gen-12lp`, and updated Windows taskbar height to `48` px (`1920x1080` → `availHeight: 1032`).
- **TypeScript Runtime Declarations (`runtime.d.ts`):** Restored `isDirectory`, `mtimeMs`, and `size` on `fs.statSync` after merging upstream `83a0460`.
- **Honest Hot-Apply Reporting (`process_orchestrator.ts`):** `updateAdBlock` and `updateIspBypass` now return `hotApplied: false` when a direct session runs without a loopback relay so the UI accurately prompts a restart when enabling TCP-only TLS fragmentation or changing DNR rules.

### Changed
- Merged upstream runtime path hardening and automatic Chromium fallback (`resolveDefaultBrowserExecutablePath`) with dynamic engine selection and `BrowserEngineService` system fallback.
- Bumped package version to `1.1.0`, MV3 privacy extension manifest to `1.1.0`, desktop client User-Agent to `NyxiumManager/1.1`, and iOS app metadata to `1.1.0` (build `2`).
- Ignored local `.serena/` tool cache in `.gitignore`.

## [1.0.0] - 2026-12-17

### Added
- **C++20 Native Enforcement Core (`engine/nyxium_core/`):** 17 translation units delivering `StockCostParity`, `OneShotSetterRegistry` (14 sealed setters), V8 reflection cloak, `isolated_automation_controller`, asymmetric Canvas/WebGPU perturbation, DPR-scaled ClientRects quantization, IPv4/IPv6 + DNS-rebinding SSRF guard, and encrypted `.nyxium` storage codec.
- **TypeScript Control Plane (`control_plane/src/`):** Bun + SQLite WAL v2 runtime store, priority `LifecycleAdmissionController`, pinned loopback proxy relay (HTTP/HTTPS CONNECT + SOCKS5), hot-toggleable `Nyxium Shield` + Direct-IP RFC 8484 DoH + TLS SNI fragmentation, centralized Proxy Pool with duplicate IP alerts and two-stage GeoIP locale alignment, Cookie JSON/Netscape transfer, warm-up runner, multi-window synchronizer, bundled MV3 privacy extension builder, and `NyxiumMcpGateway` JSON-RPC 2.0 server.
- **Nyxium Control Center & Windows Desktop Host:** Tactile dark/light workbench UI with Command Palette (`Ctrl+K`), Profile Templates, UserScripts & Element Zapper rules, and standalone Edge WebView2 Desktop Wrapper (`desktop_manager/NyxiumManager.cs`) built against SHA-256-verified NuGet SDK binaries.
- **Native iOS 17+ Browser (`ios/`):** Single-target Swift 6 / SwiftUI + `WKWebView` browser with `WKWebsiteDataStore(forIdentifier:)` isolation, Keychain proxy credential vault, Face ID lock & Privacy Curtain, Reader Mode, visual Element Zapper, Quick Burn, and single-use AES-256-GCM `.nyxpack` QR LAN transfer from Desktop.
- **CI, Verification & Bilingual Documentation:** Automated MSVC C++20 `/W4 /WX`, Bun parity gates (`P/A/B/C`), Node contract guards, macOS iOS Simulator XCTest + `.ipa`/`.tipa` build workflow, full technical docs, visual demos, and Vietnamese user handbook.
