/** Static DOM skeleton for the Nyxium Control Center UI. */
export const DASHBOARD_BODY_HTML = `  <div class="app">
    <aside id="sidebar" class="sidebar">
      <div class="brandrow" data-window-drag="1">
        <div class="brand">
          <img class="brand-mark" src="/assets/logo.png" alt="Nyxium" />
          <span class="navlabel">Nyxium</span>
        </div>
        <span class="appversion">154.0</span>
        <button id="btn-rail-toggle" class="rail-toggle" type="button" title="Thu gọn thanh bên" aria-label="Thu gọn thanh bên"></button>
      </div>

      <div class="newrow">
        <button id="btn-new" class="btn primary newbtn" type="button" title="Tạo hồ sơ mới">
          <span id="ico-new-plus"></span>
          <span class="navlabel">Tạo hồ sơ</span>
        </button>
        <button id="btn-refresh" class="iconbtn" type="button" title="Làm mới danh sách" aria-label="Làm mới"></button>
      </div>

      <nav class="sidenav" id="sidenav" aria-label="Điều hướng chính">
        <div id="nav-indicator" class="nav-indicator" aria-hidden="true"></div>
        <button type="button" class="navitem active" data-nav="all" title="Tất cả hồ sơ">
          <span class="nav-ico" data-ico="layers"></span>
          <span class="navlabel">Tất cả hồ sơ</span>
          <span class="cnt" id="cnt-all">0</span>
        </button>
        <button type="button" class="navitem" data-nav="running" title="Đang chạy">
          <span class="nav-ico" data-ico="activity"></span>
          <span class="navlabel">Đang chạy</span>
          <span class="cnt" id="cnt-running">0</span>
        </button>
        <button type="button" class="navitem" data-nav="isp" title="Đang bật vượt chặn ISP">
          <span class="nav-ico" data-ico="globe"></span>
          <span class="navlabel">Vượt chặn ISP</span>
          <span class="cnt" id="cnt-isp">0</span>
        </button>
        <button type="button" class="navitem" data-nav="shield" title="Đang bật Nyxium Shield">
          <span class="nav-ico" data-ico="shield"></span>
          <span class="navlabel">Nyxium Shield</span>
          <span class="cnt" id="cnt-shield">0</span>
        </button>
        <button type="button" class="navitem" data-nav="proxies" title="Kiểm tra Proxy">
          <span class="nav-ico" data-ico="network"></span>
          <span class="navlabel">Kiểm tra Proxy</span>
          <span class="cnt" id="cnt-proxies">0</span>
        </button>
        <button type="button" class="navitem" data-nav="engine" title="Trình duyệt &amp; Mobile">
          <span class="nav-ico" data-ico="smartphone"></span>
          <span class="navlabel">Trình duyệt &amp; Mobile</span>
          <span class="cnt" id="cnt-engine">...</span>
        </button>

        <div class="sidegroup">
          <div class="sidehead">Nhóm hồ sơ</div>
          <div id="group-nav-list" class="grouplist"></div>
        </div>
      </nav>

      <div class="sidefoot">
        <div class="theme-seg" role="group" aria-label="Giao diện màu">
          <span id="theme-thumb" class="theme-thumb" aria-hidden="true"></span>
          <button type="button" data-theme-choice="system" title="Theo hệ thống">
            <span class="nav-ico" data-ico="monitor"></span>
            <span class="theme-label">Tự động</span>
          </button>
          <button type="button" data-theme-choice="light" title="Giao diện sáng">
            <span class="nav-ico" data-ico="sun"></span>
            <span class="theme-label">Sáng</span>
          </button>
          <button type="button" data-theme-choice="dark" title="Giao diện tối">
            <span class="nav-ico" data-ico="moon"></span>
            <span class="theme-label">Tối</span>
          </button>
        </div>
        <div class="foot-status">127.0.0.1:43180 · Cục bộ</div>
      </div>
    </aside>

    <main class="main">
      <header class="pagehead" data-window-drag="1">
        <div class="pagetitle-wrap">
          <h1 id="page-title">Tất cả hồ sơ</h1>
          <span id="page-sub" class="pagesub">0 hồ sơ</span>
        </div>
        <div class="pagehead-right">
          <div id="roster-head-controls" class="headactions">
            <div id="search-wrap" class="searchfield">
              <span id="ico-search" class="search-ico"></span>
              <input id="search-box" class="input" type="text" placeholder="Tìm hồ sơ..." aria-label="Tìm hồ sơ" />
              <span class="kbd">/</span>
              <button id="btn-search-clear" class="clear-btn" type="button" aria-label="Xóa tìm kiếm"></button>
            </div>
            <select id="filter-os" class="select" aria-label="Lọc theo hệ điều hành">
              <option value="">Tất cả hệ điều hành</option>
              <option value="windows">Windows</option>
              <option value="macos">macOS</option>
              <option value="linux">Linux</option>
            </select>
            <button id="btn-new-from-template" class="btn sm" type="button" title="Tạo từ mẫu">Tạo từ mẫu</button>
            <button id="btn-import-pack" class="btn sm" type="button" title="Nhập tệp .nyxpack">Nhập .nyxpack</button>
            <button id="btn-sync-toggle" class="btn sm" type="button" title="Đồng bộ cửa sổ">Đồng bộ</button>
            <button id="btn-cmd-palette" class="btn sm" type="button" title="Bảng lệnh nhanh">Ctrl+K</button>
            <button id="btn-autopoll" class="iconbtn on" type="button" title="Tự động cập nhật mỗi 4 giây" aria-label="Tự động cập nhật"></button>
          </div>
          <div id="win-controls" class="win-controls" aria-label="Điều khiển cửa sổ">
            <button id="btn-win-min" class="win-btn" type="button" title="Thu nhỏ" aria-label="Thu nhỏ cửa sổ"></button>
            <button id="btn-win-max" class="win-btn" type="button" title="Phóng to" aria-label="Phóng to cửa sổ"></button>
            <button id="btn-win-close" class="win-btn close" type="button" title="Đóng" aria-label="Đóng cửa sổ"></button>
          </div>
        </div>
      </header>

      <div id="bulk-bar" class="bulkbar">
        <strong id="bulk-count">0 đã chọn</strong>
        <button id="btn-bulk-launch" class="btn sm primary" type="button">Mở</button>
        <button id="btn-bulk-stop" class="btn sm danger" type="button">Dừng</button>
        <span class="vsep"></span>
        <button id="btn-bulk-shield" class="btn sm" type="button">Bật Shield</button>
        <button id="btn-bulk-doh" class="btn sm" type="button">Bật DoH 1.1.1.1</button>
        <button id="btn-bulk-clear" class="btn sm" type="button">Bỏ chọn</button>
      </div>

      <div id="sync-bar" class="syncbar">
        <span style="font-weight:600; color:var(--ink);">Đồng bộ cửa sổ</span>
        <select id="sync-leader" class="select" style="height:26px;" aria-label="Cửa sổ chính (Leader)"></select>
        <div id="sync-followers" class="inline-row" style="gap:6px;"></div>
        <span class="mono" style="color:var(--muted);">Jitter ms:</span>
        <input id="sync-jitter-min" class="input mono" style="width:62px; height:26px;" type="number" min="0" max="2000" value="15" />
        <input id="sync-jitter-max" class="input mono" style="width:62px; height:26px;" type="number" min="0" max="2000" value="65" />
        <button id="btn-sync-start" class="btn sm primary" type="button">Bắt đầu đồng bộ</button>
        <button id="btn-sync-stop" class="btn sm danger" type="button">Dừng đồng bộ</button>
        <input id="sync-nav-url" class="input mono" style="width:190px; height:26px;" type="text" placeholder="https://example.com" />
        <button id="btn-sync-nav" class="btn sm" type="button">Đẩy URL</button>
        <span id="sync-status-badge" class="chip-quiet">Đang tắt</span>
      </div>

      <div class="view-stage">
        <section id="view-roster" class="workspace view-layer is-active">
          <div id="table-wrap" class="tablewrap">
            <table class="roster-table">
              <thead>
                <tr>
                  <th class="col-chk"><input id="chk-all" class="chk" type="checkbox" aria-label="Chọn tất cả" /></th>
                  <th class="col-no sortable" data-sort="customNo">#</th>
                  <th class="col-name sortable" data-sort="name">Hồ sơ</th>
                  <th class="col-group sortable" data-sort="group">Nhóm</th>
                  <th class="col-proxy sortable" data-sort="proxy">Proxy</th>
                  <th class="col-isp">Vượt chặn ISP</th>
                  <th class="col-shield">Nyxium Shield</th>
                  <th class="col-action">Thao tác</th>
                </tr>
              </thead>
              <tbody id="roster-body"></tbody>
            </table>
            <div id="roster-empty" class="empty-layer" aria-live="polite"></div>
          </div>
        </section>

        <section id="view-proxies" class="workbench view-layer">
          <div class="wb-section">
            <h2>Kiểm tra &amp; Tách chuỗi Proxy (SSRF Guard + TCP Probe)</h2>
            <div class="field">
              <label for="wb-proxy-raw">Chuỗi Proxy (hỗ trợ protocol://user:pass@host:port hoặc host:port:user:pass)</label>
              <div class="inline-row">
                <input id="wb-proxy-raw" class="input" style="flex:1; min-width:240px;" type="text" placeholder="socks5://user:pass@203.0.113.10:1080" />
                <button id="btn-wb-parse-check" class="btn primary" type="button">Tách &amp; Kiểm tra</button>
              </div>
            </div>
            <div id="wb-check-result" class="banner-result"></div>
          </div>

          <div class="wb-section">
            <h2>Kho Proxy tập trung (Nhập hàng loạt &amp; Kiểm tra GeoIP)</h2>
            <div class="field">
              <label for="wb-proxy-bulk">Dán danh sách Proxy (mỗi dòng 1 proxy)</label>
              <textarea id="wb-proxy-bulk" class="textarea" rows="3" placeholder="socks5://user:pass@93.184.216.10:1080&#10;93.184.216.11:8080:user:pass"></textarea>
            </div>
            <div class="inline-row">
              <button id="btn-bulk-proxy" class="btn primary" type="button">Nhập vào Kho Proxy</button>
              <button id="btn-pool-check-batch" class="btn" type="button">Kiểm tra GeoIP hàng loạt</button>
            </div>
            <div id="wb-pool-result" class="banner-result mono"></div>
            <div id="wb-dup-warnings" class="banner-result" style="border-color:var(--warn-line); background:var(--warn-soft); color:var(--warn-ink);"></div>
          </div>

          <div class="wb-section" style="padding:0; overflow:hidden;">
            <div style="padding:14px 18px; border-bottom:1px solid var(--line);">
              <h2 style="margin:0;">Danh sách Proxy trong kho</h2>
            </div>
            <div class="tablewrap" style="max-height:280px;">
              <table class="roster-table" style="min-width:640px;">
                <thead>
                  <tr>
                    <th style="width:90px;">Giao thức</th>
                    <th>Địa chỉ (ẩn mật khẩu)</th>
                    <th style="width:170px;">Quốc gia / IP</th>
                    <th style="width:160px; text-align:right; padding-right:16px;">Thao tác</th>
                  </tr>
                </thead>
                <tbody id="wb-pool-body"></tbody>
              </table>
            </div>
          </div>

          <div class="wb-section" style="padding:0; overflow:hidden;">
            <div style="padding:14px 18px; border-bottom:1px solid var(--line);">
              <h2 style="margin:0;">Proxy đang gắn theo hồ sơ &amp; Khớp múi giờ</h2>
            </div>
            <div class="tablewrap" style="max-height:420px;">
              <table class="roster-table" style="min-width:680px;">
                <thead>
                  <tr>
                    <th style="width:250px;">Hồ sơ</th>
                    <th style="width:90px;">Giao thức</th>
                    <th>Địa chỉ (ẩn mật khẩu)</th>
                    <th style="width:220px; text-align:right; padding-right:16px;">Kiểm tra &amp; Khớp GeoIP</th>
                  </tr>
                </thead>
                <tbody id="wb-proxy-body"></tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="view-engine" class="workbench view-layer">
          <div class="wb-section">
            <div class="engine-head">
              <h2>Trình duyệt trên máy</h2>
              <button id="btn-engine-check" class="btn sm" type="button">Kiểm tra lại</button>
            </div>
            <div id="engine-status-banner" class="banner-result">Đang kiểm tra trình duyệt trên máy...</div>
            <div id="engine-meta" class="engine-meta"></div>
            <div id="engine-candidates" class="engine-candidates"></div>
            <div id="engine-preferred-row" class="inline-row" style="margin-top:10px; display:none;">
              <span id="engine-preferred-label" class="engine-meta"></span>
              <button id="btn-engine-clear" class="btn sm" type="button">Bỏ chọn engine đã lưu</button>
            </div>
          </div>

          <div class="wb-section">
            <div class="engine-head">
              <h2>Tải trình duyệt Nyxium bản mới nhất đã build</h2>
              <button id="btn-engine-open-releases" class="btn sm" type="button">Mở trang Releases</button>
            </div>
            <div id="engine-release-info" class="engine-meta">Đang kiểm tra bản phát hành...</div>
            <div class="inline-row" style="margin-top:10px;">
              <button id="btn-engine-download-latest" class="btn primary" type="button">Tải bản mới nhất</button>
            </div>
            <div class="field" style="margin-top:12px;">
              <label for="engine-custom-url">Hoặc dán URL trực tiếp tới gói .zip của engine (https)</label>
              <div class="inline-row">
                <input id="engine-custom-url" class="input mono" style="flex:1; min-width:240px;" type="text" placeholder="https://github.com/.../NyxiumEngine-win-x64.zip" />
                <button id="btn-engine-download-url" class="btn" type="button">Tải từ URL</button>
              </div>
            </div>
            <div id="engine-download-progress" class="engine-progress-wrap" style="display:none;">
              <div class="progress-track"><div id="engine-progress-bar" class="progress-bar"></div></div>
              <div id="engine-download-status" class="banner-result mono"></div>
            </div>
          </div>

          <div class="wb-section">
            <div class="engine-head">
              <h2>Nyxium Mobile (iPhone / iPad)</h2>
              <button id="btn-mobile-refresh" class="btn sm" type="button">Làm mới</button>
            </div>
            <div id="mobile-status-meta" class="engine-meta">Đang tải thông tin bản mobile...</div>
            <div id="mobile-links" class="engine-link-grid"></div>
            <div class="field" style="margin-top:14px;">
              <label for="mobile-profile-select">Chuyển hồ sơ sang iPhone qua LAN (QR dùng một lần, mã hóa AES-256-GCM)</label>
              <div class="inline-row">
                <select id="mobile-profile-select" class="select" aria-label="Chọn hồ sơ để chia sẻ qua LAN"></select>
                <button id="btn-mobile-share-lan" class="btn primary" type="button">Tạo mã QR LAN</button>
                <button id="btn-mobile-copy-lan" class="btn" type="button">Sao chép địa chỉ LAN</button>
              </div>
              <div id="mobile-lan-info" class="engine-meta mono"></div>
            </div>
            <div id="mobile-transfer-info" class="engine-meta"></div>
          </div>
        </section>
      </div>

      <footer class="statusbar">
        <div class="status-group">
          <span class="stat-item"><span class="dot-live"></span>Đang chạy <b id="st-running">0</b></span>
          <span class="stat-item">Tổng hồ sơ <b id="st-total">0</b></span>
          <span class="stat-item">Shield đã chặn <b id="st-blocked">0</b></span>
          <span class="stat-item">DoH <b id="st-doh">0</b> · SNI-Split <b id="st-sni">0</b></span>
        </div>
        <div class="status-right">
          <span class="mono" style="color:var(--faint);">Engine 154.0.8037.57-nyx.1</span>
          <span class="kbd">/</span>
        </div>
      </footer>
    </main>
  </div>

  <!-- Right Slide-Over Drawer -->
  <div id="drawer-backdrop" class="drawer-backdrop">
    <div id="drawer-panel" class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
      <div class="drawer-head">
        <div>
          <h2 id="drawer-title">Tạo hồ sơ mới</h2>
          <div id="drawer-sub" class="drawer-sub">Hồ sơ trình duyệt cô lập cục bộ</div>
        </div>
        <button id="btn-close-drawer" class="iconbtn sm" type="button" aria-label="Đóng"></button>
      </div>

      <div class="tabs" id="drawer-tabs">
        <span id="tab-indicator" class="tab-indicator" aria-hidden="true"></span>
        <button type="button" class="tab-btn active" data-tab="tab-fp">Hồ sơ &amp; Vân tay</button>
        <button type="button" class="tab-btn" data-tab="tab-proxy">Proxy</button>
        <button type="button" class="tab-btn" data-tab="tab-shield">Shield &amp; Vượt chặn</button>
        <button type="button" class="tab-btn" data-tab="tab-privacy">Riêng tư</button>
        <button type="button" class="tab-btn" data-tab="tab-data">Dữ liệu &amp; Sync</button>
      </div>

      <div class="drawer-body">
        <div id="tab-fp" class="tab-pane active">
          <div id="edit-identity-box" class="group-box" style="display:none;">
            <div class="inline-row" style="justify-content:space-between;">
              <div>
                <div class="group-title" style="margin-bottom:2px;">Danh tính phần cứng hiện tại</div>
                <div id="edit-identity-meta" class="mono" style="color:var(--muted);">Seed #—</div>
              </div>
              <button id="btn-drawer-new-id" class="btn sm" type="button">Đổi danh tính mới</button>
            </div>
          </div>

          <div class="form-grid">
            <div class="field full">
              <label for="f-name">Tên hồ sơ</label>
              <input id="f-name" class="input" type="text" placeholder="Workstation US 01" />
            </div>
            <div class="field full">
              <label for="f-id">Profile ID (chỉ A-Z, 0-9, _ , -)</label>
              <div class="inline-row">
                <input id="f-id" class="input mono" style="flex:1;" type="text" placeholder="Tự động sinh an toàn NTFS/URL" />
                <button id="btn-gen-id" class="btn sm" type="button">Tạo lại ID</button>
              </div>
            </div>
            <div class="field">
              <label for="f-custom-no">Số thứ tự (#)</label>
              <input id="f-custom-no" class="input mono" type="text" placeholder="1" />
            </div>
            <div class="field">
              <label for="f-group">Nhóm (Group)</label>
              <input id="f-group" class="input" type="text" placeholder="Default" />
            </div>
            <div class="field">
              <label for="f-os">Hệ điều hành</label>
              <select id="f-os" class="select">
                <option value="windows">Windows</option>
                <option value="macos">macOS</option>
                <option value="linux">Linux</option>
              </select>
            </div>
            <div class="field">
              <label for="f-country">Quốc gia &amp; Múi giờ</label>
              <select id="f-country" class="select">
                <option value="US">US (en-US / America/New_York)</option>
                <option value="VN">VN (vi-VN / Asia/Ho_Chi_Minh)</option>
                <option value="GB">GB (en-GB / Europe/London)</option>
                <option value="DE">DE (de-DE / Europe/Berlin)</option>
                <option value="FR">FR (fr-FR / Europe/Paris)</option>
                <option value="SG">SG (en-SG / Asia/Singapore)</option>
                <option value="JP">JP (ja-JP / Asia/Tokyo)</option>
                <option value="KR">KR (ko-KR / Asia/Seoul)</option>
                <option value="AU">AU (en-AU / Australia/Sydney)</option>
                <option value="CA">CA (en-CA / America/Toronto)</option>
              </select>
            </div>
            <div class="field">
              <label for="f-noise">Chiến lược Canvas / Audio</label>
              <select id="f-noise" class="select">
                <option value="zero-pixel-noise">Zero Pixel Noise (Chuẩn bit, khuyến nghị)</option>
                <option value="noise-pro">Noise Pro (Bất đối xứng)</option>
                <option value="noise-brave">Noise Brave (64-bit LFSR)</option>
              </select>
            </div>
            <div class="field">
              <label for="f-webrtc">Chính sách WebRTC</label>
              <select id="f-webrtc" class="select">
                <option value="disable_non_proxied_udp">disable_non_proxied_udp</option>
                <option value="default_public_interface_only">default_public_interface_only</option>
              </select>
            </div>
          </div>
        </div>

        <div id="tab-proxy" class="tab-pane">
          <div class="field">
            <label for="f-proxy-paste">Dán nhanh chuỗi Proxy (http/https/socks5://user:pass@host:port hoặc host:port:user:pass)</label>
            <div class="inline-row">
              <input id="f-proxy-paste" class="input mono" style="flex:1;" type="text" placeholder="socks5://user:pass@203.0.113.10:1080" />
              <button id="btn-parse-proxy" class="btn sm" type="button">Tách chuỗi</button>
            </div>
          </div>

          <div class="form-grid">
            <div class="field">
              <label for="f-proxy-mode">Chế độ mạng</label>
              <select id="f-proxy-mode" class="select">
                <option value="direct">Trực tiếp (Direct qua Nyxium Relay)</option>
                <option value="http">HTTP Proxy</option>
                <option value="https">HTTPS Proxy</option>
                <option value="socks5">SOCKS5 Proxy</option>
              </select>
            </div>
            <div class="field">
              <label for="f-proxy-port">Port</label>
              <input id="f-proxy-port" class="input mono" type="number" min="1" max="65535" placeholder="1080" />
            </div>
            <div class="field full">
              <label for="f-proxy-host">Host / IP</label>
              <input id="f-proxy-host" class="input mono" type="text" placeholder="203.0.113.10" />
            </div>
            <div class="field">
              <label for="f-proxy-user">Username (tùy chọn)</label>
              <input id="f-proxy-user" class="input" type="text" autocomplete="off" />
            </div>
            <div class="field">
              <label for="f-proxy-pass">Password (tùy chọn)</label>
              <input id="f-proxy-pass" class="input" type="password" autocomplete="new-password" placeholder="Để trống nếu giữ nguyên" />
            </div>
            <div class="field full">
              <label for="f-proxy-rot">Rotation URL (tùy chọn)</label>
              <input id="f-proxy-rot" class="input mono" type="text" placeholder="https://api.example/rotate?id=..." />
            </div>
          </div>

          <label class="switch-row">
            <span class="switch-meta"><span>Xóa mật khẩu proxy đã lưu</span></span>
            <input id="f-clear-pass" class="switch" type="checkbox" />
          </label>

          <div class="inline-row" style="margin-top:10px;">
            <button id="btn-check-proxy" class="btn sm" type="button">Kiểm tra kết nối Proxy</button>
            <button id="btn-align-geoip" class="btn sm" type="button">Khớp múi giờ/ngôn ngữ theo IP</button>
          </div>
          <div id="proxy-check-out" class="banner-result mono"></div>
        </div>

        <div id="tab-shield" class="tab-pane">
          <div class="group-box">
            <div class="group-title">Nyxium Shield (Chặn quảng cáo &amp; theo dõi)</div>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Bật bộ lọc tên miền ngay ở tầng Relay</span>
                <small>Áp dụng tức thời không cần khởi động lại trình duyệt</small>
              </span>
              <input id="f-ad-enabled" class="switch" type="checkbox" />
            </label>
            <div class="form-grid" style="margin-top:10px;">
              <div class="field">
                <label for="f-ad-level">Mức độ lọc</label>
                <select id="f-ad-level" class="select">
                  <option value="standard">Standard (Quảng cáo + Popunder)</option>
                  <option value="strict">Strict (+ Telemetry &amp; Replay)</option>
                </select>
              </div>
              <div class="field">
                <label for="f-cookie-days">Tuổi Cookie tối đa (ngày)</label>
                <input id="f-cookie-days" class="input mono" type="number" min="1" max="400" value="400" />
              </div>
            </div>
            <div class="field" style="margin-bottom:0;">
              <label for="f-ad-custom">Tên miền chặn thêm (mỗi dòng 1 domain, tối đa 200)</label>
              <textarea id="f-ad-custom" class="textarea" rows="3" placeholder="ads.example.com&#10;tracker.example.net"></textarea>
            </div>
          </div>

          <div class="group-box">
            <div class="group-title">Vượt chặn nhà mạng (ISP Bypass)</div>
            <div class="form-grid">
              <div class="field">
                <label for="f-doh-mode">Secure DNS (DoH qua IP trực tiếp)</label>
                <select id="f-doh-mode" class="select">
                  <option value="off">Tắt (DNS hệ thống)</option>
                  <option value="cloudflare">Cloudflare (1.1.1.1)</option>
                  <option value="google">Google (8.8.8.8)</option>
                  <option value="quad9">Quad9 (9.9.9.9)</option>
                  <option value="custom">Tùy chỉnh HTTPS DoH</option>
                </select>
              </div>
              <div class="field">
                <label for="f-doh-custom">Custom DoH URL (HTTPS)</label>
                <input id="f-doh-custom" class="input mono" type="text" placeholder="https://dns.quad9.net/dns-query" />
              </div>
            </div>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Phân mảnh gói TLS ClientHello SNI</span>
                <small>Tách gói TLS khởi tạo vượt chặn DPI khi chạy trực tiếp</small>
              </span>
              <input id="f-tls-frag" class="switch" type="checkbox" />
            </label>
            <div class="field" style="margin-top:8px; margin-bottom:0; max-width:200px;">
              <label for="f-tls-frag-size">Kích thước mảnh đầu (1–64 bytes)</label>
              <input id="f-tls-frag-size" class="input mono" type="number" min="1" max="64" value="2" />
            </div>
          </div>

          <div class="group-box" style="margin-bottom:0;">
            <div class="group-title">Cô lập trình duyệt &amp; Chính sách</div>
            <div class="form-grid">
              <div class="field">
                <label for="f-popup">Popup Mode</label>
                <select id="f-popup" class="select">
                  <option value="block">block</option>
                  <option value="native">native</option>
                  <option value="allow">allow</option>
                </select>
              </div>
              <div class="field">
                <label for="f-clip">Clipboard Mode</label>
                <select id="f-clip" class="select">
                  <option value="isolate">isolate</option>
                  <option value="block">block</option>
                  <option value="native">native</option>
                </select>
              </div>
            </div>
            <label class="switch-row">
              <span>Ẩn DevTools / Inspector khỏi trang</span>
              <input id="f-hide-insp" class="switch" type="checkbox" checked />
            </label>
            <label class="switch-row">
              <span>Giả lập MachineGuid thiết bị</span>
              <input id="f-dis-mach" class="switch" type="checkbox" checked />
            </label>
            <label class="switch-row">
              <span>Tắt thanh AI Mode tích hợp</span>
              <input id="f-dis-ai" class="switch" type="checkbox" checked />
            </label>
          </div>
        </div>

        <div id="tab-privacy" class="tab-pane">
          <div class="group-box">
            <div class="group-title">Lá chắn quyền riêng tư &amp; Chống theo dõi</div>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Cắt tham số theo dõi URL</span>
                <small>Loại bỏ fbclid, gclid, utm_* khỏi liên kết điều hướng</small>
              </span>
              <input id="f-strip-params" class="switch" type="checkbox" checked />
            </label>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Chặn CNAME Cloaking (Direct + DoH)</span>
                <small>Phân giải và chặn CNAME trỏ tới tracker trong danh sách Shield</small>
              </span>
              <input id="f-cname-uncloak" class="switch" type="checkbox" checked />
            </label>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Ẩn banner Cookie tự động</span>
                <small>Chèn CSS ẩn hộp thoại đồng ý cookie phổ biến</small>
              </span>
              <input id="f-cookie-banners" class="switch" type="checkbox" checked />
            </label>
            <label class="switch-row">
              <span class="switch-meta">
                <span>Ép HTTPS-Only</span>
                <small>Tự động nâng cấp liên kết http:// sang https://</small>
              </span>
              <input id="f-https-only" class="switch" type="checkbox" />
            </label>
          </div>

          <div class="group-box">
            <div class="group-title">Luật Element Zapper (CSS)</div>
            <div class="form-grid">
              <div class="field" style="margin-bottom:6px;">
                <label for="f-zapper-host">Tên miền (* hoặc domain)</label>
                <input id="f-zapper-host" class="input mono" type="text" placeholder="example.com" />
              </div>
              <div class="field" style="margin-bottom:6px;">
                <label for="f-zapper-selector">CSS Selector cần ẩn</label>
                <input id="f-zapper-selector" class="input mono" type="text" placeholder=".promo-modal" />
              </div>
            </div>
            <button id="btn-add-zapper" class="btn sm" type="button">Thêm luật Zapper</button>
            <div id="zapper-list" class="list-compact"></div>
          </div>

          <div class="group-box" style="margin-bottom:0;">
            <div class="group-title">UserScripts theo hồ sơ</div>
            <div class="form-grid">
              <div class="field" style="margin-bottom:6px;">
                <label for="f-us-name">Tên Script</label>
                <input id="f-us-name" class="input" type="text" placeholder="Custom Helper" />
              </div>
              <div class="field" style="margin-bottom:6px;">
                <label for="f-us-match">Mẫu URL (Glob)</label>
                <input id="f-us-match" class="input mono" type="text" placeholder="https://example.com/*" />
              </div>
            </div>
            <div class="field" style="margin-bottom:6px;">
              <label for="f-us-runat">Thời điểm chạy</label>
              <select id="f-us-runat" class="select">
                <option value="document_idle">document_idle</option>
                <option value="document_start">document_start</option>
              </select>
            </div>
            <div class="field" style="margin-bottom:8px;">
              <label for="f-us-code">Mã JavaScript (cô lập, không truy cập API mở rộng)</label>
              <textarea id="f-us-code" class="textarea" rows="3" placeholder="console.log('ready');"></textarea>
            </div>
            <button id="btn-add-userscript" class="btn sm" type="button">Lưu UserScript</button>
            <div id="userscript-list" class="list-compact"></div>
          </div>
        </div>

        <div id="tab-data" class="tab-pane">
          <div class="group-box">
            <div class="group-title">Ghi chú &amp; Dấu trang (Bookmarks)</div>
            <div class="field" style="margin-bottom:8px;">
              <label for="f-notes">Ghi chú hồ sơ (tối đa 2000 ký tự)</label>
              <textarea id="f-notes" class="textarea" rows="2" placeholder="Ghi chú tài khoản, mục đích sử dụng..."></textarea>
            </div>
            <div class="form-grid">
              <div class="field" style="margin-bottom:6px;">
                <label for="f-bm-title">Tiêu đề Bookmark</label>
                <input id="f-bm-title" class="input" type="text" placeholder="Portal" />
              </div>
              <div class="field" style="margin-bottom:6px;">
                <label for="f-bm-url">URL (http/https)</label>
                <input id="f-bm-url" class="input mono" type="text" placeholder="https://example.com" />
              </div>
            </div>
            <button id="btn-add-bookmark" class="btn sm" type="button">Thêm Bookmark</button>
            <div id="bookmark-list" class="list-compact"></div>
          </div>

          <div class="group-box">
            <div class="group-title">Mẫu hồ sơ (Templates)</div>
            <div class="inline-row">
              <input id="f-tpl-name" class="input" style="flex:1;" type="text" placeholder="Tên mẫu mới từ cấu hình hiện tại" />
              <button id="btn-save-template" class="btn sm" type="button">Lưu thành mẫu</button>
            </div>
          </div>

          <div class="group-box">
            <div class="group-title">Xuất / Nhập Cookie (JSON &amp; Netscape)</div>
            <div class="inline-row" style="margin-bottom:8px;">
              <button id="btn-export-cookies-json" class="btn sm" type="button">Xuất JSON</button>
              <button id="btn-export-cookies-netscape" class="btn sm" type="button">Xuất Netscape</button>
              <button id="btn-import-cookies" class="btn sm primary" type="button">Nhập Cookie</button>
            </div>
            <textarea id="f-cookies-io" class="textarea" rows="3" placeholder="Dán JSON cookie array hoặc dòng Netscape 7 cột..."></textarea>
          </div>

          <div class="group-box" style="margin-bottom:0;">
            <div class="group-title">Làm ấm Cookie (Cookie Warm-up)</div>
            <div class="inline-row">
              <input id="f-warmup-sites" class="input mono" style="width:86px;" type="number" min="1" max="20" value="5" />
              <button id="btn-warmup-start" class="btn sm primary" type="button">Bắt đầu làm ấm</button>
              <button id="btn-warmup-stop" class="btn sm danger" type="button">Dừng</button>
              <span id="warmup-status-chip" class="chip-quiet">Chờ</span>
            </div>
          </div>
        </div>
      </div>

      <div class="drawer-foot">
        <button id="btn-cancel-drawer" class="btn" type="button">Hủy</button>
        <button id="btn-save-drawer" class="btn primary" type="button">Lưu hồ sơ</button>
      </div>
    </div>
  </div>

  <!-- Command Palette (Ctrl+K) -->
  <div id="command-palette" class="cmd-backdrop">
    <div class="cmd-card" role="dialog" aria-modal="true" aria-label="Bảng lệnh nhanh">
      <div class="cmd-head">
        <span id="ico-cmd-search" style="color:var(--muted);"></span>
        <input id="cmd-input" class="cmd-input" type="text" placeholder="Tìm hồ sơ hoặc gõ lệnh (Mở, Dừng, Đổi danh tính, Làm ấm, Xuất iOS)..." />
        <span class="kbd">Esc</span>
      </div>
      <div id="cmd-list" class="cmd-list"></div>
    </div>
  </div>

  <!-- LAN QR Share & .nyxpack Export Modal -->
  <div id="lan-qr-modal" class="modal-backdrop">
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="lan-modal-title">
      <div class="modal-head">
        <h3 id="lan-modal-title">Chuyển hồ sơ sang iOS (QR LAN &amp; .nyxpack)</h3>
        <button id="btn-close-lan-modal" class="iconbtn sm" type="button" aria-label="Đóng"></button>
      </div>
      <div class="modal-body">
        <div class="inline-row" style="justify-content:center; flex-direction:column; gap:10px; margin-bottom:14px;">
          <div id="lan-qr-svg" class="qr-frame"></div>
          <div class="inline-row">
            <span id="lan-ttl-countdown" class="chip-quiet mono">TTL 120s</span>
            <button id="btn-lan-copy-uri" class="btn sm" type="button">Sao chép URI</button>
            <button id="btn-lan-revoke" class="btn sm danger" type="button">Thu hồi liên kết</button>
          </div>
          <input id="lan-share-uri" class="input mono" style="width:100%;" type="text" readonly />
        </div>
        <div class="group-box" style="margin-bottom:0;">
          <div class="group-title">Tải xuống gói .nyxpack mã hóa AES-256-GCM</div>
          <div class="inline-row">
            <input id="pack-export-pass" class="input" style="flex:1;" type="password" placeholder="Mật khẩu bảo vệ (để trống = khóa ngẫu nhiên)" />
            <button id="btn-pack-download" class="btn sm primary" type="button">Tải .nyxpack</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Template & .nyxpack Import Modal -->
  <div id="pack-import-modal" class="modal-backdrop">
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="imp-modal-title">
      <div class="modal-head">
        <h3 id="imp-modal-title">Tạo từ mẫu &amp; Nhập .nyxpack</h3>
        <button id="btn-close-import-modal" class="iconbtn sm" type="button" aria-label="Đóng"></button>
      </div>
      <div class="modal-body">
        <div class="group-box">
          <div class="group-title">Tạo hồ sơ từ mẫu có sẵn</div>
          <div class="form-grid">
            <div class="field" style="margin-bottom:8px;">
              <label for="tpl-modal-select">Chọn mẫu</label>
              <select id="tpl-modal-select" class="select"></select>
            </div>
            <div class="field" style="margin-bottom:8px;">
              <label for="tpl-modal-name">Tên hồ sơ mới</label>
              <input id="tpl-modal-name" class="input" type="text" placeholder="Hồ sơ từ mẫu" />
            </div>
          </div>
          <button id="btn-tpl-create-profile" class="btn sm primary" type="button">Tạo từ mẫu</button>
        </div>

        <div class="group-box" style="margin-bottom:0;">
          <div class="group-title">Nhập tệp .nyxpack</div>
          <div class="field" style="margin-bottom:8px;">
            <label for="pack-import-file">Chọn tệp .nyxpack hoặc dán JSON bên dưới</label>
            <input id="pack-import-file" class="input" style="padding-top:4px;" type="file" accept=".nyxpack,.json" />
          </div>
          <div class="field" style="margin-bottom:8px;">
            <textarea id="pack-import-json" class="textarea" rows="3" placeholder='{"v":1,"alg":"AES-256-GCM",...}'></textarea>
          </div>
          <div class="form-grid">
            <div class="field" style="margin-bottom:8px;">
              <label for="pack-import-pass">Mật khẩu giải mã (hoặc Key Base64Url)</label>
              <input id="pack-import-pass" class="input" type="password" placeholder="Passphrase hoặc raw key" />
            </div>
            <div class="field" style="margin-bottom:8px;">
              <label for="pack-import-name">Tên mới (tùy chọn)</label>
              <input id="pack-import-name" class="input" type="text" placeholder="Giữ nguyên tên gốc" />
            </div>
          </div>
          <button id="btn-pack-import-submit" class="btn sm primary" type="button">Giải mã &amp; Nhập hồ sơ</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Custom Confirm Dialog -->
  <div id="confirm-backdrop" class="confirm-backdrop">
    <div class="confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
      <div class="confirm-body">
        <h3 id="confirm-title">Xác nhận thao tác</h3>
        <p id="confirm-desc"></p>
      </div>
      <div class="confirm-foot">
        <button id="btn-confirm-cancel" class="btn" type="button">Hủy</button>
        <button id="btn-confirm-ok" class="btn primary" type="button">Xác nhận</button>
      </div>
    </div>
  </div>

  <!-- Floating Anchor Popover -->
  <div id="floating-popover" class="popover" role="menu"></div>

  <div id="toast" class="toast" role="status" aria-live="polite"></div>
`;
