/** Client controller extension for all parity views (Agent/MCP, Scripts/Scheduler, Extensions, Services/Runtimes, Proxy Tools, Settings, Folders, Columns, Pagination, Import/Export, i18n). */
export const DASHBOARD_PARITY_SCRIPT_BODY = `
      // --- Parity State ---
      let activeFolderId = null;
      let folderTreeCache = [];
      let rosterPageSize = 50;
      let rosterPageOffset = 0;
      let rosterTotal = 0;
      let editingScriptId = null;
      let activeRunId = null;
      const COL_VIS_KEY = "nyxium.ui.colVis";
      let colVis = { group: true, proxy: true, isp: true, shield: true };
      try {
        const savedCols = JSON.parse(localStorage.getItem(COL_VIS_KEY) || "null");
        if (savedCols && typeof savedCols === "object") colVis = Object.assign(colVis, savedCols);
      } catch (_) {}

      function applyColumnVisibility() {
        const map = { group: ".col-group", proxy: ".col-proxy", isp: ".col-isp", shield: ".col-shield" };
        for (const key of Object.keys(map)) {
          document.querySelectorAll(map[key]).forEach((cell) => {
            cell.style.display = colVis[key] === false ? "none" : "";
          });
        }
      }

      // Initialize subtabs for Scripts & Settings
      initSubtabs("scripts-subtabs");
      initSubtabs("settings-subtabs");

      // Column Visibility Popover
      const btnColsToggle = document.getElementById("btn-cols-toggle");
      if (btnColsToggle) {
        btnColsToggle.onclick = (e) => {
          e.stopPropagation();
          openPopoverAt(btnColsToggle, (menu) => {
            [["group", "Nhóm / Thư mục"], ["proxy", "Proxy"], ["isp", "Vượt chặn ISP"], ["shield", "Nyxium Shield"]].forEach((pair) => {
              const item = el("button", "pop-item");
              item.type = "button";
              const left = el("span", "pop-item-left", (colVis[pair[0]] === false ? "[ ] " : "[x] ") + pair[1]);
              item.appendChild(left);
              item.onclick = () => {
                colVis[pair[0]] = colVis[pair[0]] === false;
                try { localStorage.setItem(COL_VIS_KEY, JSON.stringify(colVis)); } catch (_) {}
                applyColumnVisibility();
                closePopover();
              };
              menu.appendChild(item);
            });
          });
        };
      }

      // Pagination controls (25/50/100/200)
      const selPageSize = document.getElementById("roster-page-size");
      const btnRosterPrev = document.getElementById("btn-roster-prev");
      const btnRosterNext = document.getElementById("btn-roster-next");
      if (selPageSize) {
        selPageSize.onchange = () => {
          rosterPageSize = Number(selPageSize.value) || 50;
          rosterPageOffset = 0;
          refresh();
        };
      }
      if (btnRosterPrev) {
        btnRosterPrev.onclick = () => {
          rosterPageOffset = Math.max(0, rosterPageOffset - rosterPageSize);
          refresh();
        };
      }
      if (btnRosterNext) {
        btnRosterNext.onclick = () => {
          if (rosterPageOffset + rosterPageSize < rosterTotal) {
            rosterPageOffset += rosterPageSize;
            refresh();
          }
        };
      }

      function updateRosterPagerUi() {
        const info = document.getElementById("roster-page-info");
        if (info) {
          const from = rosterTotal === 0 ? 0 : rosterPageOffset + 1;
          const to = Math.min(rosterTotal, rosterPageOffset + profiles.length);
          info.textContent = from + "-" + to + " / " + rosterTotal;
        }
        if (btnRosterPrev) btnRosterPrev.disabled = rosterPageOffset <= 0;
        if (btnRosterNext) btnRosterNext.disabled = rosterPageOffset + rosterPageSize >= rosterTotal;
        applyColumnVisibility();
      }

      // --- Nested Folders ---
      async function loadFolders() {
        try {
          const data = await api("/api/folders", "GET");
          folderTreeCache = data.tree || [];
          renderFolderSidebar();
          populateFolderSelects();
        } catch (_) {}
      }

      function renderFolderSidebar() {
        const host = document.getElementById("folder-nav-list");
        if (!host) return;
        host.textContent = "";
        if (folderTreeCache.length === 0) {
          host.appendChild(el("div", "group-empty", "Chưa có thư mục"));
          return;
        }
        for (const f of folderTreeCache) {
          const row = el("div", "folder-row");
          const btn = el("button", "navitem" + (activeFolderId === f.id ? " active" : ""));
          btn.type = "button";
          btn.style.paddingLeft = (10 + Math.min(4, f.depth || 0) * 12) + "px";
          btn.appendChild(svgIcon("folder", true));
          btn.appendChild(el("span", "navlabel", f.name));
          btn.appendChild(el("span", "cnt", String(f.profileCount || 0)));
          btn.onclick = () => {
            activeFolderId = activeFolderId === f.id ? null : f.id;
            rosterPageOffset = 0;
            renderFolderSidebar();
            selectView("all", null, { keepFolder: true });
            refresh();
          };
          const del = el("button", "folder-del");
          del.type = "button";
          del.title = "Xóa thư mục " + f.name;
          del.setAttribute("aria-label", "Xóa thư mục " + f.name);
          del.appendChild(svgIcon("x", true));
          del.onclick = async (e) => {
            e.stopPropagation();
            const ok = await openConfirm({ title: "Xóa thư mục", message: "Xóa thư mục " + f.name + "? Hồ sơ bên trong sẽ giữ nguyên.", confirmLabel: "Xóa", danger: true });
            if (!ok) return;
            try {
              await api("/api/folders/" + encodeURIComponent(f.id), "DELETE");
              if (activeFolderId === f.id) activeFolderId = null;
              await loadFolders();
              await refresh();
            } catch (err) { notify(err.message, true); }
          };
          row.append(btn, del);
          host.appendChild(row);
        }
      }

      function populateFolderSelects() {
        ["f-folder", "grant-folder"].forEach((id) => {
          const sel = document.getElementById(id);
          if (!sel) return;
          const prev = sel.value;
          sel.textContent = "";
          const empty = el("option", "", "Không chọn thư mục");
          empty.value = "";
          sel.appendChild(empty);
          for (const f of folderTreeCache) {
            const opt = el("option", "", "  ".repeat(f.depth || 0) + f.name);
            opt.value = f.id;
            sel.appendChild(opt);
          }
          if (prev) sel.value = prev;
        });
      }

      const btnFolderAdd = document.getElementById("btn-folder-add");
      if (btnFolderAdd) {
        btnFolderAdd.onclick = async () => {
          const name = window.prompt("Tên thư mục mới:");
          if (!name || !name.trim()) return;
          try {
            await api("/api/folders", "POST", { name: name.trim(), parentId: activeFolderId || undefined });
            notify("Đã tạo thư mục " + name.trim());
            await loadFolders();
          } catch (err) { notify(err.message, true); }
        };
      }

      // --- Agent & MCP View ---
      let lastMcpInfo = null;
      let mcpToolsCache = { nyxium: [], playwright: [] };
      let mcpToolGroup = "all";
      let mcpToolQuery = "";

      function renderAgentToolsGrid() {
        const grid = document.getElementById("agent-tools-grid");
        const cntEl = document.getElementById("agent-tools-count");
        if (!grid) return;
        grid.textContent = "";
        const q = (mcpToolQuery || "").trim().toLowerCase();
        const nyx = (mcpToolGroup === "all" || mcpToolGroup === "nyxium")
          ? mcpToolsCache.nyxium.filter((n) => !q || n.toLowerCase().includes(q))
          : [];
        const pw = (mcpToolGroup === "all" || mcpToolGroup === "playwright")
          ? mcpToolsCache.playwright.filter((n) => !q || n.toLowerCase().includes(q))
          : [];
        const totalAll = mcpToolsCache.nyxium.length + mcpToolsCache.playwright.length;
        const shown = nyx.length + pw.length;
        if (cntEl) {
          cntEl.textContent = (q || mcpToolGroup !== "all")
            ? (shown + " / " + totalAll)
            : (totalAll + " công cụ");
        }
        if (shown === 0) {
          grid.appendChild(el("div", "list-empty-box", "Không tìm thấy công cụ MCP khớp bộ lọc."));
          return;
        }
        for (const name of nyx) {
          grid.appendChild(el("span", "ctl-pill accent mono", name));
        }
        for (const name of pw) {
          grid.appendChild(el("span", "ctl-pill mono", name));
        }
      }

      const agentToolSearchEl = document.getElementById("agent-tool-search");
      if (agentToolSearchEl) {
        agentToolSearchEl.oninput = () => {
          mcpToolQuery = agentToolSearchEl.value || "";
          renderAgentToolsGrid();
        };
      }
      const agentToolFilterEl = document.getElementById("agent-tool-filter");
      if (agentToolFilterEl) {
        agentToolFilterEl.querySelectorAll("[data-tool-group]").forEach((btn) => {
          btn.onclick = () => {
            mcpToolGroup = btn.getAttribute("data-tool-group") || "all";
            agentToolFilterEl.querySelectorAll("[data-tool-group]").forEach((b) => {
              b.classList.toggle("active", b === btn);
            });
            renderAgentToolsGrid();
          };
        });
      }

      async function renderAgentView() {
        try {
          const [info, secData] = await Promise.all([
            api("/api/agent/mcp-info", "GET"),
            api("/api/agent/secrets", "GET"),
          ]);
          lastMcpInfo = info;
          mcpToolsCache = {
            nyxium: Array.isArray(info.nyxiumTools) ? info.nyxiumTools : [],
            playwright: Array.isArray(info.playwrightTools) ? info.playwrightTools : [],
          };
          document.getElementById("cnt-agent").textContent = String(info.totalTools || 53);
          document.getElementById("agent-mcp-summary").textContent =
            "MCP " + info.protocolVersion + " | " + info.totalTools + " tools (" + info.nyxiumToolsCount + " Nyxium + " + info.playwrightToolsCount + " Playwright) | HTTP: " + info.httpUrl;
          document.getElementById("agent-mcp-config").value = JSON.stringify(info.clientConfigSnippet, null, 2);
          if (agentToolFilterEl) {
            const bAll = agentToolFilterEl.querySelector('[data-tool-group="all"]');
            const bNyx = agentToolFilterEl.querySelector('[data-tool-group="nyxium"]');
            const bPw = agentToolFilterEl.querySelector('[data-tool-group="playwright"]');
            if (bAll) bAll.textContent = "Tất cả (" + (mcpToolsCache.nyxium.length + mcpToolsCache.playwright.length) + ")";
            if (bNyx) bNyx.textContent = "Nyxium (" + mcpToolsCache.nyxium.length + ")";
            if (bPw) bPw.textContent = "Playwright (" + mcpToolsCache.playwright.length + ")";
          }
          renderAgentToolsGrid();
          const secList = document.getElementById("agent-sec-list");
          secList.textContent = "";
          const items = secData.items || [];
          if (items.length === 0) {
            secList.appendChild(el("div", "list-empty-box", "Chưa lưu bí mật nào cho Agent / Script."));
          } else {
            for (const s of items) {
              const row = el("div", "parity-list-row");
              row.appendChild(el("span", "mono", s.name + (s.description ? (" - " + s.description) : "")));
              const del = el("button", "btn sm danger", "Xóa");
              del.type = "button";
              del.onclick = async () => {
                try {
                  await api("/api/agent/secrets/" + encodeURIComponent(s.name), "DELETE");
                  notify("Đã xóa bí mật " + s.name);
                  renderAgentView();
                } catch (err) { notify(err.message, true); }
              };
              row.appendChild(del);
              secList.appendChild(row);
            }
          }
        } catch (err) {
          notify("Lỗi tải Agent MCP: " + err.message, true);
        }
      }

      document.getElementById("btn-agent-refresh").onclick = () => renderAgentView();
      document.getElementById("btn-agent-copy-config").onclick = async () => {
        try {
          await navigator.clipboard.writeText(document.getElementById("agent-mcp-config").value);
          notify("Đã sao chép cấu hình MCP");
        } catch (_) { notify("Không thể sao chép vào clipboard", true); }
      };
      document.getElementById("btn-agent-copy-http").onclick = async () => {
        if (!lastMcpInfo) return;
        try {
          await navigator.clipboard.writeText(lastMcpInfo.httpUrl);
          notify("Đã sao chép " + lastMcpInfo.httpUrl);
        } catch (_) { notify("Không thể sao chép vào clipboard", true); }
      };
      document.getElementById("btn-agent-sec-save").onclick = async () => {
        const name = document.getElementById("agent-sec-name").value.trim();
        const value = document.getElementById("agent-sec-val").value;
        const description = document.getElementById("agent-sec-desc").value.trim();
        try {
          await api("/api/agent/secrets", "POST", { name, value, description });
          document.getElementById("agent-sec-name").value = "";
          document.getElementById("agent-sec-val").value = "";
          document.getElementById("agent-sec-desc").value = "";
          notify("Đã lưu bí mật " + name);
          renderAgentView();
        } catch (err) { notify(err.message, true); }
      };

      // --- Scripts & Scheduler View ---
      let scriptsInitializedSelection = false;
      async function loadScriptIntoEditor(scriptId) {
        try {
          const full = await api("/api/scripts/" + encodeURIComponent(scriptId), "GET");
          editingScriptId = full.id;
          document.getElementById("scr-name").value = full.name;
          document.getElementById("scr-lang").value = full.language;
          document.getElementById("scr-desc").value = full.description || "";
          document.getElementById("scr-source").value = full.source || "";
          document.querySelectorAll("#scripts-list .script-item").forEach((node) => {
            node.classList.toggle("active", node.getAttribute("data-script-id") === full.id);
          });
        } catch (err) { notify(err.message, true); }
      }

      async function renderScriptsView() {
        try {
          const [scData, runsData, schData] = await Promise.all([
            api("/api/scripts", "GET"),
            api("/api/scripts/runs", "GET"),
            api("/api/schedules", "GET"),
          ]);
          const list = scData.scripts || [];
          document.getElementById("cnt-scripts").textContent = String(list.length);

          const host = document.getElementById("scripts-list");
          host.textContent = "";
          if (list.length === 0) {
            host.appendChild(el("div", "group-empty", "Chưa có script nào. Nhấn + Mới để tạo."));
          } else {
            for (const sc of list) {
              const btn = el("button", "script-item" + (editingScriptId === sc.id ? " active" : ""));
              btn.type = "button";
              btn.setAttribute("data-script-id", sc.id);
              const nameSpan = el("span", "script-item-name", sc.name + (sc.builtin ? " · Mẫu" : ""));
              nameSpan.title = sc.name;
              const langBadge = el("span", "chip-quiet mono" + (sc.language === "python" ? " chip-warm" : ""), sc.language === "python" ? "PY" : "JS");
              btn.append(nameSpan, langBadge);
              btn.onclick = () => { void loadScriptIntoEditor(sc.id); };
              host.appendChild(btn);
            }
            if (!scriptsInitializedSelection && !editingScriptId) {
              scriptsInitializedSelection = true;
              void loadScriptIntoEditor(list[0].id);
            }
          }

          ["scr-run-script", "sch-script", "onopen-script"].forEach((selId) => {
            const sel = document.getElementById(selId);
            if (!sel) return;
            const prev = sel.value;
            sel.textContent = "";
            if (selId === "onopen-script") {
              const none = el("option", "", "-- Tắt On-Open --");
              none.value = "";
              sel.appendChild(none);
            }
            for (const sc of list) {
              const opt = el("option", "", sc.name + " (" + sc.language + ")");
              opt.value = sc.id;
              sel.appendChild(opt);
            }
            if (prev) sel.value = prev;
          });

          const onOpenProfSel = document.getElementById("onopen-profile");
          if (onOpenProfSel) {
            const prev = onOpenProfSel.value;
            onOpenProfSel.textContent = "";
            for (const p of profiles) {
              const opt = el("option", "", p.name + " (" + p.id + ")");
              opt.value = p.id;
              onOpenProfSel.appendChild(opt);
            }
            if (prev) onOpenProfSel.value = prev;
          }

          const runsList = document.getElementById("scripts-runs-list");
          runsList.textContent = "";
          const runs = Array.isArray(runsData.runs) ? runsData.runs : (runsData.run ? [runsData.run] : []);
          if (runs.length === 0) {
            runsList.appendChild(el("div", "list-empty-box", "Chưa có lượt chạy nào."));
          } else {
            for (const r of runs) {
              const row = el("div", "parity-list-row");
              row.appendChild(el("span", "mono", r.scriptName + " [" + r.status + "] (" + r.triggerType + ")"));
              const btns = el("div", "inline-row");
              const bLog = el("button", "btn sm", "Log");
              bLog.type = "button";
              bLog.onclick = async () => {
                try {
                  activeRunId = r.id;
                  const lg = await api("/api/scripts/runs/" + encodeURIComponent(r.id) + "/log?offset=0", "GET");
                  document.getElementById("scr-live-log").textContent = lg.log || "(Chưa có log)";
                } catch (err) { notify(err.message, true); }
              };
              btns.appendChild(bLog);
              if (r.status === "running") {
                const bStop = el("button", "btn sm danger", "Dừng");
                bStop.type = "button";
                bStop.onclick = async () => {
                  try {
                    await api("/api/scripts/runs/" + encodeURIComponent(r.id) + "/stop", "POST", {});
                    renderScriptsView();
                  } catch (err) { notify(err.message, true); }
                };
                btns.appendChild(bStop);
              }
              row.appendChild(btns);
              runsList.appendChild(row);
            }
          }

          const schList = document.getElementById("schedules-list");
          schList.textContent = "";
          const jobs = schData.jobs || [];
          if (jobs.length === 0) {
            schList.appendChild(el("div", "list-empty-box", "Chưa có lịch chạy định kỳ nào."));
          } else {
            for (const j of jobs) {
              const row = el("div", "parity-list-row");
              const rule = j.dailyAt ? ("Hàng ngày " + j.dailyAt) : ("Mỗi " + j.everyHours + "h");
              row.appendChild(el("span", "", j.name + " · " + rule + " (" + (j.profileIds || []).length + " hồ sơ)"));
              const del = el("button", "btn sm danger", "Xóa");
              del.type = "button";
              del.onclick = async () => {
                try {
                  await api("/api/schedules/" + encodeURIComponent(j.id), "DELETE");
                  renderScriptsView();
                } catch (err) { notify(err.message, true); }
              };
              row.appendChild(del);
              schList.appendChild(row);
            }
          }

          const onOpenList = document.getElementById("onopen-list");
          onOpenList.textContent = "";
          const onOpenMap = scData.onOpen || {};
          const keys = Object.keys(onOpenMap);
          if (keys.length === 0) {
            onOpenList.appendChild(el("div", "list-empty-box", "Chưa gắn On-Open Script cho hồ sơ nào."));
          } else {
            for (const pid of keys) {
              const row = el("div", "parity-list-row");
              row.appendChild(el("span", "mono", pid + " -> " + onOpenMap[pid]));
              const clr = el("button", "btn sm", "Gỡ");
              clr.type = "button";
              clr.onclick = async () => {
                try {
                  await api("/api/scripts/on-open", "POST", { profileId: pid, scriptId: null });
                  renderScriptsView();
                } catch (err) { notify(err.message, true); }
              };
              row.appendChild(clr);
              onOpenList.appendChild(row);
            }
          }
        } catch (err) { notify("Lỗi tải Scripts: " + err.message, true); }
      }

      document.getElementById("btn-scripts-refresh").onclick = () => renderScriptsView();
      document.getElementById("btn-script-new").onclick = () => {
        editingScriptId = null;
        document.querySelectorAll("#scripts-list .script-item").forEach((n) => n.classList.remove("active"));
        document.getElementById("scr-name").value = "";
        document.getElementById("scr-desc").value = "";
        document.getElementById("scr-source").value = "";
        document.getElementById("scr-name").focus();
      };
      document.getElementById("btn-scr-save").onclick = async () => {
        try {
          const saved = await api("/api/scripts", "POST", {
            ...(editingScriptId ? { scriptId: editingScriptId } : {}),
            name: document.getElementById("scr-name").value.trim(),
            language: document.getElementById("scr-lang").value,
            description: document.getElementById("scr-desc").value.trim(),
            source: document.getElementById("scr-source").value,
          });
          editingScriptId = saved.id;
          notify("Đã lưu script " + saved.name);
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-scr-delete").onclick = async () => {
        if (!editingScriptId) return;
        try {
          await api("/api/scripts/" + encodeURIComponent(editingScriptId), "DELETE");
          editingScriptId = null;
          notify("Đã xóa script");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-scr-run-selected").onclick = async () => {
        const pids = Array.from(selectedIds);
        if (pids.length === 0 && profiles[0]) pids.push(profiles[0].id);
        if (!editingScriptId) { notify("Hãy chọn hoặc lưu script trước", true); return; }
        try {
          const run = await api("/api/scripts/run", "POST", { scriptId: editingScriptId, profileIds: pids });
          activeRunId = run.id;
          notify("Đã khởi chạy script (" + run.id + ")");
          activateSubtab("scripts-subtabs", "scripts-tab-runs");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-scr-launch").onclick = async () => {
        const scriptId = document.getElementById("scr-run-script").value;
        const rawIds = document.getElementById("scr-run-profiles").value.split(",").map((s) => s.trim()).filter(Boolean);
        const profileIds = rawIds.length > 0 ? rawIds : Array.from(selectedIds);
        try {
          const run = await api("/api/scripts/run", "POST", { scriptId, profileIds });
          activeRunId = run.id;
          notify("Đã chạy script " + run.scriptName);
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-scr-stop-all").onclick = async () => {
        try {
          const r = await api("/api/scripts/runs/all/stop", "POST", {});
          notify("Đã dừng " + (r.stopped || 0) + " lượt chạy");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-scr-log-refresh").onclick = async () => {
        if (!activeRunId) return;
        try {
          const lg = await api("/api/scripts/runs/" + encodeURIComponent(activeRunId) + "/log?offset=0", "GET");
          document.getElementById("scr-live-log").textContent = lg.log || "(Trống)";
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-sch-save").onclick = async () => {
        const everyHoursRaw = Number(document.getElementById("sch-hours").value);
        const dailyAt = document.getElementById("sch-daily").value.trim();
        const profileIds = document.getElementById("sch-profiles").value.split(",").map((s) => s.trim()).filter(Boolean);
        try {
          await api("/api/schedules", "POST", {
            name: document.getElementById("sch-name").value.trim(),
            scriptId: document.getElementById("sch-script").value,
            profileIds,
            ...(dailyAt ? { dailyAt } : { everyHours: everyHoursRaw || 6 }),
          });
          notify("Đã lưu lịch chạy");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-sch-tick").onclick = async () => {
        try {
          const r = await api("/api/schedules/tick", "POST", {});
          notify("Đã kích hoạt " + (r.triggered || []).length + " lịch đến hạn");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-onopen-save").onclick = async () => {
        try {
          await api("/api/scripts/on-open", "POST", {
            profileId: document.getElementById("onopen-profile").value,
            scriptId: document.getElementById("onopen-script").value || null,
          });
          notify("Đã cập nhật On-Open Script");
          renderScriptsView();
        } catch (err) { notify(err.message, true); }
      };

      // --- Extensions View ---
      async function renderExtensionsView() {
        try {
          const data = await api("/api/extensions", "GET");
          const items = data.items || [];
          document.getElementById("cnt-extensions").textContent = String(items.length);
          const tbody = document.getElementById("ext-table-body");
          tbody.textContent = "";
          if (items.length === 0) {
            const tr = el("tr");
            const td = el("td", "", "Chưa có tiện ích nào. Cài từ Chrome Web Store, AMO hoặc tải tệp .zip/.crx/.xpi.");
            td.colSpan = 5;
            td.style.textAlign = "center";
            td.style.padding = "20px";
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
          }
          for (const ext of items) {
            const tr = el("tr");
            tr.append(
              el("td", "", ext.name + (ext.version ? (" v" + ext.version) : "")),
              el("td", "mono", ext.kind),
              el("td", "mono", ext.source),
              el("td", "mono", String(ext.assignedProfiles || 0) + " hồ sơ")
            );
            const tdAct = el("td");
            tdAct.style.textAlign = "right";
            tdAct.style.paddingRight = "16px";
            const wrap = el("div", "rowactions");
            const bTog = el("button", "btn sm", ext.enabled ? "Đang bật" : "Đang tắt");
            bTog.type = "button";
            bTog.onclick = async () => {
              try {
                await api("/api/extensions/" + encodeURIComponent(ext.id), "PATCH", { enabled: !ext.enabled });
                renderExtensionsView();
              } catch (err) { notify(err.message, true); }
            };
            const bAssign = el("button", "btn sm", "Gắn hồ sơ");
            bAssign.type = "button";
            bAssign.onclick = async () => {
              const target = window.prompt("Nhập danh sách Profile ID (phẩy), hoặc group:<tên>, hoặc folder:<id>:");
              if (!target) return;
              try {
                const trimmed = target.trim();
                const payload = trimmed.startsWith("group:")
                  ? { group: trimmed.slice(6).trim() }
                  : trimmed.startsWith("folder:")
                    ? { folderId: trimmed.slice(7).trim() }
                    : { profileIds: trimmed.split(",").map((s) => s.trim()).filter(Boolean), mode: "append" };
                const r = await api("/api/extensions/" + encodeURIComponent(ext.id) + "/assign", "POST", payload);
                notify("Đã gắn cho " + r.assigned + " hồ sơ");
                renderExtensionsView();
              } catch (err) { notify(err.message, true); }
            };
            const bDel = el("button", "btn sm danger", "Xóa");
            bDel.type = "button";
            bDel.onclick = async () => {
              try {
                await api("/api/extensions/" + encodeURIComponent(ext.id), "DELETE");
                notify("Đã gỡ tiện ích " + ext.name);
                renderExtensionsView();
              } catch (err) { notify(err.message, true); }
            };
            wrap.append(bTog, bAssign, bDel);
            tdAct.appendChild(wrap);
            tr.appendChild(tdAct);
            tbody.appendChild(tr);
          }
        } catch (err) { notify("Lỗi tải Extensions: " + err.message, true); }
      }

      document.getElementById("btn-ext-refresh").onclick = () => renderExtensionsView();
      document.getElementById("btn-ext-webstore").onclick = async () => {
        try {
          const r = await api("/api/extensions/webstore", "POST", { source: document.getElementById("ext-webstore-url").value.trim() });
          notify("Đã cài " + r.name);
          document.getElementById("ext-webstore-url").value = "";
          renderExtensionsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-ext-amo").onclick = async () => {
        try {
          const r = await api("/api/extensions/amo", "POST", { source: document.getElementById("ext-amo-url").value.trim() });
          notify("Đã cài Firefox add-on " + r.name);
          document.getElementById("ext-amo-url").value = "";
          renderExtensionsView();
        } catch (err) { notify(err.message, true); }
      };
      const extFileInputEl = document.getElementById("ext-file-input");
      const extFileNameEl = document.getElementById("ext-file-name");
      if (extFileInputEl && extFileNameEl) {
        extFileInputEl.onchange = () => {
          const f = extFileInputEl.files && extFileInputEl.files[0];
          extFileNameEl.textContent = f ? f.name : "Chưa chọn tệp (.zip, .crx, .xpi)";
          extFileNameEl.classList.toggle("has-file", Boolean(f));
        };
      }
      document.getElementById("btn-ext-upload").onclick = async () => {
        const input = document.getElementById("ext-file-input");
        const file = input && input.files && input.files[0];
        if (!file) { notify("Chọn tệp .zip / .crx / .xpi trước", true); return; }
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
          const r = await api("/api/extensions/upload", "POST", {
            filename: file.name,
            name: file.name.replace(/\\.(zip|crx|xpi)$/i, ""),
            kind: document.getElementById("ext-file-kind").value || undefined,
            archiveBase64: btoa(binary),
          });
          notify("Đã cài tiện ích " + r.name);
          input.value = "";
          if (extFileNameEl) {
            extFileNameEl.textContent = "Chưa chọn tệp (.zip, .crx, .xpi)";
            extFileNameEl.classList.remove("has-file");
          }
          renderExtensionsView();
        } catch (err) { notify(err.message, true); }
      };

      // --- Services & Runtime Store View ---
      let runtimePollTimer = null;
      async function renderServicesView() {
        try {
          const [rtData, svcData] = await Promise.all([
            api("/api/runtimes", "GET"),
            api("/api/services", "GET"),
          ]);
          const rtGrid = document.getElementById("runtimes-grid");
          rtGrid.textContent = "";
          let anyInProgress = false;
          for (const rt of (rtData.runtimes || [])) {
            const card = el("div", "group-box runtime-card" + (rt.installed ? " is-installed" : ""));
            const head = el("div", "engine-head");
            head.append(el("strong", "", rt.label), el("span", "engine-badge " + (rt.installed ? "ok" : "warn"), rt.installed ? "Đã cài" : "Chưa cài"));
            card.appendChild(head);
            card.appendChild(el("div", "engine-meta mono", "ID: " + rt.runtimeId + " · v" + rt.version));
            if (rt.notes) card.appendChild(el("div", "engine-meta", rt.notes));
            if (rt.installedPath) {
              const pathEl = el("div", "wb-path-line mono", rt.installedPath);
              pathEl.title = rt.installedPath;
              card.appendChild(pathEl);
            }
            const prog = rtData.progress && rtData.progress[rt.runtimeId];
            if (prog && prog.inProgress) {
              anyInProgress = true;
              const pct = prog.totalBytes ? (" / " + formatByteSize(prog.totalBytes)) : "";
              card.appendChild(el("div", "banner-result show mono", "Đang tải (" + prog.phase + "): " + formatByteSize(prog.receivedBytes || 0) + pct));
            } else if (prog && prog.phase === "error" && prog.error) {
              card.appendChild(el("div", "banner-result show err mono", "Lỗi tải: " + prog.error));
            }
            const foot = el("div", "inline-row card-foot-push");
            if (!rt.managedByEngineUpdater && !rt.installed) {
              const btn = el("button", "btn sm primary", "Tải & Xác thực SHA-256");
              btn.type = "button";
              btn.disabled = Boolean(prog && prog.inProgress);
              btn.onclick = async () => {
                try {
                  await api("/api/runtimes/install", "POST", { runtimeId: rt.runtimeId });
                  notify("Đang tải " + rt.label + " (xác thực SHA-256)...");
                  renderServicesView();
                } catch (err) { notify(err.message, true); }
              };
              foot.appendChild(btn);
            } else if (rt.managedByEngineUpdater) {
              const btnManage = el("button", "btn sm", "Quản lý trong Trình duyệt");
              btnManage.type = "button";
              btnManage.onclick = () => selectView("engine", null);
              foot.appendChild(btnManage);
            } else {
              foot.appendChild(el("span", "engine-meta", "Sẵn sàng chọn khi tạo/sửa hồ sơ"));
            }
            card.appendChild(foot);
            rtGrid.appendChild(card);
          }
          if (runtimePollTimer) { clearTimeout(runtimePollTimer); runtimePollTimer = null; }
          if (anyInProgress && activeNav === "services") {
            runtimePollTimer = setTimeout(() => { void renderServicesView(); }, 1500);
          }

          const svcGrid = document.getElementById("services-grid");
          svcGrid.textContent = "";
          const openServiceTarget = (svc) => {
            if (svc.slug === "local-api") {
              selectView("settings", null);
              activateSubtab("settings-subtabs", "set-tab-developer");
            } else if (svc.slug === "mcp-agent") {
              selectView("agent", null);
            } else if (svc.slug === "runtimes") {
              selectView("engine", null);
            } else if (svc.slug === "lan-transfer") {
              selectView("mobile", null);
            } else if (svc.slug === "proxy-tools") {
              selectView("proxies", null);
            } else if (svc.url) {
              openExternalLink(svc.url);
            }
          };
          for (const svc of (svcData.services || [])) {
            const row = el("div", "service-row");
            const main = el("div", "service-row-main");
            const head = el("div", "service-row-head");
            head.appendChild(el("strong", "", svc.name));
            if (svc.badge) {
              head.appendChild(el("span", "engine-badge " + (svc.badge === "pick" ? "warm" : "accent"), svc.badge === "pick" ? "Đề xuất" : svc.badge));
            }
            main.appendChild(head);
            main.appendChild(el("div", "service-row-desc", svc.description));
            const openBtn = el("button", "btn sm", "Mở mục này");
            openBtn.type = "button";
            openBtn.onclick = () => openServiceTarget(svc);
            row.append(main, openBtn);
            svcGrid.appendChild(row);
          }
        } catch (err) { notify("Lỗi tải Services/Runtimes: " + err.message, true); }
      }
      document.getElementById("btn-runtimes-refresh").onclick = () => renderServicesView();

      // --- Proxy Tools Enhancements ---
      async function renderProxyToolsPanel() {
        const host = document.getElementById("pt-enriched-list");
        if (!host) return;
        const mark = document.getElementById("pt-mark-filter") ? document.getElementById("pt-mark-filter").value : "";
        try {
          const data = await api("/api/proxy-tools/list" + (mark ? ("?mark=" + encodeURIComponent(mark)) : ""), "GET");
          host.textContent = "";
          const items = data.items || [];
          if (!mark) {
            const assignedCount = profiles.filter((p) => Boolean(p.proxy)).length;
            const cntP = document.getElementById("cnt-proxies");
            if (cntP) cntP.textContent = String(Math.max(assignedCount, items.length));
          }
          if (items.length === 0) {
            host.appendChild(el("div", "list-empty-box", "Không có proxy nào khớp bộ lọc."));
            return;
          }
          for (const item of items) {
            const row = el("div", "parity-list-row");
            const left = el("div", "inline-row parity-list-row-main");
            const badgeCls = item.mark === "ok" ? "engine-badge ok" : ((item.mark === "slow" || item.mark === "bad") ? "engine-badge warn" : "engine-badge");
            left.appendChild(el("span", badgeCls, item.mark));
            left.appendChild(el("span", "mono", item.redactedUrl + (item.lastCountry ? (" · " + item.lastCountry) : "")));
            row.appendChild(left);
            const acts = el("div", "inline-row");
            const selMark = el("select", "select");
            ["untested", "ok", "slow", "bad"].forEach((m) => {
              const o = el("option", "", m);
              o.value = m;
              if (item.mark === m) o.selected = true;
              selMark.appendChild(o);
            });
            selMark.onchange = async () => {
              try {
                await api("/api/proxy-tools/mark", "POST", { id: item.id, mark: selMark.value });
                notify("Đã đánh dấu proxy: " + selMark.value);
                renderProxyToolsPanel();
              } catch (err) { notify(err.message, true); }
            };
            const bDetail = el("button", "btn sm", "Chi tiết IP");
            bDetail.type = "button";
            bDetail.onclick = async () => {
              try {
                const r = await api("/api/proxy-tools/check-detail", "POST", { id: item.id });
                notify(r.ok ? ("IP: " + (r.ip || "-") + " · " + (r.countryCode || "-") + " · " + (r.isp || "")) : (r.error || "Thất bại"), !r.ok);
                renderProxyToolsPanel();
              } catch (err) { notify(err.message, true); }
            };
            const bChg = el("button", "btn sm", "Đổi IP");
            bChg.type = "button";
            bChg.onclick = async () => {
              try {
                if (!item.hasChangeIpUrl) {
                  const u = window.prompt("Nhập Change-IP URL (https://...):");
                  if (!u) return;
                  await api("/api/proxy-tools/change-ip-url", "POST", { id: item.id, url: u.trim() });
                }
                const r = await api("/api/proxy-tools/change-ip", "POST", { id: item.id });
                notify(r.ok ? ("Đã gọi đổi IP (HTTP " + r.status + ")") : (r.error || "Đổi IP thất bại"), !r.ok);
              } catch (err) { notify(err.message, true); }
            };
            acts.append(selMark, bDetail, bChg);
            row.appendChild(acts);
            host.appendChild(row);
          }
        } catch (_) {}
      }

      if (document.getElementById("pt-mark-filter")) {
        document.getElementById("pt-mark-filter").onchange = () => renderProxyToolsPanel();
      }
      if (document.getElementById("btn-pt-refresh")) {
        document.getElementById("btn-pt-refresh").onclick = () => renderProxyToolsPanel();
      }
      async function runBulkProxyReplace(dryRun) {
        const raw = document.getElementById("pt-replace-input").value.trim();
        const out = document.getElementById("pt-replace-out");
        if (!raw) return;
        try {
          const payload = raw.startsWith("{") || raw.startsWith("[")
            ? { ...(raw.startsWith("[") ? { replacements: JSON.parse(raw) } : JSON.parse(raw)), dryRun }
            : { format: "csv", csv: raw, dryRun };
          const res = await api("/api/proxy-tools/replace", "POST", payload);
          out.className = "banner-result mono show ok";
          out.textContent = JSON.stringify(res, null, 2);
          if (!dryRun) {
            notify("Đã thay proxy hàng loạt");
            refresh();
          }
        } catch (err) {
          out.className = "banner-result mono show err";
          out.textContent = err.message;
        }
      }
      if (document.getElementById("btn-pt-dryrun")) document.getElementById("btn-pt-dryrun").onclick = () => runBulkProxyReplace(true);
      if (document.getElementById("btn-pt-apply")) document.getElementById("btn-pt-apply").onclick = () => runBulkProxyReplace(false);

      // --- Settings View (General / Account / Workspace / Developer) ---
      function syncCloudModeDimming() {
        const modeEl = document.getElementById("set-mode");
        const fieldsEl = document.getElementById("set-cloud-fields");
        if (modeEl && fieldsEl) {
          fieldsEl.classList.toggle("cloud-dimmed", modeEl.value === "local");
        }
      }
      if (document.getElementById("set-mode")) {
        document.getElementById("set-mode").onchange = () => syncCloudModeDimming();
      }

      async function renderSettingsView() {
        try {
          const data = await api("/api/settings", "GET");
          const s = data.settings;
          document.getElementById("set-lang").value = s.language || "vi";
          document.getElementById("set-min-tray").checked = s.general.minimizeToTray !== false;
          document.getElementById("set-confirm-exit").checked = s.general.confirmOnExit !== false;
          const dbSpan = document.getElementById("set-storage-db");
          const profSpan = document.getElementById("set-storage-profiles");
          if (dbSpan && profSpan) {
            dbSpan.textContent = s.storage.dbPath;
            dbSpan.title = s.storage.dbPath;
            profSpan.textContent = s.storage.profilesDir;
            profSpan.title = s.storage.profilesDir;
          } else {
            document.getElementById("set-storage-current").textContent = "DB: " + s.storage.dbPath + " | Profiles: " + s.storage.profilesDir;
          }
          document.getElementById("set-mode").value = s.mode || "local";
          syncCloudModeDimming();
          document.getElementById("set-cloud-status").textContent = s.cloud.signedIn
            ? ("Đã đăng nhập Cloud: " + s.cloud.email + " (" + (s.cloud.endpoint || "default") + ")")
            : "Chưa đăng nhập Cloud (đang dùng chế độ " + s.mode + ")";
          const btnCloudLogout = document.getElementById("btn-cloud-logout");
          if (btnCloudLogout) {
            btnCloudLogout.disabled = !s.cloud.signedIn;
            btnCloudLogout.className = s.cloud.signedIn ? "btn danger" : "btn";
          }
          document.getElementById("set-cloud-email").value = s.cloud.email || "";
          document.getElementById("set-cloud-endpoint").value = s.cloud.endpoint || "";
          document.getElementById("set-ws-name").value = s.workspace.name || "";

          // Team members
          const memHost = document.getElementById("team-members-list");
          memHost.textContent = "";
          const grantMemSel = document.getElementById("grant-member");
          grantMemSel.textContent = "";
          const members = data.teamMembers || [];
          if (members.length === 0) {
            memHost.appendChild(el("div", "list-empty-box", "Chưa có thành viên nào."));
            const emptyOpt = el("option", "", "Chưa có thành viên");
            emptyOpt.value = "";
            emptyOpt.disabled = true;
            emptyOpt.selected = true;
            grantMemSel.appendChild(emptyOpt);
          } else {
            for (const m of members) {
              const row = el("div", "parity-list-row");
              row.appendChild(el("span", "", m.name + " (" + m.role + ")" + (m.email ? (" · " + m.email) : "")));
              const del = el("button", "btn sm danger", "Xóa");
              del.type = "button";
              del.onclick = async () => {
                try {
                  await api("/api/team/members/" + encodeURIComponent(m.id), "DELETE");
                  renderSettingsView();
                } catch (err) { notify(err.message, true); }
              };
              row.appendChild(del);
              memHost.appendChild(row);
              const opt = el("option", "", m.name + " (" + m.role + ")");
              opt.value = m.id;
              grantMemSel.appendChild(opt);
            }
          }

          const grHost = document.getElementById("team-grants-list");
          grHost.textContent = "";
          const grants = data.teamGrants || [];
          if (grants.length === 0) {
            grHost.appendChild(el("div", "list-empty-box", "Chưa có phân quyền nào."));
          }
          for (const g of grants) {
            const row = el("div", "parity-list-row");
            row.appendChild(el("span", "mono", g.memberId + " -> " + (g.folderId ? ("folder:" + g.folderId) : ("profile:" + g.profileId)) + " [" + g.permission + "]"));
            const del = el("button", "btn sm danger", "Thu hồi");
            del.type = "button";
            del.onclick = async () => {
              try {
                await api("/api/team/grants", "DELETE", { memberId: g.memberId, folderId: g.folderId, profileId: g.profileId });
                renderSettingsView();
              } catch (err) { notify(err.message, true); }
            };
            row.appendChild(del);
            grHost.appendChild(row);
          }

          // Developer / Local API
          const lk = data.localApiKey || {};
          document.getElementById("dev-api-info").textContent =
            "Base URL: " + location.origin + " | Local API Key bắt buộc: " + (lk.required ? ("BẬT (" + (lk.preview || "set") + ")") : "TẮT");

          const keyHost = document.getElementById("dev-apikeys-list");
          keyHost.textContent = "";
          const apiKeysList = data.apiKeys || [];
          if (apiKeysList.length === 0) {
            keyHost.appendChild(el("div", "list-empty-box", "Chưa tạo API Key riêng."));
          }
          for (const k of apiKeysList) {
            const row = el("div", "parity-list-row");
            row.appendChild(el("span", "mono", k.name + " (" + k.prefix + "...) [" + (k.revokedAt ? "revoked" : k.scopes.join(",")) + "]"));
            if (!k.revokedAt) {
              const rev = el("button", "btn sm danger", "Thu hồi");
              rev.type = "button";
              rev.onclick = async () => {
                try {
                  await api("/api/settings/api-keys/" + encodeURIComponent(k.id), "DELETE");
                  renderSettingsView();
                } catch (err) { notify(err.message, true); }
              };
              row.appendChild(rev);
            }
            keyHost.appendChild(row);
          }
          if (webviewHost) {
            webviewHost.postMessage({
              type: "nyxium-tray",
              minimizeToTray: s.general.minimizeToTray !== false,
              confirmOnExit: s.general.confirmOnExit !== false,
            });
          }
          populateFolderSelects();
        } catch (err) { notify("Lỗi tải Cài đặt: " + err.message, true); }
      }

      document.getElementById("btn-settings-refresh").onclick = () => renderSettingsView();
      document.getElementById("set-lang").onchange = () => {
        applyUiLanguage(document.getElementById("set-lang").value);
      };
      document.getElementById("btn-set-general-save").onclick = async () => {
        const lang = document.getElementById("set-lang").value;
        const minimizeToTray = document.getElementById("set-min-tray").checked;
        const confirmOnExit = document.getElementById("set-confirm-exit").checked;
        try {
          await api("/api/settings/general", "PUT", {
            language: lang,
            minimizeToTray,
            confirmOnExit,
          });
          applyUiLanguage(lang);
          if (webviewHost) {
            webviewHost.postMessage({ type: "nyxium-tray", minimizeToTray, confirmOnExit });
          }
          notify("Đã lưu cài đặt chung");
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-set-migrate").onclick = async () => {
        const out = document.getElementById("set-storage-result");
        try {
          const r = await api("/api/settings/storage/migrate", "POST", { newDir: document.getElementById("set-storage-dir").value.trim() });
          out.className = "banner-result mono show ok";
          out.textContent = "Đã di chuyển sang " + r.profilesDir + " (khởi động lại để áp dụng)";
        } catch (err) {
          out.className = "banner-result mono show err";
          out.textContent = err.message;
        }
      };
      document.getElementById("btn-set-mode-save").onclick = async () => {
        try {
          await api("/api/settings/mode", "PUT", { mode: document.getElementById("set-mode").value });
          notify("Đã cập nhật chế độ hoạt động");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-cloud-login").onclick = async () => {
        try {
          await api("/api/settings/cloud/login", "POST", {
            email: document.getElementById("set-cloud-email").value.trim(),
            token: document.getElementById("set-cloud-token").value,
            endpoint: document.getElementById("set-cloud-endpoint").value.trim() || undefined,
          });
          document.getElementById("set-cloud-token").value = "";
          notify("Đã đăng nhập Cloud");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-cloud-logout").onclick = async () => {
        try {
          await api("/api/settings/cloud/logout", "POST", {});
          notify("Đã đăng xuất Cloud");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-dpapi-check").onclick = async () => {
        const out = document.getElementById("dpapi-result");
        out.className = "banner-result mono show";
        out.textContent = "Đang kiểm tra DPAPI...";
        try {
          const r = await api("/api/settings/dpapi-check", "POST", {});
          out.className = "banner-result mono show " + (r.unreadableCount > 0 ? "warn" : "ok");
          out.textContent = "Đã kiểm tra " + r.checked + " hồ sơ · Không giải mã được: " + r.unreadableCount;
        } catch (err) {
          out.className = "banner-result mono show err";
          out.textContent = err.message;
        }
      };
      document.getElementById("btn-ws-save").onclick = async () => {
        try {
          await api("/api/settings/workspace", "PUT", { name: document.getElementById("set-ws-name").value.trim() });
          notify("Đã lưu tên Workspace");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-team-add").onclick = async () => {
        try {
          await api("/api/team/members", "POST", {
            name: document.getElementById("team-name").value.trim(),
            email: document.getElementById("team-email").value.trim() || undefined,
            role: document.getElementById("team-role").value,
          });
          document.getElementById("team-name").value = "";
          document.getElementById("team-email").value = "";
          notify("Đã thêm thành viên");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-grant-add").onclick = async () => {
        try {
          const fid = document.getElementById("grant-folder").value || null;
          const pid = document.getElementById("grant-profile").value.trim() || null;
          await api("/api/team/grants", "POST", {
            memberId: document.getElementById("grant-member").value,
            folderId: fid,
            profileId: pid,
            permission: document.getElementById("grant-perm").value,
          });
          notify("Đã cấp quyền");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      if (document.getElementById("btn-open-openapi")) {
        document.getElementById("btn-open-openapi").onclick = async () => {
          try {
            const resp = await fetch("/openapi.json");
            if (!resp.ok) throw new Error("HTTP " + resp.status);
            const doc = await resp.json();
            const out = document.getElementById("dev-local-key-out");
            out.className = "banner-result mono show ok";
            out.textContent = "OpenAPI " + doc.openapi + " (" + Object.keys(doc.paths || {}).length + " endpoints) — Đã sao chép URL " + location.origin + "/openapi.json";
            try { await navigator.clipboard.writeText(location.origin + "/openapi.json"); } catch (_) {}
          } catch (err) { notify(err.message, true); }
        };
      }
      document.getElementById("btn-local-key-toggle").onclick = async () => {
        try {
          const cur = await api("/api/settings/local-api-key", "GET");
          const next = await api("/api/settings/local-api-key", "POST", { required: !cur.required });
          const out = document.getElementById("dev-local-key-out");
          out.className = "banner-result mono show ok";
          out.textContent = "Local API Key: " + (next.required ? "BẬT" : "TẮT") + (next.key ? (" | Bearer " + next.key) : "");
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-local-key-rotate").onclick = async () => {
        try {
          const next = await api("/api/settings/local-api-key", "POST", { rotate: true });
          const out = document.getElementById("dev-local-key-out");
          out.className = "banner-result mono show ok";
          out.textContent = "Khóa mới: Bearer " + next.key;
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };
      document.getElementById("btn-dev-apikey-create").onclick = async () => {
        try {
          const created = await api("/api/settings/api-keys", "POST", {
            name: document.getElementById("dev-apikey-name").value.trim(),
            scopes: ["local-api", "mcp"],
          });
          document.getElementById("dev-apikey-name").value = "";
          const out = document.getElementById("dev-apikey-created");
          out.className = "banner-result mono show ok";
          out.textContent = "Sao chép khóa ngay (chỉ hiện 1 lần): " + created.key;
          renderSettingsView();
        } catch (err) { notify(err.message, true); }
      };

      // --- Multi-format Import / Export / Cloakpit Modal ---
      const ioModal = document.getElementById("io-parity-modal");
      if (document.getElementById("btn-io-modal") && ioModal) {
        document.getElementById("btn-io-modal").onclick = () => ioModal.classList.add("open");
        document.getElementById("btn-close-io-modal").onclick = () => ioModal.classList.remove("open");
        ioModal.onclick = (e) => { if (e.target === ioModal) ioModal.classList.remove("open"); };
      }
      const ioFileInputEl = document.getElementById("io-file-input");
      const ioFileNameEl = document.getElementById("io-file-name");
      if (ioFileInputEl && ioFileNameEl) {
        ioFileInputEl.onchange = () => {
          const f = ioFileInputEl.files && ioFileInputEl.files[0];
          ioFileNameEl.textContent = f ? f.name : "Chưa chọn tệp (.json, .csv, .txt, .xlsx)";
          ioFileNameEl.classList.toggle("has-file", Boolean(f));
        };
      }
      async function runParityImport(apply) {
        const fileIn = document.getElementById("io-file-input");
        const textIn = document.getElementById("io-text-input").value;
        const out = document.getElementById("io-result");
        try {
          let body;
          if (fileIn && fileIn.files && fileIn.files[0]) {
            const f = fileIn.files[0];
            const bytes = new Uint8Array(await f.arrayBuffer());
            let bin = "";
            for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
            body = { filename: f.name, base64: btoa(bin) };
          } else {
            body = { filename: textIn.trim().startsWith("{") || textIn.trim().startsWith("[") ? "paste.json" : "paste.csv", content: textIn };
          }
          const r = await api(apply ? "/api/import/apply" : "/api/import/parse", "POST", body);
          out.className = "banner-result mono show ok";
          out.textContent = JSON.stringify(r, null, 2);
          if (apply) {
            notify("Đã nhập hồ sơ (" + r.format + ")");
            refresh();
          }
        } catch (err) {
          out.className = "banner-result mono show err";
          out.textContent = err.message;
        }
      }
      if (document.getElementById("btn-io-preview")) document.getElementById("btn-io-preview").onclick = () => runParityImport(false);
      if (document.getElementById("btn-io-apply")) document.getElementById("btn-io-apply").onclick = () => runParityImport(true);
      function downloadJsonFile(name, obj) {
        const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      if (document.getElementById("btn-io-export-json")) {
        document.getElementById("btn-io-export-json").onclick = async () => {
          try {
            const r = await api("/api/export/profiles?format=json", "GET");
            downloadJsonFile("nyxium-profiles.json", r.data);
            notify("Đã xuất Nyxium JSON");
          } catch (err) { notify(err.message, true); }
        };
      }
      if (document.getElementById("btn-io-export-adspower")) {
        document.getElementById("btn-io-export-adspower").onclick = async () => {
          try {
            const r = await api("/api/export/profiles?format=adspower", "GET");
            downloadJsonFile("nyxium-adspower-export.json", r.data);
            notify("Đã xuất AdsPower JSON");
          } catch (err) { notify(err.message, true); }
        };
      }
      if (document.getElementById("btn-io-export-delcache")) {
        document.getElementById("btn-io-export-delcache").onclick = async () => {
          try {
            const ids = Array.from(selectedIds);
            const r = await api("/api/profiles/delete-cache-pack", "POST", { action: "export", ids: ids.length ? ids : profiles.map((p) => p.id) });
            downloadJsonFile("nyxium-delete-cache-pack.json", JSON.parse(r.pack));
            notify("Đã tạo gói xóa Cache");
          } catch (err) { notify(err.message, true); }
        };
      }
      if (document.getElementById("btn-io-cloakpit")) {
        document.getElementById("btn-io-cloakpit").onclick = async () => {
          const out = document.getElementById("io-result");
          try {
            const r = await api("/api/import/cloakpit", "POST", { sourceDir: document.getElementById("io-cloakpit-dir").value.trim() });
            out.className = "banner-result mono show ok";
            out.textContent = JSON.stringify(r, null, 2);
            notify("Đã nhập " + r.profileCount + " hồ sơ từ Cloakpit");
            refresh();
          } catch (err) {
            out.className = "banner-result mono show err";
            out.textContent = err.message;
          }
        };
      }

      async function hydrateSidebarCounters() {
        const [poolRes, scriptsRes, extRes] = await Promise.allSettled([
          api("/api/proxy-pool?limit=50", "GET"),
          api("/api/scripts", "GET"),
          api("/api/extensions", "GET"),
        ]);
        if (poolRes.status === "fulfilled" && poolRes.value && Array.isArray(poolRes.value.items)) {
          proxyPoolItems = poolRes.value.items;
          renderSidebarCounts();
        }
        if (scriptsRes.status === "fulfilled" && scriptsRes.value && Array.isArray(scriptsRes.value.scripts)) {
          const elCnt = document.getElementById("cnt-scripts");
          if (elCnt) elCnt.textContent = String(scriptsRes.value.scripts.length);
        }
        if (extRes.status === "fulfilled" && extRes.value && Array.isArray(extRes.value.items)) {
          const elCnt = document.getElementById("cnt-extensions");
          if (elCnt) elCnt.textContent = String(extRes.value.items.length);
        }
      }

      applyUiLanguage(currentUiLang);
      void loadFolders();
      void hydrateSidebarCounters();
      if (webviewHost) {
        api("/api/settings", "GET").then((d) => {
          const g = d && d.settings && d.settings.general;
          if (g) {
            webviewHost.postMessage({
              type: "nyxium-tray",
              minimizeToTray: g.minimizeToTray !== false,
              confirmOnExit: g.confirmOnExit !== false,
            });
          }
        }).catch(() => undefined);
      }
`;
