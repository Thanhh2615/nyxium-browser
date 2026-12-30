# Nyxium Control Plane API, MCP Gateway & Operations (`154.0.8037.57-nyx.1`)

Operational handbook for integrating Nyxium's TypeScript Control Plane modules, calling `NyxiumMcpGateway` over JSON-RPC, running full verification gates, packaging desktop branding assets, and launching standalone desktop instances.

---

## 1. Control Plane TypeScript API Usage

### 1.1 Creating, Coherency-Checking & Persisting Profiles

```ts
import { createNyxiumProfilePreset } from "../control_plane/src/fingerprint/presets";
import { parseProfilePayload } from "../control_plane/src/config/profile_schema";
import { validateProfileCoherence } from "../control_plane/src/config/coherence_validator";
import { attestFingerprintCoherence } from "../control_plane/src/fingerprint/attestation";
import { ProfileStore } from "../control_plane/src/runtime/profile_store";

const preset = createNyxiumProfilePreset({
  id: "ops_de_01", // e.g. descriptive safe slug matching ^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$
  name: "DE Workstation 01",
  os: "windows",
  countryCode: "DE",
});

// Strict parsing & numeric form coercion
const normalized = parseProfilePayload(preset);
const coherence = validateProfileCoherence(normalized);
if (!coherence.valid) {
  throw new Error(coherence.findings.map((f) => f.code).join(", "));
}
const attestation = attestFingerprintCoherence(normalized);
if (!attestation.passed) {
  throw new Error(attestation.summary);
}

// SQLite WAL persistence with transactional audit logging
const store = new ProfileStore("./nyxium.sqlite");
store.upsertProfile(normalized, "create");

// Bounded pagination (DEFAULT_PAGE_LIMIT = 20, MAX_PAGE_LIMIT = 50)
const page = store.listProfiles({ limit: 20, offset: 0 });
```

### 1.2 Priority Lifecycle Admission & Safe Launch

```ts
import { LifecycleAdmissionController } from "../control_plane/src/runtime/lifecycle_admission";
import { startProxyRelay } from "../control_plane/src/network/proxy_relay";
import { buildNyxiumLaunchSpec } from "../control_plane/src/runtime/launcher";
import { HardenedCdpClient } from "../control_plane/src/runtime/cdp_client";

// concurrencyLimit >= 2 reserves 1 emergency slot for stop (3) & cleanup (2)
const admission = new LifecycleAdmissionController(8);

await admission.run(normalized.id, "start", async () => {
  const relay = normalized.proxy ? await startProxyRelay({ upstream: normalized.proxy }) : undefined;
  const spec = buildNyxiumLaunchSpec(normalized, {
    userDataRoot: "C:\\NyxiumData\\Profiles",
    ipcPort: 41234,
    ipcToken: "ipc-loopback-secret-at-least-32-chars!!",
    automationPort: 41235,
    automationToken: "cdp-loopback-secret-at-least-32-chars!!",
    proxyRelayUrl: relay?.localProxyUrl,
  });

  const cdp = new HardenedCdpClient("cdp-loopback-secret-at-least-32-chars!!");
  await cdp.navigateAndEvaluate(
    "Bearer cdp-loopback-secret-at-least-32-chars!!",
    "https://example.com/",
    "document.title"
  );
  if (relay) await relay.stop();
  return spec;
});
```

---

## 2. `NyxiumMcpGateway` JSON-RPC Reference (`control_plane/src/runtime/mcp_gateway.ts`)

Instantiate `new NyxiumMcpGateway(store, bearerToken, allowedOrigins)` with a `bearerToken` of `>= 32` characters.

### 2.1 Authentication & Error Semantics
- **Authorization Header:** Pass `"Bearer <token>"` as `authHeader` (constant-time SHA-256 comparison). Returns `status: 401` (`UNAUTHORIZED`) if missing/invalid.
- **Origin Enforcement:** Empty `allowedOrigins` permits only missing/empty `Origin` headers; non-empty `allowedOrigins` requires an exact origin match. Violations return `status: 403` (`FORBIDDEN_ORIGIN`).
- **Status Codes:**
  - `200`: Method succeeded with `result`.
  - `400`: `VALIDATION_ERROR` (schema, SSRF, numeric bounds, or non-integer port) or `UNKNOWN_METHOD`.
  - `401`: `UNAUTHORIZED`.
  - `403`: `FORBIDDEN_ORIGIN`.
  - `404`: `NOT_FOUND`.

### 2.2 Supported RPC Methods (`8`)

| Method | Required `params` | Optional `params` | `result` Shape |
| :--- | :--- | :--- | :--- |
| `nyxium.profile.list` | — | `limit` (`<= 50`), `offset` (`>= 0`) | `{ items: NyxiumProfile[], total, appliedLimit, offset }` |
| `nyxium.profile.create` | Valid `NyxiumProfile` object | — | Persisted `NyxiumProfile` (`eventType: "mcp_create"`) |
| `nyxium.profile.get` | `id: string` | — | Matching `NyxiumProfile` (or `404 NOT_FOUND`) |
| `nyxium.profile.delete` | `id: string` | — | `{ deleted: true, id }` (or `404 NOT_FOUND`) |
| `nyxium.profile.attest` | `id: string` | — | `AttestationReport` (`{ passed, zeroPixelNoise, summary, checks }`) |
| `nyxium.profile.launch_plan` | `id`, `userDataRoot`, `ipcToken` (`>=32` chars) | `ipcPort` (`41234`), `proxyRelayUrl` | `{ userDataDir, args, env }` (`NyxiumLaunchSpec`) |
| `nyxium.ssrf.check` | `url: string` | — | `{ allowed, reason, host, port, resolvedIps? }` |
| `nyxium.network.redact_proxy` | `url: string` | — | `{ redacted: string }` (credentials masked `***:***`) |

---

## 3. Build, Verification & CI Operations

| Command | Scope | Pass Criteria |
| :--- | :--- | :--- |
| `npm test` | Full pipeline (`scripts/build_and_test.ps1`) | Exit `0`: MSVC C++20 (`/std:c++20 /W4 /WX /utf-8`) compiles cleanly, `build\nyxium_cpp_tests.exe` passes, `bun test` passes all TypeScript & Gate P/A/B/C suites, `node --test` passes contract/branding/hygiene checks. |
| `npm run test:cpp` | `scripts/build_and_test.ps1 -CppOnly` | Exit `0`: builds and runs native C++20 unit & integration tests only. |
| `npm run test:ts` | `bun test` | Exit `0`: runs all Bun runtime, socket relay, SQLite WAL, CDP, MCP, and Gate P/A/B/C specs. |
| `npm run test:node` | `node --test tests/node/nyxium_contract.test.mjs` | Exit `0`: validates repository deliverables, branding icons/manifest, C++ binary contract, and zero forbidden strings. |
| `npm run typecheck` | `bunx tsc --noEmit` | Exit `0`: strict TypeScript verification (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). |
| `npm run ui` | `bun run control_plane/src/ui/server.ts` | Starts Nyxium Control Center UI on `http://127.0.0.1:43180` for profile CRUD, proxy parsing/testing, live Ad-Block toggles, and browser launching. |

### Alternative CMake Build

```powershell
cmake -S . -B build-cmake -DCMAKE_CXX_STANDARD=20
cmake --build build-cmake --config Release
ctest --test-dir build-cmake --output-on-failure
```

---

## 4. Branding Assets & Desktop Runtime Packaging

- **Icon Assets (`assets/branding/`):**
  - `assets/branding/icons/nyxium_{16,24,32,48,64,128,256,512}.png` & `assets/branding/nyxium.ico`: Desktop Manager 32-bit RGBA monochrome emblem squircle icons (`~19.53%` corner radius, transparent outer corners `alpha == 0` over `#FFFFFF` badge backing) + multi-res ICO (`16`–`256` px).
  - `assets/branding/browser_icons/nyxium_browser_{16,24,32,48,64,128,256,512}.png` & `assets/branding/nyxium_browser.ico`: Distinct browser executable icon suite (`nyxium.exe` `IDR_MAINFRAME` & homepage emblem) in Nyxium obsidian-violet & copper-amber palette on transparent canvas.
  - `assets/branding/BRANDING`: Key-value product metadata (`Nyxium Browser`, `nyxium.exe`, `Nyxium.Browser.Desktop`).
  - `assets/branding/nyxium_app.rc`: Win32 icon + `VS_VERSION_INFO` resource script ready for MSVC `rc.exe` linkage.

- **Standalone Desktop Runtime Guidelines:**
  - Keep prebuilt Chromium runtime binaries, PE icon-patched `nyxium.exe`, desktop shortcuts (`Nyxium.lnk`, `Nyxium Manager.lnk`), and temporary `--user-data-dir` profile directories in a separate standalone directory (e.g. `nyxium-desktop/`) outside the git repository so git diffs remain clean.
  - When invoking `nyxium.exe` from PowerShell `Start-Process`, pass launch arguments as a clean `string[]` array rather than adding manual outer quotes inside `-ArgumentList` flags such as `--user-data-dir=...`.

---

## 5. Nyxium Control Center UI, Live Ad-Block Shield & Proxy Manager

Start the authenticated local management console via `npm run ui` (binds strictly to `127.0.0.1:43180` by default, or `NYXIUM_UI_PORT`):

- **Session Authentication & Origin Isolation:** Every browser tab session receives a random `>=32`-character `X-Nyxium-Token` verified via constant-time SHA-256 comparison (`constantTimeTokenMatch`) plus strict `Origin` matching. Stored proxy passwords are never sent back to UI clients (`hasPassword`, `redactedUrl`).
- **Live Nyxium Shield (`control_plane/src/network/adblock_filter.ts`):** Every managed browser session launched by `NyxiumProcessOrchestrator` (`control_plane/src/runtime/process_orchestrator.ts`) routes through its own loopback relay (`direct` or `http`/`https`/`socks5`), enabling live Ad-Block toggles (`standard` / `strict` tiers + up to `200` custom domains) that take effect immediately (`HTTP/1.1 403 Forbidden`, `X-Nyxium-Blocked: adblock`) without restarting the browser or installing browser extensions.
- **Live ISP Bypass (`control_plane/src/network/isp_bypass.ts`):** In `direct` mode, per-profile hot switches enable direct-IP DNS-over-HTTPS (RFC 8484 wire & JSON queries via Cloudflare `1.1.1.1`, Google `8.8.8.8`, Quad9 `9.9.9.9`, or custom `https://` resolver) and TLS ClientHello SNI packet fragmentation (`tlsFragmentEnabled`, `tlsFragmentSize` in `[1, 64]`), bypassing ISP DNS poisoning and stateless SNI DPI inspection while enforcing full `ssrf_policy.ts` validation on every resolved IP address.
- **Optimized Profile IDs, NTFS Safety & `New Identity` Lifecycle (`control_plane/src/config/profile_id.ts`):**
  - `generateSafeProfileId` emits cryptographically unbiased 10-character lowercase alphanumeric identifiers (`^[a-z][0-9a-z]{9}$`) paired with sequential `#customNo` badges and optional `group` labels.
  - `ProfileStore` rejects Windows NTFS case-insensitive ID collisions (`ProfAlpha` vs `profalpha`) before persistence.
  - `POST /api/profiles/:id/new-identity` decouples `fingerprintSeed` (`1..4294967295`) from immutable profile IDs: it stops any running browser session, deletes `userDataDir` storage first (preventing cookie-to-new-fingerprint linkage), allocates a collision-free uint32 seed, re-derives coherent hardware/screen/GPU/ClearType attributes, persists, and relaunches if previously open.
- **Standalone Desktop Manager App (`desktop_manager/NyxiumManager.cs` & `scripts/build_desktop_manager.ps1`):** Compiles a single-instance Windows Edge WebView2 host (`NyxiumManager.exe`) that spawns/attaches to the local Control Center sidecar cleanly inside its own dedicated window chrome (zero browser tabs or address bar) and preserves active browser relays when closed while sessions are still running.
- **Control Center Endpoints:**
  - `GET /health` (unauthenticated localhost readiness + `appVersion`, `activeEngineVersion`, `runningCount` probe)
  - `GET /openapi.json`, `GET /api/local-api/openapi.json` (OpenAPI 3.1 spec synced with `docs/local-api.openapi.json`)
  - `POST /mcp` (Streamable HTTP MCP server sharing `agent/nyxium-tools.mjs` manifest: `22` Nyxium + `31` Playwright tools) and stdio host `agent/nyxium-mcp.mjs`
  - **AdsPower-Compatible Local API (`14` endpoints via `adspower_api.ts:isAdsPowerLocalApiPath`):** `/status`, `/api/v1/status`, `/api/v1/browser/{start,stop,active,cookies}`, `/api/v1/group/{list,create}`, `/api/v1/user/{list,create,update,delete}`, `/api/v2/browser-profile/{delete-cache,new-identity}` (optional scoped API key auth + Origin/CSRF enforcement)
  - `GET /api/status`, `GET /api/profiles`, `GET /api/profiles/generate-id`, `POST /api/profiles`, `PUT /api/profiles/:id`, `DELETE /api/profiles/:id`
  - `POST /api/profiles/:id/adblock`, `POST /api/profiles/:id/isp-bypass`, `POST /api/profiles/:id/new-identity`, `POST /api/profiles/:id/launch`, `POST /api/profiles/:id/stop`, `POST /api/profiles/:id/attest`, `POST /api/profiles/:id/rotate`, `POST /api/profiles/:id/delete-cache`, `POST /api/profiles/:id/purge`
  - **Parity Workspaces (`control_plane/src/ui/parity_routes.ts`):** Folders (`/api/folders*`), Extensions (`/api/extensions*` — Chromium `.zip`/`.crx`/Web Store + Firefox `.xpi`/AMO with single-pass `inspectFirefoxAddon` and synchronous `.xpi` `controlsProxy` detection), Scripts & Scheduler (`/api/scripts*`, `/api/schedules*` using `agent/script-runner.{mjs,py}`), Proxy Tools (`/api/proxy-tools*`), Import/Export/Cloakpit (`/api/import*`, `/api/export*`), Services & Runtime Store (`/api/services`, `/api/runtimes*`), Agent Secrets (`/api/agent/*`), Unified Updater (`/api/updates/*`), Browser Engine Manager (`/api/browser-engine/*`), Settings/API Keys/Team (`/api/settings*`, `/api/api-keys*`, `/api/team*`).

### Release Packaging (`scripts/package_release.ps1`)
Produces `SHA256SUMS.txt` alongside:
- `NyxiumEngine-win-x64-v<version>.zip` (omit with `-SkipEngine`)
- `Nyxium-ControlPlane-v<version>.zip` (bundles `control_plane/`, `agent/` including `nyxium-tools.mjs`, `nyxium-tools.d.mts`, `nyxium-mcp.mjs`, `script-runner.*`, `package.json`, `tsconfig.json`, `LICENSE`; omit with `-SkipControlPlane`)
- `NyxiumManager-win-x64-v<version>.zip` (standalone Edge WebView2 host)
- `Nyxium-Core-CPP-Windows-x64-v<version>.zip` (MSVC C++20 static library, test binary, and headers)

`BrowserEngineService.isEngineAssetName()` explicitly excludes `controlplane`/`control-plane`, `manager`, `core`, `cpp`, and `sdk` archives so Control Plane/Manager/Core bundles are never selected as browser engines.
