<div align="center">
  <img src="assets/branding/icons/nyxium_128.png" alt="Nyxium Logo" width="88" height="88" />
  <h1>Nyxium Antidetect Browser</h1>
  <p><strong>Hardened Dual-Layer Antidetect Engine (`154.0.8037.57-nyx.1`) &amp; Multi-Profile Orchestration Platform</strong></p>
  <p>
    <a href="https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.7"><img src="https://img.shields.io/badge/release-v1.1.7-111827?style=flat-square" alt="Release v1.1.7" /></a>
    <a href="https://github.com/Thanhh2615/nyxium-browser/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thanhh2615/nyxium-browser/ci.yml?branch=main&style=flat-square&label=Core%20CI" alt="Core CI" /></a>
    <a href="https://github.com/Thanhh2615/nyxium-browser/actions/workflows/ios-build.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thanhh2615/nyxium-browser/ios-build.yml?branch=main&style=flat-square&label=iOS%20CI" alt="iOS CI" /></a>
    <img src="https://img.shields.io/badge/C%2B%2B20-MSVC%20%2FW4%20%2FWX-1d4ed8?style=flat-square" alt="C++20 Core" />
    <img src="https://img.shields.io/badge/iOS-17%2B%20SwiftUI-0f766e?style=flat-square" alt="iOS 17+" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-15803d?style=flat-square" alt="MIT License" /></a>
  </p>
  <p><strong>English</strong> | <a href="README.vi.md">Tiếng Việt</a></p>
</div>

---

**Nyxium** is a hardened, dual-layer antidetect browser engine and orchestration platform built around a **C++20 native enforcement core** (`engine/nyxium_core/`), a **Bun/TypeScript control plane** (`control_plane/src/`), a dedicated **Windows WebView2 Desktop App** (`NyxiumManager.exe`), and a standalone **Native iOS 17+ Browser** (`ios/`). Designed for multi-profile browser isolation, coherent hardware/OS emulation, and SSRF-safe proxy routing, Nyxium pairs stock-cost deterministic fingerprinting with non-privileged automation boundaries.

---

## Visual Showcase

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/control-center-dark.png" alt="Control Center Dark Mode" /><br />
      <sub><strong>Nyxium Control Center (Dark)</strong> — Roster table, live ISP bypass &amp; Shield toggles</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/control-center-light.png" alt="Control Center Light Mode" /><br />
      <sub><strong>Nyxium Control Center (Light)</strong> — Automatic / Porcelain Light / Graphite Dark theme sync</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/profile-drawer-dark.png" alt="Profile Fingerprint Drawer" /><br />
      <sub><strong>Profile &amp; Fingerprint Drawer</strong> — Coherent OS/GPU seeds, WebRTC &amp; New Identity</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/proxy-pool-dark.png" alt="Centralized Proxy Pool" /><br />
      <sub><strong>Proxy Workbench &amp; GeoIP Align</strong> — Bulk import, duplicate IP alerts &amp; exit locale matching</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/command-palette-dark.png" alt="Command Palette" /><br />
      <sub><strong>Command Palette (Ctrl+K)</strong> — Rapid launch, stop, identity rotation &amp; iOS QR transfer</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/ios-browser-preview.png" alt="Nyxium iOS 17+ Browser" /><br />
      <sub><strong>Native iOS 17+ Browser</strong> — Per-profile WKWebsiteDataStore isolation, Shield &amp; QR LAN import</sub>
    </td>
  </tr>
</table>

---

## Core Engineering Guarantees

- **Zero Pixel Noise by Default:** Bit-exact Canvas and Audio readbacks are enabled out of the box (`zero-pixel-noise`). When synthetic entropy is explicitly enabled (`noise-pro` or `noise-brave`), Canvas perturbation applies asymmetric `(uint64_t(w) << 32) ^ uint64_t(h)` dimension mixing (eliminating square transpose collisions) and DPR-scaled `1/64` px ClientRect quantization preserving `right == left + width` and `bottom == top + height`.
- **Cross-Surface Hardware & Font Coherence:** Deterministic FNV-1a (`0 -> 1`) + `mulberry32` derivation binds `CORE_COUNTS`, OS-specific GPU anchors (`CHROMIUM_GPU_ANCHORS` with 74 `webgl_param.*` keys and 36 WebGPU limits), ClearType/fontconfig rendering buckets (`TEXT_BUCKETS`), TLS JA4/HTTP2 transport profiles, and OS-matched User-Agent/Navigator attributes. Cross-OS contradictions fail closed at schema validation and launch preparation.
- **Stock-Cost-Parity Execution:** Native fingerprint resolvers invoke the unspoofed stock getter first, short-circuit immediately on detached widgets/outer frames, memoize spoofed values per `(profile_id, user_context_id, generation)`, and model cross-architecture (`Intel` / `AMD` / `ARM64`) ULP math parity.
- **Strict Isolation & Sealed Configuration:** Per-`userContextId` `OneShotSetterRegistry` keeps all 14 configuration setters sealed by default (`IsSealed == true`), exposes them only inside a non-overlapping privileged init turn with rollback tokens, and deletes each setter upon consumption or turn end. Automation commands run strictly inside `isolated_utility` (`page_main` escalation and `browser_privileged` eval are rejected with `403`).
- **SSRF-Safe Proxy Relay & Secret Hygiene:** Upstream proxy credentials are never placed on browser Chromium CLI flags. A hardened loopback relay (`127.0.0.1` / `[::1]`) handles HTTP CONNECT, HTTPS CONNECT, and RFC 1929 SOCKS5 `[5, 1, 2]` handshakes using pinned resolved IPs and multi-format IPv4/IPv6 + DNS-rebinding SSRF blocking.
- **Live Ad-Block & ISP Bypass Switches:** Per-profile hot toggles on the Control Center enforce `Nyxium Shield` domain blocking (`standard` / `strict` + custom domains) and carrier-block bypass in `direct` mode via RFC 8484 Direct-IP DNS-over-HTTPS (`cloudflare` `1.1.1.1`, `google` `8.8.8.8`, `quad9` `9.9.9.9`, or custom HTTPS DoH) combined with TLS ClientHello SNI packet fragmentation (`tlsFragmentEnabled`), while preserving SSRF IP checks on every resolved target.
- **Standalone Desktop Manager & Identity Lifecycle:** `desktop_manager/NyxiumManager.cs` compiles into a dedicated Windows Edge WebView2 application (`NyxiumManager.exe`) with its own window chrome and taskbar icon (no browser tabs or URL bar), managing cryptographic NTFS/URL-safe profile IDs, `#customNo` serials, uint32 `fingerprintSeed` separation, case-insensitive NTFS directory conflict guards, and atomic `New Identity` regeneration (storage wipe before seed rotation).
- **WAL Persistence & Priority Lifecycle Scheduling:** `bun:sqlite` WAL persistence supports bounded pagination (`DEFAULT_PAGE_LIMIT = 20`, `MAX_PAGE_LIMIT = 50`), while `LifecycleAdmissionController` enforces per-profile mutual exclusion and reserves an emergency concurrency slot prioritizing `stop (3) > cleanup (2) > start/update/delete (1)`.

---

## High-Level Architecture

```mermaid
flowchart TB
    subgraph L2["Layer 2 — TypeScript Control Plane (Bun + SQLite WAL)"]
        CFG["config/<br/>Safe Profile IDs · Strict Schema · Coherence Validator"]
        FP["fingerprint/<br/>Mulberry32 PRNG · GPU Anchors · Presets · Attestation"]
        NET["network/<br/>Async SSRF Guard · Pinned Proxy Relay · DoH & TLS SNI Split · Proxy Pool"]
        RUN["runtime/<br/>SQLite WAL · Priority Admission · Hardened CDP · MCP JSON-RPC · MV3 Privacy Ext"]
        VER["verification/<br/>Cross-Layer Parity Gates P / A / B / C"]
    end

    subgraph L1["Layer 1 — C++20 Native Core Engine (engine/nyxium_core/)"]
        BASE["base/<br/>ScopedProfileStorage · Win32 Loopback IPC · Crypto Codec"]
        CPPNET["net/<br/>IPv4/IPv6 SSRF Guard · HTTP Job Hooks · JA4/H2 · WebRTC UDP"]
        CPPFP["fingerprint/<br/>StockCostParity · Canvas/WebGPU · Audio/Rects · Fonts/Navigator"]
        ISO["isolation/<br/>14 Sealed One-Shot Setters · V8 Reflection Cloak · Isolated Automation"]
        PLAT["platform/<br/>Synthetic Device Identity · Policy Switches"]
    end

    subgraph CLIENTS["Native & Desktop Surfaces"]
        WIN["Windows WebView2 App<br/>NyxiumManager.exe + nyxium.exe"]
        IOS["Native iOS 17+ App<br/>SwiftUI + WKWebView + CBridge + .nyxpack QR LAN"]
    end

    L2 -->|"--nyx-* switches · 13-var env allowlist · Loopback Relay · config.nyxium"| L1
    L2 --> WIN
    L2 -. "AES-256-GCM .nyxpack (QR LAN / PBKDF2)" .-> IOS
    L1 -->|"NyxiumCoreCBridge"| IOS
```

---

## Repository Structure

| Path | Purpose |
| :--- | :--- |
| `engine/nyxium_core/` | 17 C++20 translation units across `base/`, `net/`, `fingerprint/`, `isolation/`, `platform/`. |
| `control_plane/src/` | TypeScript modules across `config/`, `fingerprint/`, `network/`, `runtime/`, `ui/`, `verification/`, and `types/` (multi-runtime store, AdsPower-compatible Local API, Streamable HTTP MCP, folders/extensions/scripts/scheduler/team/settings). |
| `agent/` | Shared MCP tool manifest (`nyxium-tools.mjs` + `.d.mts`), stdio MCP host (`nyxium-mcp.mjs`), and Playwright JS/Python script runners (`script-runner.mjs`, `script-runner.py`). |
| `assets/branding/` | Dual icon suite: Desktop monochrome emblem (`icons/nyxium_{16..512}.png`, `nyxium.ico`) + Browser Firefox-style obsidian-violet &amp; copper-amber emblem (`browser_icons/nyxium_browser_{16..512}.png`, `nyxium_browser.ico`), `BRANDING`, and `nyxium_app.rc`. |
| `desktop_manager/` | Standalone Windows Edge WebView2 Desktop App host (`NyxiumManager.cs`) wrapping Control Center without browser tabs or URL bar. |
| `ios/` | Native iOS 17+ multi-profile browser (`Swift 6 / SwiftUI + WKWebView`), C++20 `NyxiumCoreCBridge`, `XcodeGen` spec, and `XCTest` suites. |
| `.github/workflows/ios-build.yml` | Zero-Mac `macos-15` CI running `xcodegen`, Simulator `xcodebuild test`, unsigned Release build, `.ipa`, and `ldid`-fakesigned TrollStore `.tipa`. |
| `tests/cpp/` | Native C++20 unit & integration suite (`nyxium_cpp_tests.cc`). |
| `tests/control_plane/` | Bun test suites for config/coherence, async sockets/proxy relays, ISP bypass/identity lifecycle, SQLite WAL/admission/CDP/MCP, and Gates P/A/B/C. |
| `tests/node/` | Node ESM repository contract, branding integrity, and zero-legacy-reference guards. |
| `scripts/build_and_test.ps1` | MSVC `/std:c++20 /W4 /WX` compiler driver + full C++/Bun/Node verification pipeline. |
| `scripts/build_desktop_manager.ps1` | SHA-256-verified NuGet WebView2 fetcher + `csc.exe` builder producing `NyxiumManager.exe`. |
| `docs/` | Detailed architecture, antidetect specification, CLI/schema reference, security model, API/operations, and bilingual handbook. |

---

## Documentation Index

1. [User Guide & Detailed Handbook (Sổ tay Hướng dẫn & Mục lục chi tiết)](docs/USER_GUIDE_HANDBOOK.md) — Complete Vietnamese Table-of-Contents manual with screenshots covering every Control Center section, profile/fingerprint option, proxy/SSRF workflow, Shield/ISP bypass toggle, shortcuts, anti-bot best practices, and troubleshooting.
2. [Architecture Guide](docs/ARCHITECTURE.md) — Two-layer runtime boundaries, module responsibilities, storage caching/IPC, SQLite WAL schema, and admission queueing.
3. [Antidetect & Parity Specification](docs/ANTIDETECT_PARITY.md) — Canvas/Audio/ClientRects math, ClearType/fontconfig buckets, GPU anchors, `StockCostParity`, and automated Gates P/A/B/C.
4. [CLI & Configuration Reference](docs/CLI_AND_CONFIG_REFERENCE.md) — Canonical `--nyx-*` switches, `NyxiumProfile` JSON schema & bounds, GPU anchors, text buckets, 14 sealed setters, and encoded `.nyxium` codec.
5. [Security & Isolation Model](docs/SECURITY_AND_ISOLATION.md) — Threat model, IPv4/IPv6 SSRF & DNS rebinding matrix, loopback proxy relay isolation, `isolated_utility` CDP rules, and child environment allowlist.
6. [Control Plane API, MCP & Operations](docs/API_AND_OPERATIONS.md) — TypeScript API usage, `NyxiumMcpGateway` (8 core methods), 53-tool MCP (`POST /mcp` + stdio), 14-endpoint AdsPower Local API (`/openapi.json` / `docs/local-api.openapi.json`), release packaging, and standalone desktop launching.
7. [iOS Native Browser & Sideload Guide (Hướng dẫn Build & Cài đặt iOS)](docs/IOS_SIDELOAD_GUIDE.md) — Complete Vietnamese guide for downloading and sideloading `Nyxium-iOS-unsigned.ipa` (AltStore, SideStore, Sideloadly, local Xcode) and `Nyxium-iOS-TrollStore.tipa`.
8. [Changelog](CHANGELOG.md) · [Vietnamese README](README.vi.md) · [Security Policy](SECURITY.md) · [MIT License](LICENSE)

---

## Quick Start (Build & Full Verification)

### Prerequisites
- **Windows x64** with MSVC BuildTools (`cl.exe` supporting C++20 and `ws2_32.lib`)
- **Bun** (`>= 1.1` for `bun install`, `bun test`, `bun:sqlite`, and `bunx tsc`)
- **Node.js** (`>= 20` for ES module contract verification via `node --test`)
- **CMake** (`>= 3.20`, optional alternative build entrypoint via `CMakeLists.txt`)
- **Chromium / Nyxium Desktop Engine Binary:** This repository builds `engine/nyxium_core/`, `NyxiumManager.exe`, standalone Control Plane + `agent/` bundles, and release packaging via `scripts/package_release.ps1`. When launching browser profiles, Nyxium resolves `NYXIUM_BROWSER_EXE` first, then `..\nyxium-desktop\nyxium.exe` (or any engine downloaded in the **Engine & Mobile** / **Services & Runtime** tabs), and automatically falls back to an installed Chromium-compatible browser (Google Chrome, Chromium, Brave, or Microsoft Edge) if `nyxium.exe` is not present. Download prebuilt `NyxiumManager-win-x64-v1.1.7.zip`, `Nyxium-Core-CPP-Windows-x64-v1.1.7.zip`, `Nyxium-ControlPlane-v1.1.7.zip`, and `NyxiumEngine-win-x64-v1.1.7.zip` from [GitHub Releases](https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.7) or build locally below.

### Run Verification & Launch

```powershell
# Install TypeScript tooling declared in package.json
bun install

# Full cross-layer build & test pipeline (MSVC C++20 + Bun Control Plane & Gates + Node Contracts)
npm test

# Strict TypeScript type-check (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
npm run typecheck

# Individual layers
npm run test:cpp
npm run test:ts
npm run test:node

# Optional: point to a local Chromium-compatible engine binary when launching profiles
$env:NYXIUM_BROWSER_EXE = "C:\Path\To\nyxium.exe"

# Launch local Nyxium Control Center UI (http://127.0.0.1:43180)
npm run ui

# Build standalone Windows Desktop App (NyxiumManager.exe)
powershell -ExecutionPolicy Bypass -File scripts/build_desktop_manager.ps1 -DesktopOutDir .\dist\nyxium-manager
```

### Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NYXIUM_BROWSER_EXE` | `..\nyxium-desktop\nyxium.exe` (auto-fallback: Chrome/Chromium/Brave/Edge) | Overrides path to the desktop browser executable spawned per profile. |
| `NYXIUM_UI_PORT` | `43180` | Port for Control Center HTTP server (`127.0.0.1`). |
| `NYXIUM_REPO_ROOT` | Auto-detected | Overrides repository root path used by `NyxiumManager.exe`. |
| `NYXIUM_BUN_PATH` | `~/.bun/bin/bun.exe` or `PATH` | Explicit path to `bun.exe` for `NyxiumManager.exe` sidecar startup. |
| `NYXIUM_MANAGER_DEVTOOLS` | Unset (`disabled`) | Set to `1` to enable DevTools/context menu inside `NyxiumManager.exe`. |

### Control Plane End-to-End Example (`Bun / TypeScript`)

```ts
import { createNyxiumProfilePreset } from "./control_plane/src/fingerprint/presets";
import { attestFingerprintCoherence } from "./control_plane/src/fingerprint/attestation";
import { ProfileStore } from "./control_plane/src/runtime/profile_store";
import { startProxyRelay } from "./control_plane/src/network/proxy_relay";
import { buildNyxiumLaunchSpec } from "./control_plane/src/runtime/launcher";

const profile = createNyxiumProfilePreset({
  id: "ops_win_us_01",
  name: "US Workstation 01",
  os: "windows",
  countryCode: "US",
  proxy: {
    protocol: "socks5",
    host: "203.0.113.10", // replace with real external proxy host in production
    port: 1080,
    username: "proxy_user",
    password: "proxy_secret_value",
  },
});

const store = new ProfileStore("./data/nyxium_profiles.sqlite");
store.upsertProfile(profile, "create");
const report = attestFingerprintCoherence(profile);
if (!report.passed) throw new Error(report.summary);

const relay = await startProxyRelay({ upstream: profile.proxy! });
try {
  const launch = buildNyxiumLaunchSpec(profile, {
    userDataRoot: "C:\\NyxiumData\\Profiles",
    ipcPort: 41234,
    ipcToken: "replace-with-random-32-plus-char-ipc-token",
    proxyRelayUrl: relay.localProxyUrl,
  });
  console.log({ userDataDir: launch.userDataDir, argCount: launch.args.length });
} finally {
  await relay.stop();
}
```

---

## iOS Native Browser (`iOS 17+`)

Nyxium ships a standalone single-target native iOS 17+ browser under `ios/` written in **Swift 6 / SwiftUI + UIKit (`WKWebView`)** and backed by the portable subset of `engine/nyxium_core/` via `ios/NyxiumCoreCBridge/`:

- **Per-Profile WebKit Isolation:** Each profile owns a dedicated `WKWebsiteDataStore(forIdentifier:)` UUID, crash-safe atomic `New Identity` (`pending_store_deletions` reaper), and `ThisDeviceOnly` Keychain proxy credential storage.
- **Active-Profile Loopback Relay:** Routes `WKWebsiteDataStore.proxyConfigurations` through an in-app `127.0.0.1` `Network.framework` relay supporting Direct (RFC 8484 Direct-IP DoH + 4ms 3-chunk TLS ClientHello SNI fragmentation), HTTP/HTTPS CONNECT, RFC 1929 SOCKS5, and hot-toggleable **Nyxium Shield** + **CNAME Cloaking Guard** + **URL Tracking Stripper** + **Cookie Banner Hider**.
- **Zero-Mac CI & Dual Sideload Artifacts:** [`.github/workflows/ios-build.yml`](.github/workflows/ios-build.yml) runs on `macos-15`, executes `xcodegen generate --spec ios/project.yml` and the `NyxiumTests` XCTest suite on an iOS 17+ Simulator, and packages both `Nyxium-iOS-unsigned.ipa` and `ldid`-fakesigned `Nyxium-iOS-TrollStore.tipa`. See [docs/IOS_SIDELOAD_GUIDE.md](docs/IOS_SIDELOAD_GUIDE.md) for Vietnamese installation instructions.
