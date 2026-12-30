# Changelog

All notable changes to **Nyxium Antidetect Browser** are documented in this file.

## [1.1.7] - 2026-12-31

### Fixed
- **Generic Redirect Trampoline Unwrapping & Media-Player Click Guard (`control_plane/src/runtime/privacy_extension_builder.ts`, `control_plane/src/network/adblock_filter.ts`):**
  - Unwraps same-origin redirect trampoline URLs carrying nested cross-origin `http(s)` query parameters (raw or URL-encoded) during gesture capture, `window.open`, and `a.click()`, blocking forced third-party popunders/redirects unless explicitly matched to an anchor click.
  - Added `isInsideMediaPlayer()` guard so buttons/overlays wrapping `<video>` or `<audio>` elements cannot grant `lastClickWasExplicitControl` permission for popunders or `about:blank` popups.
  - Added `*/smartpop/*` to `AD_URL_FILTER_PATTERNS`.
  - Added regression coverage in `tests/control_plane/templates_and_privacy_ext.test.ts`.
- **CI Contract False Positive on `bun.lock` (`tests/node/nyxium_contract.test.mjs`):** Stripped `"sha512-..."` integrity hash literals when scanning `bun.lock` so random base64 substrings in dependency hashes no longer trigger the legacy-name check while keeping package names scanned.

### Notes
- Chromium engine binary (`154.0.8037.57-nyx.1`) is unchanged from `v1.1.6`; `NyxiumEngine-win-x64-v1.1.7.zip` carries the verified `v1.1.6` engine payload for release parity.

## [1.1.6] - 2026-12-30

### Added
- **Minimalist Native Startup Splash (`desktop_manager/NyxiumManager.cs`):** Replaced the blank black startup window during `bun.exe` sidecar boot, WebView2 initialization, and initial navigation with a frame-0 double-buffered GDI+ `StartupOverlayPanel` rendered directly on OLED `#000000` (52x52 `#f4f5f7` tile with crisp 256x256 Nyxium mark extracted from `nyxium.ico`, centered `Nyxium` wordmark, `2px × 220px` `#5282d6` progress rail, single tabular mono phase/elapsed status line, draggable chrome, and flat `—`/`×` window buttons).

### Fixed
- **Startup Cancellation & Zero-Flash Handover (`desktop_manager/NyxiumManager.cs`):** Clicking `×` during startup now quits cleanly (`explicitQuit = true`, stopping the owned sidecar when no profiles are running) instead of hiding a loading window to the tray. Added post-`await` disposal/exit guards in `OnFormLoad`, `60ms` eased completion to `100%` + `140ms` hold + `180ms` fade-out before revealing WebView2 (`Visible = true`), `6.5s` fallback reveal timer, and deferred `BeginInvoke` overlay disposal.

## [1.1.5] - 2026-12-30

### Added
- **Expanded Nyxium Shield Catalog (`control_plane/src/network/adblock_filter.ts` + iOS mirror):** Expanded built-in domain rules from `47` Standard / `22` Strict to `144` Standard / `37` Strict (covering `57` dedicated `POPUNDER_DOMAINS`, major global/redirect/push networks, and Vietnamese ad networks including `eclick.vn`, `admicro.vn`, `vcmedia.vn`, `ants.vn`, `novanet.vn`, `adtima.vn`), plus `10` conservative third-party URL path filters (`AD_URL_FILTER_PATTERNS`) and `25` Standard / `8` Strict cosmetic CSS selectors (`buildAdCosmeticCss`).
- **MV3 `main_frame` Ad/Popunder Blocking, Cosmetic CSS & `world: "MAIN"` Anti-Popunder Script (`control_plane/src/runtime/privacy_extension_builder.ts`):**
  - Split DNR rules into subresource (`id: 3`), `main_frame` ad/popunder navigation (`id: 4`), and third-party subresource path patterns (`id: 5+`), all excluding `127.0.0.1`, `localhost`, and `::1`.
  - Emits Blink-native `ad_cosmetics.css` (`run_at: "document_start"`, zero DOM `<style>` nodes) and `anti_popup_main.js` (`world: "MAIN"`, `Function.prototype.toString` masking, blocks ad/popunder/`about:blank`/detached/off-screen `a.click()`, neutralizes transparent full-screen clickjacking overlays while preserving modal/dialog backdrops, strips blocked `<meta http-equiv="refresh">`, allows same-origin/loopback/OAuth popups, and tightens cross-origin `window.open` under `strict`).
- **Direct-Only CNAME Cloaking Fallback (`control_plane/src/network/proxy_relay.ts`):** Added timeout-bounded `dns.resolveCname()` fallback strictly when `upstream === "direct"` and `adBlock.enabled === true` (never called when proxied to prevent DNS leaks), with post-`await` socket-close guards.

### Fixed
- **Honest Shield Hot-Toggle & Extension Rebuild (`control_plane/src/runtime/process_orchestrator.ts`):** Extracted `syncPrivacyExtensionDir()` across `nyxium`, `chromium-159`/`cloakbrowser`, and `updateAdBlock()`. `updateAdBlock()` now rebuilds `nyxium_ext/*` on disk and reports `hotScope: "relay_only" | "none"` and `extensionReloadRequired`.
- **Cross-Runtime Parity (`control_plane/src/runtime/browser_runtimes.ts`, `process_orchestrator.ts`, `ios/NyxiumApp/Network/ShieldFilterEngine.swift`):** Chromium-159/CloakBrowser now load `nyxium_ext`, Firefox `user.js` configures and resets `dom.popup_maximum` / `dom.popup_allowed_events` / `privacy.trackingprotection.*` / `privacy.query_stripping.enabled` / `dom.security.https_only_mode`, and iOS `ShieldFilterEngine.swift` mirrors desktop domain and cosmetic lists verbatim (guarded by a Bun parity test).
- **UI Honesty (`dashboard_markup.ts`, `dashboard_client_script.ts`):** Clarified Shield hot-toggle scope (`Relay nóng — mở lại hồ sơ để đồng bộ DNR/CSS`) and Direct-only CNAME scope (`tránh rò rỉ DNS qua Proxy`).

## [1.1.4] - 2026-12-30

### Fixed
- **Loopback Proxy Relay Self-Block (`ERR_PROXY_CONNECTION_FAILED` on `nyxium.exe`):** Excluded `relay.port` from `protectedPorts` in `control_plane/src/runtime/process_orchestrator.ts` and added defense-in-depth filtering of `proxyRelayUrl`'s port from `--chrome-port-protect` and `--nyx-closed-loopback-ports` in `control_plane/src/runtime/launcher.ts`. Previously, profiles using an upstream proxy or `tlsFragmentEnabled: true` wrote `relay.port` into both `--chrome-port-protect` and `config.nyxium` (`nyx_core.port_protect`), causing `nyxium.exe` (`154.0.8037.57`) to block its own loopback proxy connection (`dohQueries: 0`, `fragmentedHandshakes: 0`). `ipcPort`, `cdpPort`, and `automationPort` remain protected.
- **Regression Coverage:** Added unit + orchestrator test in `tests/control_plane/runtime_fingerprint_bridge.test.ts` verifying `relay.port` never appears in `--chrome-port-protect`, `--nyx-closed-loopback-ports`, or decoded `nyx_core.port_protect`.

## [1.1.3] - 2026-12-30

### Added
- **Full Desktop & Automation Parity (`control_plane/src/runtime/`, `agent/`):**
  - **MCP Server (`53` tools — `22` Nyxium + `31` Playwright):** Added Streamable HTTP endpoint (`POST /mcp`) in `mcp_http.ts` and stdio MCP host `agent/nyxium-mcp.mjs`, backed by a single shared immutable tool manifest (`agent/nyxium-tools.mjs` + `agent/nyxium-tools.d.mts`).
  - **AdsPower-Compatible Local API (`14` endpoints + OpenAPI 3.1):** Added `adspower_api.ts`, `/openapi.json`, and synced `docs/local-api.openapi.json` covering `/status`, `/api/v1/status`, `/api/v1/browser/{start,stop,active,cookies}`, `/api/v1/group/{list,create}`, `/api/v1/user/{list,create,update,delete}`, and `/api/v2/browser-profile/{delete-cache,new-identity}` with optional scoped API keys and CSRF/Origin guards.
  - **Multi-Runtime Store (`browser_runtimes.ts`):** Added SHA-256-verified management for `nyxium` (154), `chromium-159`, `firefox-159` (Camoufox with `user.js` + `.xpi` sync), and `cloakbrowser`.
  - **Workspace & Operations Suite:** Added nested `FolderStore`, `ExtensionStore` (Chromium `.zip`/`.crx`/Web Store + signed Firefox `.xpi`/AMO), `ScriptService` & `SchedulerService` (`agent/script-runner.mjs` & `.py`), `ProxyToolsService`, `Import/Export` (JSON/CSV/Netscape/Cloakpit), `SettingsStore` / `ApiKeyStore` / `TeamStore` (RBAC + folder inheritance without upward escalation), `AppUpdateService` (unified Desktop & Browser updater), and `AgentSecretStore` (`secret_crypto.ts` / `dpapi.ts`).
  - **Standalone Control Plane Release Bundle (`scripts/package_release.ps1`):** Now packages `Nyxium-ControlPlane-v<version>.zip` including `control_plane/` and `agent/` (`nyxium-tools.mjs`, `nyxium-mcp.mjs`, `script-runner.*`), with `-SkipControlPlane` flag and `isEngineAssetName()` exclusion for `controlplane`/`control-plane`.
- **Dual Branding Icon Suite & PE Stamping:** Added centered squircle Desktop emblem (`assets/branding/icons/`) and obsidian-violet/copper-amber Browser emblem (`assets/branding/browser_icons/`, `nyxium_browser.ico`) plus `scripts/stamp_exe_icon.ps1` stamping icons into both executable (`IDR_MAINFRAME`) and `chrome.dll` (`#101`), mirrored on iOS (`NyxiumBrandMark`).

### Changed
- **OLED Control Center UI/UX Overhaul & i18n:** Refreshed dark/light OLED surface hierarchy, positive (non-inverted) logo treatment, unified Settings `"Tất cả"` tab, Scripts split IDE, custom Vietnamese file picker, unslopped `welcome.html`, 5-language `dashboard_i18n.ts`, and `/*__NYXIUM_PARITY_INIT__*/` explicit script injection marker with replacer-function hardening.
- **Behavior-Preserving Architecture Refactor (0 Module Cycles):**
  - Broke both circular imports via `control_plane/src/config/fingerprint_types.ts` and `CookieOrchestratorLike` in `cookie_transfer.ts` (73 TS files, 0 cycles).
  - Centralized `isAdsPowerLocalApiPath` in `adspower_api.ts`, unified `NYXIUM_MCP_TOOLS` in `agent/nyxium-tools.mjs`, reused `folderGrantPermission`, `parseNoiseStrategy`, `cookie_transfer.ts` helpers, `extensionControlsProxySync`, `removeExtensionFiles`, and `browser_engine.ts` utilities (`cleanPath`, `randomSuffix`, `safeFileSegment`).
  - Pruned dead exports, minimized internal module exports, removed redundant synchronous `await`s, and extracted shared `PROXY_POOL_TABLE_DDL` (including `idx_proxy_pool_updated` index).
- **SQLite Schema v5 (`profile_store.ts`):** Added `trashed_at`, `folder_id`, `version`, `folders`, `registered_groups`, `settings`, `extensions`, `profile_extensions`, `agent_secrets`, `workspace_members`, `workspace_grants`, `api_keys`, `scripts`, `script_runs`, `on_open_scripts`, and extended `proxy_pool` columns (`mark`, `change_ip_url`, `dismissed_country`, `last_detail_json`).

### Fixed
- **Security & Review Hardening:** Stripped credentials in MCP `redactProfileForMcp`, required `trashed_at IS NOT NULL` on purge, blocked UNC paths and Win32 case-insensitive nested directory collisions in `migrateStorage` and `importCloakpit`, removed hardcoded private proxy bypass during import, sanitized Firefox `user.js` preferences with `JSON.stringify`, protected built-in scripts from overwrite, capped MCP HTTP sessions/body sizes, enforced zip-bomb decompression limits in `unzip.ts`, prevented `GITHUB_TOKEN` leakage to non-GitHub hosts, preserved parent-PID sidecar shutdown safety when zero profiles are running, and fixed signed `LParam` coordinate decoding in `NyxiumManager.cs`.
- **Firefox `.xpi` & Cookie Import Consistency:**
  - Switched `extensionControlsProxySync` to read `.xpi` `manifest.json` synchronously via `readZipEntrySync` so `controlsProxy` matches between install and subsequent `get()`/`list()` calls.
  - Added single-pass `inspectFirefoxAddon()` in `extensions.ts` reused by `installArchive()` and `installFirefoxAddon()`, normalizing and capping `version` to 32 characters (omitting blank versions).
  - Fixed `removeExtensionFiles()` to handle valid Firefox add-on IDs containing `".."` safely while still rejecting traversal outside the extension root via `path.relative()`.
  - Aligned `import_export.ts` tolerant cookie parsing (`trim`, control-char skipping, integer-second `expires >= 1`) with strict `saveCookiesToStore` persistence.
- **Hardening Follow-ups:** Preserved legacy `parseNoiseStrategy` error messages for non-string and whitespace-only inputs in `template_and_script_store.ts`, switched `dashboard_html.ts` parity marker splicing to a replacer function, included `idx_proxy_pool_updated` in v5 `PROXY_POOL_TABLE_DDL` fallback creation, and enforced runtime immutability on `FILTERED_PLAYWRIGHT_TOOLS` and `PLAYWRIGHT_CAPABILITIES` in `agent/nyxium-tools.mjs`.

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
