<div align="center">
  <img src="assets/branding/icons/nyxium_128.png" alt="Nyxium Logo" width="88" height="88" />
  <h1>Nyxium Antidetect Browser</h1>
  <p><strong>Nhân trình duyệt chống phát hiện 2 tầng (`154.0.8037.57-nyx.1`) &amp; Nền tảng quản lý đa hồ sơ Desktop + iOS</strong></p>
  <p>
    <a href="https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.7"><img src="https://img.shields.io/badge/release-v1.1.7-111827?style=flat-square" alt="Release v1.1.7" /></a>
    <a href="https://github.com/Thanhh2615/nyxium-browser/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thanhh2615/nyxium-browser/ci.yml?branch=main&style=flat-square&label=Core%20CI" alt="Core CI" /></a>
    <a href="https://github.com/Thanhh2615/nyxium-browser/actions/workflows/ios-build.yml"><img src="https://img.shields.io/github/actions/workflow/status/Thanhh2615/nyxium-browser/ios-build.yml?branch=main&style=flat-square&label=iOS%20CI" alt="iOS CI" /></a>
    <img src="https://img.shields.io/badge/C%2B%2B20-MSVC%20%2FW4%20%2FWX-1d4ed8?style=flat-square" alt="C++20 Core" />
    <img src="https://img.shields.io/badge/iOS-17%2B%20SwiftUI-0f766e?style=flat-square" alt="iOS 17+" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-15803d?style=flat-square" alt="MIT License" /></a>
  </p>
  <p><a href="README.md">English</a> | <strong>Tiếng Việt</strong></p>
</div>

---

**Nyxium** là nền tảng trình duyệt chống phát hiện cô lập đa hồ sơ gồm **nhân thực thi C++20 bản địa** (`engine/nyxium_core/`), **Control Plane TypeScript trên Bun** (`control_plane/src/`), **ứng dụng Desktop Windows độc lập** (`NyxiumManager.exe` trên Edge WebView2) và **ứng dụng iOS 17+ bản địa** (`ios/`). Nyxium kết hợp sinh vân tay phần cứng đồng bộ theo hạt giống (`fingerprintSeed`), chuyển tiếp proxy chống SSRF và công tắc nóng chặn quảng cáo / vượt chặn nhà mạng (DoH + TLS SNI Split).

---

## Hình ảnh giao diện thực tế (Visual Showcase)

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/control-center-dark.png" alt="Control Center Tối" /><br />
      <sub><strong>Nyxium Control Center (Tối)</strong> — Bảng hồ sơ 8 cột kèm công tắc nóng DoH/SNI/Shield</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/control-center-light.png" alt="Control Center Sáng" /><br />
      <sub><strong>Nyxium Control Center (Sáng)</strong> — Tự động đồng bộ theme Sáng / Tối / Hệ thống</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/profile-drawer-dark.png" alt="Drawer Cài đặt Hồ sơ" /><br />
      <sub><strong>Drawer Hồ sơ &amp; Vân tay</strong> — Đồng bộ OS/GPU, WebRTC &amp; Đổi danh tính mới</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/proxy-pool-dark.png" alt="Kho Proxy tập trung" /><br />
      <sub><strong>Kho Proxy tập trung &amp; Khớp GeoIP</strong> — Nhập hàng loạt, cảnh báo trùng IP &amp; khớp múi giờ</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/assets/command-palette-dark.png" alt="Command Palette" /><br />
      <sub><strong>Bảng lệnh nhanh Ctrl+K</strong> — Mở/Dừng phiên, Làm ấm Cookie &amp; Xuất QR LAN sang iOS</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/assets/ios-browser-preview.png" alt="Nyxium iOS 17+" /><br />
      <sub><strong>Nyxium iOS 17+ bản địa</strong> — Cô lập `WKWebsiteDataStore`, Shield &amp; nhận `.nyxpack` qua QR LAN</sub>
    </td>
  </tr>
</table>

---

## Điểm nổi bật kỹ thuật

- **Zero Pixel Noise mặc định:** Đọc Canvas và Audio giữ nguyên bit mặc định (`zero-pixel-noise`) tránh bị phát hiện nhiễu giả. Khi bật `noise-pro` hoặc `noise-brave`, hệ thống dùng trộn bit bất đối xứng `(uint64_t(w) << 32) ^ uint64_t(h)` và lượng tử hóa `ClientRects` `1/64 px` chuẩn xác.
- **Nhất quán đa tầng phần cứng & phông chữ (`Coherence`):** Seed FNV-1a + `mulberry32` khóa đồng bộ số lõi CPU, GPU Anchor (74 khóa `webgl_param.*` và 36 giới hạn WebGPU), nhóm render phông (`ClearType` / `fontconfig`), Client Hints 3-brand Google Chrome và `deviceMemory <= 8 GB`. Sai lệch chéo OS bị chặn ngay ở cổng kiểm tra.
- **Loopback Proxy Relay chống SSRF:** Mật khẩu Proxy **không bao giờ** xuất hiện trên dòng lệnh khởi chạy trình duyệt. Mọi kết nối HTTP/HTTPS CONNECT và SOCKS5 RFC 1929 đi qua cổng chuyển tiếp nội bộ `127.0.0.1` đã khóa IP đích và chặn triệt để dải nội bộ IPv4/IPv6 + DNS rebinding.
- **Công tắc nóng Nyxium Shield & Vượt chặn ISP:** Bật/tắt tức thời chặn quảng cáo (`Standard` / `Strict` / `Custom`), **CNAME Cloaking Guard**, **cắt tham số tracking URL**, **ẩn Cookie Banner**, cùng **RFC 8484 Direct-IP DoH** + **TLS ClientHello SNI Packet Fragmentation** ngay khi phiên trình duyệt đang chạy.
- **Ứng dụng Desktop & Di động hoàn chỉnh:** Bao gồm `NyxiumManager.exe` độc lập (nền OLED tối giản, không thanh tab trình duyệt thừa), **MCP Server 53 công cụ (`22` Nyxium + `31` Playwright qua `/mcp` & stdio `agent/nyxium-mcp.mjs`)**, **Local API 14 endpoint tương thích AdsPower + OpenAPI 3.1**, **Kho Runtime đa nhân (`Nyxium 154`, `Chromium 159`, `Firefox 159 / Camoufox`, `CloakBrowser`)**, **Thư mục lồng nhau / Extensions / Scripts & Lịch / Phân quyền Team**, **Kho Proxy tập trung + Khớp GeoIP hàng loạt**, **Tách/nhập Cookie JSON & Netscape**, **Làm ấm Cookie**, **Đồng bộ đa cửa sổ**, và trình duyệt **Nyxium iOS 17+** truyền hồ sơ qua **QR LAN mã hóa AES-256-GCM (`.nyxpack`)**.

```mermaid
flowchart TB
    subgraph L2["Tầng 2 — TypeScript Control Plane (Bun + SQLite WAL)"]
        CFG["config/<br/>Profile ID an toàn · Ép kiểu chặt · Kiểm tra Coherence"]
        FP["fingerprint/<br/>Mulberry32 PRNG · GPU Anchors · Preset · Chứng thực"]
        NET["network/<br/>Chống SSRF · Proxy Relay ghim IP · DoH & Tách gói SNI · Kho Proxy"]
        RUN["runtime/<br/>SQLite WAL v2 · Hàng đợi ưu tiên · CDP cô lập · MCP · MV3 Privacy Ext"]
    end

    subgraph L1["Tầng 1 — Nhân thực thi C++20 (engine/nyxium_core/)"]
        BASE["base/ + platform/<br/>ScopedStorage · Loopback IPC · Crypto Codec · Chính sách"]
        CPPNET["net/ + fingerprint/ + isolation/<br/>SSRF Guard · StockCostParity · 14 Setter niêm phong · V8 Cloak"]
    end

    subgraph CLIENTS["Giao diện Desktop & Di động"]
        WIN["Windows WebView2 App<br/>NyxiumManager.exe + nyxium.exe"]
        IOS["Nyxium Native iOS 17+<br/>SwiftUI + WKWebView + CBridge + QR LAN"]
    end

    L2 -->|"Cờ --nyx-* · 13 biến môi trường cho phép · Loopback Relay · config.nyxium"| L1
    L2 --> WIN
    L2 -. "Gói mã hóa AES-256-GCM .nyxpack" .-> IOS
    L1 -->|"NyxiumCoreCBridge"| IOS
```

---

## Cài đặt & Kiểm thử nhanh

```powershell
# 1. Cài đặt TypeScript tooling
bun install

# 2. Chạy toàn bộ bộ kiểm thử (Biên dịch MSVC C++20 /W4 /WX + Bun Control Plane + Node Contract)
npm test

# 3. Kiểm tra kiểu chặt TypeScript
npm run typecheck

# 4. Mở giao diện Nyxium Control Center (http://127.0.0.1:43180)
npm run ui

# 5. Đóng gói Desktop App độc lập (NyxiumManager.exe)
powershell -ExecutionPolicy Bypass -File scripts/build_desktop_manager.ps1 -DesktopOutDir .\dist\nyxium-manager
```

Hoặc tải các gói dựng sẵn (`NyxiumManager-win-x64-v1.1.7.zip`, `Nyxium-Core-CPP-Windows-x64-v1.1.7.zip`, `Nyxium-ControlPlane-v1.1.7.zip`, `NyxiumEngine-win-x64-v1.1.7.zip`) tại [GitHub Releases](https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.7). *(Lưu ý: Trong tab **Trình duyệt** và **Dịch vụ & Runtime**, Control Center tự kiểm tra trình duyệt đã có trên máy, cho phép tải và xác thực SHA-256 các gói runtime, cập nhật Desktop/Browser thống nhất, và liên kết trực tiếp sang bản iOS qua QR LAN.)*

---

## Chỉ mục tài liệu đầy đủ

1. [Sổ tay Hướng dẫn Sử dụng & Mục lục chi tiết (`docs/USER_GUIDE_HANDBOOK.md`)](docs/USER_GUIDE_HANDBOOK.md) — Giải thích chi tiết từng nút, từng cột, mẹo chống Check Bot, Kho Proxy, DoH/SNI, và kịch bản thực chiến.
2. [Hướng dẫn Build & Cài đặt iOS (`docs/IOS_SIDELOAD_GUIDE.md`)](docs/IOS_SIDELOAD_GUIDE.md) — Build không cần Mac qua GitHub Actions và cài `.ipa` / `.tipa` TrollStore.
3. [Kiến trúc hệ thống (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)
4. [Đặc tả Chống phát hiện & Parity (`docs/ANTIDETECT_PARITY.md`)](docs/ANTIDETECT_PARITY.md)
5. [Tham chiếu CLI & Cấu hình (`docs/CLI_AND_CONFIG_REFERENCE.md`)](docs/CLI_AND_CONFIG_REFERENCE.md)
6. [Mô hình Bảo mật & Cô lập (`docs/SECURITY_AND_ISOLATION.md`)](docs/SECURITY_AND_ISOLATION.md)
7. [API Control Plane, MCP & Vận hành (`docs/API_AND_OPERATIONS.md`)](docs/API_AND_OPERATIONS.md)
8. [Lịch sử phiên bản (`CHANGELOG.md`)](CHANGELOG.md) · [English README](README.md) · [Bảo mật (`SECURITY.md`)](SECURITY.md) · [Giấy phép MIT (`LICENSE`)](LICENSE)
