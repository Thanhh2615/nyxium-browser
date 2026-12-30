# Nyxium System Architecture (`154.0.8037.57-nyx.1`)

Nyxium separates hard native browser-process enforcement (**Layer 1 — C++20 Engine Core**) from profile lifecycle persistence, coherence validation, credential-free loopback relaying, and authenticated control orchestration (**Layer 2 — TypeScript Control Plane**).

---

## 1. End-to-End System Topology

```
                       +-------------------------------+
                       | External Agent / Operator App |
                       +---------------+---------------+
                                       |
                   HTTP Loopback + Bearer >=32 chars + Strict Origin
                                       v
+------------------------------------------------------------------------------+
| Layer 2: Bun / TypeScript Control Plane                                      |
|                                                                              |
|  ProfileStore (SQLite WAL)  <--->  Coherence Validator & Presets             |
|         |                                                                    |
|         v                                                                    |
|  LifecycleAdmissionController (stop=3 > cleanup=2 > start/update/delete=1)   |
|         |                                                                    |
|         +---> startProxyRelay() -> http://127.0.0.1:<port> (pinned DNS + RFC 1929)
|         |                                                                    |
|         +---> buildNyxiumLaunchSpec() -> clean args[] + 13-var env allowlist |
+---------+-----------------------------------+--------------------------------+
          | --nyx-* CLI flags                 | HardenedCdpClient (isolated_utility)
          | + >=32-char ipcToken / autoToken  |
          v                                   v
+------------------------------------------------------------------------------+
| Layer 1: C++20 Native Core (`engine/nyxium_core/`)                           |
|                                                                              |
|  ScopedProfileStorage (profile_id, user_context_id) + thread_local cache     |
|    |-- base/        : crypto codec (: / hex-rotate-7), Win32 IPC, 40 switches|
|    |-- net/         : SSRF guard, HTTP job hooks, JA4/H2, WebRTC SOCKS5/UDP  |
|    |-- fingerprint/ : StockCostParity, Canvas/GPU, Audio/Rects, Fonts/Nav    |
|    |-- isolation/   : 14 OneShotSetters, V8ReflectionCloak, IsolationGate    |
|    |-- platform/    : MachineGuid suppression, policy switch serializer      |
+------------------------------------------------------------------------------+
```

---

## 2. Layer 1: C++20 Native Core (`engine/nyxium_core/`)

All 17 translation units compile cleanly without warnings under MSVC (`/std:c++20 /EHsc /W4 /WX /utf-8`) and link against `ws2_32` on Windows.

### 2.1 `base/` — Codec, Switches & Partitioned Storage

| Module | Primary Symbols | Responsibilities |
| :--- | :--- | :--- |
| `crypto_codec.h\|.cc` | `Fnv1a32`, `Base64Encode`, `Sha1Base64`, `ConstantTimeEquals`, `EncodeConfigLine`, `DecodeConfigLine`, `RotateHexChunk7ForDecode`, `ParseEncodedConfigPayload`, `MatchesWildcardOrPipe`, `ParseFlatJsonObject` | Constant-time equality, SHA-1 Base64 validation digests, strict flat JSON parser, pipe/wildcard pattern matching, and the hex chunk-7 rotated `:` (`0x3A`) line codec for persistent `.nyx` files. |
| `nyxium_switches.h\|.cc` | `kSwitch*` constants (`40`), `GetAllNyxiumSwitches()` | Defines all 40 canonical `--nyx-*` Chromium switch names spanning IPC, automation, port protection, DNS, proxy, WebRTC, ClearType, GPU anchors, device identity, and UI controls. |
| `scoped_storage.h\|.cc` | `ContextScope`, `ScopedProfileStorage`, `LoadConfigResult` | Isolates entries by `(profile_id, user_context_id)`. Enforces write access (`caller_profile == "*"` with `ucid == 0` OR exact scope match via `CanAccessContext`), invalidates per-thread 4-way `thread_local` memo caches with `instance_id_` and atomic `generation_`, loads live configuration over authenticated Win32 loopback IPC (`>=32`-char token, 4 MiB recv limit), or falls back cleanly to `config.nyx` / `network.nyx` inside the profile directory. |

**Loopback IPC vs. Disk Fallback Order (`LoadProfileFromDirectory`):**
1. When an active `ipc_port` (or `--nyx-ipc-port`) and non-empty `expected_ipc_token` exist, sends `{"type":"getconfig","profileId":"...","token":"..."}\n` with JSON escaping and `5000ms` socket timeout.
2. Validates non-empty response without `"error"` and with `"ok": "true"` (if present).
3. If IPC is unavailable or declines, loads `config.nyx` then `network.nyx` from `user_data_dir`, parses chunk-7 hex lines, and batch-commits into `ScopedProfileStorage`, incrementing `generation_`.

### 2.2 `net/` — Egress Defense, Transport Coherence & Proxy Telemetry

| Module | Primary Symbols | Responsibilities |
| :--- | :--- | :--- |
| `ssrf_guard.h\|.cc` | `ParseFlexibleIpv4U32`, `IsForbiddenIp`, `IsPortBlockedByPortProtect`, `ValidateDestinationUrl`, `ResolveProxyConfig`, `BuildBasicProxyAuthHeader`, `ClampCookieMaxAgeSeconds`, `ResolveDnsPlan` | Strips control characters (`0x00–0x1F`, `0x7F`), parses decimal/octal/hex/integer IPv4 and tunnelled IPv6 (`::ffff:*`, NAT64 `64:ff9b::/96` & `64:ff9b:1::/48`, 6to4 `2002::/16`, Teredo `2001:0::/32`), enforces fail-closed DNS resolution, restricts sensitive ports when `--nyx-port-protect` is active, clamps cookie lifetime (`<= 400` days), and plans Akamai-bypass / custom DoH resolution. |
| `tls_ja4_h2.h\|.cc` | `TlsClientHelloProfile`, `Http2SettingsProfile`, `TransportProfile`, `ResolveCoherentTransportProfile` | Binds OS and browser family (`chrome_154`, `safari`, `firefox`) to coherent GREASE, cipher suite order, TLS extension lists, ALPN protocols (`h2`, `http/1.1`), HTTP/2 `SETTINGS` (`HEADER_TABLE_SIZE`, `INITIAL_WINDOW_SIZE`, `MAX_CONCURRENT_STREAMS`), and HPACK pseudo-header order (`:method`, `:authority`, `:scheme`, `:path`). |
| `http_job_hooks.h\|.cc` | `ApplyUrlParameterOverrides`, `BuildGoogleValidationHeaders`, `ProcessOutgoingHttpRequest`, `FilterIncomingResponseBody` | Executes outbound URL rules (`nyx.url_blocked`, `nyx.url.domain_redirect`, `nyx.url.custom`, URL parameter remove/edit/add preserving `#fragment?query` boundaries), **re-validates SSRF after URL rewriting** to block redirect-to-internal bypasses, injects per-profile `Referer` / `Accept-Language` (respecting `nyx.header.domain_nofake.languages`), strips `sec-ch-ua*` hints on mismatched browsers/OS, and appends `X-Browser-Validation` SHA-1 digests for `google.com`. |
| `webrtc_socks5_bridge.h\|.cc` | `WebRtcSocks5Bridge`, `WebRtcRoutingDecision` | Enforces proxied WebRTC host constraints: `StaysOnHost` blocks LAN/CGNAT UDP while allowing loopback or interface literals; `ValidateSocks5UdpSend` validates `ATYP=3` FQDN and IPv4/IPv6 UDP relays behind proxies; maintains per-context virtual mDNS host mappings (`RegisterProxiedMdns`/`ResolveProxiedMdns`) and OS-aligned ephemeral port bounds (`32768–60999` Linux vs `49152–65535` Windows/macOS). |
| `rotating_proxy_service.h\|.cc` | `RotatingProxyService`, `GeoIpResult` | Two-stage exit IP (`api.ipify.org`, `icanhazip.com`) and HTTPS GeoIP resolver (`get.geojs.io`, `ipinfo.io`) writing verified country, timezone, latitude/longitude, and `Accept-Language` back into scoped storage. Applies Phase-2 backoff (`30s` at 4 failures, `60s` circuit breaker at 8 failures). |

### 2.3 `fingerprint/` — Stock-Cost Parity & Hardware Surfaces

| Module | Primary Symbols | Responsibilities |
| :--- | :--- | :--- |
| `stock_cost_parity.h\|.cc` | `ResolveWithStockCostParity`, `ParityMemoTable`, `ComputeParityMath`, `CpuMathArch` | Always executes `stock_fn()` first so timing matches native Chromium execution; short-circuits immediately when `has_widget == false || is_outer_attached == false`; memoizes spoofed outputs per `(profile_id, user_context_id, generation, key)`; emulates subtle `Intel` / `AMD` / `ARM64` transcendental ULP parity. |
| `canvas_gpu_variation.h\|.cc` | `ResolveNoiseStrategy`, `ProcessCanvasReadback`, `ResolveGpuProfile` | Defaults strictly to `kZeroPixelNoise` (bit-exact buffers). Optional `kNoisePro` mixes dimensions asymmetrically `(uint64_t(w) << 32) ^ uint64_t(h)` and optional `kNoiseBrave` uses a 64-bit LFSR stream. `ResolveGpuProfile` returns synchronized vendor/renderer strings, shader int/float precisions, 74 `webgl_param.*` entries, and 36 WebGPU limits. |
| `audio_clientrects_preset.h\|.cc` | `ResolveAudioPreset`, `ApplyAudioBufferPostProcess`, `NormalizeClientRect` | Under `kZeroPixelNoise`, preserves audio samples and DOM `ClientRect` geometry unmodified. Opt-in noise adds deterministic micro-deltas (`sample[2]` index FNV-1a offset) and `1/64` px DPR-scaled `DomRect` quantization keeping `right == left + width` and `bottom == top + height`. |
| `fonts_navigator_coherent.h\|.cc` | `SelectTextVariationBucket`, `ShouldStripClientHintsHeader`, `FilterFontsPerContext`, `ResolveNavigatorCoherentProfile` | Selects OS-specific ClearType / fontconfig `TextVariationBucket` profiles using Mulberry32 weighted draws, filters per-OS allowed font families and speech voices, enforces `webdriver = false`, and validates coherence across OS, UA, platform, architecture, and rendering buckets. |

### 2.4 `isolation/` & `platform/` — Execution Boundaries & Host Identity

| Module | Primary Symbols | Responsibilities |
| :--- | :--- | :--- |
| `one_shot_setter_registry.h\|.cc` | `OneShotSetterRegistry`, `GetAllSealedSetterNames()` | Manages the 14 sealed one-shot setters keyed by `(profile_id, user_context_id)`. Default `IsSealed == true`; setters activate only inside a mutually exclusive `BeginPrivilegedInitTurn` / `EndPrivilegedInitTurn` token transaction and are permanently marked consumed once called. |
| `v8_reflection_cloak.h\|.cc` | `V8ReflectionCloak`, `CloakDescriptor` | Registers overridden functions, returns canonical `function <name>() { [native code] }` strings for reflection inspection, strips injected/internal stack trace frames, sanitizes enumerable property leakage, and detects instrumentation probes. |
| `isolated_automation_controller.h\|.cc` | `IsolatedAutomationController`, `ExecutionWorld` | Validates `>=32`-char constant-time bearer tokens, fail-closed `Origin` allowlists, finite coordinates, URL SSRF safety, and enforces `kIsolatedUtility` execution (`kPageMain` escalation rejected with HTTP `403`, `leaked_to_page_main == false`). |
| `win_device_identity.h\|.cc` | `ResolveDeviceIdentity`, `DeviceIdentityState` | Handles `--nyx-disable-machine-id` by suppressing host Win32 `MachineGuid` exposure and deterministically synthesizing a UUID-v4-shaped GUID, `DESKTOP-*` hostname, and RFC 5342 locally-administered unicast MAC address from `profile_id`. |
| `policy_switches.h\|.cc` | `ResolvePolicySnapshot`, `SerializeCommandLineSwitches` | Normalizes boolean/string UI & isolation flags (`nyx.*` keys + CLI overrides) into `BrowserPolicySnapshot` and serializes canonical `--nyx-*` switches. |

---

## 3. Layer 2: TypeScript Control Plane (`control_plane/src/`)

Compiled cleanly under TypeScript strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) with standalone runtime declarations (`control_plane/src/types/runtime.d.ts`) and executed directly by Bun.

### 3.1 Subsystem Breakdown

- **`config/`**:
  - `profile_id.ts`: Validates safe profile identifiers (`^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`), rejects `.` suffixes, Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`), null bytes, slashes, and path-traversal exits (`resolveSafeProfileDir`).
  - `profile_schema.ts`: Enforces strict JSON schema parsing, UI-string-safe numeric/boolean coercion (`coerceFiniteNumber`, `parseStrictBoolean`), SSRF checks on `proxy.host` and `proxy.rotationUrl`, and bounded `deviceScaleFactor [1, 5]`.
  - `locale_tzdata.ts`: Canonical `COUNTRY_TABLE` covering 16 major locales (`US`, `GB`, `CA`, `AU`, `VN`, `JP`, `KR`, `DE`, `FR`, `SG`, `NL`, `TH`, `ID`, `TW`, `BR`, `IN`), `Intl.DateTimeFormat` IANA timezone validation, and country-to-timezone plausibility checks.
  - `coherence_validator.ts`: Detects contradictions across `(os, userAgent)`, `(os, platform)`, `(os, gpuAnchor, cpuArch)`, `(os, textVariation)` (rejecting `windows-g22-c100` on Windows and any ClearType bucket on macOS/Linux), `(os, tlsProfile)`, `(os, fontPack)`, timezone validity, and proxy ports.
- **`fingerprint/`**:
  - `real_variation.ts`: Deterministic `fnv1a32NonZero` + `createMulberry32`, shared `CORE_COUNTS`, `TEXT_BUCKETS`, `CHROMIUM_GPU_ANCHORS`, and `deriveHardwareVariation`.
  - `presets.ts`: High-level `createNyxiumProfilePreset` factory defaulting to `zero-pixel-noise`, `disable_non_proxied_udp`, `hideInspector=true`, `disableAiMode=true`, `disableMachineId=true`, `popupMode="block"`, `clipboardMode="isolate"`, `maxCookieAgeDays=400`.
  - `attestation.ts`: Produces audit-ready `AttestationReport` combining coherence checks, zero-pixel-noise status, machine-ID/inspector suppression, and WebRTC posture.
- **`network/`**:
  - `ssrf_policy.ts`: Async SSRF validator covering obfuscated IPv4 encodings (`0x7f000001`, octal, single integer), IPv6 transition ranges (`::ffff:*`, NAT64, 6to4, Teredo), trailing dots, and async `dns.lookup` IP inspection before establishing outbound sockets.
  - `proxy_relay.ts`: Local loopback proxy server (`startProxyRelay`) supporting HTTP CONNECT, TLS CONNECT, and SOCKS5 (`[0x05, 0x01, 0x02]` vs `[0x05, 0x01, 0x00]`) with pinned `createPinnedLookup` IPs, `16 KiB` header cap, `15s` idle/connect timeout, and optional constant-time local proxy auth.
  - `geoip_locale.ts`: Async `TwoStageGeoIpResolver` tracking IP transitions cleanly without redundant GeoIP API quota burn and escalating intervals (`15s -> 30s -> 60s`).
  - `rotating_proxy.ts`: Credential redaction (`redactProxyUrl` replacing credentials with `***:***`), bracket-safe IPv6 URL formatting, and SSRF + manual-redirect-blocking `triggerProxyRotation`.
- **`runtime/`**:
  - `profile_store.ts`: SQLite WAL database (`PRAGMA journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`) with bounded pagination (`DEFAULT_PAGE_LIMIT = 20`, `MAX_PAGE_LIMIT = 50`) and transactional upsert + audit log inserts (`profile_events`).
  - `lifecycle_admission.ts`: Priority queue (`stop: 3`, `cleanup: 2`, `start/update/delete: 1`) requiring `concurrencyLimit >= 2` to guarantee 1 reserved emergency slot for `stop`/`cleanup` and enforcing single-flight execution per `profileId`.
  - `launcher.ts`: Fail-closed launch spec compiler validating profile coherence, `>=32`-char `ipcToken` (and matched `automationPort`/`automationToken`), mandatory loopback `proxyRelayUrl` (`127.0.0.1` / `[::1]`) whenever an upstream proxy is set, safe profile dir, and pruning process env strictly to the 13 variables in `HELPER_ENV_ALLOWLIST`.
  - `cdp_client.ts`, `mcp_gateway.ts`, `mcp_http.ts` & `agent/nyxium-tools.mjs`: Constant-time SHA-256 `timingSafeEqual` bearer authentication, fail-closed `Origin` checks, `isolated_utility`-only execution enforcement, 8 core JSON-RPC methods, and the 53-tool MCP server (`22` Nyxium + `31` Playwright) sharing the runtime-frozen `agent/nyxium-tools.mjs` manifest with stdio host `agent/nyxium-mcp.mjs`.
  - `adspower_api.ts`, `local_api_key.ts`, `settings_store.ts`, `team_store.ts`: 14 AdsPower-compatible Local API endpoints using a single `isAdsPowerLocalApiPath` predicate, scoped API keys (`local-api` vs `mcp`), developer toggles, and cycle-safe RBAC folder inheritance (`folderGrantPermission`).
  - `folders.ts`, `extensions.ts`, `extension_store.ts`, `scripts_runtime.ts`, `scheduler.ts`, `browser_runtimes.ts`, `app_updater.ts`, `import_export.ts`, `cookie_transfer.ts`, `proxy_tools.ts`, `agent_secrets.ts`, `secret_crypto.ts`, `dpapi.ts`, `services_directory.ts`, `totp.ts`, `unzip.ts`: Full workspace automation, multi-runtime installation (`nyxium`, `chromium-159`, `firefox-159`, `cloakbrowser`), single-pass Firefox `.xpi` inspection (`inspectFirefoxAddon` + `readZipEntrySync`), tolerant cookie import aligned with strict storage writes, and unified Desktop/Browser updates.
  - **Module Dependency Discipline:** Pure type definitions live in `config/fingerprint_types.ts` and `cookie_transfer.ts` depends only on `CookieOrchestratorLike`, keeping `control_plane/src/` strictly acyclic (`0` import cycles).
- **`verification/`**:
  - `parity_gates.ts`: Runs automated cross-layer verification Gates **P, A, B, C** validating invariants across both TypeScript and C++ source headers.

---

## 4. Persistence Schema (`ProfileStore` — `PRAGMA user_version = 5`)

The SQLite database runs in `WAL` mode (`foreign_keys = ON`, `busy_timeout = 5000`) and migrates forward through `user_version = 5`:
- **Core tables (v1):** `profiles` (extended with `trashed_at`, `version`, `folder_id` in v3/v4), `profile_events`.
- **Operations tables (v2):** `proxy_pool` (created via shared `PROXY_POOL_TABLE_DDL` including `idx_proxy_pool_updated`, extended in v5 with `mark`, `change_ip_url`, `dismissed_country`, `last_detail_json`), `profile_templates`, `profile_cookies`, `profile_userscripts`, `zapper_rules`.
- **Parity & RBAC tables (v4/v5):** `folders`, `registered_groups`, `settings`, `extensions`, `profile_extensions`, `agent_secrets`, `workspace_members`, `workspace_grants`, `api_keys`, `scripts`, `script_runs` (with `trigger_type`, `schedule_id`), `on_open_scripts`.

```sql
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  json_payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_profiles_updated ON profiles(updated_at DESC, id ASC);
```

- `upsertProfile` runs inside an explicit SQLite transaction (`this.db.transaction(...)`), preserves `createdAt` across updates, and appends an audit row to `profile_events`.
- `listProfiles({ limit, offset })` clamps negative or oversized bounds into `[1, MAX_PAGE_LIMIT]` (`DEFAULT_PAGE_LIMIT = 20`, `MAX_PAGE_LIMIT = 50`) with deterministic `ORDER BY updated_at DESC, id ASC`.
