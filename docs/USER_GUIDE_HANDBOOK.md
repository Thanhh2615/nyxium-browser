# Sổ tay Hướng dẫn Sử dụng & Mục lục Chi tiết — Nyxium Antidetect Browser

> **Phiên bản áp dụng:** Nyxium Control Center, Engine `154.0.8037.57-nyx.1` & Nyxium Native iOS 17+  
> **Đối tượng:** Người vận hành nhiều hồ sơ trình duyệt cô lập, quản lý Kho Proxy, bật/tắt Nyxium Shield & Lá chắn quyền riêng tư, đồng bộ cửa sổ, làm ấm cookie và đồng bộ Windows ↔ iOS qua LAN.

---

<a id="muc-luc"></a>
## Mục lục chi tiết

- [Chương I — Tổng quan & Kiến trúc Nyxium](#chuong-1)
  - [1.1 Nyxium Control Center, Engine 154.0.8037.57-nyx.1 & iOS 17+](#sec-1-1)
  - [1.2 Hai cách mở và vận hành ứng dụng Desktop](#sec-1-2)
  - [1.3 Nguyên lý cô lập hồ sơ và đồng bộ vân tay Runtime](#sec-1-3)
- [Chương II — Thanh điều hướng bên trái (Sidebar)](#chuong-2)
  - [2.1 Đầu thanh bên: Logo, tên ứng dụng & vùng kéo cửa sổ](#sec-2-1)
  - [2.2 Nút thu gọn / mở rộng thanh bên (Rail Toggle)](#sec-2-2)
  - [2.3 Cụm thao tác nhanh: `+ Tạo hồ sơ` và `Làm mới`](#sec-2-3)
  - [2.4 Năm mục điều hướng chính](#sec-2-4)
  - [2.5 Nhóm hồ sơ (Group Filter)](#sec-2-5)
  - [2.6 Bộ chọn giao diện màu (`Tự động / Sáng / Tối`) & trạng thái máy chủ](#sec-2-6)
- [Chương III — Thanh tiêu đề, Bảng lệnh `Ctrl+K`, Đồng bộ cửa sổ & Thao tác hàng loạt](#chuong-3)
  - [3.1 Nút điều khiển cửa sổ không viền (`—`, `□`, `×`) & thao tác kéo](#sec-3-1)
  - [3.2 Ô tìm kiếm nhanh (`Tìm hồ sơ...`), Bộ lọc OS & `Auto-Poll`](#sec-3-2)
  - [3.3 Cụm nút mở rộng: `Tạo từ mẫu`, `Nhập .nyxpack`, `Đồng bộ` & `Ctrl+K`](#sec-3-3)
  - [3.4 Bảng lệnh nhanh Command Palette (`Ctrl+K` / `Cmd+K`)](#sec-3-4)
  - [3.5 Thanh Đồng bộ nhiều cửa sổ (Multi-Window Synchronizer)](#sec-3-5)
  - [3.6 Thanh thao tác hàng loạt (`Bulk Action Bar`)](#sec-3-6)
- [Chương IV — Bảng danh sách hồ sơ (Roster Table — Giải thích đủ 8 cột)](#chuong-4)
  - [4.1 Cột 1: Ô chọn (`Checkbox`)](#sec-4-1)
  - [4.2 Cột 2: Số thứ tự (`#`)](#sec-4-2)
  - [4.3 Cột 3: `Hồ sơ` (Tên, trạng thái chạy `PID`, `ID`, `Seed`, OS/Locale)](#sec-4-3)
  - [4.4 Cột 4: `Nhóm`](#sec-4-4)
  - [4.5 Cột 5: `Proxy` & cảnh báo trùng IP](#sec-4-5)
  - [4.6 Cột 6: `Vượt chặn ISP` (`DoH` & `SNI`)](#sec-4-6)
  - [4.7 Cột 7: `Nyxium Shield`](#sec-4-7)
  - [4.8 Cột 8: `Thao tác` (Sửa, Menu mở rộng `...`, `Mở` / `Dừng`)](#sec-4-8)
- [Chương V — Drawer Cài đặt: Tab 1 `Hồ sơ & Vân tay`](#chuong-5)
  - [5.1 Khối `Danh tính phần cứng hiện tại` & nút `Đổi danh tính mới`](#sec-5-1)
  - [5.2 `Tên hồ sơ` & `Profile ID` (`Tạo lại ID`)](#sec-5-2)
  - [5.3 `Số thứ tự (#)` & `Nhóm (Group)`](#sec-5-3)
  - [5.4 `Hệ điều hành` & nguyên tắc nhất quán (`Coherence`)](#sec-5-4)
  - [5.5 `Quốc gia & Múi giờ` (10 preset tích hợp)](#sec-5-5)
  - [5.6 `Chiến lược Canvas / Audio`](#sec-5-6)
  - [5.7 `Chính sách WebRTC`](#sec-5-7)
- [Chương VI — Drawer Cài đặt: Tab 2 `Proxy`](#chuong-6)
  - [6.1 Ô `Dán nhanh chuỗi Proxy` & nút `Tách chuỗi`](#sec-6-1)
  - [6.2 `Chế độ mạng` (`Direct / HTTP / HTTPS / SOCKS5`)](#sec-6-2)
  - [6.3 `Host / IP`, `Port`, `Username`, `Password` & `Xóa mật khẩu đã lưu`](#sec-6-3)
  - [6.4 `Rotation URL` (Xoay IP proxy qua API)](#sec-6-4)
  - [6.5 `Kiểm tra kết nối Proxy` & `Khớp múi giờ/ngôn ngữ theo IP` (GeoIP Align)](#sec-6-5)
- [Chương VII — Drawer Cài đặt: Tab 3 `Shield & Vượt chặn`, Tab 4 `Riêng tư` & Tab 5 `Dữ liệu & Sync`](#chuong-7)
  - [7.1 Tab 3 — Khu vực `Nyxium Shield`, `Vượt chặn ISP` & `Cô lập trình duyệt`](#sec-7-1)
  - [7.2 Tab 4 — `Riêng tư`: Cắt tham số URL, Chặn CNAME Cloaking, Ẩn Cookie Banner & HTTPS-Only](#sec-7-2)
  - [7.3 Tab 4 — `Element Zapper` (CSS) & `UserScripts theo hồ sơ`](#sec-7-3)
  - [7.4 Tab 5 — `Ghi chú`, `Bookmarks` & `Mẫu hồ sơ (Templates)`](#sec-7-4)
  - [7.5 Tab 5 — `Xuất / Nhập Cookie (JSON & Netscape)` & `Làm ấm Cookie (Warm-up)`](#sec-7-5)
- [Chương VIII — Kho Proxy tập trung, Kiểm tra GeoIP & Thanh trạng thái đáy](#chuong-8)
  - [8.1 Màn hình `Kiểm tra Proxy` & `Kho Proxy tập trung`](#sec-8-1)
  - [8.2 Phát hiện trùng IP (`Duplicate Proxy Conflict`) & Khớp GeoIP hàng loạt](#sec-8-2)
  - [8.3 Thanh trạng thái đáy (`Statusbar`)](#sec-8-3)
- [Chương IX — Đồng bộ Windows ↔ iOS (`.nyxpack` / QR LAN) & Bộ tính năng Nyxium iOS 17+](#chuong-9)
  - [9.1 Xuất hồ sơ sang iOS qua QR LAN dùng 1 lần & tệp `.nyxpack` mã hóa AES-256-GCM](#sec-9-1)
  - [9.2 Tổng hợp các tính năng độc quyền & tương đương trên Nyxium iOS 17+](#sec-9-2)
- [Chương X — Phím tắt, Nguyên tắc chống Check Bot & Kịch bản thực tế](#chuong-10)
  - [10.1 Bảng phím tắt](#sec-10-1)
  - [10.2 Bộ quy tắc vàng tránh bị Check Bot / Captcha](#sec-10-2)
  - [10.3 Kịch bản 1: Lướt web tại Việt Nam vượt chặn DNS, DPI & CNAME Cloaking](#sec-10-3)
  - [10.4 Kịch bản 2: Nhập Kho Proxy, khớp GeoIP và làm ấm Cookie trước khi vận hành](#sec-10-4)
  - [10.5 Kịch bản 3: Chuyển hồ sơ kèm Cookie & Proxy sang iPhone bằng QR LAN](#sec-10-5)
- [Chương XI — Xử lý sự cố thường gặp & Chỉ mục tài liệu kỹ thuật](#chuong-11)
  - [11.1 Bảng chẩn đoán và xử lý nhanh sự cố](#sec-11-1)
  - [11.2 Danh mục tài liệu kỹ thuật chuyên sâu](#sec-11-2)

---

<a id="chuong-1"></a>
## Chương I — Tổng quan & Kiến trúc Nyxium

<a id="sec-1-1"></a>
### 1.1 Nyxium Control Center, Engine 154.0.8037.57-nyx.1 & iOS 17+

Nyxium được thiết kế theo kiến trúc tách bạch giữa **bộ điều khiển hồ sơ (Control Plane)** và **nhân trình duyệt bản địa (Engine `nyxium.exe` trên Windows / `WKWebView` + lõi C++20 `nyxium_core` trên iOS 17+)**:

- **Nyxium Control Center:** Ứng dụng quản lý trung tâm chạy trên `http://127.0.0.1:43180` (lưu dữ liệu cục bộ bằng SQLite chế độ WAL `PRAGMA user_version = 5` tại `%LOCALAPPDATA%\Nyxium\nyxium_profiles.sqlite`), hỗ trợ giao diện OLED tối giản, thư mục lồng nhau, Extensions (`.zip`/`.crx`/Web Store & `.xpi`/AMO), Scripts JS/Python & Lịch chạy tự động, Kho Runtime đa nhân (`Nyxium 154`, `Chromium 159`, `Firefox 159`, `CloakBrowser`), Kho Proxy tập trung, lá chắn quyền riêng tư MV3, làm ấm cookie, đồng bộ đa cửa sổ, Local API 14 endpoint tương thích AdsPower, MCP Server 53 công cụ (`22` Nyxium + `31` Playwright), cập nhật thống nhất Desktop/Browser, Cài đặt hợp nhất tab **`Tất cả`**, và xuất hồ sơ sang iOS qua QR LAN.
- **Nyxium Engine (`154.0.8037.57-nyx.1`):** Trình duyệt Chromium nhân 154 đã tinh chỉnh để đọc cầu nối cấu hình runtime (`config.nyxium` + cờ `--chrome-*` / `--nyx-*`) kết hợp gói mở rộng MV3 tự sinh theo từng hồ sơ (`nyxium_ext`), đồng bộ danh tính phần cứng, chuẩn Client Hints 3-brand (`Chromium`, `Google Chrome`, `Not A(Brand`), giới hạn `deviceMemory <= 8 GB` và cô lập bộ nhớ phiên tuyệt đối.
- **Nyxium Native iOS 17+:** Ứng dụng Swift 6 / SwiftUI cô lập từng hồ sơ bằng `WKWebsiteDataStore(forIdentifier:)` theo UUID, Loopback Relay riêng, khóa Face ID / Privacy Curtain che cả màn hình phụ, Reader Mode, Element Zapper, Quick Burn và nhận hồ sơ mã hóa `.nyxpack` trực tiếp từ Windows qua QR LAN.

<a id="sec-1-2"></a>
### 1.2 Hai cách mở và vận hành ứng dụng Desktop

1. **Ứng dụng Desktop độc lập (`NyxiumManager.exe`):** Chạy dưới dạng cửa sổ riêng biệt sử dụng WebView2, **không có thanh tab hay thanh địa chỉ của trình duyệt web thông thường**, có icon riêng trên Taskbar Windows. Khuyên dùng hằng ngày để quản lý gọn gàng.
2. **Chế độ máy chủ cục bộ qua dòng lệnh (`npm run ui`):** Khởi động riêng dịch vụ HTTP tại `127.0.0.1:43180` để truy cập hoặc tích hợp với MCP / công cụ tự động hóa.

<a id="sec-1-3"></a>
### 1.3 Nguyên lý cô lập hồ sơ và đồng bộ vân tay Runtime

Mỗi hồ sơ (Profile) trong Nyxium sở hữu:
- Một thư mục dữ liệu hoàn toàn tách biệt (`%LOCALAPPDATA%\Nyxium\Profiles\<profile_id>\`), không dùng chung Cookie, LocalStorage, Cache hay phiên đăng nhập với hồ sơ khác hoặc Chrome cá nhân.
- Một `fingerprintSeed` (`uint32` duy nhất) gắn kết **Hệ điều hành — GPU/WebGL — Số lõi CPU — RAM (`deviceMemory`) — Độ phân giải — Font/ClearType — Múi giờ — Ngôn ngữ**, bảo đảm không xảy ra mâu thuẫn chéo (ví dụ: User-Agent ghi Windows nhưng GPU báo Apple M3).
- Một cổng chuyển tiếp cục bộ (**Loopback Relay** trên `127.0.0.1:<port>`) đi kèm riêng cho phiên trình duyệt đang chạy. Nhờ cổng relay riêng này, bạn có thể **bật/tắt Nyxium Shield hoặc DoH/SNI nóng ngay trong lúc trình duyệt đang mở** mà không phải tắt đi bật lại.

### Thư viện giao diện thực tế

| Giao diện chính (Tối) | Bảng lệnh nhanh `Ctrl+K` &amp; Drawer Vân tay |
| :---: | :---: |
| ![Nyxium Control Center Dark](assets/control-center-dark.png) | ![Profile Drawer Dark](assets/profile-drawer-dark.png) |

| Kho Proxy tập trung &amp; Khớp GeoIP | Giao diện Nyxium iOS 17+ |
| :---: | :---: |
| ![Proxy Pool Dark](assets/proxy-pool-dark.png) | ![Nyxium iOS Browser](assets/ios-browser-preview.png) |

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-2"></a>
## Chương II — Thanh điều hướng bên trái (Sidebar)

<a id="sec-2-1"></a>
### 2.1 Đầu thanh bên: Logo, tên ứng dụng & vùng kéo cửa sổ

- Hiển thị huy hiệu **Nyxium** cùng số phiên bản nhân trình duyệt `154.0`.
- Trên cửa sổ desktop `NyxiumManager.exe`, vùng trống trên dải đầu sidebar đóng vai trò như thanh nắm kéo: giữ chuột trái để di chuyển cửa sổ, nhấp đúp để phóng to / thu nhỏ lại kích thước chuẩn.

<a id="sec-2-2"></a>
### 2.2 Nút thu gọn / mở rộng thanh bên (Rail Toggle)

- Nằm ở mép phải phía trên của thanh bên (hiện rõ khi rê chuột vào thanh bên hoặc khi đang ở trạng thái thu gọn).
- Nhấp vào để thu gọn thanh bên xuống dải hẹp `58px` chỉ giữ lại biểu tượng (tăng diện tích hiển thị cho bảng hồ sơ khi làm việc trên màn hình nhỏ). Trạng thái này được lưu tự động qua các lần mở sau.

<a id="sec-2-3"></a>
### 2.3 Cụm thao tác nhanh: `+ Tạo hồ sơ` và `Làm mới`

- **`+ Tạo hồ sơ`:** Mở bảng trượt bên phải (Drawer) ở chế độ tạo hồ sơ mới, tự động sinh `Profile ID`, gợi ý số thứ tự `#` kế tiếp và điền sẵn cấu hình mặc định an toàn.
- **`Làm mới` (biểu tượng mũi tên xoay):** Gửi yêu cầu tải lại danh sách hồ sơ, trạng thái `PID` và số liệu thống kê ngay lập tức từ máy chủ cục bộ.

<a id="sec-2-4"></a>
### 2.4 Năm mục điều hướng chính

Thanh trượt chỉ báo sẽ di chuyển mượt mà giữa 5 chế độ xem tương ứng với bộ đếm số lượng nằm ở bên phải mỗi dòng:

| Mục | Ý nghĩa lọc / hiển thị | Khi nào nên dùng |
| :--- | :--- | :--- |
| **Tất cả hồ sơ** | Hiển thị toàn bộ hồ sơ hiện có trong CSDL | Quản lý tổng thể và tìm kiếm nhanh |
| **Đang chạy** | Chỉ lọc các hồ sơ đang mở cửa sổ `nyxium.exe` (`running = true`) | Kiểm tra phiên nào đang hoạt động để bấm `Dừng` hoặc theo dõi `PID` |
| **Vượt chặn ISP** | Lọc các hồ sơ đang bật ít nhất `DoH` (`!= off`) hoặc `TLS SNI Fragment` | Kiểm soát nhanh nhóm hồ sơ đang vượt chặn DNS/DPI |
| **Nyxium Shield** | Lọc các hồ sơ đang bật chặn quảng cáo & tracking ở tầng Relay | Kiểm tra nhóm hồ sơ đã bật lá chắn quảng cáo |
| **Kiểm tra Proxy** | Mở màn hình công cụ `Proxy Workbench` & **Kho Proxy tập trung** | Dán hàng loạt proxy vào kho, kiểm tra GeoIP theo IP thoát, phát hiện trùng IP và khớp múi giờ |

<a id="sec-2-5"></a>
### 2.5 Nhóm hồ sơ (Group Filter)

- Tự động gom tất cả các tên `Nhóm` đang có trên các hồ sơ (ví dụ: `Work`, `Ads`, `Social`).
- Nhấp vào tên nhóm để lọc riêng các hồ sơ thuộc nhóm đó; tiêu đề trang sẽ đổi thành `Nhóm / <tên nhóm>`.
- Khi chưa có hồ sơ nào được gán nhóm riêng, khu vực này hiển thị ghi chú nhẹ `Chưa có nhóm riêng`.

<a id="sec-2-6"></a>
### 2.6 Bộ chọn giao diện màu (`Tự động / Sáng / Tối`) & trạng thái máy chủ

- **`Tự động`:** Tự bám theo giao diện Light/Dark của Windows.
- **`Sáng`:** Bảng màu Porcelain sáng dịu mắt, phù hợp môi trường ánh sáng mạnh.
- **`Tối`:** Bảng màu Neutral Graphite tối trung tính giúp làm việc lâu không mỏi mắt; tự động đồng bộ màu thanh viền WebView2 trên Desktop.
- Dòng **`127.0.0.1:43180 · Cục bộ`** ở chân sidebar xác nhận Control Center chỉ mở cổng nội bộ trên máy cá nhân, không phát tín hiệu ra ngoài Internet.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-3"></a>
## Chương III — Thanh tiêu đề, Bảng lệnh `Ctrl+K`, Đồng bộ cửa sổ & Thao tác hàng loạt

<a id="sec-3-1"></a>
### 3.1 Nút điều khiển cửa sổ không viền (`—`, `□`, `×`) & thao tác kéo

Nyxium sử dụng giao diện không viền (Frameless Window) để tiết kiệm không gian dọc:
- **Di chuyển cửa sổ:** Giữ chuột trái kéo tại bất kỳ vùng trống nào trên thanh tiêu đề phía trên (trừ bên trong ô nhập liệu, dropdown và nút bấm).
- **Phóng to / Khôi phục:** Nhấp đúp vào vùng trống trên thanh tiêu đề hoặc bấm nút `□` ở góc phải trên cùng.
- **Thu nhỏ / Đóng:** Dùng nút `—` để thu nhỏ xuống Taskbar hoặc nút `×` để đóng ứng dụng (đồng thời dừng gọn máy chủ nền và các phiên do quản lý mở).

<a id="sec-3-2"></a>
### 3.2 Ô tìm kiếm nhanh (`Tìm hồ sơ...`), Bộ lọc OS & `Auto-Poll`

- **Tìm kiếm nhanh:** Lọc tức thì (không cần nhấn Enter) dựa trên **Tên hồ sơ, Profile ID, Số `#`, Tên nhóm hoặc Host Proxy**. Nhấn phím `/` bất kỳ lúc nào ngoài ô nhập để nhảy thẳng vào ô tìm kiếm; bấm dấu `×` nhỏ bên phải ô để xóa nhanh từ khóa.
- **Bộ lọc hệ điều hành:** Lọc nhanh theo `Tất cả hệ điều hành`, `Windows`, `macOS` hoặc `Linux`.
- **Nút tự động cập nhật (`Auto-Poll`):** Nút biểu tượng sóng nhịp. Khi bật sáng (`on`), bảng tự động đồng bộ trạng thái `PID`, bộ đếm Shield và bộ đếm DoH/SNI mỗi **4,5 giây** (tự tạm hoãn nếu bạn đang mở Drawer hoặc Popover).

<a id="sec-3-3"></a>
### 3.3 Cụm nút mở rộng: `Tạo từ mẫu`, `Nhập .nyxpack`, `Đồng bộ` & `Ctrl+K`

Nằm ngay trên thanh tiêu đề bên phải bộ lọc OS:
- **`Tạo từ mẫu` / `Nhập .nyxpack`:** Mở hộp thoại chọn **Mẫu hồ sơ (Template)** có sẵn để sinh nhanh hồ sơ mới, hoặc dán/tải tệp `.nyxpack` (AES-256-GCM) kèm mật khẩu / khóa raw để khôi phục trọn vẹn hồ sơ, cookie, bookmark, UserScripts và luật Zapper.
- **`Đồng bộ`:** Bật/tắt thanh **Đồng bộ cửa sổ (Multi-Window Synchronizer)** ngay dưới thanh tiêu đề.
- **`Ctrl+K`:** Mở nhanh **Bảng lệnh nhanh (Command Palette)** bằng chuột hoặc bàn phím.

<a id="sec-3-4"></a>
### 3.4 Bảng lệnh nhanh Command Palette (`Ctrl+K` / `Cmd+K`)

Nhấn **`Ctrl+K`** (hoặc `Cmd+K`) ở bất kỳ màn hình nào để mở hộp lệnh nổi (`Esc` để đóng):
- Tìm kiếm nhanh theo tên lệnh hoặc tên/ID hồ sơ; dùng phím mũi tên **`↑` / `↓`** và nhấn **`Enter`** để thực thi ngay (tối đa 14 kết quả khớp nhất).
- Hỗ trợ các thao tác tức thời: `Tạo hồ sơ mới`, `Tạo từ mẫu / Nhập .nyxpack`, `Mở Kho Proxy tập trung`, `Bật / Tắt thanh Đồng bộ cửa sổ`, và trên từng hồ sơ: `Mở` / `Dừng`, `Đổi danh tính`, `Làm ấm Cookie`, `Xuất sang iOS (QR LAN)`.

<a id="sec-3-5"></a>
### 3.5 Thanh Đồng bộ nhiều cửa sổ (Multi-Window Synchronizer)

Cho phép điều khiển đồng thời nhiều cửa sổ Nyxium đang chạy từ 1 cửa sổ chính (**Leader**) sang tối đa **20 cửa sổ phụ (Followers)**:
1. Khởi chạy trước các hồ sơ bạn muốn đồng bộ (hệ thống tự gắn cổng gỡ lỗi nội bộ chỉ lắng nghe trên `127.0.0.1` và giao tiếp qua **Hardened Loopback CDP** ở ngữ cảnh `isolated_utility` — chặn mọi lệnh đánh vào `page_main`, `file:///` hoặc IP nội bộ).
2. Bấm **`Đồng bộ`** trên thanh tiêu đề để hiện thanh Synchronizer.
3. Chọn **Cửa sổ chính (Leader)**, tick chọn các **Followers** (hệ thống tự ngăn chọn Leader làm Follower của chính mình), và đặt khoảng trễ ngẫu nhiên **`Jitter ms`** (`0–2000 ms`, mặc định `15–65 ms`) để thao tác không bị đồng thời cứng nhắc.
4. Bấm **`Bắt đầu đồng bộ`**, nhập URL vào ô **`Đẩy URL`** rồi bấm nút hoặc gửi thao tác (`navigate`, `click`, `type`, `scroll`) tới toàn bộ Follower. Bấm **`Dừng đồng bộ`** để ngắt phiên đồng bộ ngay lập tức.

<a id="sec-3-6"></a>
### 3.6 Thanh thao tác hàng loạt (`Bulk Action Bar`)

Xuất hiện mượt ở ngay dưới thanh tiêu đề khi bạn tick chọn ít nhất 1 hồ sơ trong bảng:
- **`<N> đã chọn`:** Số lượng hồ sơ đang được đánh dấu.
- **`Mở`:** Gửi lệnh mở trình duyệt cho toàn bộ hồ sơ đã chọn.
- **`Dừng`:** Đóng tiến trình và ngắt Relay của toàn bộ hồ sơ đã chọn.
- **`Bật Shield`:** Bật nhanh bộ lọc chặn quảng cáo cho tất cả hồ sơ đã chọn.
- **`Bật DoH 1.1.1.1`:** Gán nhanh DNS-over-HTTPS Cloudflare `1.1.1.1` cho toàn bộ hồ sơ đã chọn.
- **`Bỏ chọn`:** Xóa sạch lựa chọn và thu gọn thanh công cụ.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-4"></a>
## Chương IV — Bảng danh sách hồ sơ (Roster Table — Giải thích đủ 8 cột)

Các cột có chữ tiêu đề bấm được (`#`, `Hồ sơ`, `Nhóm`, `Proxy`) hỗ trợ nhấp để đổi chiều sắp xếp tăng/giảm.

<a id="sec-4-1"></a>
### 4.1 Cột 1: Ô chọn (`Checkbox`)

- Ô chọn ở hàng tiêu đề cho phép chọn tất cả hoặc bỏ chọn tất cả các dòng đang hiển thị theo bộ lọc.
- Hàng nào đang mở trình duyệt sẽ có vạch trạng thái màu xanh mảnh ở sát mép trái ô đầu tiên.

<a id="sec-4-2"></a>
### 4.2 Cột 2: Số thứ tự (`#`)

- Nếu hồ sơ có nhập **Số thứ tự tùy chỉnh (`customNo`)**, bảng hiển thị `#<số>` (ví dụ `#1`, `#25`).
- Nếu để trống, bảng tự động hiển thị chỉ số thứ tự hàng hiện tại (`1`, `2`, `3`...) để dễ quan sát thay vì để dấu gạch trống.

<a id="sec-4-3"></a>
### 4.3 Cột 3: `Hồ sơ` (Tên, trạng thái chạy `PID`, `ID`, `Seed`, OS/Locale)

- **Dòng chính:** Tên hồ sơ dễ nhớ. Khi trình duyệt của hồ sơ này đang mở, bên cạnh tên sẽ hiển thị nhãn `PID <số>` với chấm xanh nhấp nháy nhẹ.
- **Dòng phụ (font mono):** Hiển thị tóm tắt `<profile_id> · Seed <uint32> · <Win/Mac/Linux> (<locale>)` giúp nhận biết ngay vùng/ngôn ngữ mà không cần mở Drawer.

<a id="sec-4-4"></a>
### 4.4 Cột 4: `Nhóm`

- Hiển thị nhãn nhóm (`Default`, `Marketing`, `US_Account`...) hoặc dấu `—` mờ nếu không đặt nhóm.

<a id="sec-4-5"></a>
### 4.5 Cột 5: `Proxy` & cảnh báo trùng IP

- Nếu chưa gắn proxy ngoài: hiển thị `Trực tiếp` (kết nối thẳng qua Nyxium Loopback Relay để giữ nguyên khả năng lọc quảng cáo / DoH / SNI / CNAME Uncloak / cắt tham số URL).
- Nếu đã gắn proxy ngoài: hiển thị nhãn giao thức (`HTTP`, `HTTPS`, `SOCKS5`) kèm `host:port` đã che hoàn toàn tài khoản/mật khẩu proxy. Nếu có từ 2 hồ sơ trở lên dùng chung cặp `host:port`, hệ thống hiển thị cảnh báo trùng IP ở **Kho Proxy tập trung** (và nhãn **`Trùng IP`** trên Nyxium iOS).

<a id="sec-4-6"></a>
### 4.6 Cột 6: `Vượt chặn ISP` (`DoH` & `SNI`)

Cụm 2 nút thao tác nhanh trực tiếp trên mỗi dòng:
1. **Nút chọn `DoH` (`DoH Tắt` / `1.1.1.1` / `8.8.8.8` / `9.9.9.9` / `Custom DoH`):** Nhấp vào sẽ mở bảng nổi (Popover) cho phép chuyển ngay máy chủ Secure DNS qua IP trực tiếp và phát cờ DoH tương ứng.
2. **Nút `SNI` (`SNI` / `SNI 2B`...):** Bật/tắt nhanh kỹ thuật **TLS ClientHello SNI Packet Fragmentation** ở chế độ `Direct`. Khi bật sáng màu xanh accent, gói TLS khởi tạo được tách nhỏ ở tầng socket để vượt hệ thống DPI nhà mạng chặn theo tên miền.

> **Lưu ý:** Cả `DoH` và `SNI Fragment` tác dụng ở chế độ **Trực tiếp (`direct`)**. Khi hồ sơ đang chạy qua **Proxy ngoài**, tên miền và kết nối TLS do chính máy chủ proxy xử lý.

<a id="sec-4-7"></a>
### 4.7 Cột 7: `Nyxium Shield`

- Hiển thị `Tắt`, `Standard` hoặc `Strict`.
- Nhấp trực tiếp vào nút trên bảng để bật/tắt tức thời bộ lọc chặn quảng cáo & tracking ngay ở tầng Relay mà **không cần khởi động lại trình duyệt đang mở**.

<a id="sec-4-8"></a>
### 4.8 Cột 8: `Thao tác` (Sửa, Menu mở rộng `...`, `Mở` / `Dừng`)

Cột này được ghim cố định ở mép phải khi cuộn ngang bảng gồm 3 nút:
- **Biểu tượng thanh trượt (`Chỉnh sửa hồ sơ`):** Mở Drawer ở tab đầu tiên (`Hồ sơ & Vân tay`).
- **Menu `...` (`Thao tác khác`):** Mở bảng Popover cung cấp truy cập nhanh:
  1. `Chỉnh sửa hồ sơ` (tab Vân tay)
  2. `Cấu hình Vượt chặn ISP` (mở thẳng tab `Shield & Vượt chặn`)
  3. `Cài đặt Proxy` (mở thẳng tab `Proxy`)
  4. `Khớp GeoIP` (đo IP thoát qua proxy của hồ sơ rồi tự động căn chỉnh Quốc gia / Múi giờ / Ngôn ngữ)
  5. `Làm ấm Cookie` (chạy phiên warm-up tự động theo locale của hồ sơ)
  6. `Chuyển sang iOS (QR LAN)` (tạo mã QR LAN dùng 1 lần hoặc tải gói `.nyxpack` mã hóa)
  7. `Đổi danh tính mới` (kích hoạt quy trình `New Identity`)
  8. `Xóa hồ sơ` (hiện hộp thoại xác nhận trước khi xóa khỏi CSDL & thư mục dữ liệu)
- **Nút chính (`Mở` / `Dừng`):**
  - Trạng thái nghỉ: bấm **`Mở`** để tạo Loopback Relay, ghi `config.nyxium` mới nhất và khởi chạy `nyxium.exe`.
  - Trạng thái đang chạy: bấm **`Dừng`** để đóng cửa sổ trình duyệt và giải phóng cổng Relay.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-5"></a>
## Chương V — Drawer Cài đặt: Tab 1 `Hồ sơ & Vân tay`

<a id="sec-5-1"></a>
### 5.1 Khối `Danh tính phần cứng hiện tại` & nút `Đổi danh tính mới`

- Chỉ hiện khi đang **Chỉnh sửa hồ sơ có sẵn**. Hiển thị `Seed #<uint32>`, chuỗi GPU Anchor và kích thước màn hình hiện tại của hồ sơ.
- Nút **`Đổi danh tính mới`**: Mở hộp thoại xác nhận thao tác làm mới hoàn toàn:
  1. Dừng trình duyệt nếu hồ sơ đang chạy.
  2. Xóa toàn bộ thư mục dữ liệu duyệt web (`Cookies`, `LocalStorage`, `Cache`, `IndexedDB`) để **không thể liên kết phiên cũ với danh tính mới**.
  3. Cấp `fingerprintSeed` mới, tính lại CPU/RAM/GPU/màn hình mới và tự mở lại trình duyệt nếu trước đó đang mở.

<a id="sec-5-2"></a>
### 5.2 `Tên hồ sơ` & `Profile ID` (`Tạo lại ID`)

- **`Tên hồ sơ`:** Tên hiển thị thân thiện (ví dụ: `Workstation US 01`).
- **`Profile ID`:** Định danh duy nhất dùng làm tên thư mục lưu trữ nên chỉ chấp nhận chữ thường, số, gạch dưới `_` và gạch ngang `-` (tự bảo vệ chống trùng tên không phân biệt hoa/thường trên NTFS Windows). Khi tạo mới, bạn có thể bấm **`Tạo lại ID`** để hệ thống sinh chuỗi an toàn mới. Sau khi đã tạo, `Profile ID` được khóa cố định để đảm bảo toàn vẹn dữ liệu.

<a id="sec-5-3"></a>
### 5.3 `Số thứ tự (#)` & `Nhóm (Group)`

- **`Số thứ tự (#)`:** Chuỗi số dùng để đánh số quản lý đội/nhóm theo ý bạn (`1`, `2`, `105`).
- **`Nhóm (Group)`:** Tên nhóm phân loại; hệ thống sẽ tự tạo mục lọc tương ứng bên Sidebar trái.

<a id="sec-5-4"></a>
### 5.4 `Hệ điều hành` & nguyên tắc nhất quán (`Coherence`)

- Lựa chọn 1 trong 3 nền tảng: `Windows`, `macOS`, `Linux`.
- Control Plane tự động ép buộc đồng bộ chặt chẽ:
  - `User-Agent`, `navigator.platform` (`Win32` / `MacIntel` / `Linux x86_64`), Client Hints (`platformVersion`, `architecture`).
  - `WebGL Vendor/Renderer` & `WebGPU Vendor` hợp lệ cho hệ điều hành đó.
  - `deviceMemory` chuẩn W3C (`<= 8 GB`), `cpuCores` và `TextVariation` (ClearType trên Windows hoặc fontconfig trên macOS/Linux).

<a id="sec-5-5"></a>
### 5.5 `Quốc gia & Múi giờ` (10 preset tích hợp)

Chọn nhanh cặp `locale` + `languages` + `timezoneId` đồng bộ theo quốc gia đích:
- `US`: `en-US` / `America/New_York`
- `VN`: `vi-VN` / `Asia/Ho_Chi_Minh`
- `GB`: `en-GB` / `Europe/London`
- `DE`: `de-DE` / `Europe/Berlin`
- `FR`: `fr-FR` / `Europe/Paris`
- `SG`: `en-SG` / `Asia/Singapore`
- `JP`: `ja-JP` / `Asia/Tokyo`
- `KR`: `ko-KR` / `Asia/Seoul`
- `AU`: `en-AU` / `Australia/Sydney`
- `CA`: `en-CA` / `America/Toronto`

<a id="sec-5-6"></a>
### 5.6 `Chiến lược Canvas / Audio`

- **`Zero Pixel Noise` (Mặc định, khuyến nghị mạnh):** Giữ nguyên giá trị pixel Canvas và mẫu Audio chuẩn phần cứng (`mode = off`), không bơm nhiễu nhân tạo dễ bị các hệ thống chống bot thế hệ mới phát hiện bất thường hash toán học.
- **`Noise Pro`:** Bật nhiễu bất đối xứng theo từng chiều `(width, height)` và lượng tử hóa `ClientRects` chính xác theo DPI.
- **`Noise Brave`:** Bật thuật toán sinh nhiễu LFSR 64-bit theo seed phiên.

<a id="sec-5-7"></a>
### 5.7 `Chính sách WebRTC`

- **`disable_non_proxied_udp` (Khuyên dùng):** Chỉ cho phép WebRTC truyền UDP qua đường proxy hoặc giao diện công khai được cấp phép, chặn đứng rò rỉ IP nội bộ LAN khi bật Proxy.
- **`default_public_interface_only`:** Giới hạn giao diện mạng công khai mặc định.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-6"></a>
## Chương VI — Drawer Cài đặt: Tab 2 `Proxy`

<a id="sec-6-1"></a>
### 6.1 Ô `Dán nhanh chuỗi Proxy` & nút `Tách chuỗi`

Dán trực tiếp chuỗi proxy do nhà cung cấp gửi rồi bấm **`Tách chuỗi`**; Control Center tự động phân giải điền vào tất cả các ô bên dưới. Các định dạng hỗ trợ:
- Dạng URL: `http://user:pass@203.0.113.10:8080`, `https://...`, `socks5://user:pass@host:1080`
- Dạng dấu hai chấm (mặc định HTTP hoặc kèm giao thức): `host:port`, `host:port:user:pass`, `socks5:host:port:user:pass`

<a id="sec-6-2"></a>
### 6.2 `Chế độ mạng` (`Direct / HTTP / HTTPS / SOCKS5`)

- **`Trực tiếp (Direct qua Nyxium Relay)`:** Trình duyệt kết nối qua mạng trực tiếp nhưng vẫn đi qua bộ Relay cục bộ để chạy **Nyxium Shield** và **ISP Bypass (DoH / SNI Split)**.
- **`HTTP Proxy` / `HTTPS Proxy` / `SOCKS5 Proxy`:** Định tuyến toàn bộ lưu lượng qua proxy ngoài. Hỗ trợ đầy đủ xác thực `Username/Password` (kể cả SOCKS5 RFC 1929).

<a id="sec-6-3"></a>
### 6.3 `Host / IP`, `Port`, `Username`, `Password` & `Xóa mật khẩu đã lưu`

- Nhập địa chỉ IP hoặc tên miền của proxy cùng cổng (`1–65535`).
- Khi sửa hồ sơ đã lưu mật khẩu, ô `Password` sẽ hiển thị trống để bảo mật. Nếu giữ nguyên mật khẩu cũ hãy để trống; nếu muốn gỡ mật khẩu đã lưu hãy bật công tắc **`Xóa mật khẩu proxy đã lưu`**.

<a id="sec-6-4"></a>
### 6.4 `Rotation URL` (Xoay IP proxy qua API)

- Nhập URL API kích hoạt đổi IP do nhà cung cấp proxy động/4G cung cấp (bắt buộc giao thức HTTP/HTTPS hợp lệ và qua bộ kiểm tra SSRF).
- Khi kích hoạt qua API `POST /api/profiles/:id/rotate`, Control Plane gọi xoay IP an toàn và ẩn thông số nhạy cảm khi trả log.

<a id="sec-6-5"></a>
### 6.5 `Kiểm tra kết nối Proxy` & `Khớp múi giờ/ngôn ngữ theo IP` (GeoIP Align)

- **`Kiểm tra kết nối Proxy`:** Chạy thử phân giải DNS, kiểm tra chính sách SSRF (tự động chặn IP nội bộ như `127.0.0.1`, `10.x.x.x`, `169.254.169.254`, `192.168.x.x`, `::1`, địa chỉ mạo danh bát phân/hex để phòng chống DNS rebinding) và đo độ trễ bắt tay TCP thực tế (`ms`).
- **`Khớp múi giờ/ngôn ngữ theo IP`:** Gửi truy vấn GeoIP 2 tầng đi xuyên qua chính Loopback Relay của Proxy đang cấu hình để xác định IP thoát thực tế (`exitIp`), mã quốc gia và múi giờ IANA. Sau đó hệ thống tự động cập nhật `countryCode`, `locale`, `languages`, `timezoneId` đồng bộ với cấu hình phần cứng (OS Coherence) để không bị lệch múi giờ khi vào web.
- Mật khẩu proxy **không bao giờ xuất hiện trên dòng lệnh khởi chạy `nyxium.exe`** và luôn được che kín trong mọi phản hồi UI/API.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-7"></a>
## Chương VII — Drawer Cài đặt: Tab 3 `Shield & Vượt chặn`, Tab 4 `Riêng tư` & Tab 5 `Dữ liệu & Sync`

<a id="sec-7-1"></a>
### 7.1 Tab 3 — Khu vực `Nyxium Shield`, `Vượt chặn ISP` & `Cô lập trình duyệt`

1. **Nyxium Shield (Chặn quảng cáo & theo dõi):**
   - **`Bật bộ lọc tên miền ngay ở tầng Relay`:** Công tắc chính bật/tắt tức thời mà không cần khởi động lại trình duyệt đang mở.
   - **`Mức độ lọc`:** `Standard` (quảng cáo, tracker phổ biến, popunder) hoặc `Strict` (mở rộng chặn telemetry, session replay và phân tích hành vi).
   - **`Tuổi Cookie tối đa (ngày)` (`1–400`):** Cấu hình `--chrome-max-time-cookie` khi `<= 400` ngày giúp thời hạn cookie tuân chuẩn trình duyệt hiện đại.
   - **`Tên miền chặn thêm`:** Nhập mỗi dòng 1 domain cần chặn riêng cho hồ sơ (tối đa **200 domain**, đối khớp theo ranh giới tên miền con).
2. **Vượt chặn nhà mạng (ISP Bypass):**
   - **`Secure DNS (DoH qua IP trực tiếp)`:** `Tắt`, `Cloudflare (1.1.1.1)`, `Google (8.8.8.8)`, `Quad9 (9.9.9.9)` hoặc `Tùy chỉnh HTTPS DoH` (phân giải qua HTTPS Direct-IP chuẩn RFC 8484 ở cả Relay lẫn `--dns-over-https-mode=secure`, kèm lớp chặn SSRF cho IP trả về).
   - **`Phân mảnh gói TLS ClientHello SNI` & `Kích thước mảnh đầu (1–64 bytes)`:** Mặc định cắt 2 bytes đầu trên dòng TLS ClientHello (`0x16 ... 0x01`) với `TCP_NODELAY` nhằm vượt DPI theo SNI ở chế độ `Direct`.
3. **Cô lập trình duyệt & Chính sách:**
   - **`Popup Mode`** (`block` / `native` / `allow`), **`Clipboard Mode`** (`isolate` / `block` / `native`), **`Ẩn DevTools / Inspector khỏi trang`**, **`Giả lập MachineGuid thiết bị`** (`--chrome-disable-machine-id`), **`Tắt thanh AI Mode tích hợp`** (`--chrome-disable-ai-mode`).

<a id="sec-7-2"></a>
### 7.2 Tab 4 — `Riêng tư`: Cắt tham số URL, Chặn CNAME Cloaking, Ẩn Cookie Banner & HTTPS-Only

Tab **Riêng tư** điều khiển tầng Relay kết hợp bộ quy tắc MV3 (`dnr_rules.json` + `content_privacy.js`) tự động đóng gói cho từng hồ sơ khi khởi chạy:
- **`Cắt tham số theo dõi URL` (`stripTrackingParams`, mặc định Bật):** Tự động loại bỏ các tham số định danh tiếp thị/theo dõi khỏi URL điều hướng (bao gồm `fbclid`, `gclid`, `dclid`, `gbraid`, `wbraid`, `msclkid`, `mc_eid`, `mc_cid`, `igshid`, `si`, `yclid`, `ttclid`, `twclid`, `s_kwcid`, `_hsenc`, `_hsmi`, `_tok`, `hubspot_tok`, `vero_id`, `oly_enc_id`, `oly_anon_id` và toàn bộ nhóm `utm_*`) tại cả Loopback Relay lẫn MV3 Declarative Net Request (`removeParams`).
- **`Chặn CNAME Cloaking (Direct + DoH)` (`cnameUncloakEnabled`, mặc định Bật):** Ở chế độ kết nối trực tiếp (`Direct`) có bật DoH, Relay kiểm tra toàn bộ chuỗi CNAME trả về từ bản ghi DNS (có giới hạn số bước giải nén con trỏ DNS chống vòng lặp vô hạn). Nếu bất kỳ bí danh CNAME nào trỏ tới tên miền tracker nằm trong danh sách Nyxium Shield, kết nối bị chặn ngay với phản hồi **`HTTP 403`** và header **`X-Nyxium-Blocked: cname-cloaking`**. Khi hồ sơ chạy qua Proxy ngoài, toàn bộ DNS do proxy xử lý nên không bao giờ rò truy vấn DNS cục bộ.
- **`Ẩn banner Cookie tự động` (`blockCookieBanners`, mặc định Bật):** Tự động chèn CSS ẩn các hộp thoại đồng ý Cookie phổ biến để duyệt web gọn gàng hơn.
- **`Ép HTTPS-Only` (`httpsOnlyMode`, mặc định Tắt):** Tự động nâng cấp liên kết `http://` sang `https://` qua quy tắc `upgradeScheme` (giữ nguyên các địa chỉ loopback cục bộ như `127.0.0.1` / `localhost`).

<a id="sec-7-3"></a>
### 7.3 Tab 4 — `Element Zapper` (CSS) & `UserScripts theo hồ sơ`

- **`Luật Element Zapper (CSS)`:** Nhập `Tên miền` (`*` cho mọi trang hoặc domain cụ thể như `example.com`) và `CSS Selector cần ẩn` (ví dụ `.promo-modal`) rồi bấm **`Thêm luật Zapper`**. Trên Desktop, bộ mở rộng MV3 tự động áp dụng CSS ẩn phần tử đúng tên miền; trên iOS, bạn còn có thể chạm trực tiếp vào phần tử trên màn hình bằng chế độ chọn trực quan.
- **`UserScripts theo hồ sơ`:** Tạo các đoạn mã JavaScript tự động chạy theo từng hồ sơ:
  - Nhập `Tên Script`, `Mẫu URL (Glob)` (ví dụ `https://example.com/*`), chọn thời điểm chạy (`document_idle` hoặc `document_start`) và mã JavaScript (tối đa `256 KiB`).
  - Giới hạn tải trọng JSON (`control_plane/src/ui/server.ts`): endpoint `POST /api/profiles/:id/userscripts` đặt trần JSON body **`512 KiB`** (`524.288 bytes`) để hỗ trợ trọn vẹn mã nguồn UserScript tới **`256 KiB`** kèm metadata, trong khi các route nhập hàng loạt (`POST /api/proxy-pool/import`, `POST /api/profiles/import-pack`, `POST /api/profiles/:id/cookies`) đặt trần **`2 MiB`**, còn các endpoint JSON thông thường mặc định giới hạn **`64 KiB`**.
  - Mã chạy ở chế độ cô lập, không được cấp quyền truy cập API mở rộng đặc quyền.

<a id="sec-7-4"></a>
### 7.4 Tab 5 — `Ghi chú`, `Bookmarks` & `Mẫu hồ sơ (Templates)`

- **`Ghi chú hồ sơ`:** Lưu tối đa **2.000 ký tự** (thông tin tài khoản, lịch sử thao tác, lưu ý vận hành) ngay bên trong SQLite của hồ sơ.
- **`Dấu trang (Bookmarks)`:** Lưu tối đa **100 liên kết** (`http://` / `https://`) đi kèm theo hồ sơ, đồng bộ trọn vẹn khi sao chép từ Template hoặc xuất `.nyxpack` sang iOS.
- **`Mẫu hồ sơ (Templates)`:** Nhập tên mẫu rồi bấm **`Lưu thành mẫu`** để lưu lại toàn bộ cấu hình OS, vùng, chiến lược vân tay, chính sách Shield/Riêng tư, ghi chú và bookmark thành khuôn mẫu dùng lại. Khi cần tạo hàng loạt hồ sơ chuẩn hóa, bấm **`Tạo từ mẫu`** trên thanh tiêu đề.

<a id="sec-7-5"></a>
### 7.5 Tab 5 — `Xuất / Nhập Cookie (JSON & Netscape)` & `Làm ấm Cookie (Warm-up)`

- **`Xuất / Nhập Cookie (JSON & Netscape)`:**
  - Hỗ trợ xuất và nhập cookie ở 2 định dạng chuẩn: **JSON Array** và **Netscape 7 cột** (hỗ trợ đầy đủ tiền tố `#HttpOnly_`).
  - Nếu hồ sơ **đang mở trình duyệt**, thao tác đọc/ghi đi trực tiếp qua **Hardened Loopback CDP** (`Network.getAllCookies` / `Network.setCookies`).
  - Nếu hồ sơ **đang dừng**, Cookie được lưu tạm an toàn trong bảng `profile_cookies` (SQLite) và **tự động nạp vào phiên ngay khi bạn bấm `Mở` lần tiếp theo**.
- **`Làm ấm Cookie (Cookie Warm-up)`:**
  - Chọn số trang (`1–20`, mặc định `5`) và bấm **`Bắt đầu làm ấm`**.
  - Control Plane tự động chọn danh sách website tự nhiên khớp với `locale` của hồ sơ (`vi-VN`, `en-US`, `en-GB`, `ja-JP`, `ko-KR`, `de-DE`, `fr-FR`...), kiểm tra an toàn qua **SSRF Guard** và điều hướng tuần tự trong phiên trình duyệt đang chạy. Có thể bấm **`Dừng`** bất kỳ lúc nào.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-8"></a>
## Chương VIII — Kho Proxy tập trung, Kiểm tra GeoIP & Thanh trạng thái đáy

<a id="sec-8-1"></a>
### 8.1 Màn hình `Kiểm tra Proxy` & `Kho Proxy tập trung`

Truy cập từ mục thứ 5 bên Sidebar để kiểm tra proxy độc lập và quản lý kho proxy chung:
1. **`Kiểm tra & Tách chuỗi Proxy`:** Dán nhanh chuỗi proxy đơn lẻ, bấm **`Tách & Kiểm tra`** để xác minh cú pháp, kiểm tra SSRF Guard, phân giải IP đích và đo ping TCP (`ms`).
2. **`Kho Proxy tập trung`:** Dán danh sách nhiều dòng proxy (`socks5://...` hoặc `host:port:user:pass`) vào ô nhập hàng loạt rồi bấm **`Nhập vào Kho Proxy`** (hỗ trợ tối đa 2.000 dòng, tự loại trùng lặp theo giao thức + host + port và che hoàn toàn mật khẩu khi hiển thị).
3. Bấm **`Kiểm tra GeoIP hàng loạt`** để đánh dấu sống/chết, đo độ trễ và tự động xác định `IP thoát` + `Quốc gia` cho từng proxy trong kho bằng cách mở Relay tạm thời đi qua chính proxy đó.

<a id="sec-8-2"></a>
### 8.2 Phát hiện trùng IP (`Duplicate Proxy Conflict`) & Khớp GeoIP hàng loạt

- **Cảnh báo trùng IP:** Hệ thống tự động quét toàn bộ hồ sơ và hiển thị biểu ngữ cảnh báo ngay trong màn hình Kho Proxy nếu phát hiện nhiều hồ sơ đang gán cùng một địa chỉ `host:port` (giúp tránh dùng chung IP công khai cho các tài khoản nhạy cảm).
- **Bảng `Proxy đang gắn theo hồ sơ & Khớp múi giờ`:** Liệt kê toàn bộ hồ sơ đang dùng Proxy ngoài kèm nút kiểm tra nhanh và nút **`Khớp GeoIP`** để căn chỉnh ngay múi giờ/ngôn ngữ của hồ sơ theo IP thoát của proxy.

<a id="sec-8-3"></a>
### 8.3 Thanh trạng thái đáy (`Statusbar`)

Nằm cố định dưới chân màn hình chính, hiển thị 5 thông số thời gian thực và thông tin nhân trình duyệt:
- **`Đang chạy`:** Tổng số tiến trình hồ sơ đang mở.
- **`Tổng hồ sơ`:** Tổng số hồ sơ trong CSDL.
- **`Shield đã chặn`:** Tổng số lượt kết nối tới tên miền quảng cáo/tracker hoặc CNAME Cloaking đã bị Nyxium Shield chặn trong các phiên hiện tại.
- **`DoH` · `SNI-Split`:** Số truy vấn Secure DNS đã phân giải và số kết nối TLS đã phân mảnh thành công qua Relay.
- **`Engine 154.0.8037.57-nyx.1`:** Phiên bản nhân trình duyệt hiện hành cùng gợi ý phím tắt `/`.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-9"></a>
## Chương IX — Đồng bộ Windows ↔ iOS (`.nyxpack` / QR LAN) & Bộ tính năng Nyxium iOS 17+

<a id="sec-9-1"></a>
### 9.1 Xuất hồ sơ sang iOS qua QR LAN dùng 1 lần & tệp `.nyxpack` mã hóa AES-256-GCM

Từ Command Palette **`Ctrl+K`** (chọn `Xuất sang iOS (QR LAN)`) hoặc nút chia sẻ trong bảng hồ sơ, bạn có 2 phương thức chuyển hồ sơ bảo mật sang iPhone/iPad:

1. **Quét mã QR trực tiếp qua mạng LAN nội bộ:**
   - Desktop sinh mã QR SVG nội tuyến dạng `nyxium://import?u=http://<LAN-IP>:<port>/transfer/<id>&k=<key>&h=<hash>` và mở máy chủ truyền tải tạm thời trong **120 giây (TTL)**.
   - Toàn bộ gói dữ liệu (cấu hình hồ sơ, mật khẩu proxy, cookies, bookmarks, UserScripts và luật Zapper) được mã hóa **AES-256-GCM** với khóa 32-byte sinh ngẫu nhiên và chỉ gửi dưới dạng bản mã kèm header kiểm tra toàn vẹn `X-Nyxium-Sha256`.
   - Liên kết chỉ cho phép **tải đúng 1 lần duy nhất (Single-Use)** — ngay sau phản hồi HTTP `200`, máy chủ tự xóa bản ghi khỏi bộ nhớ (hoặc bấm **`Thu hồi liên kết`** để hủy ngay). Trên iOS, ứng dụng chỉ chấp nhận máy chủ thuộc dải LAN RFC1918 / loopback và chặn tuyệt đối dải metadata `169.254.x.x` hay tên miền Internet công cộng.
2. **Tải tệp `.nyxpack` có mật khẩu (`PBKDF2-HMAC-SHA256`):**
   - Nhập mật khẩu bảo vệ rồi bấm **`Tải .nyxpack`** để xuất tệp mã hóa AES-256-GCM sử dụng **210.000 vòng PBKDF2-HMAC-SHA256** (hoặc để trống để dùng khóa raw). Không bao giờ lưu bản rõ hay mật khẩu proxy dưới dạng văn bản thuần trên đĩa tạm/LAN.
   - Tệp `.nyxpack` tương thích byte-cho-byte giữa Desktop Node/Bun Crypto và iOS Apple CryptoKit, có thể nhập ngược lại lên một máy Desktop khác qua nút **`Nhập .nyxpack`**.

<a id="sec-9-2"></a>
### 9.2 Tổng hợp các tính năng độc quyền & tương đương trên Nyxium iOS 17+

Ngoài toàn bộ khả năng cô lập mạng/Relay/Shield/URL Sanitizer/CNAME Guard/Cookie Bridge/UserScripts, ứng dụng **Nyxium iOS** bổ sung thêm các tính năng tối ưu cho thao tác cảm ứng và bảo mật di động (xem hướng dẫn chi tiết cài đặt & thao tác tại [IOS_SIDELOAD_GUIDE.md](IOS_SIDELOAD_GUIDE.md)):
- **Chế độ Đọc (Reader Mode):** Trích xuất sạch nội dung bài viết từ `WKWebView`, cho phép tăng/giảm cỡ chữ (`A-`/`A+`), chuyển đổi kiểu chữ Sans/Serif và sao chép toàn bộ văn bản.
- **Xóa phần tử trực quan (Element Zapper):** Chạm trực tiếp vào banner, popup hoặc khối gây rối trên trang để ẩn vĩnh viễn và lưu CSS selector theo tên miền vào SQLite v2.
- **Sao chép link sạch:** Nút thao tác nhanh loại bỏ toàn bộ tham số theo dõi (`fbclid`, `gclid`, `utm_*`...) trước khi đưa URL vào Clipboard.
- **Dọn nhanh phiên (Quick Burn 1 chạm):** Xóa tức thời `WKWebsiteDataStore` (Cookie, LocalStorage, Cache) và đưa tab về trang trống tại chỗ, trong khi vẫn **giữ nguyên** Profile ID, Proxy, mật khẩu Keychain và `Fingerprint Seed`.
- **Khóa Face ID & Màn che Privacy Curtain:** Cho phép khóa toàn app hoặc khóa riêng từng hồ sơ nhạy cảm bằng Face ID / Touch ID / mật mã thiết bị; tự động nâng màn che `PrivacyCurtainView` lên một `UIWindow` độc lập phủ kín cả màn hình trình duyệt lẫn mọi hộp thoại/sheet mỗi khi chuyển app (`.inactive` / `.background`).

![Nyxium Native iOS 17+ Control Center Preview](assets/ios-browser-preview.png)

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-10"></a>
## Chương X — Phím tắt, Nguyên tắc chống Check Bot & Kịch bản thực tế

<a id="sec-10-1"></a>
### 10.1 Bảng phím tắt

| Phím tắt | Tác dụng | Ghi chú |
| :--- | :--- | :--- |
| `Ctrl+K` / `Cmd+K` | Mở **Bảng lệnh nhanh (Command Palette)** | Lọc hồ sơ và kích hoạt nhanh Mở, Dừng, Đổi danh tính, Warm-up, Xuất iOS QR, Synchronizer |
| `/` | Đưa con trỏ vào ô `Tìm hồ sơ...` | Tự động chuyển từ `Kiểm tra Proxy` về `Tất cả hồ sơ` nếu cần |
| `Esc` | Đóng lớp phủ đang mở | Thứ tự ưu tiên: Command Palette → Modal QR/Import → Hộp thoại xác nhận → Popover → Drawer cài đặt |
| `↑` / `↓` + `Enter` | Di chuyển và chọn lệnh trong Command Palette | Tự động chạy hành động hoặc chuyển nhanh màn hình |
| `Nhấp đúp thanh tiêu đề` | Phóng to / Thu gọn cửa sổ | Hoạt động trong ứng dụng Desktop `NyxiumManager.exe` |

<a id="sec-10-2"></a>
### 10.2 Bộ quy tắc vàng tránh bị Check Bot / Captcha

Google reCAPTCHA (`google.com/sorry/index`), Cloudflare Turnstile và các hệ thống chống bot chấm điểm dựa trên **tổng hòa cả vân tay trình duyệt lẫn độ sạch IP và sự nhất quán vùng**:

1. **Khớp `Quốc gia & Múi giờ` với IP mạng thực tế:**
   - Nếu chạy **`Trực tiếp (Direct)` tại Việt Nam**, hãy đặt hồ sơ về **`VN (vi-VN / Asia/Ho_Chi_Minh)`**. Khi gắn Proxy quốc tế, hãy dùng nút **`Khớp múi giờ/ngôn ngữ theo IP` (`Khớp GeoIP`)** để tự động căn chỉnh `locale` và `timezoneId` theo IP thoát thực tế.
2. **Tránh chia sẻ cùng IP Proxy cho nhiều hồ sơ:**
   - Theo dõi cảnh báo **Trùng IP** trong **Kho Proxy tập trung** (và nhãn `Trùng IP` trên iOS) để đảm bảo các tài khoản quan trọng không dùng chung `host:port`.
3. **Luôn ưu tiên `Zero Pixel Noise` mặc định & làm ấm Cookie:**
   - Giữ `Chiến lược Canvas / Audio` ở `Zero Pixel Noise` và dùng **Làm ấm Cookie (Warm-up)** trước khi đăng nhập dịch vụ nhạy cảm để phiên có lịch sử tự nhiên.
4. **Không xóa Cookie / bấm `Đổi danh tính mới` liên tục trước khi làm quen phiên:**
   - Một hồ sơ có lịch sử duyệt web tự nhiên và cookie ổn định ít bị hỏi Captcha hơn hồ sơ trống hoàn toàn liên tục xoay mới trên cùng IP.

<a id="sec-10-3"></a>
### 10.3 Kịch bản 1: Lướt web tại Việt Nam vượt chặn DNS, DPI & CNAME Cloaking

1. Bấm **`+ Tạo hồ sơ`**, đặt tên ví dụ `Lướt Web VN`.
2. Chọn `Hệ điều hành`: `Windows`, `Quốc gia & Múi giờ`: **`VN (vi-VN / Asia/Ho_Chi_Minh)`**, `Chiến lược Canvas / Audio`: `Zero Pixel Noise`.
3. Ở Tab **`Proxy`**, giữ nguyên **`Trực tiếp (Direct qua Nyxium Relay)`**.
4. Sang Tab **`Shield & Vượt chặn`**: bật `Nyxium Shield` (`Standard`), chọn `Secure DNS (DoH)`: **`Cloudflare (1.1.1.1)`** và bật **`Phân mảnh gói TLS ClientHello SNI` (`2 bytes`)**.
5. Sang Tab **`Riêng tư`**: đảm bảo bật **`Cắt tham số theo dõi URL`**, **`Chặn CNAME Cloaking (Direct + DoH)`** và **`Ẩn banner Cookie tự động`**.
6. Bấm **`Lưu hồ sơ`**, sau đó bấm **`Mở`** ngay trên bảng.

<a id="sec-10-4"></a>
### 10.4 Kịch bản 2: Nhập Kho Proxy, khớp GeoIP và làm ấm Cookie trước khi vận hành

1. Mở mục **`Kiểm tra Proxy`** ở Sidebar, dán danh sách proxy vào ô **`Kho Proxy tập trung`** rồi bấm **`Nhập vào Kho Proxy`** và **`Kiểm tra GeoIP hàng loạt`**.
2. Kiểm tra cảnh báo trùng IP nếu có để gán cho mỗi hồ sơ 1 proxy riêng sạch.
3. Mở Drawer của hồ sơ ở Tab **`Proxy`**, gắn proxy rồi bấm **`Khớp múi giờ/ngôn ngữ theo IP`** để đồng bộ quốc gia/ngôn ngữ/múi giờ với IP thoát.
4. Mở Tab **`Dữ liệu & Sync`**, lưu ghi chú / bookmark hoặc áp dụng template, bấm **`Lưu hồ sơ`** rồi **`Mở`**.
5. Khi trình duyệt đã mở, bấm **`Bắt đầu làm ấm`** trong mục **Làm ấm Cookie** (hoặc nhấn `Ctrl+K` → `Làm ấm Cookie: <tên hồ sơ>`) để xây dựng lịch sử cookie tự nhiên khớp vùng trước khi thao tác chính.

<a id="sec-10-5"></a>
### 10.5 Kịch bản 3: Chuyển hồ sơ kèm Cookie & Proxy sang iPhone bằng QR LAN

1. Đảm bảo máy tính Windows và iPhone dùng chung mạng Wi-Fi / LAN nội bộ.
2. Trên Desktop Control Center, nhấn **`Ctrl+K`** gõ tên hồ sơ và chọn **`Xuất sang iOS (QR LAN)`** (hoặc mở từ menu `...`).
3. Trên **Nyxium iOS**, mở **Hồ sơ Nyxium** → chạm nút QR **`Nhập QR / .nyxpack`** → hướng camera quét mã QR hiển thị trên màn hình Desktop (hoặc chọn phương án tải tệp `.nyxpack` mã hóa mật khẩu để dán thủ công).
4. Trong vòng chưa tới 2 giây, iOS tải bản mã một lần qua LAN, đối chiếu SHA-256, giải mã AES-256-GCM và nạp sẵn hồ sơ, mật khẩu Proxy vào Keychain, Cookies vào `WKHTTPCookieStore`, Bookmarks, UserScripts và luật Zapper.

[↑ Quay về Mục lục](#muc-luc)

---

<a id="chuong-11"></a>
## Chương XI — Xử lý sự cố thường gặp & Chỉ mục tài liệu kỹ thuật

<a id="sec-11-1"></a>
### 11.1 Bảng chẩn đoán và xử lý nhanh sự cố

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý nhanh |
| :--- | :--- | :--- |
| Vừa mở hồ sơ đã gặp trang `google.com/sorry/index` hoặc Captcha liên tục | IP công cộng bị đánh dấu (do có công cụ tự động khác chạy chung IP) hoặc lệch vùng/múi giờ với IP Proxy | 1) Chạy **`Khớp GeoIP`** ở Tab Proxy.<br>2) Kiểm tra **Kho Proxy** xem có trùng IP giữa các hồ sơ không.<br>3) Làm ấm Cookie 5–10 trang tự nhiên trước khi đăng nhập. |
| Trang web báo lỗi `403` với header `X-Nyxium-Blocked: cname-cloaking` | Tên miền đang gọi có bản ghi CNAME trỏ tới tracker nằm trong danh sách Nyxium Shield (ở chế độ `Direct + DoH`) | Đây là tính năng bảo vệ chủ động chống CNAME Cloaking. Nếu cần truy cập tạm thời dịch vụ đó, tắt **`Chặn CNAME Cloaking`** ở Tab `Riêng tư` hoặc thêm ngoại lệ phù hợp. |
| API / khởi chạy hồ sơ báo từ chối `startUrl` | Tham số `startUrl` bắt đầu bằng dấu `-` (chặn tiêm cờ CLI), sai scheme (chỉ nhận `http://`/`https://`) hoặc trỏ IP nội bộ bị SSRF Guard chặn | Truyền URL `http://` hoặc `https://` hợp lệ trỏ ra Internet công cộng. |
| Quét QR LAN báo hết hạn hoặc HTTP `404` | Mã QR chỉ dùng **1 lần duy nhất** hoặc đã quá thời gian sống **120 giây (TTL)** | Bấm mở lại **`Xuất sang iOS (QR LAN)`** trên Desktop để cấp ticket mới; đảm bảo iOS đã cấp quyền **Mạng cục bộ (Local Network)**. |
| Không đồng bộ được cửa sổ (`Synchronizer`) | Hồ sơ Leader hoặc Follower chưa được khởi chạy, hoặc bạn chọn trùng Leader vào danh sách Follower | Bấm **`Mở`** các hồ sơ cần đồng bộ trước khi nhấn **`Bắt đầu đồng bộ`**, đảm bảo danh sách Follower không chứa Leader. |
| Không mở được trang bị nhà mạng chặn dù đã bật DoH | Nhà mạng chặn kết hợp DPI lọc gói SNI | Bật thêm nút **`SNI`** bên cạnh nút DoH trên cột `Vượt chặn ISP` (ở chế độ `Direct`). |
| Kiểm tra Proxy báo lỗi `SSRF` / `HTTP 403 Forbidden` | Proxy trỏ về IP nội bộ (`127.0.0.1`, `192.168.x.x`, `10.x.x.x`, `169.254.x.x`, `::1`) hoặc domain phân giải về dải IP riêng tư | Chỉ sử dụng Proxy có IP công cộng hợp lệ. |
| Bấm `Mở` nhưng hồ sơ không khởi động hoặc báo thiếu tệp thực thi | Chưa có `nyxium.exe` tại `..\nyxium-desktop\`, biến `NYXIUM_BROWSER_EXE` trỏ sai đường dẫn hoặc máy chưa cài trình duyệt nhân Chromium dự phòng (Chrome / Chromium / Brave / Edge) | Cài Google Chrome / Edge / Chromium hoặc đặt `nyxium.exe` vào `..\nyxium-desktop\` (hệ thống tự nhận ngay ở lần bấm `Mở` tiếp theo). Nếu mới sửa biến môi trường Windows `NYXIUM_BROWSER_EXE`, hãy khởi động lại `NyxiumManager.exe`. |

<a id="sec-11-2"></a>
### 11.2 Danh mục tài liệu kỹ thuật chuyên sâu

Nếu bạn muốn xem sâu hơn về kiến trúc mã nguồn, thuật toán chống phát hiện hoặc API/MCP tự động hóa:
- [ARCHITECTURE.md](ARCHITECTURE.md) — Kiến trúc 2 tầng C++20 & Control Plane, vòng đời phiên, SQLite WAL v5, 0 vòng phụ thuộc module và hàng đợi ưu tiên.
- [ANTIDETECT_PARITY.md](ANTIDETECT_PARITY.md) — Toán học Canvas/Audio/ClientRects, GPU Anchors, Text Buckets, `StockCostParity` và các cổng kiểm định parity.
- [CLI_AND_CONFIG_REFERENCE.md](CLI_AND_CONFIG_REFERENCE.md) — Toàn bộ các cờ `--nyx-*`, JSON Schema `NyxiumProfile`, bộ mã hóa cấu hình và thiết lập biến môi trường.
- [SECURITY_AND_ISOLATION.md](SECURITY_AND_ISOLATION.md) — Mô hình bảo mật SSRF IPv4/IPv6, chống DNS rebinding, Loopback Proxy Relay, `.nyxpack` AES-256-GCM và `HardenedCdpClient`.
- [API_AND_OPERATIONS.md](API_AND_OPERATIONS.md) — Tham chiếu HTTP API, Local API 14 endpoint (`/openapi.json` / `docs/local-api.openapi.json`), MCP 53 công cụ (`POST /mcp` & `agent/nyxium-mcp.mjs`), `NyxiumMcpGateway` và quy trình đóng gói `scripts/package_release.ps1` (gồm cả `Nyxium-ControlPlane-v<version>.zip`).
- [IOS_SIDELOAD_GUIDE.md](IOS_SIDELOAD_GUIDE.md) — Hướng dẫn tải `.ipa`/`.tipa` không cần Mac, phân quyền `Info.plist` không entitlement trả phí và sử dụng trọn bộ tính năng Nyxium iOS 17+.
