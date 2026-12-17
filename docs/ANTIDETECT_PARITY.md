# Nyxium Antidetect Specification & Verification Gates (`154.0.8037.57-nyx.1`)

This specification documents every antidetect surface enforced across Nyxium's C++20 native core (`engine/nyxium_core/`) and TypeScript control plane (`control_plane/src/`), together with the automated **Gate P / A / B / C** verification suite (`control_plane/src/verification/parity_gates.ts`).

---

## 1. Core Antidetect Invariant Matrix

| Subsystem | Default Mode | Implementation Invariants & Math Guarantees |
| :--- | :--- | :--- |
| **Canvas Readback** | `zero-pixel-noise` (bit-exact) | Returns exact rendered RGBA pixel buffers by default (`modified_pixels = 0`, `noise_applied = false`). Explicit opt-in `noise-pro` mixes dimensions asymmetrically as `(uint64_t(w) << 32) ^ uint64_t(h)` (eliminating `W + H` square transpose collisions across `w x h` vs `h x w`); `noise-brave` drives deterministic per-channel masks via a 64-bit LFSR. |
| **Audio & ClientRects** | `zero-pixel-noise` (bit-exact) | Preserves native WebAudio float buffers (`f32_channel_delta = 0.0`) and raw `DOMRect` coordinates by default. Opt-in perturbation injects FNV-1a micro-deltas (`idx = 2`) and quantizes `DOMRect` geometry on a DPR-scaled `1 / (64 * dpr)` px grid via `NormalizeClientRect`, maintaining exact `right == left + width` and `bottom == top + height` identities. |
| **Font Rendering & Subpixel Parity** | Deterministic OS `TEXT_BUCKETS` | **Windows:** 6 weighted buckets (total weight `90`), deliberately excluding `windows-g22-c100` (`gamma=2.2`, `contrast=1.0`). **Linux:** 7 fontconfig buckets (total weight `100`). **macOS:** native CoreText (`textVariation === undefined`; passing any synthetic ClearType/fontconfig bucket is rejected). |
| **Hardware, GPU & Core Parity** | Deterministic OS-bound anchors | Seeded `fnv1a32` (`0 -> 1`) + `mulberry32` selects CPU cores from `CORE_COUNTS` (`[8, 8, 8, 12, 12, 12, 16, 16, 20, 24]`), RAM (`8` or `16` GB), screen geometry, and synchronized GPU anchors (`CHROMIUM_GPU_ANCHORS` emitting `74` `webgl_param.*` entries and `36` camelCase WebGPU limits). Cross-OS mismatches fail validation. |
| **Execution Cost & Math Parity** | `StockCostParity` | `ResolveWithStockCostParity` always runs the stock getter **first** to preserve execution-timing equivalence with unspoofed builds, returns the stock value immediately when `has_widget == false || is_outer_attached == false`, memoizes spoofed outputs per `(profile_id, user_context_id, generation, key)`, and models `Intel`, `AMD`, and `ARM64` transcendental math ULP profiles via `ComputeParityMath`. |
| **JS Isolation & Reflection** | Sealed by default (`IsSealed == true`) | `OneShotSetterRegistry` maintains 14 per-`userContextId` configuration setters exposed only inside a valid, non-overlapping `BeginPrivilegedInitTurn` / `EndPrivilegedInitTurn` window and invalidated upon single invocation or turn close. `V8ReflectionCloak` renders `[native code]` `Function.prototype.toString` stubs, strips internal stack frames, and flags automation probe leaks. |
| **Scoped Profile Partitioning** | Isolated `(profile_id, user_context_id)` | Cross-profile and cross-context mutations are denied by `CanAccessContext`. Per-thread 4-way `thread_local` memo caches track `instance_id_` and atomic `generation_` counters to prevent stale cross-profile hits after resets or IPC reloads. |
| **SSRF, Proxy & WebRTC Security** | Fail-closed egress + loopback relay | Multi-format SSRF validator blocks obfuscated IPv4 (`0x7f000001`, octal, integer, trailing dot), IPv6 tunnels (`::ffff:*`, NAT64 `64:ff9b::/96` & `64:ff9b:1::/48`, 6to4, Teredo), and private DNS rebinding. Local loopback proxy relay (`127.0.0.1`) performs RFC 1929 SOCKS5 `[5, 1, 2]` auth only when credentials exist using pinned lookup IPs, preventing proxy secrets from appearing on browser CLI args. WebRTC `StaysOnHost` blocks RFC 1918/CGNAT/link-local direct UDP. |
| **Storage & Admission Control** | SQLite WAL + Priority Queue | `ProfileStore` enforces `PRAGMA journal_mode = WAL`, foreign-key cascades, transaction atomicity, and bounded pagination (`DEFAULT_PAGE_LIMIT = 20`, `MAX_PAGE_LIMIT = 50`). `LifecycleAdmissionController` serializes conflicting operations per `profileId` and reserves >=1 slot exclusively for `stop (3)` and `cleanup (2)` priority ops over `start/update/delete (1)`. |

---

## 2. Coherence & Attestation Rules

Every profile undergoes two defense checks before persisting (`ProfileStore.upsertProfile`) or launching (`buildNyxiumLaunchSpec`):

1. **`validateProfileCoherence(profile)` (`control_plane/src/config/coherence_validator.ts`):**
   - `UNSAFE_PROFILE_ID`: Rejects malformed IDs, `.` suffixes, path traversal, or Windows reserved filenames.
   - `UA_OS_MISMATCH` & `PLATFORM_OS_MISMATCH`: Verifies `os` strictly aligns with `userAgent` (`Windows NT`, `Macintosh`, `Linux`) and `navigator.platform` (`Win32`, `MacIntel`, `Linux*`).
   - `GPU_OS_MISMATCH` & `ARCH_GPU_MISMATCH`: Prohibits pairing cross-OS GPU anchors (unless `gpuAnchor === "host"`) and requires `cpuArch === "arm64"` for Qualcomm Adreno anchors; emits warning if Apple Metal M-series anchor is paired with `x64`.
   - `MACOS_TEXT_BUCKET_FORBIDDEN`, `CROSS_OS_TEXT_BUCKET`, `FORBIDDEN_CLEARTYPE_COMBINATION`: Enforces OS separation of text rendering buckets and bans `windows-g22-c100` (`gamma=2.2`, `contrast=1.0`).
   - `TLS_OS_MISMATCH` & `FONTPACK_OS_MISMATCH`: Rejects pairing `safari` JA4/HTTP2 profiles with non-macOS profiles or mismatched OS font packs.
   - `INVALID_TIMEZONE` & `INVALID_PROXY_PORT`: Validates IANA timezones via `Intl.DateTimeFormat` and port bounds `[1, 65535]`.
   - `PIXEL_NOISE_OPT_IN` (warning): Records an advisory warning whenever a profile disables the `zero-pixel-noise` default.

2. **`attestFingerprintCoherence(profile)` (`control_plane/src/fingerprint/attestation.ts`):**
   Returns an `AttestationReport` requiring `coherence_validator`, `isolation_and_machine_id_suppression` (`policy.disableMachineId && policy.hideInspector`), and `webrtc_leak_posture` (`webrtcPolicy === "disable_non_proxied_udp" || Boolean(webrtcPublicIp)`).

---

## 3. Automated Cross-Layer Verification Gates (`runAllParityGates`)

`control_plane/src/verification/parity_gates.ts` executes four structural and runtime verification gates across both Layer 1 (`engine/nyxium_core/`) and Layer 2 (`control_plane/src/`):

### Gate P — Performance & Stock-Cost-Parity
- `zero_pixel_noise_default`: Confirms newly created OS presets default `noiseStrategy` to `"zero-pixel-noise"`.
- `helper_env_13_vars_strict`: Verifies `HELPER_ENV_ALLOWLIST` contains exactly `13` safe variables and strips sensitive variables (`SECRET_TOKEN`, `AWS_SECRET_ACCESS_KEY`) from child launch environments.

### Gate A — Anti-Detect Coherence & Credential Hygiene
- `os_presets_coherent`: Generates `windows` (`US`), `macos` (`GB`), and `linux` (`DE`) presets via `createNyxiumProfilePreset` and verifies both `validateProfileCoherence` and `attestFingerprintCoherence` pass.
- `cleartype_fontconfig_weights`: Asserts `TEXT_BUCKETS.windows` has `6` entries totaling weight `90` (excluding `windows-g22-c100`) and `TEXT_BUCKETS.linux` has `7` entries totaling weight `100`.
- `no_proxy_secret_on_cli`: Builds a launch spec with an authenticated SOCKS5 proxy and verifies the proxy password never appears in generated browser CLI arguments.

### Gate B — Boundary, SSRF & Execution Isolation
- `safe_profile_id_guard`: Tests `isSafeProfileId` against traversal (`../evil`), Windows reserved device names (`CON`), dots (`prof_ok.1`), and valid IDs (`prof_ok_1`).
- `ssrf_ip_and_dns_rebind_guard`: Verifies `127.0.0.1`, `::ffff:127.0.0.1`, hex IP `0x7f000001`, trailing-dot `127.0.0.1.`, and DNS rebinding (`https://rebinding.test/` -> `192.168.1.50`) are all rejected.
- `cdp_isolated_utility_only`: Confirms `HardenedCdpClient.dispatch` denies `Runtime.evaluate` requests targeting `world: "page_main"`.
- `per_context_14_sealed_setters`: Parses `engine/nyxium_core/isolation/one_shot_setter_registry.cc` and verifies all `14` unique sealed one-shot setter names (`set*`) exist.

### Gate C — C++20 <-> TypeScript Cross-Layer Parity
- `nyxium_40_switches_parity`: Parses `engine/nyxium_core/base/nyxium_switches.h` and confirms all `40` canonical `--nyx-*` switch definitions match expected count.
- `gpu_anchor_cross_layer_parity`: Verifies `CHROMIUM_GPU_ANCHORS` (`windows-d3d11-intel-79dfeb5b4f99`, `macos-metal-apple-850a91233555`, `linux-vulkan-nvidia-adf287b8f0ee`) appear identically in `engine/nyxium_core/fingerprint/canvas_gpu_variation.cc`.
- `core_counts_and_buckets_cross_layer_parity`: Verifies `CORE_COUNTS` (`8, 8, 8, 12, 12, 12, 16, 16, 20, 24`) and text variation buckets (`windows-g18-c100`, `linux-medium-gray`, absence of `windows-g22-c100`) match identically in `engine/nyxium_core/fingerprint/fonts_navigator_coherent.cc`.
