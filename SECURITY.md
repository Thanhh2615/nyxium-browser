# Security Policy

## Supported Versions

| Component | Version / Target | Supported |
| :--- | :--- | :--- |
| Native C++ Core (`engine/nyxium_core/`) | `154.x` (`C++20`) | Yes |
| TypeScript Control Plane (`control_plane/`) | `154.x` (`Bun >= 1.1`) | Yes |
| Windows Desktop Host (`desktop_manager/`) | `.NET Framework 4.x + WebView2` | Yes |
| iOS Native Browser (`ios/`) | `iOS 17+` (`Swift 6`) | Yes |

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities involving:
- SSRF or DNS-rebinding bypasses in `ssrf_guard.cc`, `ssrf_policy.ts`, or `DohWireResolver.swift`
- Profile storage isolation escapes (`ScopedProfileStorage`, `WKWebsiteDataStore`, SQLite WAL)
- Keychain / `.nyxpack` AES-256-GCM cryptography or loopback bearer-token enforcement
- Automation `isolated_utility` privilege-escalation paths

When reporting privately to the repository maintainers, include:
1. Target platform and file/module path.
2. Minimal reproduction steps or failing test snippet.
3. Expected fail-closed behavior vs observed behavior.
