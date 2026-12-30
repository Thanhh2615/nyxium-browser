/** Additional markup fragments for full feature parity views, drawer fields, and modals. */

export const PARITY_SIDEBAR_NAV_HTML = `
        <button type="button" class="navitem" data-nav="scripts" title="Scripts Playwright &amp; Scheduler">
          <span class="nav-ico" data-ico="play"></span>
          <span class="navlabel" data-i18n="nav.scripts">Scripts &amp; Lịch</span>
          <span class="cnt" id="cnt-scripts">0</span>
        </button>
        <button type="button" class="navitem" data-nav="extensions" title="Tiện ích mở rộng Chrome &amp; Firefox">
          <span class="nav-ico" data-ico="layers"></span>
          <span class="navlabel" data-i18n="nav.extensions">Tiện ích mở rộng</span>
          <span class="cnt" id="cnt-extensions">0</span>
        </button>
        <button type="button" class="navitem" data-nav="agent" title="AI Agent &amp; MCP (53 tools)">
          <span class="nav-ico" data-ico="cpu"></span>
          <span class="navlabel" data-i18n="nav.agent">AI Agent &amp; MCP</span>
          <span class="cnt" id="cnt-agent">53</span>
        </button>
`;

export const PARITY_SIDEBAR_FOLDERS_HTML = `
        <div class="sidegroup">
          <div class="sidehead-row">
            <div class="sidehead">Thư mục</div>
            <button id="btn-folder-add" class="sidehead-btn" type="button" title="Tạo thư mục mới">+ Thêm</button>
          </div>
          <div id="folder-nav-list" class="grouplist"></div>
        </div>
`;

export const PARITY_VIEWS_HTML = `
        <section id="view-agent" class="workbench view-layer">
          <div class="wb-container">
            <div class="wb-grid-2">
              <div class="wb-section">
                <div class="engine-head">
                  <h2>Máy chủ AI Agent MCP (53 công cụ)</h2>
                  <button id="btn-agent-refresh" class="btn sm" type="button">Làm mới</button>
                </div>
                <div class="wb-section-stack">
                  <div id="agent-mcp-summary" class="banner-result show mono" style="margin-top:0;">Đang tải thông tin MCP...</div>
                  <div class="field" style="flex:1; display:flex; flex-direction:column;">
                    <label for="agent-mcp-config">Cấu hình kết nối MCP (stdio + Streamable HTTP /mcp)</label>
                    <textarea id="agent-mcp-config" class="textarea mono" style="flex:1; min-height:148px;" rows="7" readonly></textarea>
                  </div>
                </div>
                <div class="inline-row card-foot-push">
                  <button id="btn-agent-copy-config" class="btn primary" type="button">Sao chép cấu hình MCP</button>
                  <button id="btn-agent-copy-http" class="btn" type="button">Sao chép URL /mcp</button>
                </div>
              </div>

              <div class="wb-section">
                <div class="engine-head">
                  <h2>Két bí mật cho Agent &amp; Script (AES-256-GCM)</h2>
                </div>
                <div class="wb-section-stack">
                  <div class="form-grid">
                    <div class="field">
                      <label for="agent-sec-name">Tên bí mật</label>
                      <input id="agent-sec-name" class="input mono" type="text" placeholder="OPENAI_API_KEY" />
                    </div>
                    <div class="field">
                      <label for="agent-sec-val">Giá trị bí mật</label>
                      <input id="agent-sec-val" class="input" type="password" placeholder="Nhập giá trị bí mật" />
                    </div>
                    <div class="field full">
                      <label for="agent-sec-desc">Mô tả (tùy chọn)</label>
                      <input id="agent-sec-desc" class="input" type="text" placeholder="Dùng cho kịch bản tự động..." />
                    </div>
                  </div>
                  <div id="agent-sec-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                </div>
                <div class="inline-row card-foot-push">
                  <button id="btn-agent-sec-save" class="btn primary" type="button">Lưu bí mật</button>
                </div>
              </div>
            </div>

            <div class="wb-section">
              <div class="engine-head">
                <div class="inline-row" style="gap:10px;">
                  <h2>Danh sách công cụ MCP</h2>
                  <span id="agent-tools-count" class="chip-quiet mono"></span>
                </div>
                <div class="inline-row">
                  <input id="agent-tool-search" class="input" style="width:210px;" type="text" placeholder="Lọc tên công cụ..." aria-label="Lọc tên công cụ MCP" />
                  <div id="agent-tool-filter" class="wb-subtabs" role="tablist" aria-label="Nhóm công cụ MCP">
                    <button type="button" class="wb-subtab active" data-tool-group="all">Tất cả (53)</button>
                    <button type="button" class="wb-subtab" data-tool-group="nyxium">Nyxium (22)</button>
                    <button type="button" class="wb-subtab" data-tool-group="playwright">Playwright (31)</button>
                  </div>
                </div>
              </div>
              <div id="agent-tools-grid" class="parity-pill-grid"></div>
            </div>
          </div>
        </section>

        <section id="view-scripts" class="workbench view-layer">
          <div class="wb-container">
            <div class="wb-toolbar-row">
              <div id="scripts-subtabs" class="wb-subtabs" role="tablist" aria-label="Phân mục Scripts">
                <button type="button" class="wb-subtab active" role="tab" aria-selected="true" data-subtab="scripts-tab-editor">Trình soạn &amp; Thư viện</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="scripts-tab-runs">Lịch sử chạy &amp; Log</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="scripts-tab-schedules">Lịch định kỳ &amp; On-Open</button>
              </div>
              <button id="btn-scripts-refresh" class="btn sm" type="button">Làm mới</button>
            </div>

            <div id="scripts-tab-editor" class="wb-subpane active">
              <div class="wb-grid-ide">
                <div class="wb-section">
                  <div class="engine-head">
                    <h2>Thư viện Script</h2>
                    <button id="btn-script-new" class="btn sm" type="button">+ Mới</button>
                  </div>
                  <div id="scripts-list" class="list-compact" style="margin-top:0; flex:1; max-height:440px; overflow-y:auto;"></div>
                </div>

                <div class="wb-section">
                  <div class="engine-head">
                    <h2>Trình soạn Playwright (JavaScript / Python)</h2>
                  </div>
                  <div class="wb-section-stack">
                    <div class="form-grid">
                      <div class="field">
                        <label for="scr-name">Tên Script</label>
                        <input id="scr-name" class="input" type="text" placeholder="Kiểm tra đăng nhập" />
                      </div>
                      <div class="field">
                        <label for="scr-lang">Ngôn ngữ</label>
                        <select id="scr-lang" class="select">
                          <option value="javascript">JavaScript (Playwright)</option>
                          <option value="python">Python (Playwright)</option>
                        </select>
                      </div>
                      <div class="field full">
                        <label for="scr-desc">Mô tả</label>
                        <input id="scr-desc" class="input" type="text" placeholder="Mô tả ngắn gọn chức năng script" />
                      </div>
                    </div>
                    <div class="field" style="flex:1; display:flex; flex-direction:column;">
                      <label for="scr-source">Mã nguồn</label>
                      <textarea id="scr-source" class="textarea mono" style="flex:1; min-height:200px;" rows="10" placeholder="export default async function ({ page, profile, log }) { log(profile.name); }"></textarea>
                    </div>
                  </div>
                  <div class="inline-row card-foot-push" style="justify-content:space-between;">
                    <button id="btn-scr-delete" class="btn danger" type="button">Xóa Script</button>
                    <div class="inline-row">
                      <button id="btn-scr-run-selected" class="btn" type="button">Chạy thử ngay</button>
                      <button id="btn-scr-save" class="btn primary" type="button">Lưu Script</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div id="scripts-tab-runs" class="wb-subpane">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <div class="engine-head">
                    <h2>Chạy đa hồ sơ</h2>
                    <button id="btn-scr-stop-all" class="btn sm danger" type="button">Dừng tất cả</button>
                  </div>
                  <div class="wb-section-stack">
                    <div class="form-grid">
                      <div class="field">
                        <label for="scr-run-script">Chọn Script</label>
                        <select id="scr-run-script" class="select"></select>
                      </div>
                      <div class="field">
                        <label for="scr-run-profiles">Profile IDs (phẩy; trống = đang chọn)</label>
                        <input id="scr-run-profiles" class="input mono" type="text" placeholder="nyx_default_us" />
                      </div>
                    </div>
                    <div id="scripts-runs-list" class="list-compact" style="margin-top:0; flex:1; max-height:240px; overflow-y:auto;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-scr-launch" class="btn primary" type="button">Chạy ngay</button>
                  </div>
                </div>
                <div class="wb-section">
                  <div class="engine-head">
                    <h2>Log chạy trực tiếp</h2>
                    <button id="btn-scr-log-refresh" class="btn sm" type="button">Tải log</button>
                  </div>
                  <pre id="scr-live-log" class="update-notes mono" style="flex:1; min-height:260px; margin:0;">Chọn một lượt chạy để xem log trực tiếp.</pre>
                </div>
              </div>
            </div>

            <div id="scripts-tab-schedules" class="wb-subpane">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <h2>Tạo lịch chạy định kỳ</h2>
                  <div class="wb-section-stack">
                    <div class="form-grid">
                      <div class="field">
                        <label for="sch-name">Tên lịch</label>
                        <input id="sch-name" class="input" type="text" placeholder="Làm ấm sáng hàng ngày" />
                      </div>
                      <div class="field">
                        <label for="sch-script">Script</label>
                        <select id="sch-script" class="select"></select>
                      </div>
                      <div class="field">
                        <label for="sch-hours">Mỗi N giờ (everyHours)</label>
                        <input id="sch-hours" class="input mono" type="number" min="1" max="168" placeholder="6" />
                      </div>
                      <div class="field">
                        <label for="sch-daily">Hoặc giờ cố định (HH:MM)</label>
                        <input id="sch-daily" class="input mono" type="text" placeholder="09:00" />
                      </div>
                      <div class="field full">
                        <label for="sch-profiles">Profile IDs (cách nhau dấu phẩy)</label>
                        <input id="sch-profiles" class="input mono" type="text" placeholder="nyx_default_us" />
                      </div>
                    </div>
                    <div id="schedules-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-sch-save" class="btn primary" type="button">Lưu lịch chạy</button>
                    <button id="btn-sch-tick" class="btn" type="button">Kích hoạt lịch đến hạn</button>
                  </div>
                </div>

                <div class="wb-section">
                  <h2>Tự động chạy khi mở hồ sơ (On-Open)</h2>
                  <div class="wb-section-stack">
                    <div class="form-grid">
                      <div class="field">
                        <label for="onopen-profile">Hồ sơ</label>
                        <select id="onopen-profile" class="select"></select>
                      </div>
                      <div class="field">
                        <label for="onopen-script">Script chạy khi mở</label>
                        <select id="onopen-script" class="select"></select>
                      </div>
                    </div>
                    <div id="onopen-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-onopen-save" class="btn primary" type="button">Gắn On-Open Script</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="view-extensions" class="workbench view-layer">
          <div class="wb-container">
            <div class="wb-grid-2">
              <div class="wb-section">
                <h2>Cài từ Chrome Web Store hoặc Mozilla AMO</h2>
                <div class="wb-section-stack">
                  <div class="field">
                    <label for="ext-webstore-url">URL Chrome Web Store hoặc ID 32 ký tự</label>
                    <div class="inline-row">
                      <input id="ext-webstore-url" class="input mono input-grow" type="text" placeholder="https://chromewebstore.google.com/detail/..." />
                      <button id="btn-ext-webstore" class="btn primary" type="button">Cài CWS</button>
                    </div>
                  </div>
                  <div class="field">
                    <label for="ext-amo-url">URL tiện ích Firefox (addons.mozilla.org)</label>
                    <div class="inline-row">
                      <input id="ext-amo-url" class="input mono input-grow" type="text" placeholder="https://addons.mozilla.org/en-US/firefox/addon/..." />
                      <button id="btn-ext-amo" class="btn" type="button">Cài AMO</button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="wb-section">
                <h2>Tải lên gói tiện ích (.zip / .crx / .xpi)</h2>
                <div class="wb-section-stack">
                  <div class="field">
                    <label for="ext-file-input">Chọn tệp ZIP, CRX hoặc XPI đã ký</label>
                    <div class="file-picker">
                      <input id="ext-file-input" class="file-picker-input" type="file" accept=".zip,.crx,.xpi" />
                      <label for="ext-file-input" class="file-picker-btn">Chọn tệp...</label>
                      <span id="ext-file-name" class="file-picker-name">Chưa chọn tệp (.zip, .crx, .xpi)</span>
                    </div>
                  </div>
                  <div class="field">
                    <label for="ext-file-kind">Loại nhân trình duyệt</label>
                    <div class="inline-row">
                      <select id="ext-file-kind" class="select input-grow">
                        <option value="">Tự nhận diện định dạng</option>
                        <option value="chromium">Chromium (.zip / .crx)</option>
                        <option value="firefox">Firefox (.xpi)</option>
                      </select>
                      <button id="btn-ext-upload" class="btn" type="button">Cài từ tệp</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="wb-section wb-table-card">
              <div class="wb-card-head">
                <h2>Tiện ích đã cài &amp; Phân bổ theo Hồ sơ / Nhóm / Thư mục</h2>
                <button id="btn-ext-refresh" class="btn sm" type="button">Làm mới</button>
              </div>
              <div class="wb-table-scroll">
                <table class="roster-table">
                  <thead>
                    <tr>
                      <th>Tên tiện ích</th>
                      <th style="width:110px;">Loại</th>
                      <th style="width:180px;">Nguồn</th>
                      <th style="width:120px;">Đang gắn</th>
                      <th style="width:240px; text-align:right; padding-right:16px;">Thao tác &amp; Gắn nhanh</th>
                    </tr>
                  </thead>
                  <tbody id="ext-table-body"></tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        <section id="view-services" class="workbench view-layer">
          <div class="wb-container">
            <div class="wb-section">
              <div class="engine-head">
                <h2>Kho Trình duyệt (Browser Runtimes — Xác thực SHA-256)</h2>
                <button id="btn-runtimes-refresh" class="btn sm" type="button">Làm mới</button>
              </div>
              <div id="runtimes-grid" class="wb-grid-2"></div>
            </div>

            <div class="wb-section">
              <div class="engine-head">
                <h2>Lối tắt Dịch vụ &amp; Tích hợp</h2>
              </div>
              <div id="services-grid" class="service-list"></div>
            </div>
          </div>
        </section>

        <section id="view-settings" class="workbench view-layer">
          <div class="wb-container">
            <div class="wb-toolbar-row">
              <div id="settings-subtabs" class="wb-subtabs" role="tablist" aria-label="Phân mục Cài đặt">
                <button type="button" class="wb-subtab active" role="tab" aria-selected="true" data-subtab="__all__">Tất cả</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="set-tab-general" data-i18n="settings.general">Chung</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="set-tab-account" data-i18n="settings.account">Tài khoản &amp; Cloud</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="set-tab-workspace" data-i18n="settings.workspace">Workspace &amp; Nhóm</button>
                <button type="button" class="wb-subtab" role="tab" aria-selected="false" data-subtab="set-tab-developer" data-i18n="settings.developer">Developer &amp; API</button>
              </div>
              <button id="btn-settings-refresh" class="btn sm" type="button">Làm mới</button>
            </div>

            <div id="set-tab-general" class="wb-subpane active">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <h2>Ngôn ngữ &amp; Hành vi ứng dụng</h2>
                  <div class="wb-section-stack">
                    <div class="field">
                      <label for="set-lang" data-i18n="settings.language">Ngôn ngữ giao diện</label>
                      <select id="set-lang" class="select">
                        <option value="vi">Tiếng Việt (vi)</option>
                        <option value="en">English (en)</option>
                        <option value="ru">Русский (ru)</option>
                        <option value="zh-CN">简体中文 (zh-CN)</option>
                        <option value="zh-TW">繁體中文 (zh-TW)</option>
                      </select>
                    </div>
                    <div>
                      <label class="switch-row">
                        <span>Thu nhỏ xuống khay hệ thống khi đóng cửa sổ</span>
                        <input id="set-min-tray" class="switch" type="checkbox" checked />
                      </label>
                      <label class="switch-row">
                        <span>Xác nhận trước khi thoát hoàn toàn</span>
                        <input id="set-confirm-exit" class="switch" type="checkbox" checked />
                      </label>
                    </div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-set-general-save" class="btn primary" type="button">Lưu cài đặt chung</button>
                  </div>
                </div>

                <div class="wb-section">
                  <h2>Thư mục lưu trữ hồ sơ &amp; Di chuyển dữ liệu</h2>
                  <div class="wb-section-stack">
                    <div id="set-storage-current" class="kv-list">
                      <div class="kv-row"><span class="kv-label">Database</span><span id="set-storage-db" class="kv-val mono">-</span></div>
                      <div class="kv-row"><span class="kv-label">Profiles</span><span id="set-storage-profiles" class="kv-val mono">-</span></div>
                    </div>
                    <div class="field">
                      <label for="set-storage-dir">Đường dẫn thư mục mới (tuyệt đối)</label>
                      <input id="set-storage-dir" class="input mono" type="text" placeholder="D:\\NyxiumData" />
                    </div>
                    <div id="set-storage-result" class="banner-result mono" style="margin-top:0;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-set-migrate" class="btn" type="button">Di chuyển thư mục dữ liệu</button>
                  </div>
                </div>
              </div>
            </div>

            <div id="set-tab-account" class="wb-subpane active">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <div class="engine-head">
                    <h2>Chế độ hoạt động &amp; Cloud Sync</h2>
                    <div class="inline-row">
                      <select id="set-mode" class="select" style="height:26px;">
                        <option value="local">Cục bộ (Local SQLite)</option>
                        <option value="cloud">Đám mây (Cloud Sync)</option>
                      </select>
                      <button id="btn-set-mode-save" class="btn sm" type="button">Áp dụng</button>
                    </div>
                  </div>
                  <div class="wb-section-stack">
                    <div id="set-cloud-status" class="engine-meta" style="margin-top:0;">Đang kiểm tra trạng thái Cloud...</div>
                    <div id="set-cloud-fields" class="form-grid">
                      <div class="field">
                        <label for="set-cloud-email">Email tài khoản Cloud</label>
                        <input id="set-cloud-email" class="input" type="email" placeholder="user@example.com" />
                      </div>
                      <div class="field">
                        <label for="set-cloud-token">Mật khẩu / Access Token</label>
                        <input id="set-cloud-token" class="input" type="password" placeholder="Nhập token" />
                      </div>
                      <div class="field full">
                        <label for="set-cloud-endpoint">Cloud API Endpoint (HTTPS)</label>
                        <input id="set-cloud-endpoint" class="input mono" type="text" placeholder="https://cloud.nyxium.dev" />
                      </div>
                    </div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-cloud-login" class="btn primary" type="button">Đăng nhập Cloud</button>
                    <button id="btn-cloud-logout" class="btn" type="button">Đăng xuất</button>
                  </div>
                </div>

                <div class="wb-section">
                  <h2>Kiểm tra khóa Cookie Windows DPAPI</h2>
                  <div class="wb-section-stack">
                    <p style="margin:0; font-size:12.5px; color:var(--muted); line-height:1.55;">Xác minh khả năng giải mã khóa cookie DPAPI của Chromium trên tài khoản Windows hiện tại cho toàn bộ hồ sơ đã lưu.</p>
                    <div class="kv-list">
                      <div class="kv-row"><span class="kv-label">Phạm vi</span><span class="kv-val mono">Windows CurrentUser DPAPI</span></div>
                      <div class="kv-row"><span class="kv-label">Đối tượng</span><span class="kv-val mono">Local State / Encrypted Cookies</span></div>
                    </div>
                    <div id="dpapi-result" class="banner-result mono" style="margin-top:0;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-dpapi-check" class="btn" type="button">Chạy kiểm tra DPAPI</button>
                  </div>
                </div>
              </div>
            </div>

            <div id="set-tab-workspace" class="wb-subpane active">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <h2>Workspace &amp; Thành viên</h2>
                  <div class="wb-section-stack">
                    <div class="ws-name-bar">
                      <input id="set-ws-name" class="input input-grow" type="text" placeholder="Tên Workspace" />
                      <button id="btn-ws-save" class="btn sm" type="button">Lưu tên</button>
                    </div>
                    <div class="form-grid">
                      <div class="field">
                        <label for="team-name">Tên thành viên</label>
                        <input id="team-name" class="input" type="text" placeholder="Nguyễn Văn A" />
                      </div>
                      <div class="field">
                        <label for="team-email">Email</label>
                        <input id="team-email" class="input" type="email" placeholder="member@example.com" />
                      </div>
                      <div class="field full">
                        <label for="team-role">Vai trò</label>
                        <select id="team-role" class="select">
                          <option value="viewer">Viewer (Chỉ xem)</option>
                          <option value="editor">Editor (Chỉnh sửa)</option>
                          <option value="admin">Admin (Quản trị)</option>
                          <option value="owner">Owner (Chủ sở hữu)</option>
                        </select>
                      </div>
                    </div>
                    <div id="team-members-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-team-add" class="btn primary" type="button">Thêm thành viên</button>
                  </div>
                </div>

                <div class="wb-section">
                  <h2>Phân quyền theo Thư mục / Hồ sơ</h2>
                  <div class="wb-section-stack">
                    <div class="form-grid">
                      <div class="field">
                        <label for="grant-member">Thành viên</label>
                        <select id="grant-member" class="select"></select>
                      </div>
                      <div class="field">
                        <label for="grant-perm">Quyền</label>
                        <select id="grant-perm" class="select">
                          <option value="view">Xem (view)</option>
                          <option value="edit">Sửa (edit)</option>
                        </select>
                      </div>
                      <div class="field">
                        <label for="grant-folder">Thư mục (tùy chọn)</label>
                        <select id="grant-folder" class="select"></select>
                      </div>
                      <div class="field">
                        <label for="grant-profile">Hoặc Profile ID</label>
                        <input id="grant-profile" class="input mono" type="text" placeholder="VD: nyx_default_us" />
                      </div>
                    </div>
                    <div id="team-grants-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-grant-add" class="btn primary" type="button">Cấp quyền</button>
                  </div>
                </div>
              </div>
            </div>

            <div id="set-tab-developer" class="wb-subpane active">
              <div class="wb-grid-2">
                <div class="wb-section">
                  <h2>Local API (14 endpoint AdsPower) &amp; OpenAPI 3.1</h2>
                  <div class="wb-section-stack">
                    <div id="dev-api-info" class="banner-result show mono" style="margin-top:0;"></div>
                    <div id="dev-local-key-out" class="banner-result mono" style="margin-top:0;"></div>
                  </div>
                  <div class="inline-row card-foot-push">
                    <button id="btn-open-openapi" class="btn" type="button">Xem OpenAPI 3.1</button>
                    <button id="btn-local-key-toggle" class="btn" type="button">Bật/Tắt khóa</button>
                    <button id="btn-local-key-rotate" class="btn" type="button">Xoay khóa</button>
                  </div>
                </div>

                <div class="wb-section">
                  <h2>Quản lý API Keys (Local API &amp; MCP)</h2>
                  <div class="wb-section-stack">
                    <div class="inline-row">
                      <input id="dev-apikey-name" class="input input-grow" type="text" placeholder="Tên khóa (VD: CI Bot)" />
                      <button id="btn-dev-apikey-create" class="btn primary" type="button">Tạo khóa</button>
                    </div>
                    <div id="dev-apikey-created" class="banner-result mono" style="margin-top:0;"></div>
                    <div id="dev-apikeys-list" class="list-compact" style="margin-top:0; flex:1;"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
`;

export const PARITY_DRAWER_EXTRA_FIELDS_HTML = `
              <div class="field full">
                <label for="f-totp">Khóa 2FA TOTP (Base32)</label>
                <input id="f-totp" class="input mono" type="password" autocomplete="off" placeholder="JBSWY3DPEHPK3PXP" />
              </div>
              <div class="field">
                <label for="f-username">Tên đăng nhập (Username)</label>
                <input id="f-username" class="input" type="text" autocomplete="off" />
              </div>
              <div class="field">
                <label for="f-password">Mật khẩu tài khoản</label>
                <input id="f-password" class="input" type="password" autocomplete="new-password" placeholder="Để trống nếu giữ nguyên" />
              </div>
              <div class="field">
                <label for="f-email">Email tài khoản</label>
                <input id="f-email" class="input" type="email" autocomplete="off" />
              </div>
              <div class="field">
                <label for="f-email-pass">Mật khẩu Email</label>
                <input id="f-email-pass" class="input" type="password" autocomplete="new-password" placeholder="Để trống nếu giữ nguyên" />
              </div>
`;

export const PARITY_PROXY_EXTRA_HTML = `
              <div class="wb-section">
                <div class="engine-head">
                  <h2>Quản lý nhanh Kho Proxy (Trạng thái / Chi tiết IP / Đổi IP)</h2>
                  <div class="inline-row">
                    <select id="pt-mark-filter" class="select" style="height:28px;" aria-label="Lọc theo trạng thái proxy">
                      <option value="">Tất cả trạng thái</option>
                      <option value="untested">Chưa kiểm tra</option>
                      <option value="ok">Tốt (ok)</option>
                      <option value="slow">Chậm (slow)</option>
                      <option value="bad">Lỗi (bad)</option>
                    </select>
                    <button id="btn-pt-refresh" class="btn sm" type="button">Làm mới</button>
                  </div>
                </div>
                <div id="pt-enriched-list" class="list-compact"></div>
              </div>
`;

export const PARITY_ROSTER_FOOTER_HTML = `
          <div id="roster-pager" class="roster-pager">
            <span id="roster-page-info" class="mono" style="font-size:12px; color:var(--muted);">0 hồ sơ</span>
            <div class="inline-row">
              <select id="roster-page-size" class="select" style="height:26px;" aria-label="Số hồ sơ mỗi trang">
                <option value="25">25 / trang</option>
                <option value="50" selected>50 / trang</option>
                <option value="100">100 / trang</option>
                <option value="200">200 / trang</option>
              </select>
              <button id="btn-roster-prev" class="btn sm" type="button" disabled>Trước</button>
              <button id="btn-roster-next" class="btn sm" type="button" disabled>Sau</button>
            </div>
          </div>
`;

export const PARITY_IO_MODAL_HTML = `
  <!-- Multi-format Import / Export & Cloakpit Modal -->
  <div id="io-parity-modal" class="modal-backdrop">
    <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="io-modal-title">
      <div class="modal-head">
        <h3 id="io-modal-title">Nhập / Xuất hồ sơ đa định dạng &amp; Cloakpit</h3>
        <button id="btn-close-io-modal" class="iconbtn sm" type="button" aria-label="Đóng"></button>
      </div>
      <div class="modal-body">
        <div class="group-box">
          <div class="group-title">Nhập hồ sơ (JSON / CSV / TXT / XLSX / AdsPower / Portable)</div>
          <div class="wb-section-stack">
            <div class="file-picker">
              <input id="io-file-input" class="file-picker-input" type="file" accept=".json,.csv,.txt,.xlsx" />
              <label for="io-file-input" class="file-picker-btn">Chọn tệp...</label>
              <span id="io-file-name" class="file-picker-name">Chưa chọn tệp (.json, .csv, .txt, .xlsx)</span>
            </div>
            <textarea id="io-text-input" class="textarea mono" rows="4" placeholder="Hoặc dán trực tiếp nội dung JSON / CSV / TXT vào đây..."></textarea>
            <div class="inline-row">
              <button id="btn-io-preview" class="btn" type="button">Xem trước</button>
              <button id="btn-io-apply" class="btn primary" type="button">Nhập vào Nyxium</button>
            </div>
            <div id="io-result" class="banner-result mono" style="margin-top:0;"></div>
          </div>
        </div>

        <div class="group-box">
          <div class="group-title">Xuất danh sách hồ sơ</div>
          <div class="inline-row">
            <button id="btn-io-export-json" class="btn" type="button">Xuất Nyxium JSON</button>
            <button id="btn-io-export-adspower" class="btn" type="button">Xuất AdsPower JSON</button>
            <button id="btn-io-export-delcache" class="btn" type="button">Tạo gói xóa Cache</button>
          </div>
        </div>

        <div class="group-box">
          <div class="group-title">Di chuyển dữ liệu từ Cloakpit (--import-cloakpit)</div>
          <div class="inline-row">
            <input id="io-cloakpit-dir" class="input mono input-grow" type="text" placeholder="Đường dẫn thư mục dữ liệu Cloakpit" />
            <button id="btn-io-cloakpit" class="btn primary" type="button">Nhập Cloakpit</button>
          </div>
        </div>
      </div>
    </div>
  </div>
`;
