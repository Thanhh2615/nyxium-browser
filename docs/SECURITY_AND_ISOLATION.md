# Nyxium Security & Execution Isolation Model (`154.0.8037.57-nyx.1`)

Nyxium treats every profile ID, automation payload, external proxy URL, redirect target, and page JavaScript frame as untrusted until validated at explicit trust boundaries.

---

## 1. Trust Boundaries

```
[Untrusted UI / RPC / Web Page]
   |-- Profile IDs & JSON Payloads ---> safe regex + numeric coercion + coherence checks
   |-- Outbound URLs & Proxies -------> multi-format IPv4/IPv6 SSRF + DNS rebinding guard
   |-- Redirect & Rewrite Rules ------> post-rewrite SSRF re-validation (no internal pivot)
   |-- Loopback Control / CDP / MCP --> >=32-char constant-time bearer + strict Origin
   |-- Page JavaScript Contexts ------> OneShotSetterRegistry (sealed) + V8ReflectionCloak
   v
[Trusted Native Runtime / Child Chromium Process]
   |-- 13-var HELPER_ENV_ALLOWLIST (zero secrets/tokens inherited)
   |-- Loopback Relay http://127.0.0.1:<port> (upstream creds kept out of CLI args)
```

---

## 2. SSRF & DNS Rebinding Defense Catalog

Both the TypeScript Control Plane (`control_plane/src/network/ssrf_policy.ts`) and C++20 Engine Core (`engine/nyxium_core/net/ssrf_guard.cc`) enforce defense-in-depth egress validation:

### 2.1 Blocked IPv4 & Obfuscated Encodings (`parseFlexibleIpv4U32` / `isForbiddenIpv4U32`)
- **Alternate Notations Blocked:** Hexadecimal (`0x7f000001`), octal (`0177.0.0.1`), single 32-bit integer (`2130706433`), shortened class forms (`127.1`, `127.0.1`), trailing dots (`127.0.0.1.`), and bracketed hosts.
- **Forbidden Ranges:**
  - `0.0.0.0/8` (this network) and `127.0.0.0/8` (loopback)
  - `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` (RFC 1918 private networks)
  - `100.64.0.0/10` (CGNAT) and `169.254.0.0/16` (link-local / cloud IMDS `169.254.169.254`)
  - `192.0.0.0/24` (except IETF `.9` and `.10` anycast), `192.88.99.0/24` (deprecated 6to4 relay)
  - `192.0.2.0/24` (TEST-NET-1), `198.18.0.0/15` (benchmarking), `198.51.100.0/24` (TEST-NET-2), `203.0.113.0/24` (TEST-NET-3)
  - `224.0.0.0/4`+ (multicast & reserved)

### 2.2 Blocked IPv6 & Transition Tunnels (`parseIpv6Bytes` / `isForbiddenIpv6Bytes`)
- `::` and `::1` (loopback / unspecified)
- `fc00::/7` (Unique Local Addresses), `fe80::/10` (link-local), `ff00::/8` (multicast)
- `0100::/64` (Discard-Only), `2001:db8::/32` (RFC 3849 documentation), `3fff::/20` (documentation)
- **Transition / Tunnel Unwrapping (recursively checks embedded IPv4 against `isForbiddenIpv4U32`):**
  - IPv4-mapped `::ffff:0:0/96` and IPv4-compatible `::/96`
  - NAT64 well-known prefix `64:ff9b::/96` and local-use `64:ff9b:1::/48`
  - 6to4 `2002::/16`
  - Teredo `2001:0000::/32` (checks **both** Teredo server IPv4 and bitwise-inverted client IPv4)

### 2.3 Hostname, Scheme & DNS Rebinding Controls
- Blocks `localhost`, `*.localhost`, and `localhost.localdomain` case-insensitively after stripping trailing dots.
- Only `http:`, `https:`, `ws:`, and `wss:` schemes are permitted for network destinations (`file:` fails closed unless explicitly enabled via `allowFile`).
- Control characters (`0x00–0x1F`, `0x7F`) and backslashes (`\`) fail immediately as `invalid_url`.
- **Fail-Closed DNS Rebinding & Pinned Connect:** `validateDestinationUrl` resolves DNS records upfront; if `dns.lookup` returns empty, throws, or yields **any** forbidden/loopback IP, the request is aborted (`ssrf_forbidden_dns_ip` / `ssrf_dns_lookup_failed`). In `startProxyRelay`, resolved public IPs are pinned via `createPinnedLookup` so the socket connects strictly to the validated IP rather than re-querying DNS (preventing TOCTOU DNS rebinding).
- **Post-Rewrite Re-Validation (`http_job_hooks.cc`):** `ProcessOutgoingHttpRequest` re-runs both SSRF validation and `nyx.url_blocked` wildcard matching **after** applying `nyx.url.domain_redirect`, `nyx.url.custom`, and query parameter rules, preventing external-to-internal redirect bypasses.

---

## 3. Proxy Relay Isolation & Credential Hygiene

- **Zero CLI Secret Exposure (`launcher.ts`):** `buildNyxiumLaunchSpec` strictly refuses to launch if `profile.proxy` is configured without a valid loopback `proxyRelayUrl` (`Fail-closed`), validates `http://127.0.0.1:<port>` or `http://[::1]:<port>` with no embedded credentials, path, query, or fragment (`validateLoopbackRelayUrl`), and passes only `--proxy-server=http://127.0.0.1:<port>` to the browser. Upstream proxy usernames and passwords never appear in browser process arguments (`ps` / WMI process command lines).
- **RFC 1929 SOCKS5 Discipline (`proxy_relay.ts`):** During SOCKS5 negotiation, offers authentication method `0x02` (username/password) **only** when credentials exist (`hasCreds == true`), otherwise offers `0x00` (no auth), enforcing byte-length bounds (`<= 255` bytes per credential field).
- **Resource & Auth Hardening:** Enforces a `16 KiB` (`16384` bytes) CONNECT header cap, `15s` (`15_000 ms`) socket timeout, optional local-client Basic proxy authorization verified via SHA-256 `crypto.timingSafeEqual`, and automatic credential stripping via `redactProxyUrl` (`***:***@host`).
- **Rotation SSRF Guard (`rotating_proxy.ts`):** `triggerProxyRotation` runs `validateDestinationUrl` before dialing and executes `fetch` with `{ redirect: "manual" }`, rejecting any `3xx` redirect to prevent open-redirect SSRF pivots.
- **WebRTC Leak Posture (`webrtc_socks5_bridge.cc`):** Blocks direct LAN/CGNAT UDP hops (`StaysOnHost`), enforces `ATYP=3` FQDN + IPv4/IPv6 relay checks on SOCKS5 UDP sends (`ValidateSocks5UdpSend`), maps `.local` mDNS candidates to proxy-isolated addresses, and aligns ephemeral port bounds (`32768–60999` Linux vs `49152–65535` Windows/macOS).

---

## 4. Authentication, Origin & Execution World Boundaries

### 4.1 Loopback Bearer & Origin Controls
- **`HardenedCdpClient` (`cdp_client.ts`), `NyxiumMcpGateway` (`mcp_gateway.ts`), `IsolatedAutomationController`, and `ScopedProfileStorage` IPC:**
  - Require bearer secrets of at least `32` characters (`ConstantTimeEquals` in C++; SHA-256 + `crypto.timingSafeEqual` in TypeScript).
  - Default `allowedOrigins` to an empty allowlist — when empty, requests carrying **any** `Origin` header are denied (`403 Forbidden` / `FORBIDDEN_ORIGIN`), closing cross-site request smuggling / localhost CSRF from malicious web pages.
  - Non-empty `allowedOrigins` requires an exact match on the supplied `Origin` header.

### 4.2 Execution Worlds & One-Shot Setters
- **`ExecutionWorld` Policy (`isolated_automation_controller.h` & `cdp_client.ts`):**
  - Automation script evaluation defaults to `isolated_utility`.
  - Requests targeting `page_main` are unconditionally denied (`403`, `Forbidden page_main escalation`).
  - Requests targeting `browser_privileged` are permitted **only** for vetted structured emulation methods (e.g. `Emulation.setUserAgentOverride`) without `expression` payloads; `Runtime.evaluate` or arbitrary `expression` evaluation inside `browser_privileged` is denied (`Forbidden arbitrary expression evaluation`).
- **One-Shot Init Turns (`one_shot_setter_registry.h`):**
  - All 14 setters remain invisible/sealed (`IsSealed == true`) outside an explicit `BeginPrivilegedInitTurn` token turn (`0x517CC1B727220A95` linear token stream, non-overlapping per `profile_id|user_context_id`).
  - Once invoked (or once `EndPrivilegedInitTurn` closes), `IsExposedOnGlobal` returns `false` forever for that `userContextId`.
- **Reflection Defense (`v8_reflection_cloak.h`):**
  - Replaces modified native overrides' `Function.prototype.toString()` output with native stubs, strips internal wrapper frames from error stack traces, filters own property keys, and detects common automation probes.

---

## 5. Host & Path Hardening

- **Profile ID & Path Traversal (`profile_id.ts`):**
  - `SAFE_PROFILE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/`.
  - Rejects UNC paths (`\\`, `//`), non-absolute `userDataRoot`, control chars, trailing dots, Windows reserved filenames (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`), and any path escaping `path.resolve(userDataRoot)` checked via `path.relative`.
- **Child Environment Allowlist (`HELPER_ENV_ALLOWLIST` in `launcher.ts`):**
  - Child browser processes inherit **only** these 13 environment variables:
    `APPDATA`, `HOME`, `HOMEDRIVE`, `HOMEPATH`, `LOCALAPPDATA`, `PATH`, `SYSTEMDRIVE`, `SYSTEMROOT`, `TEMP`, `TMP`, `TMPDIR`, `USERPROFILE`, `XDG_DATA_HOME`.
  - Cloud keys, shell secrets, npm/git tokens, and host session variables are stripped automatically.
- **Host Identity Suppression (`win_device_identity.cc`):**
  - When `--nyx-disable-machine-id` (or `nyx.device.disable_machine_id`) is active, native host `MachineGuid` lookup is suppressed and replaced deterministically per `profile_id` with a synthetic UUID GUID, `DESKTOP-*` hostname, and valid RFC 5342 locally-administered unicast MAC address (second hex digit in `{2, 6, a, e}`).
