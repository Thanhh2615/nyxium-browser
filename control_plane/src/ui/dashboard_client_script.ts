/** Client controller script body for Nyxium Control Center (expects ambient TOKEN). */
export const DASHBOARD_CLIENT_SCRIPT_BODY = `
      const THEME_KEY = "nyxium.ui.theme";
      const SIDEBAR_KEY = "nyxium.ui.sidebarCollapsed";

      const ICONS = {
        plus: '<path d="M12 5v14M5 12h14"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
        refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
        play: '<polygon points="6 4 20 12 6 20 6 4"/>',
        square: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
        sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
        more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
        shield: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 9.8-4-1.6-7-5.3-7-9.8V6l7-3z"/>',
        globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>',
        fingerprint: '<path d="M12 10a2 2 0 0 0-2 2c0 1-.1 2.2-.5 3.3M14 13.1c0 2.4-.5 4.4-1.4 6.2M8.6 20.3c.6-1.4.9-3 .9-4.7V12a4.5 4.5 0 0 1 8.5-2M5 18.8A12 12 0 0 0 6.5 13V12a5.5 5.5 0 0 1 11 0v.8"/>',
        rotate: '<path d="M3 12a9 9 0 0 1 15.3-6.4L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.3 6.4L3 16"/><path d="M3 21v-5h5"/>',
        trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/>',
        check: '<path d="M20 6 9 17l-5-5"/>',
        checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
        x: '<path d="M18 6 6 18M6 6l12 12"/>',
        folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
        layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
        activity: '<path d="M22 12h-4l-3 7-4-14-3 7H2"/>',
        network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
        moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
        monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
        smartphone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
        cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
        arrowUpCircle: '<circle cx="12" cy="12" r="9"/><path d="m16 12-4-4-4 4"/><path d="M12 16V8"/>',
        chevronLeft: '<path d="m15 18-6-6 6-6"/>',
        chevronRight: '<path d="m9 18 6-6-6-6"/>',
        chevronDown: '<path d="m6 9 6 6 6-6"/>',
        copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        minus: '<path d="M5 12h14"/>',
        maximize: '<rect x="5" y="5" width="14" height="14" rx="1.5"/>',
        restore: '<rect x="7" y="4" width="13" height="13" rx="1.5"/><path d="M4 8v10a2 2 0 0 0 2 2h10"/>',
        qrCode: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2"/>',
        flame: '<path d="M12 2c1 3 4 5 4 9a4 4 0 1 1-8 0c0-2 1-3.5 2-5 0 2 1 3 2 3 0-2.5 0-4.5 0-7z"/>',
        download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'
      };

      function svgIcon(name, small) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", small ? "icon sm" : "icon");
        svg.innerHTML = ICONS[name] || "";
        return svg;
      }

      function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
      }

      // Mount static icons cleanly
      document.getElementById("ico-new-plus").appendChild(svgIcon("plus", true));
      document.getElementById("btn-refresh").appendChild(svgIcon("refresh", true));
      document.getElementById("ico-search").appendChild(svgIcon("search", true));
      document.getElementById("btn-search-clear").appendChild(svgIcon("x", true));
      document.getElementById("btn-close-drawer").appendChild(svgIcon("x", true));
      document.getElementById("btn-close-lan-modal").appendChild(svgIcon("x", true));
      document.getElementById("btn-close-import-modal").appendChild(svgIcon("x", true));
      const btnCloseIoModal = document.getElementById("btn-close-io-modal");
      if (btnCloseIoModal) btnCloseIoModal.appendChild(svgIcon("x", true));
      document.getElementById("ico-cmd-search").appendChild(svgIcon("search", true));
      document.getElementById("btn-autopoll").appendChild(svgIcon("activity", true));
      document.querySelectorAll(".nav-ico[data-ico]").forEach((host) => {
        host.appendChild(svgIcon(host.getAttribute("data-ico"), true));
      });

      const webviewHost = (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function")
        ? window.chrome.webview
        : null;
      const btnWinMin = document.getElementById("btn-win-min");
      const btnWinMax = document.getElementById("btn-win-max");
      const btnWinClose = document.getElementById("btn-win-close");
      if (webviewHost) {
        document.body.classList.add("in-desktop");
        btnWinMin.appendChild(svgIcon("minus", true));
        btnWinMax.appendChild(svgIcon("maximize", true));
        btnWinClose.appendChild(svgIcon("x", true));
        const sendWinAction = (action) => webviewHost.postMessage({ type: "nyxium-window", action });
        btnWinMin.onclick = () => sendWinAction("minimize");
        btnWinMax.onclick = () => sendWinAction("toggle-maximize");
        btnWinClose.onclick = () => sendWinAction("close");
        document.querySelectorAll("[data-window-drag]").forEach((dragZone) => {
          dragZone.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            if (e.target && e.target.closest("button, a, input, select, textarea, label, .popover, .win-controls")) return;
            sendWinAction("drag");
          });
          dragZone.addEventListener("dblclick", (e) => {
            if (e.target && e.target.closest("button, a, input, select, textarea, label, .popover, .win-controls")) return;
            sendWinAction("toggle-maximize");
          });
        });
        if (typeof webviewHost.addEventListener === "function") {
          webviewHost.addEventListener("message", (ev) => {
            let msg = ev && ev.data;
            if (typeof msg === "string") {
              try { msg = JSON.parse(msg); } catch (_) { return; }
            }
            if (!msg || msg.type !== "nyxium-winstate") return;
            const isMax = Boolean(msg.maximized);
            document.body.classList.toggle("is-maximized", isMax);
            btnWinMax.textContent = "";
            btnWinMax.appendChild(svgIcon(isMax ? "restore" : "maximize", true));
            btnWinMax.title = isMax ? "Khôi phục kích thước" : "Phóng to";
          });
        }
      }

      let profiles = [];
      let proxyPoolItems = [];
      let proxyDuplicates = [];
      let templatesList = [];
      let drawerBookmarks = [];
      let editingId = null;
      let editingSnapshot = null;
      let activeNav = "all";
      let activeGroup = null;
      let sortKey = "customNo";
      let sortDir = 1;
      let autoPoll = true;
      let selectedIds = new Set();
      let confirmResolve = null;
      let lanCountdownTimer = null;
      let currentLanTicket = null;
      let currentLanProfile = null;
      let cmdIndex = 0;
      let engineStatusCache = null;
      let engineReleaseCache = null;
      let mobileLinkCache = null;
      let engineDownloadTimer = null;
      let engineRefreshInFlight = false;
      let updatesStatusCache = null;
      let updatesDownloadTimer = null;
      let updatesRefreshInFlight = false;

      const elCmdBackdrop = document.getElementById("command-palette");
      const elCmdInput = document.getElementById("cmd-input");
      const elCmdList = document.getElementById("cmd-list");
      const elLanModal = document.getElementById("lan-qr-modal");
      const elImportModal = document.getElementById("pack-import-modal");
      const elSyncBar = document.getElementById("sync-bar");

      const elSidebar = document.getElementById("sidebar");
      const elRailToggle = document.getElementById("btn-rail-toggle");
      const elDrawerBackdrop = document.getElementById("drawer-backdrop");
      const elConfirmBackdrop = document.getElementById("confirm-backdrop");
      const elPopover = document.getElementById("floating-popover");
      const elTableWrap = document.getElementById("table-wrap");
      const elBody = document.getElementById("roster-body");
      const elRosterEmpty = document.getElementById("roster-empty");
      const elSearch = document.getElementById("search-box");
      const elSearchWrap = document.getElementById("search-wrap");
      const elFilterOs = document.getElementById("filter-os");
      const elToast = document.getElementById("toast");
      let toastTimer = null;

      function notify(msg, isErr) {
        elToast.textContent = msg;
        elToast.className = "toast show " + (isErr ? "err" : "ok");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          elToast.classList.remove("show");
        }, 3800);
      }

      async function api(path, method, body) {
        const res = await fetch(path, {
          method: method || "GET",
          headers: {
            "X-Nyxium-Token": TOKEN,
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });
        let data = null;
        try {
          data = await res.json();
        } catch (_) {
          data = null;
        }
        if (!res.ok) {
          throw new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
        }
        return data;
      }

      function resolveThemeMode(pref) {
        if (pref === "light" || pref === "dark") return pref;
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      }

      let themeTransitionTimer = null;

      function syncThemeThumb(instant) {
        const thumb = document.getElementById("theme-thumb");
        const activeBtn = document.querySelector("[data-theme-choice].active");
        if (!thumb || !activeBtn || activeBtn.offsetWidth === 0) return;
        const applyPos = () => {
          thumb.style.width = activeBtn.offsetWidth + "px";
          thumb.style.height = activeBtn.offsetHeight + "px";
          thumb.style.transform = "translate3d(" + activeBtn.offsetLeft + "px, " + activeBtn.offsetTop + "px, 0)";
          thumb.style.opacity = "1";
        };
        if (instant) {
          thumb.classList.add("no-anim");
          applyPos();
          void thumb.offsetWidth;
          thumb.classList.remove("no-anim");
        } else {
          applyPos();
        }
      }

      let navAnimUntil = 0;

      function syncNavIndicator(instant) {
        const ind = document.getElementById("nav-indicator");
        const navEl = document.getElementById("sidenav");
        const activeItem = navEl ? navEl.querySelector(".navitem.active") : null;
        if (!ind || !navEl || !activeItem) {
          if (ind) ind.style.opacity = "0";
          return;
        }
        const navRect = navEl.getBoundingClientRect();
        const actRect = activeItem.getBoundingClientRect();
        if (actRect.height === 0) return;
        const top = actRect.top - navRect.top + navEl.scrollTop;
        const applyPos = () => {
          ind.style.height = actRect.height + "px";
          ind.style.transform = "translate3d(0, " + top + "px, 0)";
          ind.style.opacity = "1";
        };
        if (instant) {
          ind.classList.add("no-anim");
          applyPos();
          void ind.offsetWidth;
          ind.classList.remove("no-anim");
        } else {
          navAnimUntil = Date.now() + 360;
          applyPos();
        }
      }

      function applyTheme(pref, animate) {
        const resolved = resolveThemeMode(pref);
        if (animate) {
          document.documentElement.classList.add("theme-transition");
          if (themeTransitionTimer) clearTimeout(themeTransitionTimer);
          themeTransitionTimer = setTimeout(() => {
            document.documentElement.classList.remove("theme-transition");
          }, 260);
        }
        try { localStorage.setItem(THEME_KEY, pref); } catch (_) {}
        document.documentElement.setAttribute("data-theme", resolved);
        document.documentElement.setAttribute("data-theme-pref", pref);
        document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
          btn.classList.toggle("active", btn.getAttribute("data-theme-choice") === pref);
        });
        syncThemeThumb(!animate);
        if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === "function") {
          window.chrome.webview.postMessage({ type: "nyxium-theme", theme: resolved });
        }
      }

      if (window.matchMedia) {
        const mq = window.matchMedia("(prefers-color-scheme: light)");
        if (mq.addEventListener) {
          mq.addEventListener("change", () => {
            if ((document.documentElement.getAttribute("data-theme-pref") || "dark") === "system") {
              applyTheme("system", true);
            }
          });
        }
      }

      document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
        btn.onclick = (e) => {
          if (e && e.detail > 0) btn.blur();
          applyTheme(btn.getAttribute("data-theme-choice") || "dark", true);
        };
      });
      applyTheme(document.documentElement.getAttribute("data-theme-pref") || "dark", false);

      const mqNarrow = window.matchMedia ? window.matchMedia("(max-width: 1099px)") : null;
      let sidebarManualOverride = null;
      let sidebarCollapsed = false;
      try { sidebarCollapsed = localStorage.getItem(SIDEBAR_KEY) === "1"; } catch (_) {}

      function isSidebarEffectivelyCollapsed() {
        return elSidebar.classList.contains("collapsed") || elSidebar.classList.contains("auto-collapsed");
      }

      function applyResponsiveSidebar() {
        const narrow = Boolean(mqNarrow && mqNarrow.matches);
        const manualCollapsed = sidebarCollapsed;
        const autoCollapsed = !manualCollapsed && narrow && sidebarManualOverride !== false;
        elSidebar.classList.toggle("collapsed", manualCollapsed);
        elSidebar.classList.toggle("auto-collapsed", autoCollapsed);
        const effCollapsed = manualCollapsed || autoCollapsed;
        elRailToggle.textContent = "";
        elRailToggle.appendChild(svgIcon(effCollapsed ? "chevronRight" : "chevronLeft", true));
        elRailToggle.title = effCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên";
        requestAnimationFrame(() => {
          syncNavIndicator(true);
          syncThemeThumb(true);
        });
      }
      elSidebar.addEventListener("transitionend", (e) => {
        if (e.target === elSidebar && (e.propertyName === "width" || e.propertyName === "flex-basis")) {
          syncNavIndicator(true);
          syncThemeThumb(true);
        }
      });
      if (mqNarrow && mqNarrow.addEventListener) {
        mqNarrow.addEventListener("change", () => {
          sidebarManualOverride = null;
          applyResponsiveSidebar();
        });
      }
      window.addEventListener("resize", () => {
        applyResponsiveSidebar();
        if (elDrawerBackdrop.classList.contains("open")) syncTabIndicator(true);
      });
      applyResponsiveSidebar();
      elRailToggle.onclick = (e) => {
        if (e && e.detail > 0) elRailToggle.blur();
        const nextCollapsed = !isSidebarEffectivelyCollapsed();
        sidebarCollapsed = nextCollapsed;
        sidebarManualOverride = nextCollapsed;
        try { localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? "1" : "0"); } catch (_) {}
        applyResponsiveSidebar();
      };

      function activateSubtab(tablistId, paneId) {
        const list = document.getElementById(tablistId);
        if (!list) return;
        const showAll = paneId === "__all__";
        const buttons = list.querySelectorAll(".wb-subtab[data-subtab]");
        buttons.forEach((btn) => {
          const targetId = btn.getAttribute("data-subtab");
          const isMatch = targetId === paneId;
          btn.classList.toggle("active", isMatch);
          btn.setAttribute("aria-selected", isMatch ? "true" : "false");
          if (targetId && targetId !== "__all__") {
            const pane = document.getElementById(targetId);
            if (pane) pane.classList.toggle("active", showAll || isMatch);
          }
        });
      }

      function initSubtabs(tablistId) {
        const list = document.getElementById(tablistId);
        if (!list) return;
        list.querySelectorAll(".wb-subtab[data-subtab]").forEach((btn) => {
          btn.onclick = (e) => {
            if (e && e.detail > 0) btn.blur();
            const targetId = btn.getAttribute("data-subtab");
            if (targetId) activateSubtab(tablistId, targetId);
          };
        });
      }
      initSubtabs("proxy-subtabs");
      initSubtabs("engine-subtabs");

      function openConfirm(opts) {
        return new Promise((resolve) => {
          confirmResolve = resolve;
          document.getElementById("confirm-title").textContent = opts.title || "Xác nhận";
          document.getElementById("confirm-desc").textContent = opts.message || "";
          const btnOk = document.getElementById("btn-confirm-ok");
          btnOk.textContent = opts.confirmLabel || "Xác nhận";
          btnOk.className = opts.danger ? "btn solid-danger" : "btn primary";
          elConfirmBackdrop.classList.add("open");
          btnOk.focus();
        });
      }

      function closeConfirm(result) {
        elConfirmBackdrop.classList.remove("open");
        if (confirmResolve) {
          const fn = confirmResolve;
          confirmResolve = null;
          fn(result);
        }
      }

      document.getElementById("btn-confirm-cancel").onclick = () => closeConfirm(false);
      document.getElementById("btn-confirm-ok").onclick = () => closeConfirm(true);
      elConfirmBackdrop.onclick = (e) => {
        if (e.target === elConfirmBackdrop) closeConfirm(false);
      };

      let popClearTimer = null;

      function closePopover() {
        elPopover.classList.remove("open");
        if (popClearTimer) clearTimeout(popClearTimer);
        popClearTimer = setTimeout(() => {
          if (!elPopover.classList.contains("open")) {
            elPopover.textContent = "";
          }
        }, 170);
      }

      function openPopoverAt(anchorEl, buildFn) {
        if (popClearTimer) {
          clearTimeout(popClearTimer);
          popClearTimer = null;
        }
        elPopover.classList.remove("open");
        elPopover.textContent = "";
        buildFn(elPopover);
        const rect = anchorEl.getBoundingClientRect();
        const popRect = elPopover.getBoundingClientRect();
        let left = rect.right - popRect.width;
        if (left < 8) left = rect.left;
        if (left + popRect.width > window.innerWidth - 8) left = window.innerWidth - popRect.width - 8;
        let top = rect.bottom + 4;
        if (top + popRect.height > window.innerHeight - 12) {
          top = Math.max(8, rect.top - popRect.height - 4);
        }
        elPopover.style.left = left + "px";
        elPopover.style.top = top + "px";
        void elPopover.offsetWidth;
        elPopover.classList.add("open");
      }

      document.addEventListener("click", (e) => {
        if (elPopover.classList.contains("open") && !elPopover.contains(e.target) && !e.target.closest("[data-popover-trigger]")) {
          closePopover();
        }
      });

      function dohLabel(mode) {
        if (mode === "cloudflare") return "1.1.1.1";
        if (mode === "google") return "8.8.8.8";
        if (mode === "quad9") return "9.9.9.9";
        if (mode === "custom") return "Custom DoH";
        return "DoH Tắt";
      }

      function getFilteredSortedProfiles() {
        const q = (elSearch.value || "").trim().normalize("NFC").toLowerCase();
        const osFilter = elFilterOs.value;
        const list = profiles.filter((p) => {
          if (activeGroup !== null) {
            const pg = (p.group || "").trim();
            if (pg !== activeGroup) return false;
          } else if (activeNav === "running") {
            if (!(p.session && p.session.running)) return false;
          } else if (activeNav === "isp") {
            const on = (p.policy.dohMode && p.policy.dohMode !== "off") || p.policy.tlsFragmentEnabled;
            if (!on) return false;
          } else if (activeNav === "shield") {
            if (!p.policy.adBlockEnabled) return false;
          }
          if (osFilter && p.fingerprint.os !== osFilter) return false;
          if (q) {
            const hay = (p.name + " " + p.id + " " + (p.customNo || "") + " " + (p.group || "") + " " + (p.proxy ? p.proxy.host : "") + " " + (p.tags || []).join(" ")).normalize("NFC").toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        list.sort((a, b) => {
          let cmp = 0;
          if (sortKey === "customNo") {
            const na = a.customNo ? Number(a.customNo) : Number.MAX_SAFE_INTEGER;
            const nb = b.customNo ? Number(b.customNo) : Number.MAX_SAFE_INTEGER;
            cmp = na - nb;
          } else if (sortKey === "name") {
            cmp = a.name.localeCompare(b.name);
          } else if (sortKey === "group") {
            cmp = (a.group || "").localeCompare(b.group || "");
          } else if (sortKey === "proxy") {
            cmp = (a.proxy ? a.proxy.host : "").localeCompare(b.proxy ? b.proxy.host : "");
          }
          if (cmp === 0) cmp = a.id.localeCompare(b.id);
          return cmp * sortDir;
        });
        return list;
      }

      function isToolNav(nav) {
        return activeGroup === null && (
          nav === "proxies" || nav === "engine" || nav === "mobile" || nav === "updates" || nav === "trash" ||
          nav === "agent" || nav === "scripts" || nav === "extensions" || nav === "services" || nav === "settings"
        );
      }

      function updateBulkBar() {
        const bar = document.getElementById("bulk-bar");
        const count = selectedIds.size;
        bar.classList.toggle("open", count > 0 && !isToolNav(activeNav));
        document.getElementById("bulk-count").textContent = count + " đã chọn";
        document.getElementById("bulk-group-label").textContent = "Nhóm đích cho " + count + " hồ sơ";
        if (count === 0) closeBulkGroupForm();
      }

      function renderSidebarCounts() {
        let running = 0;
        let ispCount = 0;
        let shieldCount = 0;
        let proxyCount = 0;
        let totalBlocked = 0;
        let totalDoh = 0;
        let totalSni = 0;
        const groups = new Map();

        for (const p of profiles) {
          if (p.session && p.session.running) running += 1;
          if ((p.policy.dohMode && p.policy.dohMode !== "off") || p.policy.tlsFragmentEnabled) ispCount += 1;
          if (p.policy.adBlockEnabled) shieldCount += 1;
          if (p.proxy) proxyCount += 1;
          if (p.session && p.session.adBlock) totalBlocked += p.session.adBlock.blockedCount || 0;
          if (p.session && p.session.ispBypass) {
            totalDoh += p.session.ispBypass.dohQueries || 0;
            totalSni += p.session.ispBypass.fragmentedHandshakes || 0;
          }
          const g = (p.group || "").trim();
          if (g) groups.set(g, (groups.get(g) || 0) + 1);
        }

        const totalAll = (typeof rosterTotal === "number" && rosterTotal > profiles.length) ? rosterTotal : profiles.length;
        document.getElementById("cnt-all").textContent = String(totalAll);
        document.getElementById("cnt-running").textContent = String(running);
        document.getElementById("cnt-isp").textContent = String(ispCount);
        document.getElementById("cnt-shield").textContent = String(shieldCount);
        document.getElementById("cnt-proxies").textContent = String(Math.max(proxyCount, proxyPoolItems.length));
        const cntEngine = document.getElementById("cnt-engine");
        if (cntEngine && engineStatusCache) {
          cntEngine.textContent = engineStatusCache.found ? "OK" : "Thiếu";
        }

        document.getElementById("st-running").textContent = String(running);
        document.getElementById("st-total").textContent = String(totalAll);
        document.getElementById("st-blocked").textContent = String(totalBlocked);
        document.getElementById("st-doh").textContent = String(totalDoh);
        document.getElementById("st-sni").textContent = String(totalSni);

        const groupList = document.getElementById("group-nav-list");
        const sortedGroups = Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        const groupSig = sortedGroups.map((entry) => entry[0] + ":" + entry[1]).join("|") + "::" + (activeGroup || "");
        if (groupSig !== lastGroupSignature) {
          lastGroupSignature = groupSig;
          groupList.textContent = "";
          if (sortedGroups.length === 0) {
            groupList.appendChild(el("div", "group-empty", "Chưa có nhóm riêng"));
          } else {
            for (const [grpName, cnt] of sortedGroups) {
              const btn = el("button", "navitem" + (activeGroup === grpName ? " active" : ""));
              btn.type = "button";
              btn.title = grpName;
              btn.appendChild(svgIcon("folder", true));
              btn.appendChild(el("span", "navlabel", grpName));
              btn.appendChild(el("span", "cnt", String(cnt)));
              btn.onclick = (e) => {
                if (e && e.detail > 0) btn.blur();
                selectView("group", grpName);
              };
              groupList.appendChild(btn);
            }
          }
        }
        if (Date.now() >= navAnimUntil) {
          requestAnimationFrame(() => {
            if (Date.now() >= navAnimUntil) syncNavIndicator(true);
          });
        }
      }

      let animateRosterNext = false;
      let lastRosterSignature = "";
      let lastGroupSignature = "";

      function selectView(nav, groupName, opts) {
        const keepFolder = Boolean(opts && opts.keepFolder);
        let folderCleared = false;
        if (!keepFolder && typeof activeFolderId === "string" && activeFolderId) {
          activeFolderId = null;
          rosterPageOffset = 0;
          folderCleared = true;
          if (typeof renderFolderSidebar === "function") renderFolderSidebar();
        }
        const nextGroup = groupName || null;
        const changed = nav !== activeNav || nextGroup !== activeGroup || folderCleared;
        activeNav = nav;
        activeGroup = nextGroup;
        document.querySelectorAll(".navitem[data-nav]").forEach((btn) => {
          btn.classList.toggle("active", activeGroup === null && btn.getAttribute("data-nav") === nav);
        });
        const isProxyView = nav === "proxies" && activeGroup === null;
        const isEngineView = nav === "engine" && activeGroup === null;
        const isMobileView = nav === "mobile" && activeGroup === null;
        const isUpdatesView = nav === "updates" && activeGroup === null;
        const isTrashView = nav === "trash" && activeGroup === null;
        const isAgentView = nav === "agent" && activeGroup === null;
        const isScriptsView = nav === "scripts" && activeGroup === null;
        const isExtensionsView = nav === "extensions" && activeGroup === null;
        const isServicesView = nav === "services" && activeGroup === null;
        const isSettingsView = nav === "settings" && activeGroup === null;
        const isRosterView = !isToolNav(nav);
        document.getElementById("view-trash").classList.toggle("is-active", isTrashView);
        if (changed) closeBulkGroupForm();

        const vRoster = document.getElementById("view-roster");
        const vProxies = document.getElementById("view-proxies");
        const vEngine = document.getElementById("view-engine");
        const vMobile = document.getElementById("view-mobile");
        const vUpdates = document.getElementById("view-updates");
        const vAgent = document.getElementById("view-agent");
        const vScripts = document.getElementById("view-scripts");
        const vExtensions = document.getElementById("view-extensions");
        const vServices = document.getElementById("view-services");
        const vSettings = document.getElementById("view-settings");
        if (vRoster) vRoster.classList.toggle("is-active", isRosterView);
        if (vProxies) vProxies.classList.toggle("is-active", isProxyView);
        if (vEngine) vEngine.classList.toggle("is-active", isEngineView);
        if (vMobile) vMobile.classList.toggle("is-active", isMobileView);
        if (vUpdates) vUpdates.classList.toggle("is-active", isUpdatesView);
        if (vAgent) vAgent.classList.toggle("is-active", isAgentView);
        if (vScripts) vScripts.classList.toggle("is-active", isScriptsView);
        if (vExtensions) vExtensions.classList.toggle("is-active", isExtensionsView);
        if (vServices) vServices.classList.toggle("is-active", isServicesView);
        if (vSettings) vSettings.classList.toggle("is-active", isSettingsView);

        const titles = {
          all: "Tất cả hồ sơ",
          running: "Hồ sơ đang chạy",
          isp: "Vượt chặn ISP",
          shield: "Nyxium Shield",
          proxies: "Kho & Kiểm tra Proxy",
          agent: "AI Agent & MCP",
          scripts: "Scripts Playwright & Lịch chạy",
          extensions: "Tiện ích mở rộng",
          services: "Dịch vụ & Kho Runtime",
          settings: "Cài đặt hệ thống",
          engine: "Trình duyệt Nyxium",
          mobile: "Mobile & QR LAN",
          updates: "Trung tâm Cập nhật",
          trash: "Thùng rác",
        };
        const subs = {
          proxies: "Quản lý kho proxy, đánh dấu, Change-IP, SSRF & GeoIP",
          agent: "MCP stdio & Streamable HTTP /mcp với 53 công cụ và két bí mật",
          scripts: "Kịch bản Playwright JS/Python đa hồ sơ, On-Open và Scheduler",
          extensions: "Cài tiện ích Chrome Web Store, Mozilla AMO, ZIP/CRX/XPI",
          services: "Kho trình duyệt xác thực SHA-256 và danh mục dịch vụ",
          settings: "Ngôn ngữ, Cloud/Local, Workspace, Team, Local API & DPAPI",
          engine: "Phát hiện, chuyển đổi và tải Chromium Engine",
          mobile: "Chia sẻ hồ sơ sang iPhone / iPad qua LAN",
          updates: "Cập nhật Nyxium Desktop & Nyxium Browser",
          trash: "Khôi phục hoặc xóa vĩnh viễn hồ sơ trong Thùng rác",
        };
        const titleEl = document.getElementById("page-title");
        const subEl = document.getElementById("page-sub");
        titleEl.textContent = activeGroup ? ("Nhóm / " + activeGroup) : (titles[nav] || "Tất cả hồ sơ");
        if (subEl && !isRosterView) {
          subEl.textContent = subs[nav] || "";
        }
        if (changed) {
          const titleWrap = titleEl.parentElement;
          if (titleWrap) {
            titleWrap.classList.remove("swapping");
            void titleWrap.offsetWidth;
            titleWrap.classList.add("swapping");
          }
          animateRosterNext = true;
        }
        renderCurrentView();
        updateBulkBar();
        syncNavIndicator(!changed);
        if (folderCleared) void refresh();
      }

      document.querySelectorAll(".navitem[data-nav]").forEach((btn) => {
        btn.onclick = (e) => {
          if (e && e.detail > 0) btn.blur();
          selectView(btn.getAttribute("data-nav") || "all", null);
        };
      });

      async function renderProxyWorkbench() {
        try {
          const [poolData, dupData] = await Promise.all([
            api("/api/proxy-pool?limit=50", "GET"),
            api("/api/proxy-pool/duplicates", "GET"),
          ]);
          proxyPoolItems = poolData.items || [];
          proxyDuplicates = dupData.conflicts || [];
          renderSidebarCounts();
        } catch (_) {}

        const dupWarn = document.getElementById("wb-dup-warnings");
        if (proxyDuplicates.length > 0) {
          dupWarn.className = "banner-result warn show";
          dupWarn.textContent = "Cảnh báo trùng IP Proxy: " + proxyDuplicates.map((c) => c.hostPort + " (" + c.profileNames.join(", ") + ")").join(" | ");
        } else {
          dupWarn.className = "banner-result warn";
          dupWarn.textContent = "";
        }

        const poolBody = document.getElementById("wb-pool-body");
        poolBody.textContent = "";
        if (proxyPoolItems.length === 0) {
          const tr = el("tr");
          const td = el("td");
          td.colSpan = 4;
          td.style.textAlign = "center";
          td.style.padding = "20px";
          td.style.height = "auto";
          td.style.borderBottom = "none";
          td.style.color = "var(--muted)";
          td.textContent = "Kho Proxy trống. Dán danh sách phía trên để nhập.";
          tr.appendChild(td);
          poolBody.appendChild(tr);
        } else {
          for (const item of proxyPoolItems) {
            const tr = el("tr");
            const td1 = el("td");
            td1.appendChild(el("span", "proto-tag", item.protocol.toUpperCase()));
            const td2 = el("td", "mono", item.redactedUrl);
            const geoLabel = item.lastCountry ? (item.lastCountry + " · " + (item.lastIp || "-") + (item.lastLatencyMs ? (" (" + item.lastLatencyMs + "ms)") : "")) : "Chưa kiểm tra";
            const td3 = el("td", "mono", geoLabel);
            const td4 = el("td");
            td4.style.textAlign = "right";
            td4.style.paddingRight = "16px";
            const rowAct = el("div", "rowactions");
            const btnChk = el("button", "btn sm", "Kiểm tra");
            btnChk.type = "button";
            btnChk.onclick = async () => {
              btnChk.disabled = true;
              try {
                const r = await api("/api/proxy-pool/" + encodeURIComponent(item.id) + "/check", "POST", {});
                notify(r.result.ok ? ("GeoIP: " + r.result.countryCode + " (" + r.result.exitIp + ")") : (r.result.error || "Thất bại"), !r.result.ok);
                await renderProxyWorkbench();
              } catch (e) { notify(e.message, true); }
              finally { btnChk.disabled = false; }
            };
            const btnDel = el("button", "btn sm danger", "Xóa");
            btnDel.type = "button";
            btnDel.onclick = async () => {
              try {
                await api("/api/proxy-pool/" + encodeURIComponent(item.id), "DELETE");
                await renderProxyWorkbench();
              } catch (e) { notify(e.message, true); }
            };
            rowAct.append(btnChk, btnDel);
            td4.appendChild(rowAct);
            tr.append(td1, td2, td3, td4);
            poolBody.appendChild(tr);
          }
        }

        const dupProfileIds = new Set();
        for (const c of proxyDuplicates) {
          for (const pid of c.profileIds || []) dupProfileIds.add(pid);
        }

        const tbody = document.getElementById("wb-proxy-body");
        tbody.textContent = "";
        const proxied = profiles.filter((p) => Boolean(p.proxy));
        if (proxied.length === 0) {
          const tr = el("tr");
          const td = el("td");
          td.colSpan = 4;
          td.style.textAlign = "center";
          td.style.padding = "28px 24px";
          td.style.height = "auto";
          td.style.borderBottom = "none";
          td.style.color = "var(--muted)";
          td.textContent = "Chưa có hồ sơ nào gắn proxy ngoài.";
          tr.appendChild(td);
          tbody.appendChild(tr);
          return;
        }
        for (const p of proxied) {
          const tr = el("tr");
          const td1 = el("td");
          td1.style.fontWeight = "550";
          td1.appendChild(document.createTextNode(p.name + " "));
          if (dupProfileIds.has(p.id)) {
            td1.appendChild(el("span", "badge-warn", "Trùng IP"));
          }
          const td2 = el("td");
          td2.appendChild(el("span", "proto-tag", p.proxy.protocol.toUpperCase()));
          const td3 = el("td", "mono", p.proxy.redactedUrl);
          const td4 = el("td");
          td4.style.textAlign = "right";
          td4.style.paddingRight = "16px";
          const actWrap = el("div", "rowactions");
          const btnCheck = el("button", "btn sm", "Kiểm tra");
          btnCheck.type = "button";
          btnCheck.onclick = async () => {
            btnCheck.disabled = true;
            btnCheck.textContent = "Đang đo...";
            try {
              const res = await api("/api/proxy/check", "POST", { host: p.proxy.host, port: p.proxy.port });
              if (res.reachable) {
                notify(p.name + ": TCP OK (" + res.latencyMs + "ms)");
              } else {
                notify(p.name + ": " + (res.error || res.ssrfReason || "Không kết nối được"), true);
              }
            } catch (e) { notify(e.message, true); }
            finally {
              btnCheck.disabled = false;
              btnCheck.textContent = "Kiểm tra";
            }
          };
          const btnAlign = el("button", "btn sm btn-align-geoip", "Khớp GeoIP");
          btnAlign.type = "button";
          btnAlign.onclick = async () => {
            btnAlign.disabled = true;
            try {
              const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/align-geoip", "POST", {});
              notify("Đã khớp " + p.name + ": " + r.profile.fingerprint.locale + " / " + r.profile.fingerprint.timezoneId);
              await refresh();
            } catch (e) { notify(e.message, true); }
            finally { btnAlign.disabled = false; }
          };
          actWrap.append(btnCheck, btnAlign);
          td4.appendChild(actWrap);
          tr.append(td1, td2, td3, td4);
          tbody.appendChild(tr);
        }
      }

      const ENGINE_SOURCE_LABELS = {
        option: "Chỉ định",
        preferred: "Đã chọn",
        env: "Biến môi trường",
        bundled: "Đi kèm",
        installed: "Đã tải",
        system: "Hệ thống",
      };

      function formatByteSize(bytes) {
        if (typeof bytes !== "number" || !isFinite(bytes) || bytes <= 0) return "0 B";
        if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + " MB";
        if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " KB";
        return bytes + " B";
      }

      function openExternalLink(url) {
        const trimmed = typeof url === "string" ? url.trim() : "";
        if (!trimmed || trimmed.slice(0, 8).toLowerCase() !== "https://") {
          notify("Chỉ hỗ trợ mở liên kết https", true);
          return;
        }
        if (webviewHost) {
          webviewHost.postMessage({ type: "nyxium-open-external", url: trimmed });
          return;
        }
        window.open(trimmed, "_blank", "noopener,noreferrer");
      }

      function copyToClipboard(text) {
        const fallbackCopy = () => {
          try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand("copy");
            document.body.removeChild(ta);
            return ok;
          } catch (_) { return false; }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy());
        }
        return Promise.resolve(fallbackCopy());
      }

      function setEngineBanner(node, kind, text) {
        if (!node) return;
        node.className = "banner-result" + (kind ? (" " + kind) : "") + (text ? " show" : "");
        node.textContent = text || "";
      }

      function renderEngineStatus(status) {
        const banner = document.getElementById("engine-status-banner");
        const meta = document.getElementById("engine-meta");
        const list = document.getElementById("engine-candidates");
        const prefRow = document.getElementById("engine-preferred-row");
        const prefLabel = document.getElementById("engine-preferred-label");
        const badge = document.getElementById("cnt-engine");
        if (!banner || !meta || !list) return;
        list.textContent = "";
        meta.textContent = "";
        if (!status) {
          setEngineBanner(banner, "err", "Không tải được trạng thái trình duyệt trên máy.");
          if (prefRow) prefRow.style.display = "none";
          if (badge) badge.textContent = "Lỗi";
          return;
        }
        if (status.found) {
          const kindLabel = status.activeKind === "nyxium" ? "Nyxium Engine" : "Chromium";
          setEngineBanner(banner, "ok", "Đã phát hiện trình duyệt trên máy: " + kindLabel + (status.version ? (" · " + status.version) : ""));
        } else {
          setEngineBanner(banner, "err", "Máy chưa có trình duyệt Nyxium/Chromium phù hợp. Hãy tải engine bên dưới hoặc chọn một ứng viên đã có.");
        }
        const addMetaLine = (label, value) => {
          const line = el("div", "engine-meta-line");
          line.appendChild(el("strong", "", label + ": "));
          line.appendChild(el("span", "mono", value));
          meta.appendChild(line);
        };
        addMetaLine("Đang sử dụng", status.activePath || "Chưa xác định");
        addMetaLine("Nguồn", (ENGINE_SOURCE_LABELS[status.activeSource] || status.activeSource || "Không rõ") + (status.found ? "" : " (chưa có tệp thực thi)"));
        addMetaLine("Phiên bản", status.version || "Không đọc được");
        addMetaLine("Thư mục lưu engine", status.stateDir || "-");
        const candidates = status.candidates || [];
        for (const cand of candidates) {
          const row = el("div", "engine-candidate" + (cand.active ? " is-active" : ""));
          const main = el("div", "engine-candidate-main");
          const title = el("div", "engine-candidate-title");
          title.appendChild(el("span", "", cand.label));
          if (cand.active && cand.exists) title.appendChild(el("span", "engine-badge accent", "Đang dùng"));
          if (!cand.exists) title.appendChild(el("span", "engine-badge warn", "Không tìm thấy"));
          if (cand.recommended) title.appendChild(el("span", "engine-badge ok", "Khuyến nghị"));
          title.appendChild(el("span", "engine-badge", (cand.kind === "nyxium" ? "Nyxium" : "Chromium") + " · " + (ENGINE_SOURCE_LABELS[cand.source] || cand.source)));
          main.appendChild(title);
          main.appendChild(el("div", "engine-candidate-path", cand.path));
          if (cand.version) main.appendChild(el("div", "engine-candidate-path", "Phiên bản " + cand.version));
          row.appendChild(main);
          const candActions = el("div", "engine-candidate-actions");
          const useBtn = el("button", "btn sm", cand.active ? "Đang dùng" : (cand.exists ? "Dùng engine này" : "Không khả dụng"));
          useBtn.type = "button";
          useBtn.disabled = Boolean(cand.active || !cand.exists || !cand.selectable);
          useBtn.onclick = async () => {
            useBtn.disabled = true;
            try {
              const next = await api("/api/browser-engine/select", "POST", { candidateId: cand.id });
              engineStatusCache = next;
              renderEngineStatus(next);
              renderEngineDownload(next.download);
              syncEngineDownloadButtons();
              notify("Đã chọn engine: " + cand.label + " (áp dụng cho lần mở hồ sơ tiếp theo)");
              if (updatesStatusCache) void loadUpdatesStatus(false);
            } catch (e) {
              notify(e.message, true);
              useBtn.disabled = false;
            }
          };
          candActions.appendChild(useBtn);
          if (cand.removable && cand.folderName) {
            const delBtn = el("button", "btn sm danger", "Xóa");
            delBtn.type = "button";
            delBtn.title = "Xóa bản trình duyệt đã tải này khỏi ổ đĩa";
            delBtn.onclick = async () => {
              const ok = await openConfirm({
                title: "Xóa phiên bản trình duyệt",
                message: "Xóa thư mục trình duyệt đã tải '" + cand.folderName + "' để giải phóng dung lượng ổ đĩa?",
                confirmLabel: "Xóa bản này",
                danger: true,
              });
              if (!ok) return;
              delBtn.disabled = true;
              try {
                const next = await api("/api/browser-engine/installed/" + encodeURIComponent(cand.folderName), "DELETE");
                engineStatusCache = next;
                renderEngineStatus(next);
                syncEngineDownloadButtons();
                notify("Đã xóa bản trình duyệt " + cand.folderName);
              } catch (e) {
                notify(e.message, true);
                delBtn.disabled = false;
              }
            };
            candActions.appendChild(delBtn);
          }
          row.appendChild(candActions);
          list.appendChild(row);
        }
        if (candidates.length === 0) {
          list.appendChild(el("div", "engine-meta", "Không có ứng viên trình duyệt nào được tìm thấy trên máy."));
        }
        if (prefRow && prefLabel) {
          const hasPref = Boolean(status.preferredPath);
          prefRow.style.display = hasPref ? "flex" : "none";
          prefLabel.textContent = hasPref ? ("Đã lưu: " + status.preferredPath) : "";
        }
        if (badge) badge.textContent = status.found ? "OK" : "Thiếu";
        const stEng = document.getElementById("st-engine-ver");
        if (stEng) {
          if (status.version) {
            const shortVer = status.version.charAt(0).toLowerCase() === "v" ? status.version : ("v" + status.version);
            stEng.textContent = "Engine " + shortVer + (status.installedTag ? (" (" + status.installedTag + ")") : "");
          } else if (status.found) {
            stEng.textContent = "Engine " + (status.activeKind === "nyxium" ? "Nyxium" : "Chromium");
          } else {
            stEng.textContent = "Engine chưa cài";
          }
        }
      }

      function collectSelectableEngineBuilds(release) {
        const items = (release && Array.isArray(release.releases)) ? release.releases : [];
        const builds = [];
        for (const item of items) {
          const assets = (Array.isArray(item.engineAssets) && item.engineAssets.length > 0)
            ? item.engineAssets
            : (item.asset ? [item.asset] : []);
          for (const asset of assets) {
            builds.push({
              key: item.tag + "::" + asset.name,
              tag: item.tag,
              releaseName: item.name || item.tag,
              assetName: asset.name,
              sizeBytes: asset.sizeBytes,
              publishedAt: item.publishedAt,
              prerelease: Boolean(item.prerelease),
              isLatest: Boolean(item.isLatest),
              hasChecksum: Boolean(item.checksumsUrl),
              chromiumVersion: item.chromiumVersion || null,
              installed: Boolean(item.installed),
              installedFolderName: item.installedFolderName || null,
              notes: item.notes || null,
            });
          }
        }
        return builds;
      }

      function renderEngineRelease(release) {
        const info = document.getElementById("engine-release-info");
        const btnLatest = document.getElementById("btn-engine-download-latest");
        const select = document.getElementById("engine-release-select");
        const listEl = document.getElementById("engine-release-list");
        const countEl = document.getElementById("engine-release-count");
        if (!info) return;
        info.textContent = "";
        const builds = collectSelectableEngineBuilds(release);
        if (!release) {
          info.appendChild(el("div", "engine-meta-line", "Không kiểm tra được bản phát hành."));
          if (btnLatest) btnLatest.textContent = "Tải bản mới nhất";
          if (select) {
            select.textContent = "";
            const opt = el("option", "", "Không có bản build khả dụng");
            opt.value = "";
            select.appendChild(opt);
          }
          if (listEl) {
            listEl.textContent = "";
            listEl.appendChild(el("div", "engine-meta", "Không tải được danh sách bản build từ GitHub Releases."));
          }
          if (countEl) countEl.textContent = "";
          return;
        }
        const addLine = (text) => info.appendChild(el("div", "engine-meta-line", text));
        if (release.tag) addLine("Bản phát hành mới nhất: " + release.tag);
        if (release.asset) {
          addLine("Gói engine Windows: " + release.asset.name + (release.asset.sizeBytes ? (" (" + formatByteSize(release.asset.sizeBytes) + ")") : ""));
        }
        if (release.message) addLine(release.message);
        if (!release.asset && !release.message) addLine("Chưa có gói engine trong bản phát hành mới nhất.");
        if (btnLatest) {
          btnLatest.textContent = release.asset && release.tag ? ("Tải bản mới nhất (" + release.tag + ")") : "Tải bản mới nhất";
        }
        if (select) {
          const prevVal = select.value;
          select.textContent = "";
          if (builds.length === 0) {
            const opt = el("option", "", "Chưa có bản build Windows (.zip) nào");
            opt.value = "";
            select.appendChild(opt);
          } else {
            for (const b of builds) {
              const tags = [];
              if (b.isLatest) tags.push("Mới nhất");
              if (b.chromiumVersion) tags.push("Chromium " + b.chromiumVersion);
              if (b.installed) tags.push("Đã cài");
              if (b.prerelease) tags.push("Thử nghiệm");
              const sizeStr = b.sizeBytes ? (" · " + formatByteSize(b.sizeBytes)) : "";
              const label = b.tag + " · " + b.assetName + sizeStr + (tags.length > 0 ? (" [" + tags.join(", ") + "]") : "");
              const opt = el("option", "", label);
              opt.value = b.key;
              select.appendChild(opt);
            }
            if (prevVal && builds.some((b) => b.key === prevVal)) {
              select.value = prevVal;
            }
          }
        }
        if (countEl) {
          countEl.textContent = builds.length > 0 ? (builds.length + " gói build khả dụng") : "0 gói build";
        }
        if (listEl) {
          listEl.textContent = "";
          const busy = Boolean(engineStatusCache && engineStatusCache.download && engineStatusCache.download.inProgress);
          if (builds.length === 0) {
            listEl.appendChild(el("div", "engine-meta", release.message || "Chưa có gói NyxiumEngine Windows (.zip) nào trên GitHub Releases. Bạn có thể dán URL .zip thủ công ở trên."));
          } else {
            for (const b of builds) {
              const card = el("div", "engine-release-item" + (b.isLatest ? " is-latest" : ""));
              const main = el("div", "engine-release-item-main");
              const title = el("div", "engine-release-item-title");
              title.appendChild(el("span", "mono", b.tag));
              if (b.isLatest) title.appendChild(el("span", "engine-badge accent", "Mới nhất"));
              if (b.installed) title.appendChild(el("span", "engine-badge ok", "Đã cài"));
              if (b.chromiumVersion) title.appendChild(el("span", "engine-badge", "Chromium " + b.chromiumVersion));
              if (b.hasChecksum) title.appendChild(el("span", "engine-badge", "SHA-256"));
              if (b.prerelease) title.appendChild(el("span", "engine-badge warn", "Thử nghiệm"));
              main.appendChild(title);
              const pubDate = b.publishedAt ? b.publishedAt.slice(0, 10) : "";
              const metaParts = [b.assetName];
              if (b.sizeBytes) metaParts.push(formatByteSize(b.sizeBytes));
              if (pubDate) metaParts.push(pubDate);
              main.appendChild(el("div", "engine-release-item-meta mono", metaParts.join(" · ")));
              card.appendChild(main);
              const acts = el("div", "engine-candidate-actions");
              const dlBtn = el("button", "btn sm" + (b.isLatest ? " primary" : ""), b.installed ? "Tải lại bản này" : "Tải bản này");
              dlBtn.type = "button";
              dlBtn.disabled = busy;
              dlBtn.setAttribute("data-release-dl", "1");
              dlBtn.onclick = () => {
                void startEngineDownload({ tag: b.tag, assetName: b.assetName });
              };
              acts.appendChild(dlBtn);
              card.appendChild(acts);
              listEl.appendChild(card);
            }
          }
        }
      }

      function renderEngineDownloadInto(download, wrapId, barId, statusId) {
        const wrap = document.getElementById(wrapId);
        const bar = document.getElementById(barId);
        const status = document.getElementById(statusId);
        if (!wrap || !bar || !status) return;
        if (!download || download.phase === "idle") {
          wrap.style.display = "none";
          bar.classList.remove("indeterminate");
          bar.style.width = "0%";
          status.className = "banner-result mono";
          status.textContent = "";
          return;
        }
        wrap.style.display = "flex";
        const phase = download.phase;
        let pct = 0;
        let indeterminate = false;
        if (typeof download.totalBytes === "number" && download.totalBytes > 0) {
          pct = Math.min(100, Math.round((download.receivedBytes / download.totalBytes) * 100));
        } else if (download.inProgress && phase === "downloading") {
          indeterminate = true;
        }
        if (phase === "done") pct = 100;
        bar.classList.toggle("indeterminate", indeterminate);
        bar.style.width = indeterminate ? "40%" : (pct + "%");
        let text = "";
        if (phase === "resolving") text = "Đang kiểm tra bản phát hành mới nhất...";
        else if (phase === "downloading") text = "Đang tải " + (download.fileName || "engine") + " · " + formatByteSize(download.receivedBytes) + (download.totalBytes ? (" / " + formatByteSize(download.totalBytes)) : "");
        else if (phase === "extracting") text = "Đang xác thực SHA-256 & giải nén gói engine...";
        else if (phase === "installing") text = "Đang cài đặt engine vào thư mục ứng dụng...";
        else if (phase === "done") text = "Đã cài đặt " + (download.fileName || "engine") + " và kích hoạt làm trình duyệt mặc định.";
        else if (phase === "error") text = "Tải thất bại: " + (download.error || "Lỗi không xác định");
        status.className = "banner-result show mono" + (phase === "error" ? " err" : (phase === "done" ? " ok" : ""));
        status.textContent = text;
      }

      function renderEngineDownload(download) {
        renderEngineDownloadInto(download, "engine-download-progress", "engine-progress-bar", "engine-download-status");
        renderEngineDownloadInto(download, "upd-browser-progress", "upd-browser-bar", "upd-browser-msg");
      }

      function syncEngineDownloadButtons() {
        const latest = document.getElementById("btn-engine-download-latest");
        const selectedBtn = document.getElementById("btn-engine-download-selected");
        const selectEl = document.getElementById("engine-release-select");
        const urlBtn = document.getElementById("btn-engine-download-url");
        const clearBtn = document.getElementById("btn-engine-clear");
        const updBrowserBtn = document.getElementById("btn-upd-browser-download");
        const busy = Boolean(engineStatusCache && engineStatusCache.download && engineStatusCache.download.inProgress);
        const builds = collectSelectableEngineBuilds(engineReleaseCache);
        if (latest) {
          const hasAsset = Boolean(engineReleaseCache && engineReleaseCache.asset);
          latest.disabled = busy || !hasAsset;
          latest.title = hasAsset ? "" : ((engineReleaseCache && engineReleaseCache.message) || "Chưa có gói engine để tải");
        }
        if (selectEl) selectEl.disabled = busy || builds.length === 0;
        if (selectedBtn) {
          const hasSelection = Boolean(selectEl && selectEl.value && builds.length > 0);
          selectedBtn.disabled = busy || !hasSelection;
        }
        document.querySelectorAll('#engine-release-list button[data-release-dl="1"]').forEach((btn) => {
          btn.disabled = busy;
        });
        if (urlBtn) urlBtn.disabled = busy;
        if (clearBtn) clearBtn.disabled = busy || !(engineStatusCache && engineStatusCache.preferredPath);
        if (updBrowserBtn && updatesStatusCache && updatesStatusCache.browser) {
          updBrowserBtn.disabled = busy || !updatesStatusCache.browser.asset;
        }
      }

      function renderMobileLinks(mobile) {
        const meta = document.getElementById("mobile-status-meta");
        const grid = document.getElementById("mobile-links");
        const select = document.getElementById("mobile-profile-select");
        const lanInfo = document.getElementById("mobile-lan-info");
        const transferInfo = document.getElementById("mobile-transfer-info");
        if (!meta || !grid) return;
        grid.textContent = "";
        if (!mobile) {
          meta.textContent = "Không tải được thông tin liên kết mobile.";
          return;
        }
        meta.textContent = "Nyxium iOS " + mobile.ios.version + " (build " + mobile.ios.build + ") · Yêu cầu iOS " + mobile.ios.minIosVersion + "+ · Repo: " + mobile.repoUrl;
        const cards = [
          { title: "Hướng dẫn cài đặt iOS", desc: "Các bước sideload / TrollStore / build từ mã nguồn.", url: mobile.links.sideloadGuide },
          { title: "Build iOS mới nhất (GitHub Actions)", desc: "Tải artifact IPA từ workflow ios-build.yml.", url: mobile.links.iosActions },
          { title: "Bản phát hành mới nhất", desc: "Release, ghi chú thay đổi và gói cài đặt.", url: mobile.links.latestRelease },
          { title: "Kho mã nguồn", desc: "Mã nguồn SwiftUI, C++ bridge và control plane.", url: mobile.links.repo },
        ];
        for (const card of cards) {
          const box = el("div", "engine-link-card");
          box.appendChild(el("strong", "", card.title));
          box.appendChild(el("span", "", card.desc));
          const openBtn = el("button", "btn sm", "Mở liên kết");
          openBtn.type = "button";
          openBtn.onclick = () => openExternalLink(card.url);
          box.appendChild(openBtn);
          grid.appendChild(box);
        }
        if (select) {
          const prev = select.value;
          select.textContent = "";
          if (profiles.length === 0) {
            const opt = el("option", "", "Chưa có hồ sơ để chia sẻ");
            opt.value = "";
            select.appendChild(opt);
          } else {
            for (const p of profiles) {
              const opt = el("option", "", p.name + " (" + p.id + ")");
              opt.value = p.id;
              select.appendChild(opt);
            }
            if (prev && profiles.some((p) => p.id === prev)) select.value = prev;
          }
        }
        if (lanInfo) {
          const addrs = mobile.lanAddresses && mobile.lanAddresses.length > 0 ? mobile.lanAddresses : ["127.0.0.1"];
          lanInfo.textContent = "IP LAN: " + addrs.join(", ") + " · Đề xuất: " + mobile.recommendedHost;
        }
        if (transferInfo) {
          transferInfo.textContent = "Chuyển hồ sơ: " + mobile.transfer.shareScheme + " · tệp " + mobile.transfer.fileExtension + " · " + mobile.transfer.encryption + " · TTL " + mobile.transfer.ttlSeconds + "s" + (mobile.transfer.singleUse ? " · dùng một lần" : "");
        }
      }

      function stopEngineDownloadPolling() {
        if (engineDownloadTimer) {
          clearInterval(engineDownloadTimer);
          engineDownloadTimer = null;
        }
      }

      function ensureEngineDownloadPolling() {
        if (engineDownloadTimer) return;
        engineDownloadTimer = setInterval(async () => {
          try {
            const status = await api("/api/browser-engine/status", "GET");
            engineStatusCache = status;
            renderEngineStatus(status);
            renderEngineDownload(status.download);
            syncEngineDownloadButtons();
            if (!status.download || !status.download.inProgress) {
              stopEngineDownloadPolling();
              if (status.download && status.download.phase === "done") {
                notify("Đã tải và cài đặt trình duyệt Nyxium mới");
                void loadEngineRelease(false);
                void loadUpdatesStatus(false);
              } else if (status.download && status.download.phase === "error") {
                notify("Tải trình duyệt thất bại: " + (status.download.error || ""), true);
              }
            }
          } catch (_) {
            stopEngineDownloadPolling();
          }
        }, 700);
      }

      async function loadEngineStatus() {
        try {
          const status = await api("/api/browser-engine/status", "GET");
          engineStatusCache = status;
          renderEngineStatus(status);
          renderEngineDownload(status.download);
          if (status.download && status.download.inProgress) ensureEngineDownloadPolling();
        } catch (e) {
          engineStatusCache = null;
          renderEngineStatus(null);
        }
        syncEngineDownloadButtons();
      }

      async function loadEngineRelease(refresh) {
        try {
          const release = await api("/api/browser-engine/release" + (refresh ? "?refresh=1" : ""), "GET");
          engineReleaseCache = release;
          renderEngineRelease(release);
        } catch (e) {
          engineReleaseCache = null;
          renderEngineRelease(null);
          const info = document.getElementById("engine-release-info");
          if (info) info.textContent = "Không kiểm tra được bản phát hành: " + e.message;
        }
        syncEngineDownloadButtons();
      }

      async function loadMobileLinks() {
        try {
          const mobile = await api("/api/mobile/links", "GET");
          mobileLinkCache = mobile;
          renderMobileLinks(mobile);
        } catch (e) {
          mobileLinkCache = null;
          renderMobileLinks(null);
        }
      }

      async function refreshEngineView(forceRelease) {
        if (engineRefreshInFlight) return;
        engineRefreshInFlight = true;
        try {
          await Promise.all([
            loadEngineStatus(),
            loadEngineRelease(Boolean(forceRelease)),
          ]);
        } finally {
          engineRefreshInFlight = false;
        }
      }

      function renderEngineView() {
        if (engineStatusCache) {
          renderEngineStatus(engineStatusCache);
          renderEngineDownload(engineStatusCache.download);
        }
        if (engineReleaseCache) renderEngineRelease(engineReleaseCache);
        syncEngineDownloadButtons();
        void refreshEngineView(false);
      }

      function renderMobileView() {
        if (mobileLinkCache) renderMobileLinks(mobileLinkCache);
        void loadMobileLinks();
      }

      function applyAppVersionLabels(appVer, engVer, engTag) {
        if (appVer) {
          const verStr = appVer.charAt(0).toLowerCase() === "v" ? appVer : ("v" + appVer);
          const sideVer = document.getElementById("app-version-label");
          const stDesk = document.getElementById("st-desktop-ver");
          if (sideVer) sideVer.textContent = verStr;
          if (stDesk) stDesk.textContent = "Desktop " + verStr;
        }
        const resolvedVer = engVer || (engineStatusCache && engineStatusCache.version) || "";
        const resolvedTag = engTag || (engineStatusCache && engineStatusCache.installedTag) || "";
        const stEng = document.getElementById("st-engine-ver");
        if (stEng) {
          if (resolvedVer) {
            const shortVer = resolvedVer.charAt(0).toLowerCase() === "v" ? resolvedVer : ("v" + resolvedVer);
            stEng.textContent = "Engine " + shortVer + (resolvedTag ? (" (" + resolvedTag + ")") : "");
          } else if (engineStatusCache) {
            stEng.textContent = engineStatusCache.found
              ? ("Engine " + (engineStatusCache.activeKind === "nyxium" ? "Nyxium" : "Chromium"))
              : "Engine chưa cài";
          }
        }
      }

      function appendInlineMarkdown(parent, rawText) {
        const text = String(rawText || "");
        const tokenRe = /(\`[^\`]+\`|\\*\\*[^*]+\\*\\*)/g;
        let lastIdx = 0;
        let match = tokenRe.exec(text);
        while (match) {
          if (match.index > lastIdx) {
            parent.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
          }
          const tok = match[0];
          if (tok.startsWith("\`") && tok.endsWith("\`")) {
            parent.appendChild(el("code", "mono", tok.slice(1, -1)));
          } else if (tok.startsWith("**") && tok.endsWith("**")) {
            parent.appendChild(el("strong", "", tok.slice(2, -2)));
          } else {
            parent.appendChild(document.createTextNode(tok));
          }
          lastIdx = match.index + tok.length;
          match = tokenRe.exec(text);
        }
        if (lastIdx < text.length) {
          parent.appendChild(document.createTextNode(text.slice(lastIdx)));
        }
      }

      function renderMarkdownNotes(container, markdownText) {
        container.textContent = "";
        const lines = String(markdownText || "").replace(/\\r\\n/g, "\\n").split("\\n");
        let activeList = null;
        const flushList = () => {
          if (activeList) {
            container.appendChild(activeList);
            activeList = null;
          }
        };
        for (const rawLine of lines) {
          const trimmed = rawLine.trim();
          if (!trimmed) {
            flushList();
            continue;
          }
          const headingMatch = trimmed.match(/^#{1,4}\\s+(.+)$/);
          if (headingMatch) {
            flushList();
            const h = el("h3", "");
            appendInlineMarkdown(h, headingMatch[1]);
            container.appendChild(h);
            continue;
          }
          const bulletMatch = trimmed.match(/^[-*•]\\s+(.+)$/);
          if (bulletMatch) {
            if (!activeList) activeList = el("ul", "");
            const li = el("li", "");
            appendInlineMarkdown(li, bulletMatch[1]);
            activeList.appendChild(li);
            continue;
          }
          flushList();
          const p = el("p", "");
          appendInlineMarkdown(p, trimmed);
          container.appendChild(p);
        }
        flushList();
      }

      async function loadAppStatusVersions() {
        try {
          const st = await api("/api/status", "GET");
          applyAppVersionLabels(st.appVersion, st.activeEngineVersion, st.activeEngineTag);
        } catch (_) {}
      }

      function stopDesktopUpdatePolling() {
        if (updatesDownloadTimer) {
          clearInterval(updatesDownloadTimer);
          updatesDownloadTimer = null;
        }
      }

      function renderDesktopDownloadProgress(dl) {
        const wrap = document.getElementById("upd-desktop-progress");
        const bar = document.getElementById("upd-desktop-bar");
        const msg = document.getElementById("upd-desktop-msg");
        const applyBtn = document.getElementById("btn-upd-desktop-apply");
        if (!wrap || !bar || !msg) return;
        if (!dl || dl.phase === "idle") {
          wrap.style.display = "none";
          bar.classList.remove("indeterminate");
          bar.style.width = "0%";
          msg.className = "banner-result mono";
          msg.textContent = "";
          if (applyBtn) applyBtn.style.display = "none";
          return;
        }
        wrap.style.display = "flex";
        let pct = 0;
        let indeterminate = false;
        if (typeof dl.totalBytes === "number" && dl.totalBytes > 0) {
          pct = Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100));
        } else if (dl.inProgress && dl.phase === "downloading") {
          indeterminate = true;
        }
        if (dl.phase === "ready") pct = 100;
        bar.classList.toggle("indeterminate", indeterminate);
        bar.style.width = indeterminate ? "40%" : (pct + "%");
        let text = "";
        if (dl.phase === "resolving") text = "Đang lấy gói cập nhật Desktop từ GitHub Releases...";
        else if (dl.phase === "downloading") text = "Đang tải " + (dl.fileName || "NyxiumManager") + " · " + formatByteSize(dl.receivedBytes) + (dl.totalBytes ? (" / " + formatByteSize(dl.totalBytes)) : "");
        else if (dl.phase === "verifying") text = "Đang xác thực mã băm SHA-256...";
        else if (dl.phase === "extracting") text = "Đang giải nén gói NyxiumManager.exe...";
        else if (dl.phase === "ready") text = "Đã tải & xác thực " + (dl.stagedTag || "") + ". Nhấn Áp dụng & Khởi động lại để hoàn tất.";
        else if (dl.phase === "error") text = "Tải cập nhật thất bại: " + (dl.error || "Lỗi không xác định");
        msg.className = "banner-result show mono" + (dl.phase === "error" ? " err" : (dl.phase === "ready" ? " ok" : ""));
        msg.textContent = text;
        if (applyBtn) {
          applyBtn.style.display = dl.phase === "ready" ? "inline-flex" : "none";
        }
      }

      function renderUpdatesBadge(status) {
        const badge = document.getElementById("cnt-updates");
        const navBtn = document.querySelector('.navitem[data-nav="updates"]');
        if (!badge) return;
        badge.classList.remove("nav-badge-alert");
        if (navBtn) navBtn.classList.remove("has-alert");
        if (!status) {
          badge.textContent = "-";
          return;
        }
        if (status.hasAnyUpdate) {
          const count = (status.desktop && status.desktop.updateAvailable ? 1 : 0) + (status.browser && status.browser.updateAvailable ? 1 : 0);
          badge.textContent = count > 1 ? ("+" + count + " mới") : "Mới";
          badge.classList.add("nav-badge-alert");
          if (navBtn) navBtn.classList.add("has-alert");
        } else if (status.error) {
          badge.textContent = "!";
        } else {
          badge.textContent = "OK";
        }
      }

      function renderUpdatesView(status) {
        renderUpdatesBadge(status);
        const summary = document.getElementById("updates-summary-banner");
        const dBadge = document.getElementById("upd-desktop-badge");
        const dCur = document.getElementById("upd-desktop-cur");
        const dLatest = document.getElementById("upd-desktop-latest");
        const dStatus = document.getElementById("upd-desktop-status");
        const dMeta = document.getElementById("upd-desktop-meta");
        const dBtnDl = document.getElementById("btn-upd-desktop-download");
        const dBtnApply = document.getElementById("btn-upd-desktop-apply");
        const dGitBox = document.getElementById("upd-desktop-git-box");
        const dGitMeta = document.getElementById("upd-desktop-git-meta");
        const dGitPull = document.getElementById("btn-upd-desktop-git-pull");

        const bBadge = document.getElementById("upd-browser-badge");
        const bCur = document.getElementById("upd-browser-cur");
        const bLatest = document.getElementById("upd-browser-latest");
        const bStatus = document.getElementById("upd-browser-status");
        const bMeta = document.getElementById("upd-browser-meta");
        const bBtnDl = document.getElementById("btn-upd-browser-download");
        const notesEl = document.getElementById("upd-release-notes");
        const notesMeta = document.getElementById("upd-release-notes-meta");
        if (!summary || !dMeta || !bMeta) return;

        if (!status) {
          setEngineBanner(summary, "err", "Chưa tải được thông tin cập nhật từ máy chủ cục bộ.");
          return;
        }
        applyAppVersionLabels(status.desktop.currentVersion, status.browser.currentVersion, status.browser.installedTag);

        if (status.error) {
          setEngineBanner(summary, "warn", "Không thể kiểm tra GitHub Releases lúc này: " + status.error);
        } else if (status.hasAnyUpdate) {
          const parts = [];
          if (status.desktop.updateAvailable && status.desktop.latestTag) parts.push("Nyxium Desktop " + status.desktop.latestTag);
          if (status.browser.updateAvailable && status.browser.latestTag) parts.push("Nyxium Browser " + status.browser.latestTag);
          setEngineBanner(summary, "ok", "Có bản cập nhật mới sẵn sàng: " + parts.join(" · "));
        } else {
          setEngineBanner(summary, "ok", "Cả Nyxium Desktop và Nyxium Browser đều đang ở phiên bản mới nhất.");
        }

        const d = status.desktop;
        if (dCur) dCur.textContent = "v" + d.currentVersion;
        if (dLatest) dLatest.textContent = d.latestTag || "Chưa rõ";
        if (dBadge) {
          dBadge.className = "engine-badge " + (d.updateAvailable ? "accent" : (status.error ? "warn" : "ok"));
          dBadge.textContent = d.updateAvailable ? "Có bản mới" : (status.error ? "Chưa kiểm tra" : "Mới nhất");
        }
        if (dStatus) {
          if (d.updateAvailable) setEngineBanner(dStatus, "ok", "Đã có Nyxium Desktop " + d.latestTag + " mới hơn phiên bản v" + d.currentVersion + ".");
          else if (status.error) setEngineBanner(dStatus, "warn", "Dùng phiên bản cục bộ v" + d.currentVersion + " (mất kết nối GitHub).");
          else setEngineBanner(dStatus, "", "Đang chạy bản mới nhất (v" + d.currentVersion + ").");
        }
        dMeta.textContent = "";
        const addDMeta = (k, v) => {
          const line = el("div", "engine-meta-line");
          line.appendChild(el("strong", "", k + ": "));
          line.appendChild(el("span", "mono", v));
          dMeta.appendChild(line);
        };
        addDMeta("Gói Desktop", d.asset ? (d.asset.name + (d.asset.sizeBytes ? (" (" + formatByteSize(d.asset.sizeBytes) + ")") : "")) : "Chưa có gói NyxiumManager-win-x64.zip");
        addDMeta("Xác thực SHA-256", d.hasChecksum ? "Tự động kiểm tra với SHA256SUMS.txt" : "Không đính kèm SHA256SUMS.txt");
        addDMeta("Tệp Desktop Host", d.managerExePath || "Đang chạy ngoài NyxiumManager.exe (chỉ tải về)");
        if (dBtnDl) {
          dBtnDl.className = "btn sm" + (d.updateAvailable ? " primary" : "");
          dBtnDl.disabled = Boolean(!d.asset || (d.download && d.download.inProgress));
          dBtnDl.textContent = d.updateAvailable && d.latestTag ? ("Tải Desktop " + d.latestTag) : (d.latestTag ? ("Tải lại " + d.latestTag) : "Tải cập nhật Desktop");
        }
        if (dBtnApply) {
          dBtnApply.disabled = !d.canSelfUpdate;
          dBtnApply.title = d.canSelfUpdate ? "Thay thế NyxiumManager.exe an toàn và khởi động lại" : "Không tìm thấy tệp NyxiumManager.exe đang chạy";
        }
        renderDesktopDownloadProgress(d.download);
        if (d.download && d.download.inProgress) ensureDesktopUpdatePolling();

        if (dGitBox && dGitMeta && dGitPull) {
          const gw = d.gitWorkspace;
          if (gw && gw.isGitRepo) {
            dGitBox.style.display = "flex";
            const stateText = gw.clean === true ? "Sạch (sẵn sàng git pull --ff-only)" : (gw.clean === false ? "Có thay đổi chưa commit (bị khóa tự pull để an toàn)" : "Không kiểm tra được trạng thái git");
            dGitMeta.textContent = "Mã nguồn Control Plane chạy từ git cục bộ (" + (gw.branch || "HEAD") + (gw.headShort ? (" @ " + gw.headShort) : "") + ") · " + stateText;
            dGitPull.disabled = gw.clean !== true;
          } else {
            dGitBox.style.display = "none";
          }
        }

        const b = status.browser;
        if (bCur) bCur.textContent = (b.currentVersion || "Chưa có") + (b.installedTag ? (" · " + b.installedTag) : "");
        if (bLatest) bLatest.textContent = b.latestTag || "Chưa rõ";
        if (bBadge) {
          bBadge.className = "engine-badge " + (b.updateAvailable ? "accent" : (status.error ? "warn" : "ok"));
          bBadge.textContent = b.updateAvailable ? "Có bản mới" : (status.error ? "Chưa kiểm tra" : "Mới nhất");
        }
        if (bStatus) {
          if (b.updateAvailable) setEngineBanner(bStatus, "ok", "Có bản Nyxium Browser " + (b.latestTag || "mới") + " sẵn sàng tải và cài đặt.");
          else if (!b.currentVersion) setEngineBanner(bStatus, "err", "Chưa phát hiện Nyxium Browser trên máy.");
          else setEngineBanner(bStatus, "", "Nyxium Browser đang ở bản mới nhất (" + (b.installedTag || b.currentVersion) + ").");
        }
        bMeta.textContent = "";
        const addBMeta = (k, v) => {
          const line = el("div", "engine-meta-line");
          line.appendChild(el("strong", "", k + ": "));
          line.appendChild(el("span", "mono", v));
          bMeta.appendChild(line);
        };
        addBMeta("Gói Engine", b.asset ? (b.asset.name + (b.asset.sizeBytes ? (" (" + formatByteSize(b.asset.sizeBytes) + ")") : "")) : "Chưa có gói NyxiumEngine-win-x64.zip");
        addBMeta("Xác thực SHA-256", b.hasChecksum ? "Tự động kiểm tra với SHA256SUMS.txt" : "Không đính kèm SHA256SUMS.txt");
        if (bBtnDl) {
          const engBusy = Boolean(b.download && b.download.inProgress);
          bBtnDl.className = "btn sm" + (b.updateAvailable ? " primary" : "");
          bBtnDl.disabled = Boolean(!b.asset || engBusy);
          bBtnDl.textContent = b.updateAvailable && b.latestTag ? ("Cập nhật Browser " + b.latestTag) : (b.latestTag ? ("Tải lại " + b.latestTag) : "Cập nhật trình duyệt");
        }
        renderEngineDownload(b.download);
        if (b.download && b.download.inProgress) ensureEngineDownloadPolling();

        if (notesEl && notesMeta) {
          const notes = d.notes || b.notes || "Chưa có ghi chú phát hành nào trên GitHub Releases.";
          const noteTag = d.notes ? d.latestTag : b.latestTag;
          notesMeta.textContent = noteTag ? ("Phiên bản " + noteTag + " · " + status.repo) : status.repo;
          renderMarkdownNotes(notesEl, notes);
        }
      }

      function ensureDesktopUpdatePolling() {
        if (updatesDownloadTimer) return;
        updatesDownloadTimer = setInterval(async () => {
          try {
            const st = await api("/api/updates/status", "GET");
            updatesStatusCache = st;
            renderUpdatesView(st);
            if (!st.desktop || !st.desktop.download || !st.desktop.download.inProgress) {
              stopDesktopUpdatePolling();
              if (st.desktop && st.desktop.download && st.desktop.download.phase === "ready") {
                notify("Đã tải và xác thực xong bản cập nhật Desktop " + (st.desktop.download.stagedTag || ""));
              } else if (st.desktop && st.desktop.download && st.desktop.download.phase === "error") {
                notify("Tải cập nhật Desktop thất bại: " + (st.desktop.download.error || ""), true);
              }
            }
          } catch (_) {
            stopDesktopUpdatePolling();
          }
        }, 700);
      }

      async function loadUpdatesStatus(refresh) {
        if (updatesRefreshInFlight && !refresh) return;
        updatesRefreshInFlight = true;
        try {
          const st = await api("/api/updates/status" + (refresh ? "?refresh=1" : ""), "GET");
          updatesStatusCache = st;
          renderUpdatesView(st);
        } catch (e) {
          renderUpdatesBadge(null);
          if (activeNav === "updates") {
            const summary = document.getElementById("updates-summary-banner");
            if (summary) setEngineBanner(summary, "err", "Không kiểm tra được cập nhật: " + e.message);
          }
        } finally {
          updatesRefreshInFlight = false;
        }
      }

      document.getElementById("btn-updates-check").onclick = async () => {
        await loadUpdatesStatus(true);
        notify("Đã kiểm tra phiên bản mới nhất trên GitHub Releases");
      };

      document.getElementById("btn-updates-open-releases").onclick = () => {
        const url = updatesStatusCache && updatesStatusCache.releasesUrl
          ? updatesStatusCache.releasesUrl
          : "https://github.com/Thanhh2615/nyxium-browser/releases";
        openExternalLink(url);
      };

      document.getElementById("btn-upd-desktop-download").onclick = async () => {
        const btn = document.getElementById("btn-upd-desktop-download");
        if (btn) btn.disabled = true;
        try {
          const progress = await api("/api/updates/desktop/download", "POST", {});
          renderDesktopDownloadProgress(progress);
          ensureDesktopUpdatePolling();
          notify("Bắt đầu tải gói cập nhật Nyxium Desktop");
        } catch (e) {
          notify(e.message, true);
          void loadUpdatesStatus(false);
        }
      };

      let applyDesktopInFlight = false;
      document.getElementById("btn-upd-desktop-apply").onclick = async () => {
        if (applyDesktopInFlight) return;
        const ok = await openConfirm({
          title: "Áp dụng cập nhật Nyxium Desktop",
          message: "Ứng dụng Nyxium Desktop sẽ đóng tạm thời để thay thế NyxiumManager.exe (có sao lưu tự khôi phục nếu lỗi) rồi tự động mở lại.",
          confirmLabel: "Cập nhật & Khởi động lại",
          danger: false,
        });
        if (!ok) return;
        const applyBtn = document.getElementById("btn-upd-desktop-apply");
        applyDesktopInFlight = true;
        if (applyBtn) applyBtn.disabled = true;
        const doApply = async (force) => {
          const res = await fetch("/api/updates/desktop/apply", {
            method: "POST",
            headers: { "X-Nyxium-Token": TOKEN, "Content-Type": "application/json" },
            body: JSON.stringify({ force: Boolean(force) }),
          });
          const data = await res.json();
          if (res.status === 409 && !force) {
            const forceOk = await openConfirm({
              title: "Có hồ sơ trình duyệt đang mở",
              message: (data && data.error && data.error.message) || "Đang có hồ sơ chạy. Bạn vẫn muốn đóng Nyxium Desktop để cập nhật ngay?",
              confirmLabel: "Vẫn cập nhật",
              danger: true,
            });
            if (forceOk) await doApply(true);
            return;
          }
          if (!res.ok) {
            throw new Error((data && data.error && data.error.message) || ("HTTP " + res.status));
          }
          if (webviewHost) {
            notify("Đang áp dụng bản cập nhật " + (data.stagedTag || "") + " và khởi động lại Desktop...");
            setTimeout(() => {
              webviewHost.postMessage({ type: "nyxium-window", action: "restart-for-update" });
            }, 450);
          } else {
            notify("Đã chuẩn bị cập nhật " + (data.stagedTag || "") + ". Hãy đóng cửa sổ NyxiumManager.exe nếu đang mở để hoàn tất thay thế.");
          }
        };
        try {
          await doApply(false);
        } catch (e) {
          notify(e.message, true);
        } finally {
          applyDesktopInFlight = false;
          if (applyBtn && updatesStatusCache && updatesStatusCache.desktop) {
            applyBtn.disabled = !updatesStatusCache.desktop.canSelfUpdate;
          }
        }
      };

      document.getElementById("btn-upd-desktop-git-pull").onclick = async () => {
        const ok = await openConfirm({
          title: "Đồng bộ mã nguồn Control Plane",
          message: "Chạy lệnh git pull --ff-only trong thư mục kho mã nguồn cục bộ? Lệnh sẽ tự từ chối nếu có thay đổi chưa commit.",
          confirmLabel: "Chạy git pull",
          danger: false,
        });
        if (!ok) return;
        const btn = document.getElementById("btn-upd-desktop-git-pull");
        if (btn) btn.disabled = true;
        try {
          const r = await api("/api/updates/desktop/git-pull", "POST", {});
          notify(r.updated ? "Đã cập nhật mã nguồn Control Plane. Hãy khởi động lại ứng dụng để áp dụng." : "Mã nguồn Control Plane đã là bản mới nhất.");
          await loadUpdatesStatus(true);
        } catch (e) {
          notify(e.message, true);
          await loadUpdatesStatus(false);
        }
      };

      document.getElementById("btn-upd-desktop-git-copy").onclick = async () => {
        const ok = await copyToClipboard("git pull --ff-only");
        notify(ok ? "Đã sao chép lệnh git pull --ff-only" : "Không sao chép được lệnh", !ok);
      };

      document.getElementById("btn-upd-browser-download").onclick = () => {
        void startEngineDownload({});
      };

      document.getElementById("btn-upd-browser-builds").onclick = () => {
        selectView("engine", null);
        activateSubtab("engine-subtabs", "engine-tab-download");
      };

      document.getElementById("btn-upd-browser-manage").onclick = () => {
        selectView("engine", null);
        activateSubtab("engine-subtabs", "engine-tab-installed");
      };

      async function startEngineDownload(payload) {
        const latest = document.getElementById("btn-engine-download-latest");
        const selectedBtn = document.getElementById("btn-engine-download-selected");
        const urlBtn = document.getElementById("btn-engine-download-url");
        if (latest) latest.disabled = true;
        if (selectedBtn) selectedBtn.disabled = true;
        if (urlBtn) urlBtn.disabled = true;
        try {
          const progress = await api("/api/browser-engine/download", "POST", payload);
          if (engineStatusCache) engineStatusCache.download = progress;
          renderEngineDownload(progress);
          syncEngineDownloadButtons();
          ensureEngineDownloadPolling();
          notify("Bắt đầu tải gói trình duyệt" + (payload && payload.tag ? (" " + payload.tag) : ""));
        } catch (e) {
          notify(e.message, true);
          syncEngineDownloadButtons();
        }
      }

      document.getElementById("btn-engine-check").onclick = async () => {
        await refreshEngineView(true);
        notify("Đã kiểm tra lại trình duyệt và bản phát hành");
      };

      document.getElementById("btn-engine-clear").onclick = async () => {
        try {
          const next = await api("/api/browser-engine/clear", "POST", {});
          engineStatusCache = next;
          renderEngineStatus(next);
          renderEngineDownload(next.download);
          syncEngineDownloadButtons();
          notify("Đã bỏ chọn engine đã lưu");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-engine-open-releases").onclick = () => {
        const url = engineReleaseCache && engineReleaseCache.releasesUrl
          ? engineReleaseCache.releasesUrl
          : "https://github.com/Thanhh2615/nyxium-browser/releases";
        openExternalLink(url);
      };

      document.getElementById("btn-engine-download-latest").onclick = () => {
        void startEngineDownload({});
      };

      document.getElementById("btn-engine-download-selected").onclick = () => {
        const selectEl = document.getElementById("engine-release-select");
        const raw = selectEl ? selectEl.value : "";
        if (!raw) {
          notify("Hãy chọn một phiên bản build để tải", true);
          return;
        }
        const sepIdx = raw.indexOf("::");
        const tag = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
        const assetName = sepIdx >= 0 ? raw.slice(sepIdx + 2) : undefined;
        void startEngineDownload(assetName ? { tag, assetName } : { tag });
      };

      document.getElementById("engine-release-select").onchange = () => {
        syncEngineDownloadButtons();
      };

      document.getElementById("btn-engine-download-url").onclick = () => {
        const input = document.getElementById("engine-custom-url");
        const url = input ? input.value.trim() : "";
        if (!url) {
          notify("Hãy dán URL gói .zip của engine", true);
          return;
        }
        void startEngineDownload({ url });
      };

      document.getElementById("engine-custom-url").onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          document.getElementById("btn-engine-download-url").click();
        }
      };

      document.getElementById("btn-mobile-refresh").onclick = async () => {
        await loadMobileLinks();
        notify("Đã làm mới thông tin mobile");
      };

      document.getElementById("btn-mobile-copy-lan").onclick = async () => {
        const mobile = mobileLinkCache;
        const addrs = mobile && mobile.lanAddresses && mobile.lanAddresses.length > 0 ? mobile.lanAddresses : [];
        if (addrs.length === 0) {
          notify("Không tìm thấy địa chỉ LAN khả dụng", true);
          return;
        }
        const ok = await copyToClipboard(addrs.join(", "));
        notify(ok ? "Đã sao chép địa chỉ LAN" : "Không sao chép được địa chỉ LAN", !ok);
      };

      document.getElementById("btn-mobile-share-lan").onclick = async () => {
        const select = document.getElementById("mobile-profile-select");
        const id = select ? select.value : "";
        const profile = profiles.find((item) => item.id === id);
        if (!profile) {
          notify("Chưa có hồ sơ để chia sẻ sang iPhone", true);
          return;
        }
        await openLanShareModal(profile);
      };

      function renderRoster() {
        const rows = getFilteredSortedProfiles();
        document.getElementById("page-sub").textContent = rows.length + " hồ sơ";
        updateBulkBar();

        const chkAll = document.getElementById("chk-all");
        chkAll.checked = rows.length > 0 && rows.every((p) => selectedIds.has(p.id));

        const sigParts = [
          activeNav,
          activeGroup || "",
          sortKey,
          String(sortDir),
          (elSearch.value || "").trim(),
          elFilterOs.value,
        ];
        for (const p of rows) {
          const runPid = p.session && p.session.running ? String(p.session.pid) : "";
          const blkCnt = (p.session && p.session.adBlock && p.session.adBlock.blockedCount) || 0;
          sigParts.push([
            p.id,
            p.customNo || "",
            p.name,
            p.group || "",
            JSON.stringify(p.tags || []),
            p.fingerprint.os,
            p.fingerprint.locale,
            String(p.fingerprintSeed || 0),
            p.proxy ? (p.proxy.protocol + ":" + p.proxy.redactedUrl) : "direct",
            p.policy.adBlockEnabled ? "1" : "0",
            p.policy.adBlockLevel || "standard",
            String(blkCnt),
            p.policy.dohMode || "off",
            p.policy.dohCustomUrl || "",
            p.policy.tlsFragmentEnabled ? "1" : "0",
            String(p.policy.tlsFragmentSize || 2),
            runPid,
            selectedIds.has(p.id) ? "1" : "0",
          ].join("|"));
        }
        const sig = sigParts.join(";;");
        if (!animateRosterNext && sig === lastRosterSignature) {
          return;
        }
        lastRosterSignature = sig;
        const doRowEnter = animateRosterNext;
        animateRosterNext = false;

        elBody.textContent = "";
        if (rows.length === 0) {
          elRosterEmpty.textContent = "";
          const box = el("div", "emptystate");
          const glyph = el("div", "glyph");
          const hasFilter = Boolean((elSearch.value || "").trim() || elFilterOs.value);
          let emptyIco = "layers";
          let emptyTitle = "Chưa có hồ sơ nào";
          let emptyDesc = "Nhấn Tạo hồ sơ để khởi tạo hồ sơ trình duyệt cô lập đầu tiên.";
          if (hasFilter) {
            emptyIco = "search";
            emptyTitle = "Không tìm thấy hồ sơ khớp bộ lọc";
            emptyDesc = "Thử xóa từ khóa tìm kiếm hoặc chọn lại bộ lọc hệ điều hành.";
          } else if (activeGroup !== null) {
            emptyIco = "folder";
            emptyTitle = "Nhóm này chưa có hồ sơ";
            emptyDesc = "Thêm hồ sơ mới vào nhóm hoặc quay về danh sách tất cả hồ sơ.";
          } else if (activeNav === "running") {
            emptyIco = "activity";
            emptyTitle = "Chưa có hồ sơ nào đang chạy";
            emptyDesc = "Mở một hồ sơ từ danh sách hoặc tạo hồ sơ mới để bắt đầu phiên làm việc.";
          } else if (activeNav === "isp") {
            emptyIco = "globe";
            emptyTitle = "Chưa có hồ sơ bật vượt chặn ISP";
            emptyDesc = "Bật DoH hoặc phân mảnh SNI trên hồ sơ bất kỳ để quản lý tại đây.";
          } else if (activeNav === "shield") {
            emptyIco = "shield";
            emptyTitle = "Chưa có hồ sơ bật Nyxium Shield";
            emptyDesc = "Kích hoạt Nyxium Shield trên bảng hồ sơ để chặn quảng cáo và telemetry.";
          }
          glyph.appendChild(svgIcon(emptyIco));
          box.appendChild(glyph);
          box.appendChild(el("strong", "", emptyTitle));
          box.appendChild(el("p", "", emptyDesc));
          const acts = el("div", "emptystate-actions");
          if (hasFilter) {
            const btnReset = el("button", "btn sm", "Xóa bộ lọc");
            btnReset.type = "button";
            btnReset.onclick = () => {
              elSearch.value = "";
              elSearchWrap.classList.remove("has-val");
              elFilterOs.value = "";
              animateRosterNext = true;
              renderRoster();
            };
            acts.appendChild(btnReset);
          } else if (activeNav !== "all" || activeGroup !== null) {
            const btnAll = el("button", "btn sm", "Xem tất cả hồ sơ");
            btnAll.type = "button";
            btnAll.onclick = () => selectView("all", null);
            acts.appendChild(btnAll);
          }
          const btnAdd = el("button", "btn sm primary", "Tạo hồ sơ");
          btnAdd.type = "button";
          btnAdd.onclick = () => openDrawer(null);
          acts.appendChild(btnAdd);
          box.appendChild(acts);
          elRosterEmpty.appendChild(box);
          elRosterEmpty.classList.remove("show");
          void elRosterEmpty.offsetWidth;
          elRosterEmpty.classList.add("show");
          return;
        }
        elRosterEmpty.classList.remove("show");
        elRosterEmpty.textContent = "";

        let rowIdx = 0;
        for (const p of rows) {
          rowIdx += 1;
          const isRunning = Boolean(p.session && p.session.running);
          const isSelected = selectedIds.has(p.id);
          const adEnabled = Boolean(p.policy && p.policy.adBlockEnabled);
          const adLevel = (p.policy && p.policy.adBlockLevel) || "standard";
          const blockedNow = (p.session && p.session.adBlock && p.session.adBlock.blockedCount) || 0;
          const dohMode = (p.policy && p.policy.dohMode) || "off";
          const dohCustomUrl = (p.policy && p.policy.dohCustomUrl) || "";
          const fragEnabled = Boolean(p.policy && p.policy.tlsFragmentEnabled);
          const fragSize = (p.policy && p.policy.tlsFragmentSize) || 2;

          const tr = el("tr", (isRunning ? "running " : "") + (isSelected ? "selected " : "") + (doRowEnter ? "row-enter" : ""));
          if (doRowEnter) {
            tr.style.animationDelay = Math.min((rowIdx - 1) * 24, 180) + "ms";
          }

          // 1. Checkbox
          const tdChk = el("td", "col-chk");
          const chk = el("input", "chk");
          chk.type = "checkbox";
          chk.checked = isSelected;
          chk.setAttribute("aria-label", "Chọn " + p.name);
          chk.onchange = () => {
            if (chk.checked) selectedIds.add(p.id);
            else selectedIds.delete(p.id);
            tr.classList.toggle("selected", chk.checked);
            updateBulkBar();
            chkAll.checked = rows.length > 0 && rows.every((item) => selectedIds.has(item.id));
          };
          tdChk.appendChild(chk);

          // 2. # customNo
          const tdNo = el("td", "col-no mono", p.customNo ? ("#" + p.customNo) : String(rowIdx));
          tdNo.style.color = p.customNo ? "var(--muted)" : "var(--faint)";

          // 3. Name + Meta
          const tdName = el("td", "col-name");
          const nWrap = el("div", "name-cell");
          const nTop = el("div", "name-top");
          nTop.appendChild(el("span", "n", p.name));
          if (p.browserRuntime && p.browserRuntime !== "nyxium") {
            const rtShortMap = { "chromium-159": "C159", "firefox-159": "FF159", "cloakbrowser": "Cloak" };
            const rtBadge = el("span", "chip-quiet chip-warm mono", rtShortMap[p.browserRuntime] || p.browserRuntime);
            rtBadge.title = "Runtime: " + p.browserRuntime;
            nTop.appendChild(rtBadge);
          }
          if (isRunning) {
            const liveBadge = el("span", "live-pid");
            liveBadge.appendChild(el("span", "dot-live"));
            liveBadge.appendChild(document.createTextNode("PID " + p.session.pid));
            nTop.appendChild(liveBadge);
          }
          nWrap.appendChild(nTop);
          const osShort = p.fingerprint.os === "windows" ? "Win" : (p.fingerprint.os === "macos" ? "Mac" : "Linux");
          const seedStr = p.fingerprintSeed ? ("Seed " + p.fingerprintSeed) : "Seed -";
          nWrap.appendChild(el("div", "name-sub", p.id + " · " + seedStr + " · " + osShort + " (" + p.fingerprint.locale + ")"));
          if (p.notes) {
            const noteLine = el("div", "name-sub", String(p.notes).slice(0, 80));
            noteLine.style.color = "var(--muted)";
            nWrap.appendChild(noteLine);
          }
          if ((p.tags && p.tags.length) || p.hasTotp) {
            const tags = el("div", "profile-tag-list");
            if (p.hasTotp) {
              const totpBtn = el("button", "ctl-pill warm mono totp-chip", "2FA TOTP");
              totpBtn.type = "button";
              totpBtn.title = "Bấm để lấy và sao chép mã 2FA TOTP";
              totpBtn.onclick = async (ev) => {
                ev.stopPropagation();
                try {
                  const res = await api("/api/profiles/" + encodeURIComponent(p.id) + "/totp", "GET");
                  totpBtn.textContent = res.code + " (" + res.secondsRemaining + "s)";
                  await copyToClipboard(res.code);
                  notify("2FA " + p.name + ": " + res.code + " (còn " + res.secondsRemaining + "s)");
                } catch (err) { notify(err.message, true); }
              };
              tags.appendChild(totpBtn);
            }
            for (const tag of (p.tags || [])) tags.appendChild(el("span", "chip-quiet", tag));
            nWrap.appendChild(tags);
          }
          tdName.appendChild(nWrap);

          // 4. Group
          const tdGroup = el("td", "col-group");
          if (p.group) {
            tdGroup.appendChild(el("span", "chip-quiet", p.group));
          } else {
            const dash = el("span", "", "—");
            dash.style.color = "var(--faint)";
            tdGroup.appendChild(dash);
          }

          // 5. Proxy
          const tdProxy = el("td", "col-proxy");
          if (p.proxy) {
            const pCell = el("div", "proxy-cell");
            pCell.appendChild(el("span", "proto-tag", p.proxy.protocol.toUpperCase()));
            pCell.appendChild(el("span", "proxy-addr", p.proxy.host + ":" + p.proxy.port));
            tdProxy.appendChild(pCell);
          } else {
            const dir = el("span", "", "Trực tiếp");
            dir.style.color = "var(--muted)";
            tdProxy.appendChild(dir);
          }

          // 6. ISP Bypass (DoH popover + SNI Split quick toggle)
          const tdIsp = el("td", "col-isp");
          const ispCell = el("div", "isp-cell");
          const btnDoh = el("button", "ctl-pill" + (dohMode !== "off" ? " accent" : ""));
          btnDoh.type = "button";
          btnDoh.setAttribute("data-popover-trigger", "1");
          btnDoh.appendChild(document.createTextNode(dohLabel(dohMode)));
          btnDoh.appendChild(svgIcon("chevronDown", true));
          btnDoh.onclick = (e) => {
            e.stopPropagation();
            openPopoverAt(btnDoh, (menu) => {
              menu.appendChild(el("div", "pop-head", "Secure DNS (DoH)"));
              [
                ["off", "Tắt DNS mã hóa"],
                ["cloudflare", "Cloudflare (1.1.1.1)"],
                ["google", "Google (8.8.8.8)"],
                ["quad9", "Quad9 (9.9.9.9)"],
                ["custom", "Tùy chỉnh HTTPS..."],
              ].forEach((pair) => {
                const item = el("button", "pop-item");
                item.type = "button";
                const left = el("span", "pop-item-left");
                left.appendChild(document.createTextNode(pair[1]));
                item.appendChild(left);
                if (dohMode === pair[0]) item.appendChild(svgIcon("check", true));
                item.onclick = async () => {
                  closePopover();
                  if (pair[0] === "custom" && !dohCustomUrl) {
                    openDrawer(p, "tab-shield");
                    notify("Nhập Custom DoH URL (https://...) rồi nhấn Lưu hồ sơ");
                    return;
                  }
                  try {
                    const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/isp-bypass", "POST", {
                      dohMode: pair[0],
                      dohCustomUrl: dohCustomUrl || undefined,
                      tlsFragmentEnabled: fragEnabled,
                      tlsFragmentSize: fragSize,
                    });
                    notify(
                      "DoH " +
                        p.name +
                        ": " +
                        dohLabel(r.ispBypass.dohMode) +
                        (r.hotApplied ? " (nóng)" : (p.running ? " (mở lại hồ sơ để áp dụng)" : ""))
                    );
                    await refresh();
                  } catch (err) { notify(err.message, true); }
                };
                menu.appendChild(item);
              });
            });
          };

          const btnSni = el("button", "ctl-pill" + (fragEnabled ? " accent" : ""), fragEnabled ? "SNI Bật" : "SNI");
          btnSni.type = "button";
          btnSni.title = "Phân mảnh gói TLS ClientHello SNI khi chạy trực tiếp";
          btnSni.onclick = async () => {
            try {
              const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/isp-bypass", "POST", {
                dohMode,
                dohCustomUrl: dohCustomUrl || undefined,
                tlsFragmentEnabled: !fragEnabled,
                tlsFragmentSize: fragSize,
              });
              notify(
                (r.ispBypass.tlsFragmentEnabled ? "Đã bật" : "Đã tắt") +
                  " phân mảnh SNI cho " +
                  p.name +
                  (r.hotApplied ? " (nóng)" : (p.running ? " (mở lại hồ sơ để áp dụng)" : ""))
              );
              await refresh();
            } catch (err) { notify(err.message, true); }
          };
          ispCell.append(btnDoh, btnSni);
          tdIsp.appendChild(ispCell);

          // 7. Nyxium Shield
          const tdShield = el("td", "col-shield");
          const shieldText = adEnabled
            ? (adLevel === "strict" ? "Strict" : "Standard") + (blockedNow > 0 ? (" · " + blockedNow) : "")
            : "Tắt";
          const btnShield = el("button", "ctl-pill" + (adEnabled ? " ok" : ""));
          btnShield.type = "button";
          btnShield.title = "Bấm để bật/tắt Nyxium Shield nóng";
          btnShield.appendChild(svgIcon("shield", true));
          btnShield.appendChild(document.createTextNode(shieldText));
          btnShield.onclick = async () => {
            try {
              const res = await api("/api/profiles/" + encodeURIComponent(p.id) + "/adblock", "POST", {
                enabled: !adEnabled,
                level: adLevel,
                customDomains: p.policy.adBlockCustomDomains || [],
              });
              const shieldScopeNote = res.hotApplied
                ? (res.extensionReloadRequired ? " (Relay nóng — mở lại hồ sơ để đồng bộ DNR/CSS)" : " (nóng)")
                : (res.extensionReloadRequired ? " (mở lại hồ sơ để áp dụng)" : "");
              notify((res.adBlock.enabled ? "Đã bật" : "Đã tắt") + " Nyxium Shield cho " + p.name + shieldScopeNote);
              await refresh();
            } catch (err) { notify(err.message, true); }
          };
          tdShield.appendChild(btnShield);

          // 8. Sticky Right Actions
          const tdAct = el("td", "col-action");
          const actWrap = el("div", "rowactions");

          const btnEdit = el("button", "iconbtn");
          btnEdit.type = "button";
          btnEdit.title = "Chỉnh sửa hồ sơ";
          btnEdit.setAttribute("aria-label", "Chỉnh sửa " + p.name);
          btnEdit.appendChild(svgIcon("sliders", true));
          btnEdit.onclick = () => openDrawer(p, "tab-fp");

          const btnMore = el("button", "iconbtn");
          btnMore.type = "button";
          btnMore.title = "Thêm thao tác";
          btnMore.setAttribute("aria-label", "Thêm thao tác cho " + p.name);
          btnMore.setAttribute("data-popover-trigger", "1");
          btnMore.appendChild(svgIcon("more", true));
          btnMore.onclick = (e) => {
            e.stopPropagation();
            openPopoverAt(btnMore, (menu) => {
              const mIdentity = el("button", "pop-item");
              mIdentity.type = "button";
              const lId = el("span", "pop-item-left");
              lId.append(svgIcon("fingerprint", true), document.createTextNode("Đổi danh tính mới"));
              mIdentity.appendChild(lId);
              mIdentity.onclick = () => { closePopover(); triggerNewIdentity(p); };

              const mAttest = el("button", "pop-item");
              mAttest.type = "button";
              const lAtt = el("span", "pop-item-left");
              lAtt.append(svgIcon("checkCircle", true), document.createTextNode("Kiểm định vân tay"));
              mAttest.appendChild(lAtt);
              mAttest.onclick = async () => {
                closePopover();
                try {
                  const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/attest", "POST", {});
                  notify(r.summary, !r.passed);
                } catch (err) { notify(err.message, true); }
              };

              const nextLevel = adLevel === "strict" ? "standard" : "strict";
              const mTier = el("button", "pop-item");
              mTier.type = "button";
              const lTier = el("span", "pop-item-left");
              lTier.append(svgIcon("shield", true), document.createTextNode("Shield: chuyển " + nextLevel));
              mTier.appendChild(lTier);
              mTier.onclick = async () => {
                closePopover();
                try {
                  const res = await api("/api/profiles/" + encodeURIComponent(p.id) + "/adblock", "POST", {
                    enabled: adEnabled,
                    level: nextLevel,
                    customDomains: p.policy.adBlockCustomDomains || [],
                  });
                  const tierNote = res.hotApplied
                    ? (res.extensionReloadRequired ? " (Relay nóng — mở lại hồ sơ để đồng bộ DNR/CSS)" : " (nóng)")
                    : (res.extensionReloadRequired ? " (mở lại hồ sơ để áp dụng)" : "");
                  notify("Đã đổi mức Nyxium Shield sang " + nextLevel + tierNote);
                  await refresh();
                } catch (err) { notify(err.message, true); }
              };

              menu.append(mIdentity, mAttest, mTier);

              const mWarmup = el("button", "pop-item");
              mWarmup.type = "button";
              const lWu = el("span", "pop-item-left");
              lWu.append(svgIcon("flame", true), document.createTextNode("Làm ấm Cookie"));
              mWarmup.appendChild(lWu);
              mWarmup.onclick = async () => {
                closePopover();
                try {
                  await api("/api/profiles/" + encodeURIComponent(p.id) + "/warmup/start", "POST", { maxSites: 5 });
                  notify("Đã khởi chạy làm ấm Cookie cho " + p.name);
                } catch (err) { notify(err.message, true); }
              };

              const mShare = el("button", "pop-item");
              mShare.type = "button";
              const lSh = el("span", "pop-item-left");
              lSh.append(svgIcon("qrCode", true), document.createTextNode("Chuyển sang iOS (QR LAN)"));
              mShare.appendChild(lSh);
              mShare.onclick = () => { closePopover(); openLanShareModal(p); };

              const mFront = el("button", "pop-item");
              mFront.type = "button";
              const lFr = el("span", "pop-item-left");
              lFr.append(svgIcon("monitor", true), document.createTextNode("Đưa cửa sổ lên trước"));
              mFront.appendChild(lFr);
              mFront.onclick = async () => {
                closePopover();
                try {
                  const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/bring-to-front", "POST", {});
                  notify(r.focused ? ("Đã đưa " + p.name + " lên trước") : "Hồ sơ chưa chạy hoặc không hỗ trợ focus");
                } catch (err) { notify(err.message, true); }
              };

              const mCache = el("button", "pop-item");
              mCache.type = "button";
              const lCa = el("span", "pop-item-left");
              lCa.append(svgIcon("trash", true), document.createTextNode("Xóa bộ nhớ đệm (Cache)"));
              mCache.appendChild(lCa);
              mCache.onclick = async () => {
                closePopover();
                try {
                  const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/delete-cache", "POST", {});
                  notify("Đã dọn cache " + p.name + " (" + r.removed.length + " mục)");
                } catch (err) { notify(err.message, true); }
              };

              const mPort = el("button", "pop-item");
              mPort.type = "button";
              const lPo = el("span", "pop-item-left");
              lPo.append(svgIcon("download", true), document.createTextNode("Xuất hồ sơ Portable JSON"));
              mPort.appendChild(lPo);
              mPort.onclick = async () => {
                closePopover();
                try {
                  const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/portable", "GET");
                  downloadJsonFile(p.id + ".portable.json", r);
                  notify("Đã xuất Portable JSON cho " + p.name);
                } catch (err) { notify(err.message, true); }
              };

              menu.append(mWarmup, mShare, mFront, mCache, mPort);

              if (p.proxy) {
                const mAlign = el("button", "pop-item");
                mAlign.type = "button";
                const lAl = el("span", "pop-item-left");
                lAl.append(svgIcon("globe", true), document.createTextNode("Khớp múi giờ theo IP"));
                mAlign.appendChild(lAl);
                mAlign.onclick = async () => {
                  closePopover();
                  try {
                    const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/align-geoip", "POST", {});
                    notify("Đã khớp GeoIP: " + r.profile.fingerprint.locale + " / " + r.profile.fingerprint.timezoneId);
                    await refresh();
                  } catch (err) { notify(err.message, true); }
                };
                menu.appendChild(mAlign);
              }

              if (p.proxy && p.proxy.rotationUrl) {
                const mRot = el("button", "pop-item");
                mRot.type = "button";
                const lRot = el("span", "pop-item-left");
                lRot.append(svgIcon("rotate", true), document.createTextNode("Xoay IP Proxy"));
                mRot.appendChild(lRot);
                mRot.onclick = async () => {
                  closePopover();
                  try {
                    const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/rotate", "POST", {});
                    notify("Xoay IP " + p.name + ": HTTP " + r.status);
                  } catch (err) { notify(err.message, true); }
                };
                menu.appendChild(mRot);
              }

              menu.appendChild(el("div", "pop-sep"));

              const mDel = el("button", "pop-item danger");
              mDel.type = "button";
              const lDel = el("span", "pop-item-left");
              lDel.append(svgIcon("trash", true), document.createTextNode("Chuyển vào Thùng rác"));
              mDel.appendChild(lDel);
              mDel.onclick = async () => {
                closePopover();
                const ok = await openConfirm({
                  title: "Chuyển vào Thùng rác",
                  message: "Chuyển hồ sơ " + p.name + " vào Thùng rác? Bạn có thể khôi phục dữ liệu và nhóm cũ.",
                  confirmLabel: "Chuyển vào Thùng rác",
                  danger: true,
                });
                if (!ok) return;
                try {
                  await api("/api/profiles/" + encodeURIComponent(p.id) + "/trash", "POST");
                  selectedIds.delete(p.id);
                  notify("Đã chuyển " + p.name + " vào Thùng rác");
                  await refresh();
                } catch (err) { notify(err.message, true); }
              };
              menu.appendChild(mDel);
            });
          };

          const btnVerb = el("button", "btn verb-btn " + (isRunning ? "stop-idle" : "start-idle"));
          btnVerb.type = "button";
          btnVerb.appendChild(svgIcon(isRunning ? "square" : "play", true));
          btnVerb.appendChild(document.createTextNode(isRunning ? "Dừng" : "Mở"));
          btnVerb.onclick = async () => {
            btnVerb.disabled = true;
            try {
              if (isRunning) {
                await api("/api/profiles/" + encodeURIComponent(p.id) + "/stop", "POST", {});
                notify("Đã dừng " + p.name);
              } else {
                const s = await api("/api/profiles/" + encodeURIComponent(p.id) + "/launch", "POST", {});
                notify("Đã mở " + p.name + " (PID " + s.pid + ")");
              }
              await refresh();
            } catch (err) {
              notify(err.message, true);
              btnVerb.disabled = false;
            }
          };

          actWrap.append(btnEdit, btnMore, btnVerb);
          tdAct.appendChild(actWrap);

          tr.append(tdChk, tdNo, tdName, tdGroup, tdProxy, tdIsp, tdShield, tdAct);
          elBody.appendChild(tr);
        }
        if (typeof applyColumnVisibility === "function") applyColumnVisibility();
      }

      async function triggerNewIdentity(p) {
        const ok = await openConfirm({
          title: "Đổi danh tính mới",
          message: "Thao tác này sẽ xóa toàn bộ cookie & dữ liệu duyệt web của hồ sơ " + p.name + ", sau đó cấp Fingerprint Seed uint32 mới" + (p.session && p.session.running ? " và tự động mở lại trình duyệt." : "."),
          confirmLabel: "Đổi danh tính",
          danger: false,
        });
        if (!ok) return;
        try {
          const r = await api("/api/profiles/" + encodeURIComponent(p.id) + "/new-identity", "POST", {});
          notify("Đã cấp Seed mới #" + r.profile.fingerprintSeed + (r.reopened ? " và mở lại" : ""));
          await refresh();
          if (editingId === p.id && elDrawerBackdrop.classList.contains("open")) {
            openDrawer(r.profile, "tab-fp");
          }
        } catch (err) { notify(err.message, true); }
      }

      const trashLimit = 20;
      let trashOffset = 0;
      let trashBusy = false;
      const trashStatus = document.getElementById("trash-status");
      const trashRows = document.getElementById("trash-rows");
      const trashPrev = document.getElementById("trash-prev");
      const trashNext = document.getElementById("trash-next");

      async function restoreTrashProfile(profile, button) {
        if (trashBusy || button.disabled) return;
        button.disabled = true;
        trashBusy = true;
        let restored = false;
        try {
          await api("/api/profiles/" + encodeURIComponent(profile.id) + "/restore", "POST");
          restored = true;
          notify("Đã khôi phục " + profile.name);
          await refresh(true);
        } catch (error) {
          notify(error.message, true);
        } finally {
          trashBusy = false;
          button.disabled = false;
        }
        if (restored && activeNav === "trash") {
          await loadTrashPage(trashOffset);
          trashStatus.focus();
        }
      }

      function renderTrashPage(page) {
        trashOffset = page.offset;
        trashRows.replaceChildren();
        if (!page.items || page.items.length === 0) {
          const emptyTr = el("tr");
          const emptyTd = el("td");
          emptyTd.colSpan = 4;
          emptyTd.style.textAlign = "center";
          emptyTd.style.padding = "32px 16px";
          emptyTd.style.borderBottom = "none";
          const box = el("div", "emptystate");
          const glyph = el("div", "glyph");
          glyph.appendChild(svgIcon("trash"));
          box.appendChild(glyph);
          box.appendChild(el("strong", "", "Thùng rác đang trống"));
          box.appendChild(el("p", "", "Các hồ sơ đã xóa sẽ lưu tạm tại đây để khôi phục hoặc xóa vĩnh viễn."));
          emptyTd.appendChild(box);
          emptyTr.appendChild(emptyTd);
          trashRows.appendChild(emptyTr);
        }
        for (const profile of page.items) {
          const row = el("tr");
          const restoreCell = el("td");
          restoreCell.style.textAlign = "right";
          restoreCell.style.paddingRight = "16px";
          const acts = el("div", "rowactions");
          const restore = el("button", "btn sm", "Khôi phục");
          restore.type = "button";
          restore.setAttribute("aria-label", "Khôi phục " + profile.name);
          restore.onclick = () => restoreTrashProfile(profile, restore);
          const purge = el("button", "btn sm danger", "Xóa vĩnh viễn");
          purge.type = "button";
          purge.onclick = async () => {
            const ok = await openConfirm({ title: "Xóa vĩnh viễn", message: "Xóa hoàn toàn hồ sơ " + profile.name + " khỏi ổ đĩa?", confirmLabel: "Xóa vĩnh viễn", danger: true });
            if (!ok) return;
            try {
              await api("/api/profiles/" + encodeURIComponent(profile.id) + "/purge", "POST", {});
              notify("Đã xóa vĩnh viễn " + profile.name);
              await loadTrashPage(trashOffset);
            } catch (err) { notify(err.message, true); }
          };
          acts.append(restore, purge);
          restoreCell.appendChild(acts);
          row.append(el("td", "", profile.name), el("td", "", profile.group || "Không nhóm"),
            el("td", "mono", new Date(profile.trashedAt).toLocaleString("vi-VN")), restoreCell);
          trashRows.appendChild(row);
        }
        trashStatus.textContent = page.total ? (page.offset + 1) + "–" + (page.offset + page.items.length) + " / " + page.total + " hồ sơ" : "Thùng rác trống.";
        trashPrev.disabled = page.offset === 0;
        trashNext.disabled = page.offset + page.items.length >= page.total;
      }

      async function loadTrashPage(offset) {
        if (trashBusy) return;
        trashBusy = true;
        trashRows.replaceChildren();
        trashPrev.disabled = true;
        trashNext.disabled = true;
        trashStatus.textContent = "Đang tải Thùng rác…";
        try {
          const url = "/api/profile-trash?limit=" + trashLimit + "&offset=";
          const page = await api(url + offset, "GET");
          const lastOffset = Math.max(0, Math.floor((page.total - 1) / trashLimit) * trashLimit);
          renderTrashPage(offset > lastOffset ? await api(url + lastOffset, "GET") : page);
        } catch (error) {
          trashStatus.textContent = "Không tải được Thùng rác: " + error.message;
        } finally {
          trashBusy = false;
        }
      }
      trashPrev.onclick = () => loadTrashPage(Math.max(0, trashOffset - trashLimit));
      trashNext.onclick = () => loadTrashPage(trashOffset + trashLimit);

      function renderCurrentView() {
        renderSidebarCounts();
        if (activeNav === "proxies" && activeGroup === null) {
          renderProxyWorkbench();
          if (typeof renderProxyToolsPanel === "function") void renderProxyToolsPanel();
        } else if (activeNav === "agent" && activeGroup === null) {
          if (typeof renderAgentView === "function") void renderAgentView();
        } else if (activeNav === "scripts" && activeGroup === null) {
          if (typeof renderScriptsView === "function") void renderScriptsView();
        } else if (activeNav === "extensions" && activeGroup === null) {
          if (typeof renderExtensionsView === "function") void renderExtensionsView();
        } else if (activeNav === "services" && activeGroup === null) {
          if (typeof renderServicesView === "function") void renderServicesView();
        } else if (activeNav === "settings" && activeGroup === null) {
          if (typeof renderSettingsView === "function") void renderSettingsView();
        } else if (activeNav === "engine" && activeGroup === null) {
          renderEngineView();
        } else if (activeNav === "mobile" && activeGroup === null) {
          renderMobileView();
        } else if (activeNav === "updates" && activeGroup === null) {
          if (updatesStatusCache) renderUpdatesView(updatesStatusCache);
          void loadUpdatesStatus(false);
        } else if (activeNav === "trash" && activeGroup === null) {
          void loadTrashPage(0);
        } else {
          renderRoster();
          if (typeof updateRosterPagerUi === "function") updateRosterPagerUi();
        }
      }

      let lastMobileSelectSig = "";

      function syncMobileProfileSelectOnly() {
        const select = document.getElementById("mobile-profile-select");
        if (!select) return;
        const sig = profiles.map((p) => p.id + ":" + p.name).join("|");
        if (sig === lastMobileSelectSig) return;
        lastMobileSelectSig = sig;
        const prev = select.value;
        select.textContent = "";
        if (profiles.length === 0) {
          const opt = el("option", "", "Chưa có hồ sơ để chia sẻ");
          opt.value = "";
          select.appendChild(opt);
        } else {
          for (const p of profiles) {
            const opt = el("option", "", p.name + " (" + p.id + ")");
            opt.value = p.id;
            select.appendChild(opt);
          }
          if (prev && profiles.some((p) => p.id === prev)) select.value = prev;
        }
      }

      async function refresh(fromAutoPoll) {
        try {
          const lim = typeof rosterPageSize === "number" ? rosterPageSize : 50;
          const off = typeof rosterPageOffset === "number" ? rosterPageOffset : 0;
          const folderQ = (typeof activeFolderId === "string" && activeFolderId) ? ("&folderId=" + encodeURIComponent(activeFolderId)) : "";
          const listUrl = (lim === 50 && off === 0 && !folderQ)
            ? "/api/profiles?limit=50&offset=0"
            : "/api/profiles?ui=1&limit=" + lim + "&offset=" + off + folderQ;
          const data = await api(listUrl, "GET");
          profiles = data.items || [];
          if (typeof rosterTotal === "number") rosterTotal = Number(data.total || profiles.length);
          const validSet = new Set(profiles.map((p) => p.id));
          selectedIds.forEach((id) => {
            if (!validSet.has(id)) selectedIds.delete(id);
          });
          renderSyncControls();
          if (fromAutoPoll && isToolNav(activeNav)) {
            renderSidebarCounts();
            if (activeNav === "mobile") syncMobileProfileSelectOnly();
            return;
          }
          renderCurrentView();
        } catch (e) {
          notify("Lỗi tải danh sách: " + e.message, true);
        }
      }

      // Table Sorting & Scroll Edge Shadow
      document.querySelectorAll(".roster-table thead th.sortable").forEach((th) => {
        th.onclick = () => {
          const k = th.getAttribute("data-sort");
          if (sortKey === k) sortDir *= -1;
          else { sortKey = k; sortDir = 1; }
          document.querySelectorAll(".roster-table thead th.sortable").forEach((other) => {
            other.classList.toggle("sorted", other === th);
          });
          animateRosterNext = true;
          renderRoster();
        };
      });

      elTableWrap.addEventListener("scroll", () => {
        const scrolledEnd = elTableWrap.scrollLeft + elTableWrap.clientWidth < elTableWrap.scrollWidth - 2;
        elTableWrap.classList.toggle("scrolled", elTableWrap.scrollWidth > elTableWrap.clientWidth && scrolledEnd);
      });

      document.getElementById("chk-all").onchange = (e) => {
        const rows = getFilteredSortedProfiles();
        if (e.target.checked) rows.forEach((p) => selectedIds.add(p.id));
        else rows.forEach((p) => selectedIds.delete(p.id));
        renderRoster();
      };

      const bulkGroupForm = document.getElementById("bulk-group-form");
      const bulkGroupButton = document.getElementById("btn-bulk-group");
      const bulkGroupInput = document.getElementById("bulk-group-name");
      const bulkGroupSubmit = document.getElementById("bulk-group-submit");
      function closeBulkGroupForm() {
        bulkGroupForm.hidden = true;
        bulkGroupButton.setAttribute("aria-expanded", "false");
      }
      bulkGroupButton.onclick = () => {
        if (!selectedIds.size || bulkGroupSubmit.disabled) return;
        bulkGroupForm.hidden = false;
        bulkGroupButton.setAttribute("aria-expanded", "true");
        bulkGroupInput.value = "";
        bulkGroupInput.focus();
      };
      document.getElementById("bulk-group-cancel").onclick = () => {
        closeBulkGroupForm();
        bulkGroupButton.focus();
      };
      bulkGroupForm.onsubmit = async (event) => {
        event.preventDefault();
        if (bulkGroupSubmit.disabled || !selectedIds.size) return;
        const ids = Array.from(selectedIds);
        bulkGroupSubmit.disabled = true;
        try {
          const result = await api("/api/profiles/bulk/group", "POST", { ids, group: bulkGroupInput.value.trim() || null });
          closeBulkGroupForm();
          if (!isToolNav(activeNav)) bulkGroupButton.focus();
          notify("Đã chuyển nhóm " + result.updated + " hồ sơ; giữ nguyên " + result.unchanged);
          await refresh();
        } catch (error) {
          notify(error.message, true);
        } finally {
          bulkGroupSubmit.disabled = false;
        }
      };

      // Bulk Actions
      document.getElementById("btn-bulk-clear").onclick = () => {
        selectedIds.clear();
        closeBulkGroupForm();
        renderRoster();
      };
      document.getElementById("btn-bulk-launch").onclick = async () => {
        let ok = 0;
        let failed = 0;
        for (const id of Array.from(selectedIds)) {
          try { await api("/api/profiles/" + encodeURIComponent(id) + "/launch", "POST", {}); ok += 1; } catch (_) { failed += 1; }
        }
        notify(failed > 0 ? ("Đã mở " + ok + " hồ sơ (" + failed + " lỗi)") : ("Đã gửi lệnh mở cho " + ok + " hồ sơ"), failed > 0 && ok === 0);
        await refresh();
      };
      document.getElementById("btn-bulk-stop").onclick = async () => {
        let ok = 0;
        let failed = 0;
        for (const id of Array.from(selectedIds)) {
          try { await api("/api/profiles/" + encodeURIComponent(id) + "/stop", "POST", {}); ok += 1; } catch (_) { failed += 1; }
        }
        notify(failed > 0 ? ("Đã dừng " + ok + " hồ sơ (" + failed + " lỗi)") : "Đã dừng các hồ sơ đã chọn", failed > 0 && ok === 0);
        await refresh();
      };
      document.getElementById("btn-bulk-shield").onclick = async () => {
        let ok = 0;
        let failed = 0;
        for (const id of Array.from(selectedIds)) {
          const p = profiles.find((x) => x.id === id);
          if (!p) continue;
          try {
            await api("/api/profiles/" + encodeURIComponent(id) + "/adblock", "POST", {
              enabled: true,
              level: p.policy.adBlockLevel || "standard",
              customDomains: p.policy.adBlockCustomDomains || [],
            });
            ok += 1;
          } catch (_) { failed += 1; }
        }
        notify(failed > 0 ? ("Đã bật Shield cho " + ok + " hồ sơ (" + failed + " lỗi)") : "Đã bật Nyxium Shield cho các hồ sơ đã chọn", failed > 0 && ok === 0);
        await refresh();
      };
      document.getElementById("btn-bulk-doh").onclick = async () => {
        let ok = 0;
        let failed = 0;
        for (const id of Array.from(selectedIds)) {
          const p = profiles.find((x) => x.id === id);
          if (!p) continue;
          try {
            await api("/api/profiles/" + encodeURIComponent(id) + "/isp-bypass", "POST", {
              dohMode: "cloudflare",
              dohCustomUrl: p.policy.dohCustomUrl || undefined,
              tlsFragmentEnabled: p.policy.tlsFragmentEnabled,
              tlsFragmentSize: p.policy.tlsFragmentSize || 2,
            });
            ok += 1;
          } catch (_) { failed += 1; }
        }
        notify(failed > 0 ? ("Đã bật DoH cho " + ok + " hồ sơ (" + failed + " lỗi)") : "Đã bật DoH 1.1.1.1 cho các hồ sơ đã chọn", failed > 0 && ok === 0);
        await refresh();
      };

      // Drawer & Form Helpers
      const TAB_ORDER = ["tab-fp", "tab-proxy", "tab-shield", "tab-privacy", "tab-data"];
      let currentTabId = "tab-fp";
      let tabLeaveTimer = null;

      function deriveCountryFromFingerprint(fp) {
        if (!fp) return "US";
        const tz = fp.timezoneId || "";
        if (tz === "Asia/Ho_Chi_Minh" || tz === "Asia/Saigon") return "VN";
        if (tz === "Asia/Tokyo") return "JP";
        if (tz === "Asia/Seoul") return "KR";
        if (tz === "Asia/Singapore") return "SG";
        if (tz === "Europe/London") return "GB";
        if (tz === "Europe/Berlin") return "DE";
        if (tz === "Europe/Paris") return "FR";
        if (tz.indexOf("Australia/") === 0) return "AU";
        if (tz === "America/Toronto" || tz === "America/Vancouver") return "CA";
        const loc = String(fp.locale || "");
        const parts = loc.split("-");
        if (parts.length >= 2) {
          const cc = parts[1].toUpperCase();
          const sel = document.getElementById("f-country");
          if (sel && Array.from(sel.options).some((o) => o.value === cc)) {
            return cc;
          }
        }
        return "US";
      }

      function renderBookmarkList() {
        const host = document.getElementById("bookmark-list");
        host.textContent = "";
        drawerBookmarks.forEach((bm, idx) => {
          const row = el("div", "list-row");
          row.appendChild(el("span", "list-row-main mono", bm.title + " · " + bm.url));
          const btnDel = el("button", "btn sm danger", "Xóa");
          btnDel.type = "button";
          btnDel.onclick = () => {
            drawerBookmarks.splice(idx, 1);
            renderBookmarkList();
          };
          row.appendChild(btnDel);
          host.appendChild(row);
        });
      }

      async function refreshDrawerExtensions(profileId) {
        const zHost = document.getElementById("zapper-list");
        const uHost = document.getElementById("userscript-list");
        zHost.textContent = "";
        uHost.textContent = "";
        if (!profileId) {
          document.getElementById("warmup-status-chip").textContent = "Lưu hồ sơ trước";
          return;
        }
        try {
          const [zData, uData, wData] = await Promise.all([
            api("/api/profiles/" + encodeURIComponent(profileId) + "/zapper-rules", "GET"),
            api("/api/profiles/" + encodeURIComponent(profileId) + "/userscripts", "GET"),
            api("/api/profiles/" + encodeURIComponent(profileId) + "/warmup", "GET"),
          ]);
          (zData.items || []).forEach((zr) => {
            const row = el("div", "list-row");
            row.appendChild(el("span", "list-row-main mono", zr.hostPattern + " -> " + zr.cssSelector));
            const btnDel = el("button", "btn sm danger", "Xóa");
            btnDel.type = "button";
            btnDel.onclick = async () => {
              try {
                await api("/api/profiles/" + encodeURIComponent(profileId) + "/zapper-rules/" + encodeURIComponent(zr.id), "DELETE");
                await refreshDrawerExtensions(profileId);
              } catch (e) { notify(e.message, true); }
            };
            row.appendChild(btnDel);
            zHost.appendChild(row);
          });
          (uData.items || []).forEach((us) => {
            const row = el("div", "list-row");
            row.appendChild(el("span", "list-row-main mono", us.name + " [" + us.runAt + "] " + us.matchPattern));
            const btnDel = el("button", "btn sm danger", "Xóa");
            btnDel.type = "button";
            btnDel.onclick = async () => {
              try {
                await api("/api/profiles/" + encodeURIComponent(profileId) + "/userscripts/" + encodeURIComponent(us.id), "DELETE");
                await refreshDrawerExtensions(profileId);
              } catch (e) { notify(e.message, true); }
            };
            row.appendChild(btnDel);
            uHost.appendChild(row);
          });
          document.getElementById("warmup-status-chip").textContent =
            wData.state + " (" + wData.completed + "/" + wData.total + ")";
        } catch (_) {}
      }

      function syncTabIndicator(instant) {
        const ind = document.getElementById("tab-indicator");
        const activeBtn = document.querySelector(".tab-btn.active");
        if (!ind || !activeBtn || activeBtn.offsetWidth === 0) return;
        const left = activeBtn.offsetLeft + 8;
        const width = Math.max(16, activeBtn.offsetWidth - 16);
        if (instant) {
          ind.classList.add("no-anim");
          ind.style.width = width + "px";
          ind.style.transform = "translate3d(" + left + "px, 0, 0)";
          void ind.offsetWidth;
          ind.classList.remove("no-anim");
        } else {
          ind.style.width = width + "px";
          ind.style.transform = "translate3d(" + left + "px, 0, 0)";
        }
      }

      function switchTab(tabId, instant) {
        if (tabLeaveTimer) {
          clearTimeout(tabLeaveTimer);
          tabLeaveTimer = null;
        }
        const prevId = currentTabId;
        const prevIdx = TAB_ORDER.indexOf(prevId);
        const nextIdx = TAB_ORDER.indexOf(tabId);
        const isMoving = !instant && prevId && prevId !== tabId && prevIdx !== -1 && nextIdx !== -1;
        const forward = nextIdx > prevIdx;

        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.classList.toggle("active", b.getAttribute("data-tab") === tabId);
        });
        document.querySelectorAll(".tab-pane").forEach((pane) => {
          pane.classList.remove("active", "leaving", "leaving-left", "leaving-right", "enter-left", "enter-right");
        });

        const nextPane = document.getElementById(tabId);
        if (isMoving) {
          const prevPane = document.getElementById(prevId);
          if (prevPane) {
            prevPane.classList.add("leaving", forward ? "leaving-left" : "leaving-right");
            tabLeaveTimer = setTimeout(() => {
              prevPane.classList.remove("leaving", "leaving-left", "leaving-right");
            }, 220);
          }
          if (nextPane) {
            nextPane.classList.add("active", forward ? "enter-right" : "enter-left");
          }
          const dBody = document.querySelector(".drawer-body");
          if (dBody && dBody.scrollTop > 0) {
            dBody.scrollTo({ top: 0, behavior: "smooth" });
          }
        } else if (nextPane) {
          nextPane.classList.add("active");
        }

        currentTabId = tabId;
        syncTabIndicator(Boolean(instant));
      }
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.onclick = (e) => {
          if (e && e.detail > 0) b.blur();
          switchTab(b.getAttribute("data-tab"), false);
        };
      });

      function syncDohCustomState() {
        const mode = document.getElementById("f-doh-mode").value;
        document.getElementById("f-doh-custom").disabled = mode !== "custom";
      }
      document.getElementById("f-doh-mode").onchange = syncDohCustomState;

      async function fillSuggestedProfileIdentity() {
        const fId = document.getElementById("f-id");
        const fNo = document.getElementById("f-custom-no");
        const fName = document.getElementById("f-name");
        const data = await api("/api/profiles/generate-id", "GET");
        fId.value = data.id;
        if (!fNo.value.trim()) fNo.value = data.suggestedCustomNo || "1";
        if (!fName.value.trim() || fName.value.startsWith("Profile #")) {
          fName.value = "Profile #" + (fNo.value.trim() || data.id);
        }
      }

      async function openDrawer(p, initialTab) {
        editingId = p ? p.id : null;
        editingSnapshot = p || null;
        document.getElementById("drawer-title").textContent = p ? p.name : "Tạo hồ sơ mới";
        document.getElementById("drawer-sub").textContent = p
          ? ("ID " + p.id + " · Seed #" + (p.fingerprintSeed || "-"))
          : "Sinh ID an toàn NTFS/URL và Seed uint32 duy nhất";
        document.getElementById("btn-save-drawer").textContent = p ? "Lưu thay đổi" : "Tạo hồ sơ";
        document.getElementById("proxy-check-out").className = "banner-result mono";
        document.getElementById("proxy-check-out").textContent = "";
        document.getElementById("f-proxy-paste").value = "";

        const fId = document.getElementById("f-id");
        const btnGenId = document.getElementById("btn-gen-id");
        const idBox = document.getElementById("edit-identity-box");
        fId.disabled = Boolean(p);
        btnGenId.disabled = Boolean(p);
        btnGenId.style.display = p ? "none" : "inline-flex";
        idBox.style.display = p ? "block" : "none";

        if (p) {
          document.getElementById("edit-identity-meta").textContent =
            "Seed #" + (p.fingerprintSeed || "-") + " · " + p.fingerprint.gpuAnchor + " · " + p.fingerprint.screen.width + "x" + p.fingerprint.screen.height;
          document.getElementById("f-name").value = p.name;
          fId.value = p.id;
          document.getElementById("f-custom-no").value = p.customNo || "";
          document.getElementById("f-group").value = p.group || "";
          document.getElementById("f-profile-tags").value = (p.tags || []).join("\\n");
          document.getElementById("f-os").value = p.fingerprint.os;
          document.getElementById("f-country").value = deriveCountryFromFingerprint(p.fingerprint);
          document.getElementById("f-noise").value = p.fingerprint.noiseStrategy;
          document.getElementById("f-webrtc").value = p.fingerprint.webrtcPolicy;
          if (document.getElementById("f-runtime")) document.getElementById("f-runtime").value = p.browserRuntime || "nyxium";
          if (document.getElementById("f-folder")) document.getElementById("f-folder").value = p.folderId || "";
          if (document.getElementById("f-platform")) document.getElementById("f-platform").value = p.platform || "";
          if (document.getElementById("f-totp")) document.getElementById("f-totp").value = "";
          if (document.getElementById("f-username")) document.getElementById("f-username").value = p.username || "";
          if (document.getElementById("f-password")) document.getElementById("f-password").value = "";
          if (document.getElementById("f-email")) document.getElementById("f-email").value = p.email || "";
          if (document.getElementById("f-email-pass")) document.getElementById("f-email-pass").value = "";
          document.getElementById("f-proxy-mode").value = p.proxy ? p.proxy.protocol : "direct";
          document.getElementById("f-proxy-host").value = p.proxy ? p.proxy.host : "";
          document.getElementById("f-proxy-port").value = p.proxy ? String(p.proxy.port) : "";
          document.getElementById("f-proxy-user").value = (p.proxy && p.proxy.username) || "";
          document.getElementById("f-proxy-pass").value = "";
          document.getElementById("f-proxy-rot").value = (p.proxy && p.proxy.rotationUrl) || "";
          document.getElementById("f-clear-pass").checked = false;
          document.getElementById("f-ad-enabled").checked = Boolean(p.policy.adBlockEnabled);
          document.getElementById("f-ad-level").value = p.policy.adBlockLevel || "standard";
          document.getElementById("f-ad-custom").value = (p.policy.adBlockCustomDomains || []).join("\\n");
          document.getElementById("f-doh-mode").value = p.policy.dohMode || "off";
          document.getElementById("f-doh-custom").value = p.policy.dohCustomUrl || "";
          document.getElementById("f-tls-frag").checked = Boolean(p.policy.tlsFragmentEnabled);
          document.getElementById("f-tls-frag-size").value = String(p.policy.tlsFragmentSize || 2);
          document.getElementById("f-cookie-days").value = String(p.policy.maxCookieAgeDays || 400);
          document.getElementById("f-popup").value = p.policy.popupMode || "block";
          document.getElementById("f-clip").value = p.policy.clipboardMode || "isolate";
          document.getElementById("f-hide-insp").checked = Boolean(p.policy.hideInspector);
          document.getElementById("f-dis-mach").checked = Boolean(p.policy.disableMachineId);
          document.getElementById("f-dis-ai").checked = Boolean(p.policy.disableAiMode);
          document.getElementById("f-strip-params").checked = p.policy.stripTrackingParams !== false;
          document.getElementById("f-cname-uncloak").checked = p.policy.cnameUncloakEnabled !== false;
          document.getElementById("f-cookie-banners").checked = p.policy.blockCookieBanners !== false;
          document.getElementById("f-https-only").checked = Boolean(p.policy.httpsOnlyMode);
          document.getElementById("f-notes").value = p.notes || "";
          drawerBookmarks = Array.isArray(p.bookmarks) ? p.bookmarks.map((b) => ({ title: b.title, url: b.url })) : [];
          renderBookmarkList();
          refreshDrawerExtensions(p.id);
        } else {
          document.getElementById("f-name").value = "";
          fId.value = "";
          document.getElementById("f-custom-no").value = "";
          document.getElementById("f-group").value = "Default";
          document.getElementById("f-profile-tags").value = "";
          document.getElementById("f-os").value = "windows";
          document.getElementById("f-country").value = "US";
          document.getElementById("f-noise").value = "zero-pixel-noise";
          document.getElementById("f-webrtc").value = "disable_non_proxied_udp";
          if (document.getElementById("f-runtime")) document.getElementById("f-runtime").value = "nyxium";
          if (document.getElementById("f-folder")) document.getElementById("f-folder").value = (typeof activeFolderId === "string" && activeFolderId) ? activeFolderId : "";
          if (document.getElementById("f-platform")) document.getElementById("f-platform").value = "";
          if (document.getElementById("f-totp")) document.getElementById("f-totp").value = "";
          if (document.getElementById("f-username")) document.getElementById("f-username").value = "";
          if (document.getElementById("f-password")) document.getElementById("f-password").value = "";
          if (document.getElementById("f-email")) document.getElementById("f-email").value = "";
          if (document.getElementById("f-email-pass")) document.getElementById("f-email-pass").value = "";
          document.getElementById("f-proxy-mode").value = "direct";
          document.getElementById("f-proxy-host").value = "";
          document.getElementById("f-proxy-port").value = "";
          document.getElementById("f-proxy-user").value = "";
          document.getElementById("f-proxy-pass").value = "";
          document.getElementById("f-proxy-rot").value = "";
          document.getElementById("f-clear-pass").checked = false;
          document.getElementById("f-ad-enabled").checked = false;
          document.getElementById("f-ad-level").value = "standard";
          document.getElementById("f-ad-custom").value = "";
          document.getElementById("f-doh-mode").value = "off";
          document.getElementById("f-doh-custom").value = "";
          document.getElementById("f-tls-frag").checked = false;
          document.getElementById("f-tls-frag-size").value = "2";
          document.getElementById("f-cookie-days").value = "400";
          document.getElementById("f-popup").value = "block";
          document.getElementById("f-clip").value = "isolate";
          document.getElementById("f-hide-insp").checked = true;
          document.getElementById("f-dis-mach").checked = true;
          document.getElementById("f-dis-ai").checked = true;
          document.getElementById("f-strip-params").checked = true;
          document.getElementById("f-cname-uncloak").checked = true;
          document.getElementById("f-cookie-banners").checked = true;
          document.getElementById("f-https-only").checked = false;
          document.getElementById("f-notes").value = "";
          drawerBookmarks = [];
          renderBookmarkList();
          refreshDrawerExtensions(null);
          try { await fillSuggestedProfileIdentity(); } catch (_) {}
        }
        syncDohCustomState();
        switchTab(initialTab || "tab-fp", true);
        elDrawerBackdrop.classList.add("open");
        requestAnimationFrame(() => syncTabIndicator(true));
      }

      function closeDrawer() {
        elDrawerBackdrop.classList.remove("open");
      }

      document.getElementById("btn-new").onclick = () => openDrawer(null);
      document.getElementById("btn-close-drawer").onclick = closeDrawer;
      document.getElementById("btn-cancel-drawer").onclick = closeDrawer;
      elDrawerBackdrop.onclick = (e) => {
        if (e.target === elDrawerBackdrop) closeDrawer();
      };
      document.getElementById("btn-refresh").onclick = () => activeNav === "trash" ? loadTrashPage(trashOffset) : refresh();
      document.getElementById("btn-drawer-new-id").onclick = () => {
        if (editingSnapshot) triggerNewIdentity(editingSnapshot);
      };
      document.getElementById("btn-gen-id").onclick = async () => {
        if (editingId) return;
        try { await fillSuggestedProfileIdentity(); } catch (e) { notify(e.message, true); }
      };

      const btnAutoPoll = document.getElementById("btn-autopoll");
      btnAutoPoll.onclick = () => {
        autoPoll = !autoPoll;
        btnAutoPoll.classList.toggle("on", autoPoll);
        notify(autoPoll ? "Đã bật tự động cập nhật" : "Đã tạm dừng tự động cập nhật");
      };

      elSearch.oninput = () => {
        elSearchWrap.classList.toggle("has-val", elSearch.value.length > 0);
        renderRoster();
      };
      document.getElementById("btn-search-clear").onclick = () => {
        elSearch.value = "";
        elSearchWrap.classList.remove("has-val");
        renderRoster();
        elSearch.focus();
      };
      elFilterOs.onchange = () => {
        animateRosterNext = true;
        renderRoster();
      };

      document.getElementById("btn-parse-proxy").onclick = async () => {
        const raw = document.getElementById("f-proxy-paste").value.trim();
        if (!raw) return;
        try {
          const parsed = await api("/api/proxy/parse", "POST", { raw });
          document.getElementById("f-proxy-mode").value = parsed.protocol;
          document.getElementById("f-proxy-host").value = parsed.host;
          document.getElementById("f-proxy-port").value = String(parsed.port);
          document.getElementById("f-proxy-user").value = parsed.username || "";
          document.getElementById("f-proxy-pass").value = parsed.password || "";
          notify("Đã tách proxy: " + parsed.protocol + "://" + parsed.host + ":" + parsed.port);
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-check-proxy").onclick = async () => {
        const outEl = document.getElementById("proxy-check-out");
        const mode = document.getElementById("f-proxy-mode").value;
        if (mode === "direct") {
          outEl.className = "banner-result mono show";
          outEl.textContent = "Đang chọn kết nối trực tiếp qua Nyxium Relay.";
          return;
        }
        outEl.className = "banner-result mono show";
        outEl.textContent = "Đang kiểm tra SSRF & đo kết nối TCP...";
        try {
          const res = await api("/api/proxy/check", "POST", {
            protocol: mode,
            host: document.getElementById("f-proxy-host").value.trim(),
            port: Number(document.getElementById("f-proxy-port").value),
          });
          outEl.className = "banner-result mono show " + (res.reachable ? "ok" : "err");
          outEl.textContent = res.reachable
            ? "OK · SSRF an toàn · TCP " + res.latencyMs + "ms · IP=" + (res.resolvedIps || []).join(", ")
            : "Lỗi · " + (res.error || res.ssrfReason || "Không kết nối được");
        } catch (e) {
          outEl.className = "banner-result mono show err";
          outEl.textContent = "Lỗi · " + e.message;
        }
      };

      document.getElementById("btn-wb-parse-check").onclick = async () => {
        const raw = document.getElementById("wb-proxy-raw").value.trim();
        const out = document.getElementById("wb-check-result");
        if (!raw) return;
        out.className = "banner-result mono show";
        out.textContent = "Đang tách chuỗi và kiểm tra kết nối...";
        try {
          const p = await api("/api/proxy/parse", "POST", { raw });
          const res = await api("/api/proxy/check", "POST", { host: p.host, port: p.port });
          out.className = "banner-result mono show " + (res.reachable ? "ok" : "err");
          out.textContent = res.reachable
            ? p.protocol.toUpperCase() + " " + p.host + ":" + p.port + " · OK · TCP " + res.latencyMs + "ms · IP=" + (res.resolvedIps || []).join(", ")
            : p.protocol.toUpperCase() + " " + p.host + ":" + p.port + " · Lỗi: " + (res.error || res.ssrfReason || "Thất bại");
        } catch (e) {
          out.className = "banner-result mono show err";
          out.textContent = "Lỗi · " + e.message;
        }
      };

      document.getElementById("btn-save-drawer").onclick = async () => {
        const mode = document.getElementById("f-proxy-mode").value;
        const customRaw = document.getElementById("f-ad-custom").value
          .split(/[\\r\\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);

        const proxyPayload = mode === "direct"
          ? null
          : {
              protocol: mode,
              host: document.getElementById("f-proxy-host").value.trim(),
              port: Number(document.getElementById("f-proxy-port").value),
              username: document.getElementById("f-proxy-user").value.trim() || undefined,
              password: document.getElementById("f-proxy-pass").value || undefined,
              rotationUrl: document.getElementById("f-proxy-rot").value.trim() || undefined,
            };

        const dohMode = document.getElementById("f-doh-mode").value;
        const dohCustomVal = document.getElementById("f-doh-custom").value.trim();

        const body = {
          id: document.getElementById("f-id").value.trim() || undefined,
          customNo: document.getElementById("f-custom-no").value.trim(),
          group: document.getElementById("f-group").value.trim(),
          tags: document.getElementById("f-profile-tags").value.split("\\n").map((tag) => tag.trim()).filter(Boolean),
          name: document.getElementById("f-name").value.trim(),
          os: document.getElementById("f-os").value,
          countryCode: document.getElementById("f-country").value,
          noiseStrategy: document.getElementById("f-noise").value,
          webrtcPolicy: document.getElementById("f-webrtc").value,
          browserRuntime: document.getElementById("f-runtime") ? document.getElementById("f-runtime").value : "nyxium",
          folderId: document.getElementById("f-folder") ? (document.getElementById("f-folder").value || null) : null,
          platform: document.getElementById("f-platform") ? document.getElementById("f-platform").value.trim() : "",
          ...(document.getElementById("f-totp") && document.getElementById("f-totp").value.trim() ? { totpSecret: document.getElementById("f-totp").value.trim() } : {}),
          username: document.getElementById("f-username") ? document.getElementById("f-username").value.trim() : "",
          ...(document.getElementById("f-password") && document.getElementById("f-password").value ? { password: document.getElementById("f-password").value } : {}),
          email: document.getElementById("f-email") ? document.getElementById("f-email").value.trim() : "",
          ...(document.getElementById("f-email-pass") && document.getElementById("f-email-pass").value ? { emailPassword: document.getElementById("f-email-pass").value } : {}),
          notes: document.getElementById("f-notes").value,
          bookmarks: drawerBookmarks,
          proxy: proxyPayload,
          clearPassword: document.getElementById("f-clear-pass").checked,
          policy: {
            adBlockEnabled: document.getElementById("f-ad-enabled").checked,
            adBlockLevel: document.getElementById("f-ad-level").value,
            adBlockCustomDomains: customRaw,
            dohMode,
            dohCustomUrl: dohCustomVal,
            tlsFragmentEnabled: document.getElementById("f-tls-frag").checked,
            tlsFragmentSize: Number(document.getElementById("f-tls-frag-size").value),
            maxCookieAgeDays: Number(document.getElementById("f-cookie-days").value),
            popupMode: document.getElementById("f-popup").value,
            clipboardMode: document.getElementById("f-clip").value,
            hideInspector: document.getElementById("f-hide-insp").checked,
            disableMachineId: document.getElementById("f-dis-mach").checked,
            disableAiMode: document.getElementById("f-dis-ai").checked,
            stripTrackingParams: document.getElementById("f-strip-params").checked,
            cnameUncloakEnabled: document.getElementById("f-cname-uncloak").checked,
            blockCookieBanners: document.getElementById("f-cookie-banners").checked,
            httpsOnlyMode: document.getElementById("f-https-only").checked,
          },
        };

        try {
          if (editingId) {
            await api("/api/profiles/" + encodeURIComponent(editingId), "PUT", body);
            notify("Đã cập nhật " + body.name);
          } else {
            const created = await api("/api/profiles", "POST", body);
            notify("Đã tạo hồ sơ " + created.name);
          }
          closeDrawer();
          await refresh();
          if (typeof loadFolders === "function") void loadFolders();
        } catch (e) {
          notify(e.message, true);
        }
      };

      // Drawer Proxy GeoIP Align, Privacy, Data, Templates, Cookies, Warmup, Sync, QR LAN, Command Palette
      document.getElementById("btn-align-geoip").onclick = async () => {
        if (!editingId) {
          notify("Lưu hồ sơ trước khi khớp GeoIP", true);
          return;
        }
        try {
          const r = await api("/api/profiles/" + encodeURIComponent(editingId) + "/align-geoip", "POST", {});
          notify("Đã khớp GeoIP: " + r.profile.fingerprint.locale + " / " + r.profile.fingerprint.timezoneId);
          await refresh();
          openDrawer(r.profile, "tab-proxy");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-bulk-proxy").onclick = async () => {
        const raw = document.getElementById("wb-proxy-bulk").value;
        const out = document.getElementById("wb-pool-result");
        if (!raw.trim()) return;
        try {
          const res = await api("/api/proxy-pool/import", "POST", { lines: raw });
          out.className = "banner-result mono show ok";
          out.textContent = "Đã nhập " + res.imported.length + " · Trùng " + res.skipped + " · Lỗi " + res.errors.length;
          await renderProxyWorkbench();
        } catch (e) {
          out.className = "banner-result mono show err";
          out.textContent = e.message;
        }
      };

      document.getElementById("btn-pool-check-batch").onclick = async () => {
        const ids = proxyPoolItems.slice(0, 20).map((x) => x.id);
        if (ids.length === 0) return;
        try {
          await api("/api/proxy-pool/check-batch", "POST", { ids });
          notify("Đã kiểm tra GeoIP hàng loạt (" + ids.length + " proxy)");
          await renderProxyWorkbench();
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-add-bookmark").onclick = () => {
        const title = document.getElementById("f-bm-title").value.trim();
        const url = document.getElementById("f-bm-url").value.trim();
        if (!title || !url) return;
        drawerBookmarks.push({ title, url });
        document.getElementById("f-bm-title").value = "";
        document.getElementById("f-bm-url").value = "";
        renderBookmarkList();
      };

      document.getElementById("btn-add-zapper").onclick = async () => {
        if (!editingId) { notify("Lưu hồ sơ trước khi thêm luật Zapper", true); return; }
        try {
          await api("/api/profiles/" + encodeURIComponent(editingId) + "/zapper-rules", "POST", {
            hostPattern: document.getElementById("f-zapper-host").value.trim() || "*",
            cssSelector: document.getElementById("f-zapper-selector").value.trim(),
          });
          document.getElementById("f-zapper-selector").value = "";
          await refreshDrawerExtensions(editingId);
          notify("Đã thêm luật Element Zapper");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-add-userscript").onclick = async () => {
        if (!editingId) { notify("Lưu hồ sơ trước khi lưu UserScript", true); return; }
        try {
          await api("/api/profiles/" + encodeURIComponent(editingId) + "/userscripts", "POST", {
            name: document.getElementById("f-us-name").value.trim(),
            matchPattern: document.getElementById("f-us-match").value.trim(),
            runAt: document.getElementById("f-us-runat").value,
            code: document.getElementById("f-us-code").value,
            enabled: true,
          });
          document.getElementById("f-us-name").value = "";
          document.getElementById("f-us-code").value = "";
          await refreshDrawerExtensions(editingId);
          notify("Đã lưu UserScript");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-save-template").onclick = async () => {
        const tplName = document.getElementById("f-tpl-name").value.trim();
        if (!tplName) { notify("Nhập tên mẫu", true); return; }
        try {
          await api("/api/templates", "POST", {
            name: tplName,
            os: document.getElementById("f-os").value,
            countryCode: document.getElementById("f-country").value,
            noiseStrategy: document.getElementById("f-noise").value,
            group: document.getElementById("f-group").value.trim() || undefined,
            notes: document.getElementById("f-notes").value,
            bookmarks: drawerBookmarks,
            policy: {
              adBlockEnabled: document.getElementById("f-ad-enabled").checked,
              adBlockLevel: document.getElementById("f-ad-level").value,
              dohMode: document.getElementById("f-doh-mode").value,
              tlsFragmentEnabled: document.getElementById("f-tls-frag").checked,
              stripTrackingParams: document.getElementById("f-strip-params").checked,
              cnameUncloakEnabled: document.getElementById("f-cname-uncloak").checked,
              blockCookieBanners: document.getElementById("f-cookie-banners").checked,
              httpsOnlyMode: document.getElementById("f-https-only").checked,
            },
          });
          document.getElementById("f-tpl-name").value = "";
          notify("Đã lưu mẫu " + tplName);
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-export-cookies-json").onclick = async () => {
        if (!editingId) return;
        try {
          const res = await api("/api/profiles/" + encodeURIComponent(editingId) + "/cookies?format=json", "GET");
          document.getElementById("f-cookies-io").value = res.content || "[]";
          notify("Đã xuất " + res.count + " cookie (JSON)");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-export-cookies-netscape").onclick = async () => {
        if (!editingId) return;
        try {
          const res = await api("/api/profiles/" + encodeURIComponent(editingId) + "/cookies?format=netscape", "GET");
          document.getElementById("f-cookies-io").value = res.content || "";
          notify("Đã xuất " + res.count + " cookie (Netscape)");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-import-cookies").onclick = async () => {
        if (!editingId) { notify("Lưu hồ sơ trước khi nhập cookie", true); return; }
        const raw = document.getElementById("f-cookies-io").value;
        try {
          const res = await api("/api/profiles/" + encodeURIComponent(editingId) + "/cookies", "POST", { data: raw, format: "auto" });
          notify("Đã nhập " + res.importedCount + " cookie" + (res.appliedLive ? " (áp dụng nóng)" : ""));
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-warmup-start").onclick = async () => {
        if (!editingId) return;
        try {
          const maxSites = Number(document.getElementById("f-warmup-sites").value) || 5;
          const st = await api("/api/profiles/" + encodeURIComponent(editingId) + "/warmup/start", "POST", { maxSites });
          document.getElementById("warmup-status-chip").textContent = st.state + " (0/" + st.total + ")";
          notify("Đã bắt đầu làm ấm Cookie");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-warmup-stop").onclick = async () => {
        if (!editingId) return;
        try {
          const res = await api("/api/profiles/" + encodeURIComponent(editingId) + "/warmup/stop", "POST", {});
          document.getElementById("warmup-status-chip").textContent = res.status.state;
          notify("Đã dừng làm ấm Cookie");
        } catch (e) { notify(e.message, true); }
      };

      function renderSyncControls() {
        const running = profiles.filter((p) => p.session && p.session.running);
        const selLeader = document.getElementById("sync-leader");
        const prevLeader = selLeader.value;
        selLeader.textContent = "";
        running.forEach((p) => {
          const opt = document.createElement("option");
          opt.value = p.id;
          opt.textContent = "Leader: " + p.name;
          selLeader.appendChild(opt);
        });
        if (prevLeader && running.some((p) => p.id === prevLeader)) selLeader.value = prevLeader;

        const fHost = document.getElementById("sync-followers");
        const prevChecked = new Set(Array.from(fHost.querySelectorAll("input:checked")).map((i) => i.value));
        fHost.textContent = "";
        running.forEach((p) => {
          if (p.id === selLeader.value) return;
          const lbl = el("label", "chip-quiet");
          lbl.style.cursor = "pointer";
          lbl.style.gap = "4px";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.value = p.id;
          cb.checked = prevChecked.has(p.id);
          lbl.append(cb, document.createTextNode(p.name));
          fHost.appendChild(lbl);
        });
      }

      document.getElementById("sync-leader").onchange = renderSyncControls;
      document.getElementById("btn-sync-toggle").onclick = () => {
        elSyncBar.classList.toggle("open");
        renderSyncControls();
      };

      document.getElementById("btn-sync-start").onclick = async () => {
        const leaderProfileId = document.getElementById("sync-leader").value;
        const followerProfileIds = Array.from(document.querySelectorAll("#sync-followers input:checked")).map((i) => i.value);
        const minMs = Number(document.getElementById("sync-jitter-min").value) || 0;
        const maxMs = Number(document.getElementById("sync-jitter-max").value) || minMs;
        try {
          const st = await api("/api/synchronizer/start", "POST", {
            leaderProfileId,
            followerProfileIds,
            jitterRangeMs: [minMs, maxMs],
          });
          document.getElementById("sync-status-badge").textContent = "Đang đồng bộ " + st.followerProfileIds.length + " tab";
          notify("Đã bật đồng bộ cửa sổ");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-sync-stop").onclick = async () => {
        try {
          await api("/api/synchronizer/stop", "POST", {});
          document.getElementById("sync-status-badge").textContent = "Đang tắt";
          notify("Đã dừng đồng bộ");
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-sync-nav").onclick = async () => {
        const url = document.getElementById("sync-nav-url").value.trim();
        if (!url) return;
        try {
          const r = await api("/api/synchronizer/dispatch", "POST", { type: "navigate", url });
          notify("Đã đẩy điều hướng tới " + r.dispatched + " cửa sổ");
        } catch (e) { notify(e.message, true); }
      };

      function renderSafeQrSvg(host, svgStr) {
        host.textContent = "";
        if (typeof svgStr !== "string" || !svgStr.startsWith("<svg ")) return;
        const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml");
        const root = doc && doc.documentElement;
        if (!root || root.tagName.toLowerCase() !== "svg") return;
        const cleanSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        ["xmlns", "width", "height", "viewBox", "shape-rendering"].forEach((attr) => {
          const val = root.getAttribute(attr);
          if (val) cleanSvg.setAttribute(attr, val);
        });
        Array.from(root.children).forEach((child) => {
          const tag = child.tagName.toLowerCase();
          if (tag !== "rect" && tag !== "path") return;
          const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
          ["width", "height", "x", "y", "d", "fill"].forEach((a) => {
            const v = child.getAttribute(a);
            if (v !== null) node.setAttribute(a, v);
          });
          cleanSvg.appendChild(node);
        });
        host.appendChild(cleanSvg);
      }

      function closeLanShareModal() {
        elLanModal.classList.remove("open");
        if (lanCountdownTimer) {
          clearInterval(lanCountdownTimer);
          lanCountdownTimer = null;
        }
      }

      async function openLanShareModal(p) {
        currentLanProfile = p;
        currentLanTicket = null;
        document.getElementById("lan-qr-svg").textContent = "Đang tạo QR...";
        document.getElementById("lan-share-uri").value = "";
        elLanModal.classList.add("open");
        try {
          const ticket = await api("/api/profiles/" + encodeURIComponent(p.id) + "/lan-share", "POST", {});
          currentLanTicket = ticket;
          renderSafeQrSvg(document.getElementById("lan-qr-svg"), ticket.qrSvg);
          document.getElementById("lan-share-uri").value = ticket.shareUri;
          const expMs = Date.parse(ticket.expiresAt);
          const updateTtl = () => {
            const rem = Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
            document.getElementById("lan-ttl-countdown").textContent = rem > 0 ? ("TTL " + rem + "s") : "Đã hết hạn";
          };
          updateTtl();
          if (lanCountdownTimer) clearInterval(lanCountdownTimer);
          lanCountdownTimer = setInterval(updateTtl, 1000);
        } catch (e) { notify(e.message, true); }
      }

      document.getElementById("btn-close-lan-modal").onclick = closeLanShareModal;
      elLanModal.onclick = (e) => { if (e.target === elLanModal) closeLanShareModal(); };

      document.getElementById("btn-lan-copy-uri").onclick = async () => {
        const uri = document.getElementById("lan-share-uri").value;
        if (!uri) return;
        const ok = await copyToClipboard(uri);
        notify(ok ? "Đã sao chép URI chia sẻ LAN" : "Không thể sao chép vào clipboard", !ok);
      };

      document.getElementById("btn-lan-revoke").onclick = async () => {
        if (!currentLanTicket) return;
        try {
          await api("/api/lan-share/" + encodeURIComponent(currentLanTicket.id), "DELETE");
          notify("Đã thu hồi liên kết QR LAN");
          closeLanShareModal();
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-pack-download").onclick = async () => {
        if (!currentLanProfile) return;
        try {
          const passphrase = document.getElementById("pack-export-pass").value;
          const res = await api("/api/profiles/" + encodeURIComponent(currentLanProfile.id) + "/export-pack", "POST", { passphrase });
          const blob = new Blob([JSON.stringify(res.envelope, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          const objectUrl = URL.createObjectURL(blob);
          a.href = objectUrl;
          a.download = currentLanProfile.id + ".nyxpack";
          a.click();
          setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
          notify(res.keyBase64Url ? ("Đã xuất .nyxpack (Key: " + res.keyBase64Url + ")") : "Đã xuất .nyxpack bảo vệ bằng mật khẩu");
        } catch (e) { notify(e.message, true); }
      };

      async function openImportOrTemplateModal() {
        elImportModal.classList.add("open");
        try {
          const data = await api("/api/templates?limit=50", "GET");
          templatesList = data.items || [];
          const sel = document.getElementById("tpl-modal-select");
          sel.textContent = "";
          if (templatesList.length === 0) {
            const opt = document.createElement("option");
            opt.value = "";
            opt.textContent = "(Chưa có mẫu nào)";
            sel.appendChild(opt);
          } else {
            templatesList.forEach((t) => {
              const opt = document.createElement("option");
              opt.value = t.id;
              opt.textContent = t.name + " (" + t.os + " / " + t.countryCode + ")";
              sel.appendChild(opt);
            });
          }
        } catch (_) {}
      }

      document.getElementById("btn-new-from-template").onclick = openImportOrTemplateModal;
      document.getElementById("btn-import-pack").onclick = openImportOrTemplateModal;
      document.getElementById("btn-close-import-modal").onclick = () => elImportModal.classList.remove("open");
      elImportModal.onclick = (e) => { if (e.target === elImportModal) elImportModal.classList.remove("open"); };

      document.getElementById("pack-import-file").onchange = async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        document.getElementById("pack-import-json").value = await file.text();
      };

      document.getElementById("btn-tpl-create-profile").onclick = async () => {
        const tplId = document.getElementById("tpl-modal-select").value;
        if (!tplId) { notify("Chưa có mẫu để tạo", true); return; }
        try {
          const name = document.getElementById("tpl-modal-name").value.trim() || undefined;
          const created = await api("/api/templates/" + encodeURIComponent(tplId) + "/create-profile", "POST", { name });
          elImportModal.classList.remove("open");
          notify("Đã tạo hồ sơ từ mẫu: " + created.name);
          await refresh();
        } catch (e) { notify(e.message, true); }
      };

      document.getElementById("btn-pack-import-submit").onclick = async () => {
        const rawJson = document.getElementById("pack-import-json").value.trim();
        const secret = document.getElementById("pack-import-pass").value;
        const newProfileName = document.getElementById("pack-import-name").value.trim() || undefined;
        if (!rawJson || !secret) { notify("Nhập nội dung .nyxpack và mật khẩu/khóa", true); return; }
        try {
          const envelope = JSON.parse(rawJson);
          const payload = envelope.kdf === "raw"
            ? { envelope, keyBase64Url: secret.trim(), newProfileName }
            : { envelope, passphrase: secret, newProfileName };
          const imported = await api("/api/profiles/import-pack", "POST", payload);
          elImportModal.classList.remove("open");
          notify("Đã nhập hồ sơ .nyxpack: " + imported.name);
          await refresh();
        } catch (e) { notify(e.message, true); }
      };

      function buildCommandItems(query) {
        const q = (query || "").trim().toLowerCase();
        const items = [
          { label: "Tạo hồ sơ mới", meta: "Action", run: () => openDrawer(null) },
          { label: "Tạo từ mẫu / Nhập .nyxpack", meta: "Template / Pack", run: () => openImportOrTemplateModal() },
          { label: "Mở Kho & Kiểm tra Proxy", meta: "View", run: () => selectView("proxies", null) },
          { label: "Mở Quản lý Trình duyệt (Engine)", meta: "View", run: () => selectView("engine", null) },
          { label: "Mở Mobile & QR LAN (iPhone / iPad)", meta: "View", run: () => selectView("mobile", null) },
          { label: "Mở Trung tâm Cập nhật (Desktop & Browser)", meta: "Updates", run: () => selectView("updates", null) },
          { label: "Bật / Tắt thanh Đồng bộ cửa sổ", meta: "Sync", run: () => { elSyncBar.classList.toggle("open"); renderSyncControls(); } },
        ];
        profiles.forEach((p) => {
          const running = Boolean(p.session && p.session.running);
          items.push({
            label: (running ? "Dừng: " : "Mở: ") + p.name,
            meta: p.id,
            run: async () => {
              await api("/api/profiles/" + encodeURIComponent(p.id) + (running ? "/stop" : "/launch"), "POST", {});
              await refresh();
            },
          });
          items.push({
            label: "Đổi danh tính: " + p.name,
            meta: "Quick Burn",
            run: () => triggerNewIdentity(p),
          });
          items.push({
            label: "Làm ấm Cookie: " + p.name,
            meta: "Warm-up",
            run: () => api("/api/profiles/" + encodeURIComponent(p.id) + "/warmup/start", "POST", { maxSites: 5 }).then(() => notify("Đang làm ấm " + p.name)),
          });
          items.push({
            label: "Xuất sang iOS (QR LAN): " + p.name,
            meta: ".nyxpack",
            run: () => openLanShareModal(p),
          });
        });
        return items.filter((it) => !q || (it.label + " " + it.meta).toLowerCase().includes(q)).slice(0, 14);
      }

      function renderCommandPalette() {
        const items = buildCommandItems(elCmdInput.value);
        if (cmdIndex >= items.length) cmdIndex = Math.max(0, items.length - 1);
        elCmdList.textContent = "";
        items.forEach((it, idx) => {
          const btn = el("button", "cmd-item" + (idx === cmdIndex ? " active" : ""));
          btn.type = "button";
          btn.appendChild(el("span", "", it.label));
          btn.appendChild(el("span", "cmd-meta", it.meta));
          btn.onclick = () => {
            elCmdBackdrop.classList.remove("open");
            void it.run();
          };
          elCmdList.appendChild(btn);
        });
        return items;
      }

      function openCommandPalette() {
        cmdIndex = 0;
        elCmdInput.value = "";
        renderCommandPalette();
        elCmdBackdrop.classList.add("open");
        elCmdInput.focus();
      }

      document.getElementById("btn-cmd-palette").onclick = openCommandPalette;
      elCmdBackdrop.onclick = (e) => { if (e.target === elCmdBackdrop) elCmdBackdrop.classList.remove("open"); };
      elCmdInput.oninput = () => { cmdIndex = 0; renderCommandPalette(); };
      elCmdInput.onkeydown = (e) => {
        const items = buildCommandItems(elCmdInput.value);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          cmdIndex = items.length > 0 ? (cmdIndex + 1) % items.length : 0;
          renderCommandPalette();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          cmdIndex = items.length > 0 ? (cmdIndex - 1 + items.length) % items.length : 0;
          renderCommandPalette();
        } else if (e.key === "Enter" && items[cmdIndex]) {
          e.preventDefault();
          elCmdBackdrop.classList.remove("open");
          void items[cmdIndex].run();
        }
      };

      // Keyboard Shortcuts: "Ctrl+K" command palette, "/" search, "Esc" dismiss overlays
      document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
          e.preventDefault();
          if (elCmdBackdrop.classList.contains("open")) {
            elCmdBackdrop.classList.remove("open");
          } else {
            openCommandPalette();
          }
          return;
        }
        if (e.key === "Escape") {
          if (elCmdBackdrop.classList.contains("open")) {
            elCmdBackdrop.classList.remove("open");
            return;
          }
          if (elLanModal.classList.contains("open")) {
            closeLanShareModal();
            return;
          }
          if (elImportModal.classList.contains("open")) {
            elImportModal.classList.remove("open");
            return;
          }
          const elIoModal = document.getElementById("io-parity-modal");
          if (elIoModal && elIoModal.classList.contains("open")) {
            elIoModal.classList.remove("open");
            return;
          }
          if (elConfirmBackdrop.classList.contains("open")) {
            closeConfirm(false);
            return;
          }
          if (elPopover.classList.contains("open")) {
            closePopover();
            return;
          }
          if (elDrawerBackdrop.classList.contains("open")) {
            closeDrawer();
            return;
          }
        }
        const tag = (e.target && e.target.tagName) || "";
        if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          e.preventDefault();
          if (isToolNav(activeNav)) {
            selectView("all", null);
          }
          elSearch.focus();
        }
      });

      syncNavIndicator(true);
      syncThemeThumb(true);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
          syncNavIndicator(true);
          syncThemeThumb(true);
        });
      }
      /*__NYXIUM_PARITY_INIT__*/
      refresh();
      void loadAppStatusVersions();
      void loadEngineStatus();
      void loadUpdatesStatus(false);
      setInterval(() => {
        if (autoPoll && !elDrawerBackdrop.classList.contains("open") && !elPopover.classList.contains("open")) {
          refresh(true);
        }
      }, 4500);
    })();`;
