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
        const data = await res.json();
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

      function updateRailToggle(collapsed) {
        elSidebar.classList.toggle("collapsed", collapsed);
        elRailToggle.textContent = "";
        elRailToggle.appendChild(svgIcon(collapsed ? "chevronRight" : "chevronLeft", true));
        elRailToggle.title = collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên";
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
      window.addEventListener("resize", () => {
        syncNavIndicator(true);
        syncThemeThumb(true);
        if (elDrawerBackdrop.classList.contains("open")) syncTabIndicator(true);
      });
      let sidebarCollapsed = false;
      try { sidebarCollapsed = localStorage.getItem(SIDEBAR_KEY) === "1"; } catch (_) {}
      updateRailToggle(sidebarCollapsed);
      elRailToggle.onclick = (e) => {
        if (e && e.detail > 0) elRailToggle.blur();
        sidebarCollapsed = !sidebarCollapsed;
        try { localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? "1" : "0"); } catch (_) {}
        updateRailToggle(sidebarCollapsed);
      };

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
        const q = (elSearch.value || "").trim().toLowerCase();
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
            const hay = (p.name + " " + p.id + " " + (p.customNo || "") + " " + (p.group || "") + " " + (p.proxy ? p.proxy.host : "")).toLowerCase();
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

      function updateBulkBar() {
        const bar = document.getElementById("bulk-bar");
        const count = selectedIds.size;
        bar.classList.toggle("open", count > 0 && activeNav !== "proxies" && activeNav !== "engine");
        document.getElementById("bulk-count").textContent = count + " đã chọn";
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

        document.getElementById("cnt-all").textContent = String(profiles.length);
        document.getElementById("cnt-running").textContent = String(running);
        document.getElementById("cnt-isp").textContent = String(ispCount);
        document.getElementById("cnt-shield").textContent = String(shieldCount);
        document.getElementById("cnt-proxies").textContent = String(proxyCount);
        const cntEngine = document.getElementById("cnt-engine");
        if (cntEngine && engineStatusCache) {
          cntEngine.textContent = engineStatusCache.found ? "OK" : "Thiếu";
        }

        document.getElementById("st-running").textContent = String(running);
        document.getElementById("st-total").textContent = String(profiles.length);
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

      function selectView(nav, groupName) {
        const nextGroup = groupName || null;
        const changed = nav !== activeNav || nextGroup !== activeGroup;
        activeNav = nav;
        activeGroup = nextGroup;
        document.querySelectorAll(".navitem[data-nav]").forEach((btn) => {
          btn.classList.toggle("active", activeGroup === null && btn.getAttribute("data-nav") === nav);
        });
        const isProxyView = nav === "proxies" && activeGroup === null;
        const isEngineView = nav === "engine" && activeGroup === null;
        const vRoster = document.getElementById("view-roster");
        const vProxies = document.getElementById("view-proxies");
        const vEngine = document.getElementById("view-engine");
        vRoster.classList.toggle("is-active", !isProxyView && !isEngineView);
        vProxies.classList.toggle("is-active", isProxyView);
        if (vEngine) vEngine.classList.toggle("is-active", isEngineView);
        document.getElementById("roster-head-controls").classList.toggle("is-hidden", isProxyView || isEngineView);

        const titles = {
          all: "Tất cả hồ sơ",
          running: "Hồ sơ đang chạy",
          isp: "Vượt chặn ISP",
          shield: "Nyxium Shield",
          proxies: "Kiểm tra Proxy",
          engine: "Trình duyệt & Mobile",
        };
        const titleEl = document.getElementById("page-title");
        titleEl.textContent = activeGroup ? ("Nhóm / " + activeGroup) : (titles[nav] || "Tất cả hồ sơ");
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
        syncNavIndicator(!changed);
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
        } catch (_) {}

        const dupWarn = document.getElementById("wb-dup-warnings");
        if (proxyDuplicates.length > 0) {
          dupWarn.className = "banner-result show";
          dupWarn.textContent = "Cảnh báo trùng IP Proxy: " + proxyDuplicates.map((c) => c.hostPort + " (" + c.profileNames.join(", ") + ")").join(" | ");
        } else {
          dupWarn.className = "banner-result";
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
              await api("/api/proxy-pool/" + encodeURIComponent(item.id), "DELETE");
              await renderProxyWorkbench();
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
            } catch (e) {
              notify(e.message, true);
              useBtn.disabled = false;
            }
          };
          row.appendChild(useBtn);
          list.appendChild(row);
        }
        if (candidates.length === 0) {
          list.appendChild(el("div", "engine-meta", "Không có ứng viên trình duyệt nào được tìm thấy trên máy."));
        }
        if (prefRow && prefLabel) {
          const hasPref = Boolean(status.preferredPath);
          prefRow.style.display = hasPref ? "flex" : "none";
          prefLabel.textContent = hasPref ? ("Engine đã lưu: " + status.preferredPath) : "";
        }
        if (badge) badge.textContent = status.found ? "OK" : "Thiếu";
      }

      function renderEngineRelease(release) {
        const info = document.getElementById("engine-release-info");
        const btnLatest = document.getElementById("btn-engine-download-latest");
        if (!info) return;
        info.textContent = "";
        if (!release) {
          info.appendChild(el("div", "engine-meta-line", "Không kiểm tra được bản phát hành mới nhất."));
          if (btnLatest) btnLatest.textContent = "Tải bản mới nhất";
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
      }

      function renderEngineDownload(download) {
        const wrap = document.getElementById("engine-download-progress");
        const bar = document.getElementById("engine-progress-bar");
        const status = document.getElementById("engine-download-status");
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
        else if (phase === "extracting") text = "Đang giải nén gói engine...";
        else if (phase === "installing") text = "Đang cài đặt engine vào thư mục ứng dụng...";
        else if (phase === "done") text = "Đã cài đặt " + (download.fileName || "engine") + " và kích hoạt làm trình duyệt mặc định.";
        else if (phase === "error") text = "Tải thất bại: " + (download.error || "Lỗi không xác định");
        status.className = "banner-result show mono" + (phase === "error" ? " err" : (phase === "done" ? " ok" : ""));
        status.textContent = text;
      }

      function syncEngineDownloadButtons() {
        const latest = document.getElementById("btn-engine-download-latest");
        const urlBtn = document.getElementById("btn-engine-download-url");
        const clearBtn = document.getElementById("btn-engine-clear");
        const busy = Boolean(engineStatusCache && engineStatusCache.download && engineStatusCache.download.inProgress);
        if (latest) {
          const hasAsset = Boolean(engineReleaseCache && engineReleaseCache.asset);
          latest.disabled = busy || !hasAsset;
          latest.title = hasAsset ? "" : ((engineReleaseCache && engineReleaseCache.message) || "Chưa có gói engine để tải");
        }
        if (urlBtn) urlBtn.disabled = busy;
        if (clearBtn) clearBtn.disabled = busy || !(engineStatusCache && engineStatusCache.preferredPath);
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
            loadMobileLinks(),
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
        if (mobileLinkCache) renderMobileLinks(mobileLinkCache);
        syncEngineDownloadButtons();
        void refreshEngineView(false);
      }

      async function startEngineDownload(payload) {
        const latest = document.getElementById("btn-engine-download-latest");
        const urlBtn = document.getElementById("btn-engine-download-url");
        if (latest) latest.disabled = true;
        if (urlBtn) urlBtn.disabled = true;
        try {
          const progress = await api("/api/browser-engine/download", "POST", payload);
          if (engineStatusCache) engineStatusCache.download = progress;
          renderEngineDownload(progress);
          syncEngineDownloadButtons();
          ensureEngineDownloadPolling();
          notify("Bắt đầu tải gói trình duyệt");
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
                    notify("DoH " + p.name + ": " + dohLabel(r.ispBypass.dohMode) + (r.hotApplied ? " (nóng)" : ""));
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
              notify((r.ispBypass.tlsFragmentEnabled ? "Đã bật" : "Đã tắt") + " phân mảnh SNI cho " + p.name + (r.hotApplied ? " (nóng)" : ""));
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
              notify((res.adBlock.enabled ? "Đã bật" : "Đã tắt") + " Nyxium Shield cho " + p.name + (res.hotApplied ? " (nóng)" : ""));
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
                  await api("/api/profiles/" + encodeURIComponent(p.id) + "/adblock", "POST", {
                    enabled: adEnabled,
                    level: nextLevel,
                    customDomains: p.policy.adBlockCustomDomains || [],
                  });
                  notify("Đã đổi mức Nyxium Shield sang " + nextLevel);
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

              menu.append(mWarmup, mShare);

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
              lDel.append(svgIcon("trash", true), document.createTextNode("Xóa hồ sơ"));
              mDel.appendChild(lDel);
              mDel.onclick = async () => {
                closePopover();
                const ok = await openConfirm({
                  title: "Xóa hồ sơ",
                  message: "Bạn có chắc muốn xóa vĩnh viễn hồ sơ " + p.name + " (" + p.id + ")?",
                  confirmLabel: "Xóa hồ sơ",
                  danger: true,
                });
                if (!ok) return;
                try {
                  await api("/api/profiles/" + encodeURIComponent(p.id), "DELETE");
                  selectedIds.delete(p.id);
                  notify("Đã xóa " + p.name);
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

      function renderCurrentView() {
        renderSidebarCounts();
        if (activeNav === "proxies" && activeGroup === null) {
          renderProxyWorkbench();
        } else if (activeNav === "engine" && activeGroup === null) {
          renderEngineView();
        } else {
          renderRoster();
        }
      }

      async function refresh() {
        try {
          const data = await api("/api/profiles?limit=50&offset=0", "GET");
          profiles = data.items || [];
          const validSet = new Set(profiles.map((p) => p.id));
          selectedIds.forEach((id) => {
            if (!validSet.has(id)) selectedIds.delete(id);
          });
          renderSyncControls();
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

      // Bulk Actions
      document.getElementById("btn-bulk-clear").onclick = () => {
        selectedIds.clear();
        renderRoster();
      };
      document.getElementById("btn-bulk-launch").onclick = async () => {
        for (const id of Array.from(selectedIds)) {
          try { await api("/api/profiles/" + encodeURIComponent(id) + "/launch", "POST", {}); } catch (_) {}
        }
        notify("Đã gửi lệnh mở cho " + selectedIds.size + " hồ sơ");
        await refresh();
      };
      document.getElementById("btn-bulk-stop").onclick = async () => {
        for (const id of Array.from(selectedIds)) {
          try { await api("/api/profiles/" + encodeURIComponent(id) + "/stop", "POST", {}); } catch (_) {}
        }
        notify("Đã dừng các hồ sơ đã chọn");
        await refresh();
      };
      document.getElementById("btn-bulk-shield").onclick = async () => {
        for (const id of Array.from(selectedIds)) {
          const p = profiles.find((x) => x.id === id);
          if (!p) continue;
          try {
            await api("/api/profiles/" + encodeURIComponent(id) + "/adblock", "POST", {
              enabled: true,
              level: p.policy.adBlockLevel || "standard",
              customDomains: p.policy.adBlockCustomDomains || [],
            });
          } catch (_) {}
        }
        notify("Đã bật Nyxium Shield cho các hồ sơ đã chọn");
        await refresh();
      };
      document.getElementById("btn-bulk-doh").onclick = async () => {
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
          } catch (_) {}
        }
        notify("Đã bật DoH 1.1.1.1 cho các hồ sơ đã chọn");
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
              await api("/api/profiles/" + encodeURIComponent(profileId) + "/zapper-rules/" + encodeURIComponent(zr.id), "DELETE");
              await refreshDrawerExtensions(profileId);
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
              await api("/api/profiles/" + encodeURIComponent(profileId) + "/userscripts/" + encodeURIComponent(us.id), "DELETE");
              await refreshDrawerExtensions(profileId);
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
          document.getElementById("f-os").value = p.fingerprint.os;
          document.getElementById("f-country").value = deriveCountryFromFingerprint(p.fingerprint);
          document.getElementById("f-noise").value = p.fingerprint.noiseStrategy;
          document.getElementById("f-webrtc").value = p.fingerprint.webrtcPolicy;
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
          document.getElementById("f-os").value = "windows";
          document.getElementById("f-country").value = "US";
          document.getElementById("f-noise").value = "zero-pixel-noise";
          document.getElementById("f-webrtc").value = "disable_non_proxied_udp";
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
      document.getElementById("btn-refresh").onclick = refresh;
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
          name: document.getElementById("f-name").value.trim(),
          os: document.getElementById("f-os").value,
          countryCode: document.getElementById("f-country").value,
          noiseStrategy: document.getElementById("f-noise").value,
          webrtcPolicy: document.getElementById("f-webrtc").value,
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
        if (uri && navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(uri);
          notify("Đã sao chép URI chia sẻ LAN");
        }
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
          a.href = URL.createObjectURL(blob);
          a.download = currentLanProfile.id + ".nyxpack";
          a.click();
          URL.revokeObjectURL(a.href);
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
          { label: "Mở Kho Proxy tập trung", meta: "View", run: () => selectView("proxies", null) },
          { label: "Trình duyệt & Mobile (Engine, tải bản mới, QR LAN)", meta: "View", run: () => selectView("engine", null) },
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
          if (activeNav === "proxies") selectView("all", null);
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
      refresh();
      setInterval(() => {
        if (autoPoll && !elDrawerBackdrop.classList.contains("open") && !elPopover.classList.contains("open")) {
          refresh();
        }
      }, 4500);
    })();`;
