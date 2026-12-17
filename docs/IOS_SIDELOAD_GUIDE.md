# Hướng dẫn Build & Cài đặt (Sideload) Nyxium iOS Native Browser

**Nyxium iOS** là trình duyệt đa hồ sơ bản địa viết bằng **Swift 6 / SwiftUI + UIKit (`WKWebView`)** kết hợp lõi bảo mật **C++20 `nyxium_core`**, hỗ trợ cô lập dữ liệu từng hồ sơ (`WKWebsiteDataStore` theo UUID), Proxy riêng (`HTTP / HTTPS / SOCKS5`), **Nyxium Shield**, **Vượt chặn ISP** (`Direct-IP DoH` + `TLS ClientHello SNI Fragmentation`), **Chặn CNAME Cloaking**, **Cắt tham số URL & HTTPS-Only**, **Chế độ Đọc (Reader)**, **Xóa phần tử (Element Zapper)**, **UserScripts**, **Khóa Face ID & Privacy Curtain**, **Quick Burn 1 chạm** và **Đồng bộ QR LAN / `.nyxpack`** từ Nyxium Desktop.

> **Yêu cầu thiết bị:** iPhone hoặc iPad chạy **iOS / iPadOS 17.0 trở lên**.  
> **Không cần máy Mac:** Pipeline GitHub Actions (`macos-15`) tự động biên dịch mã nguồn, chạy toàn bộ bộ test `XCTest` và xuất sẵn 2 gói cài đặt cá nhân.

---

## 1. Phân biệt 2 gói cài đặt & Quyền hệ thống (`Info.plist` không cần Entitlement trả phí)

Mỗi lần chạy workflow [`.github/workflows/ios-build.yml`](../.github/workflows/ios-build.yml), tab **Actions → Summary → Artifacts** sẽ có 2 tệp nén:

| Tệp Artifact | Bên trong | Dùng cho công cụ nào? | Lưu mật khẩu Proxy vào Keychain |
| :--- | :--- | :--- | :--- |
| **`Nyxium-iOS-unsigned-ipa`** | `Nyxium-iOS-unsigned.ipa` (chưa ký) | **AltStore**, **SideStore**, **Sideloadly**, công cụ ký Apple ID | Tự động dùng entitlement do Apple ID ký lại cấp |
| **`Nyxium-iOS-TrollStore-tipa`** | `Nyxium-iOS-TrollStore.tipa` (đã fakesign bằng `ldid` kèm `TrollStore.entitlements`) | **TrollStore** (CoreTrust) | Có sẵn `application-identifier` & `keychain-access-groups`, lưu Keychain bình thường không bị lỗi `-34018` |

### Quyền `Info.plist` & Framework hệ thống mới (Không yêu cầu tài khoản Apple Developer trả phí)

Để phục vụ **Khóa Face ID**, **Quét mã QR đồng bộ LAN** và **Giải mã `.nyxpack`**, ứng dụng chỉ liên kết thêm 3 framework chuẩn của Apple (`LocalAuthentication.framework`, `AVFoundation.framework`, `CryptoKit.framework`) và khai báo 3 khóa mô tả quyền trong `ios/NyxiumApp/Resources/Info.plist`:

| Khóa `Info.plist` | Mục đích sử dụng | Ghi chú Sideload |
| :--- | :--- | :--- |
| `NSFaceIDUsageDescription` | Xác thực Face ID (hoặc Touch ID / mật mã thiết bị) bảo vệ toàn app và hồ sơ riêng | Không cần entitlement trả phí; tương thích cả Apple ID miễn phí lẫn TrollStore |
| `NSCameraUsageDescription` | Quét mã QR `nyxium://import?...` khi đồng bộ hồ sơ từ Nyxium Desktop qua mạng LAN | Nếu từ chối Camera hoặc chạy trên Simulator, có thể dán trực tiếp chuỗi URI hoặc JSON `.nyxpack` |
| `NSLocalNetworkUsageDescription` | Kết nối tới cổng HTTP tạm thời của Nyxium Desktop trong mạng Wi-Fi/LAN nội bộ | Chỉ cho phép IP LAN RFC1918 (`10.x`, `172.16-31.x`, `192.168.x`) hoặc loopback; chặn dải `169.254.x.x` |

> **Quan trọng:** Không dùng gói `.ipa` chưa ký để cài trực tiếp vào TrollStore nếu bạn cần lưu mật khẩu Proxy (vì thiếu entitlement Keychain sẽ báo lỗi `-34018`). Ngược lại, **AltStore / SideStore / Sideloadly** cần dùng đúng file `Nyxium-iOS-unsigned.ipa` để công cụ tự chèn chứng chỉ và Provisioning Profile cá nhân của bạn mà không bị vướng bất kỳ entitlement trả phí nào.

---

## 2. Cách tải file `.ipa` hoặc `.tipa` không cần máy Mac

1. Mở repository trên GitHub → chọn tab **Actions**.
2. Chọn workflow **Nyxium iOS Build & Test** (có thể bấm **Run workflow** bất kỳ lúc nào).
3. Chờ job **Build, XCTest & Package iOS (.ipa + .tipa)** báo xanh (`Success`).
4. Cuộn xuống mục **Artifacts** ở cuối trang, tải:
   - `Nyxium-iOS-TrollStore-tipa` nếu thiết bị có cài **TrollStore**.
   - `Nyxium-iOS-unsigned-ipa` nếu cài qua **SideStore**, **AltStore** hoặc **Sideloadly**.
5. Giải nén file `.zip` vừa tải từ GitHub Artifacts để lấy tệp `.tipa` hoặc `.ipa`.

---

## 3. Hướng dẫn cài đặt theo từng công cụ

### Phương án A — TrollStore (Khuyên dùng nếu máy hỗ trợ — vĩnh viễn)

1. Tải và giải nén artifact **`Nyxium-iOS-TrollStore-tipa`** lấy file `Nyxium-iOS-TrollStore.tipa` trực tiếp trên iPhone/iPad (qua Safari → Tệp).
2. Mở ứng dụng **Tệp (Files)**, nhấn giữ hoặc chạm vào `Nyxium-iOS-TrollStore.tipa` → **Chia sẻ (Share)** → chọn **TrollStore**.
3. Trong TrollStore, bấm **Install**.
4. Ứng dụng **Nyxium** xuất hiện ngay trên Màn hình chính, không giới hạn 7 ngày và lưu mật khẩu Proxy trong Keychain (`ThisDeviceOnly`) hoàn chỉnh.

### Phương án B — SideStore (Miễn phí, tự gia hạn không cần PC sau lần đầu)

1. Lần đầu thiết lập SideStore trên máy Windows/macOS theo hướng dẫn chính thức của SideStore.
2. Tải `Nyxium-iOS-unsigned.ipa` về iPhone (mở từ **Tệp**).
3. Bật VPN WireGuard của SideStore → mở **SideStore** → chuyển sang tab **My Apps** → bấm **`+`** ở góc trên trái → chọn `Nyxium-iOS-unsigned.ipa`.
4. Đăng nhập Apple ID miễn phí (tài khoản phụ hoặc chính đều được). Khi cài xong, nhớ gia hạn mỗi 7 ngày ngay trên iPhone qua SideStore.

### Phương án C — AltStore Classic hoặc Sideloadly (Qua máy tính Windows)

#### Với AltStore:
1. Cắm iPhone vào máy tính Windows đã chạy **AltServer** (đã bật iTunes/Apple Devices Wi-Fi Sync).
2. Chép `Nyxium-iOS-unsigned.ipa` vào ứng dụng **Tệp** trên iPhone.
3. Mở **AltStore** → tab **My Apps** → bấm **`+`** → chọn `Nyxium-iOS-unsigned.ipa`.

#### Với Sideloadly:
1. Mở **Sideloadly** trên Windows, kết nối iPhone qua cáp USB.
2. Kéo thả `Nyxium-iOS-unsigned.ipa` vào khung **IPA**.
3. Nhập **Apple ID** của bạn → giữ nguyên tùy chọn ký mặc định (Normal Install) → bấm **Start**.

> **Lưu ý chung cho Apple ID miễn phí (SideStore / AltStore / Sideloadly):**
> 1. Vào **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → chạm vào tài khoản Apple ID của bạn → chọn **Tin cậy (Trust)**.
> 2. Nếu iOS yêu cầu bật **Chế độ nhà phát triển (Developer Mode)**: vào **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển** → bật ON và khởi động lại máy theo hướng dẫn.

### Phương án D — Biên dịch trực tiếp bằng Xcode trên macOS (Nếu có máy Mac)

```bash
brew install xcodegen
xcodegen generate --spec ios/project.yml
open ios/Nyxium.xcodeproj
```

Trong Xcode, chọn target **Nyxium** → tab **Signing & Capabilities** → bật **Automatically manage signing** và chọn **Team (Personal Team)** của bạn, đổi Bundle Identifier nếu bị trùng, rồi bấm **Run (`Cmd + R`)** lên iPhone cắm cáp.

---

## 4. Hướng dẫn sử dụng đầy đủ tính năng trên Nyxium iOS 17+

1. **Hồ sơ mặc định:** Lần mở đầu tiên, ứng dụng tự tạo sẵn hồ sơ **`Nyxium VN`** (`vi-VN`, kết nối trực tiếp qua Loopback Relay cục bộ, bật sẵn **Nyxium Shield Standard**, cắt tham số theo dõi URL, chặn CNAME Cloaking và tự động ẩn banner Cookie).
2. **Thanh công cụ dưới đáy (kiểu Safari) & Menu `Công cụ nhanh` (`•••`):**
   - **Nút Hồ sơ (`Nyxium VN ▾`):** Mở danh sách hồ sơ để tìm kiếm, lọc (`Tất cả`, `Vượt chặn ISP`, `Nyxium Shield`, theo `Nhóm`), nhận hồ sơ từ **`Nhập QR / .nyxpack`**, tạo hồ sơ mới, bật **`Khóa Face ID toàn app`** hoặc đổi giao diện **Tự động / Sáng / Tối**.
   - **Thanh địa chỉ:** Nhập URL hoặc từ khóa tìm kiếm (tự động cắt tham số theo dõi và nâng cấp `http://` → `https://` nếu bật **Ép HTTPS-Only**), kéo xuống trên trang để làm mới (`Pull-to-Refresh`), vuốt cạnh trái/phải để quay lại/tiến tới.
   - **Nút `Shield`:** Bấm 1 chạm để bật/tắt nóng **Nyxium Shield** và xem số kết nối quảng cáo/tracker/CNAME Cloaking đã chặn theo thời gian thực. Nhấn giữ để chuyển nhanh giữa `Standard` và `Strict`.
   - **Nút `ISP`:** Bấm để bật/tắt nhanh **DoH (`1.1.1.1`) + SNI Fragment**, hoặc nhấn để mở menu chọn `8.8.8.8` / `9.9.9.9` / chế độ **Desktop Safari**.
   - **Nút `Công cụ nhanh` (`•••`):**
     - **Chế độ Đọc (Reader):** Trích xuất nội dung bài viết sạch gọn (`ReaderModeSheet`), hỗ trợ chỉnh cỡ chữ (`A-`/`A+`), đổi font Sans/Serif và sao chép toàn bộ bài viết.
     - **Xóa phần tử (Zapper):** Bật chế độ chọn trực quan — chạm vào phần tử gây rối trên trang web để ẩn ngay lập tức và tự động lưu CSS selector theo tên miền vào SQLite.
     - **Sao chép link sạch:** Tự động cắt các tham số theo dõi (`fbclid`, `gclid`, `utm_*`, ...) khỏi URL đang xem trước khi đưa vào Clipboard.
     - **Lưu Bookmark:** Lưu nhanh trang đang mở vào danh sách Bookmark của hồ sơ hiện tại.
     - **Dọn nhanh phiên (Quick Burn):** 1 chạm xóa sạch `WKWebsiteDataStore` (Cookie, LocalStorage, Cache) và đặt lại các tab về trang trắng sau khi xác nhận, trong khi **giữ nguyên** Profile ID, Proxy, mật khẩu Keychain và `Fingerprint Seed`.
   - **Nút `[N]` & `+`:** Mở lưới tab thu gọn chỉ thuộc hồ sơ đang chọn (kèm dải chuyển nhanh hồ sơ ở phía trên).
3. **Đồng bộ hồ sơ Windows ↔ iOS qua QR LAN & `.nyxpack`:**
   - Mở **Hồ sơ Nyxium** → chạm biểu tượng QR (**`Nhập QR / .nyxpack`**).
   - **Quét QR qua LAN:** Hướng camera vào mã QR trên Nyxium Desktop (`Ctrl+K` → `Xuất sang iOS (QR LAN)`). Ứng dụng tải gói mã hóa dùng 1 lần (TTL 120 giây), kiểm tra SHA-256 và giải mã AES-256-GCM bằng `CryptoKit`, tự động nạp cấu hình hồ sơ, mật khẩu Proxy vào Keychain, Cookie vào `WKHTTPCookieStore`, Bookmark, UserScripts và luật Zapper.
   - **Nhập thủ công (Fallback):** Nếu tắt Camera hoặc dùng trên Simulator, dán trực tiếp liên kết `nyxium://import?...` hoặc nội dung tệp `.nyxpack` JSON (kèm mật khẩu giải mã nếu dùng PBKDF2-SHA256) rồi bấm **`Nhập hồ sơ`**.
4. **Khóa Face ID & Màn che Privacy Curtain (`PrivacyCurtainView`):**
   - Bật **`Khóa Face ID toàn app`** ở thanh chân danh sách hồ sơ, hoặc bật **`Khóa Face ID cho hồ sơ này`** trong trình sửa từng hồ sơ.
   - Khi chuyển sang trình đa nhiệm App Switcher (`.inactive`) hoặc đưa ứng dụng ra nền (`.background`), màn che **`PrivacyCurtainView`** tự động nổi lên trên một `UIWindow` riêng che kín hoàn toàn cả màn hình trình duyệt lẫn mọi hộp thoại đang mở (Danh sách hồ sơ, Trình sửa, Chuyển tab), tránh lộ thông tin khi xem nhanh đa nhiệm.
5. **Gắn Proxy, Cảnh báo trùng IP & Bảo vệ tầng mạng:**
   - Trong trình sửa hồ sơ → mục **Proxy** → dán chuỗi `socks5://user:pass@host:port` hoặc `host:port:user:pass` rồi bấm **Tách chuỗi**, sau đó bấm **Kiểm tra TCP + SSRF**.
   - Danh sách hồ sơ tự động hiển thị thẻ cảnh báo **`Trùng IP`** nếu có từ 2 hồ sơ trở lên cùng dùng chung cặp `host:port`.
   - Mật khẩu Proxy được lưu riêng trong **iOS Keychain (`ThisDeviceOnly`)** và không bao giờ ghi vào SQLite hay nhật ký.
6. **Ghi chú, Bookmark, UserScripts, Zapper & Xuất/Nhập Cookie:**
   - Trong **Chỉnh sửa hồ sơ**, bạn có thể bật/tắt riêng 4 lá chắn (`Cắt tham số theo dõi URL`, `Chặn CNAME Cloaking`, `Ẩn banner Cookie`, `Ép HTTPS-Only`), lưu **Ghi chú** (`<= 2000` ký tự) & **Bookmark**, thêm/bật/tắt **UserScripts tùy chỉnh** (`documentStart` / `documentEnd` / `documentIdle` — raw `document_start` / `document_end` / `document_idle` trong `ProfileModels.swift`, kèm glob URL), **Dọn luật Zapper**, và **Xuất / Nhập Cookie (`JSON` / `Netscape`)** trực tiếp trên `WKHTTPCookieStore`.
7. **Làm mới danh tính (`Đổi danh tính mới`):**
   - Vuốt trái trên hồ sơ hoặc mở trình sửa hồ sơ → bấm **Đổi danh tính mới** để xóa sạch Cookie / LocalStorage / Cache của riêng hồ sơ đó và cấp `WKWebsiteDataStore` UUID + `Fingerprint Seed` mới.

---

## 5. Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| **Lỗi Keychain `-34018` (`errSecMissingEntitlement`)** khi lưu mật khẩu Proxy | Gói cài vào TrollStore chưa có entitlement Keychain, hoặc công cụ ký loại bỏ entitlement | Với TrollStore hãy dùng đúng tệp **`Nyxium-iOS-TrollStore.tipa`**. Với AltStore/SideStore/Sideloadly hãy dùng **`Nyxium-iOS-unsigned.ipa`** và ký lại bằng Apple ID. |
| **Chưa thấy tin cậy ứng dụng khi bấm mở** | Apple ID miễn phí chưa được Trust trong Cài đặt | Vào **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị → Tin cậy**. |
| **Không quét hoặc tải được hồ sơ qua QR LAN** | Chưa cấp quyền Camera / Mạng cục bộ, khác mạng Wi-Fi với Windows, hoặc mã QR đã quá 120s / đã được quét 1 lần | Cấp quyền Camera & Mạng cục bộ trong **Cài đặt → Nyxium**, đặt chung mạng Wi-Fi với Desktop rồi tạo lại mã QR mới (mỗi QR chỉ tải được 1 lần). Trên Simulator hãy dán chuỗi `nyxium://import?...` hoặc JSON `.nyxpack`. |
| **Báo lỗi SHA-256 hoặc sai mật khẩu khi nhập `.nyxpack`** | Dữ liệu `.nyxpack` bị cắt thiếu ký tự khi sao chép hoặc nhập sai mật khẩu PBKDF2 | Sao chép lại nguyên vẹn nội dung JSON của tệp `.nyxpack` và kiểm tra chính xác mật khẩu giải mã đã đặt trên Desktop. |
| **Chặn trang báo `403 X-Nyxium-Blocked: cname-cloaking`** | Tên miền đích dùng bản ghi CNAME trỏ tới tracker nằm trong danh sách chặn của Nyxium Shield (khi chạy `Direct + DoH`) | Nếu cần truy cập tạm thời dịch vụ đó, mở trình sửa hồ sơ và tắt công tắc **`Chặn CNAME Cloaking`**. |
| **Thiết bị chưa bật Face ID** | Máy chỉ đặt mật mã màn hình hoặc đang chạy trên Simulator | Nyxium tự động fallback sang xác thực mật mã thiết bị (`.deviceOwnerAuthentication`). |
| **Bị nhà mạng chặn tên miền dù chạy trực tiếp** | Nhà mạng chặn DNS hoặc kiểm tra SNI trong TLS ClientHello | Bấm nút **ISP** dưới thanh công cụ để bật **Cloudflare `1.1.1.1` (DoH)** kèm **Phân mảnh TLS SNI (`2 bytes`)**. |
| **Quay lại ứng dụng từ nền thấy trang đang đứng** | iOS tạm đóng socket nền khi chuyển ứng dụng | Nyxium tự động ngắt Relay khi vào `.background` và mở lại đúng cổng (hoặc khôi phục trạng thái tab) ngay khi quay về `.active`. Kéo xuống để tải lại nếu trang bị ngắt giữa chừng. |
