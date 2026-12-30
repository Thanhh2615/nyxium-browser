/** CSS styles for the Nyxium Control Center desktop UI. */
export const DASHBOARD_STYLES = `    @font-face {
      font-family: "Inter";
      font-style: normal;
      font-weight: 100 900;
      font-display: swap;
      src: url("/assets/fonts/inter-latin.woff2") format("woff2");
      unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC,
        U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215,
        U+FEFF, U+FFFD;
    }
    @font-face {
      font-family: "Inter";
      font-style: normal;
      font-weight: 100 900;
      font-display: swap;
      src: url("/assets/fonts/inter-latin-ext.woff2") format("woff2");
      unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304,
        U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0,
        U+2113, U+2C60-2C7F, U+A720-A7FF;
    }
    @font-face {
      font-family: "Inter";
      font-style: normal;
      font-weight: 100 900;
      font-display: swap;
      src: url("/assets/fonts/inter-vietnamese.woff2") format("woff2");
      unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1,
        U+01AF-01B0, U+1EA0-1EF9, U+20AB;
    }

    :root {
      color-scheme: light;
      --bg: #e9edf4;
      --surface: #ffffff;
      --surface-head: #fbfcfe;
      --surface-raised: #f8fafd;
      --surface-sunken: #f1f4f9;
      --surface-well: #eef2f8;
      --surface-hover: #edf1f8;
      --surface-active: #e2e8f2;
      --tint-hover: rgba(15, 23, 42, 0.055);
      --tint-active: rgba(37, 86, 184, 0.10);

      --ink: #0f172a;
      --ink-soft: #334155;
      --muted: #5b677d;
      --faint: #8491a7;

      --line: rgba(15, 23, 42, 0.11);
      --line-soft: rgba(15, 23, 42, 0.065);
      --line-strong: rgba(15, 23, 42, 0.20);

      --accent: #2556b8;
      --accent-hover: #1e4699;
      --accent-press: #183a80;
      --accent-fill: #2556b8;
      --accent-fill-top: #3266cc;
      --accent-fill-hover: #1f4ba3;
      --accent-soft: #e9f0fd;
      --accent-soft-hover: #dce7fc;
      --accent-line: #b4caf5;
      --accent-ink: #1c418f;
      --on-fill: #ffffff;

      --warm: #b5611f;
      --warm-soft: #fdf3e7;
      --warm-line: #efc9a2;
      --warm-ink: #924a12;

      --ok: #15803d;
      --ok-soft: #eaf8ef;
      --ok-line: #a7dfb9;
      --ok-ink: #116631;

      --warn: #b45309;
      --warn-soft: #fef6e8;
      --warn-line: #f1cf92;
      --warn-ink: #92400e;

      --danger: #d62828;
      --danger-hover: #b41d1d;
      --danger-soft: #fef1f1;
      --danger-line: #f5bcbc;
      --danger-ink: #b41d1d;

      --ctl: #ffffff;
      --ctl-hover: #f3f6fb;
      --ctl-border: rgba(15, 23, 42, 0.15);

      --shadow-rgb: 15, 23, 42;
      --sh-sheet: 0 1px 3px rgba(var(--shadow-rgb), 0.06), 0 8px 22px -12px rgba(var(--shadow-rgb), 0.12);
      --sh-card: 0 1px 2px rgba(var(--shadow-rgb), 0.05), 0 4px 14px -6px rgba(var(--shadow-rgb), 0.09);
      --sh-ctl: 0 1px 2px rgba(var(--shadow-rgb), 0.07);
      --sh-inset: inset 0 1px 2px rgba(var(--shadow-rgb), 0.055);
      --sh-pop: 0 12px 32px rgba(var(--shadow-rgb), 0.14), 0 2px 6px rgba(var(--shadow-rgb), 0.06);
      --sh-drawer: -12px 0 36px rgba(var(--shadow-rgb), 0.16);
      --sh-dialog: 0 24px 60px rgba(var(--shadow-rgb), 0.22);
      --backdrop: rgba(15, 23, 42, 0.42);
      --ring: 0 0 0 3px rgba(37, 86, 184, 0.20);
      --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%235b677d' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");

      --scroll-thumb: rgba(15, 23, 42, 0.18);
      --scroll-thumb-hover: rgba(15, 23, 42, 0.32);

      --r-xs: 4px;
      --r-sm: 6px;
      --r-md: 8px;
      --r-lg: 10px;
      --r-pill: 999px;

      --sidebar-w: 244px;
      --ease: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-smooth: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-spring: cubic-bezier(0.2, 0.9, 0.24, 1.04);
      --font: "Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif;
      --mono: "Cascadia Mono", ui-monospace, "Cascadia Code", Consolas, monospace;
    }

    :root[data-theme="dark"] {
      color-scheme: dark;
      --bg: #000000;
      --surface: #0f1013;
      --surface-head: #101115;
      --surface-raised: #14151a;
      --surface-sunken: #070709;
      --surface-well: #050506;
      --surface-hover: #191b22;
      --surface-active: #20232c;
      --tint-hover: rgba(255, 255, 255, 0.045);
      --tint-active: rgba(255, 255, 255, 0.075);

      --ink: #e2e4ea;
      --ink-soft: #b2b6c2;
      --muted: #7c818f;
      --faint: #555966;

      --line: rgba(255, 255, 255, 0.075);
      --line-soft: rgba(255, 255, 255, 0.045);
      --line-strong: rgba(255, 255, 255, 0.135);

      --accent: #5282d6;
      --accent-hover: #6492e0;
      --accent-press: #3f6ec2;
      --accent-fill: #2d559e;
      --accent-fill-top: #2d559e;
      --accent-fill-hover: #3663b5;
      --accent-soft: rgba(82, 130, 214, 0.11);
      --accent-soft-hover: rgba(82, 130, 214, 0.16);
      --accent-line: rgba(82, 130, 214, 0.28);
      --accent-ink: #9ab9ee;
      --on-fill: #f2f5fb;

      --warm: #c78b56;
      --warm-soft: rgba(199, 139, 86, 0.10);
      --warm-line: rgba(199, 139, 86, 0.24);
      --warm-ink: #d9b089;

      --ok: #38b882;
      --ok-soft: rgba(56, 184, 130, 0.10);
      --ok-line: rgba(56, 184, 130, 0.24);
      --ok-ink: #72cfa7;

      --warn: #d49d3b;
      --warn-soft: rgba(212, 157, 59, 0.10);
      --warn-line: rgba(212, 157, 59, 0.24);
      --warn-ink: #e2bc73;

      --danger: #d9534c;
      --danger-hover: #c2423b;
      --danger-soft: rgba(217, 83, 76, 0.11);
      --danger-line: rgba(217, 83, 76, 0.28);
      --danger-ink: #e99590;

      --ctl: #15161c;
      --ctl-hover: #1d1f27;
      --ctl-border: rgba(255, 255, 255, 0.095);

      --shadow-rgb: 0, 0, 0;
      --sh-sheet: none;
      --sh-card: none;
      --sh-ctl: none;
      --sh-inset: none;
      --sh-pop: 0 12px 32px rgba(0, 0, 0, 0.72), 0 0 0 1px var(--line-strong);
      --sh-drawer: -12px 0 36px rgba(0, 0, 0, 0.76);
      --sh-dialog: 0 20px 56px rgba(0, 0, 0, 0.80);
      --backdrop: rgba(0, 0, 0, 0.72);
      --ring: 0 0 0 2.5px rgba(82, 130, 214, 0.28);
      --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%237c818f' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");

      --scroll-thumb: rgba(255, 255, 255, 0.14);
      --scroll-thumb-hover: rgba(255, 255, 255, 0.24);
    }

    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; }
    body {
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font);
      font-size: 13px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      font-optical-sizing: auto;
      font-synthesis: none;
      overflow: hidden;
    }

    ::selection { background: var(--accent-soft); color: var(--ink); }
    input, textarea { caret-color: var(--accent); }
    * { scrollbar-width: thin; scrollbar-color: var(--scroll-thumb) transparent; }
    *::-webkit-scrollbar { width: 9px; height: 9px; }
    *::-webkit-scrollbar-thumb {
      background: var(--scroll-thumb);
      border: 2.5px solid transparent;
      background-clip: content-box;
      border-radius: var(--r-pill);
    }
    *::-webkit-scrollbar-thumb:hover {
      background: var(--scroll-thumb-hover);
      background-clip: content-box;
    }
    *::-webkit-scrollbar-track { background: transparent; }

    button, input, select, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: default; opacity: 0.45; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .navitem:focus,
    .tab-btn:focus,
    .theme-seg button:focus,
    .rail-toggle:focus,
    .win-btn:focus {
      outline: none;
    }
    .navitem:focus-visible,
    .tab-btn:focus-visible,
    .theme-seg button:focus-visible,
    .rail-toggle:focus-visible,
    .win-btn:focus-visible {
      outline: none;
      box-shadow: inset 0 0 0 1.5px var(--accent-line);
    }

    .mono {
      font-family: var(--mono);
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.01em;
    }
    .icon {
      width: 16px;
      height: 16px;
      flex: 0 0 auto;
      display: block;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.65;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .icon.sm { width: 14px; height: 14px; }

    /* App Shell */
    .app {
      height: 100%;
      width: 100%;
      display: flex;
      background: var(--bg);
      position: relative;
      overflow: hidden;
    }

    /* Sidebar */
    .sidebar {
      position: relative;
      flex: 0 0 var(--sidebar-w);
      width: var(--sidebar-w);
      min-height: 0;
      display: flex;
      flex-direction: column;
      padding: 12px 10px 10px;
      background: var(--bg);
      transition: flex-basis 300ms var(--ease-smooth), width 300ms var(--ease-smooth), padding 300ms var(--ease-smooth);
    }
    .sidebar.collapsed,
    .sidebar.auto-collapsed {
      --sidebar-w: 58px;
      padding-left: 8px;
      padding-right: 8px;
    }
    .sidebar.collapsed .navlabel,
    .sidebar.collapsed .appversion,
    .sidebar.collapsed .sidegroup,
    .sidebar.collapsed .nav-section-label,
    .sidebar.collapsed .navitem .cnt,
    .sidebar.collapsed .foot-status,
    .sidebar.collapsed .theme-label,
    .sidebar.auto-collapsed .navlabel,
    .sidebar.auto-collapsed .appversion,
    .sidebar.auto-collapsed .sidegroup,
    .sidebar.auto-collapsed .nav-section-label,
    .sidebar.auto-collapsed .navitem .cnt,
    .sidebar.auto-collapsed .foot-status,
    .sidebar.auto-collapsed .theme-label {
      display: none;
    }
    .sidebar.collapsed .brandrow,
    .sidebar.auto-collapsed .brandrow {
      flex-direction: column;
      height: auto;
      gap: 6px;
      padding: 0;
      justify-content: center;
    }
    .sidebar.collapsed .brand,
    .sidebar.auto-collapsed .brand { gap: 0; }
    .sidebar.collapsed .newrow,
    .sidebar.auto-collapsed .newrow { flex-direction: column; gap: 6px; }
    .sidebar.collapsed .newrow .newbtn,
    .sidebar.auto-collapsed .newrow .newbtn { width: 100%; flex: 0 0 32px; padding: 0; }
    .sidebar.collapsed .newrow .iconbtn,
    .sidebar.auto-collapsed .newrow .iconbtn { width: 100%; }
    .sidebar.collapsed .navitem,
    .sidebar.auto-collapsed .navitem { justify-content: center; padding: 7px 0; }
    .sidebar.collapsed .theme-seg,
    .sidebar.auto-collapsed .theme-seg { flex-direction: column; padding: 2px; }
    .sidebar.collapsed .theme-seg button,
    .sidebar.auto-collapsed .theme-seg button { width: 100%; justify-content: center; }
    .sidebar.collapsed .navitem.has-alert::after,
    .sidebar.auto-collapsed .navitem.has-alert::after {
      content: "";
      position: absolute;
      top: 6px;
      right: 9px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--accent);
    }

    .rail-toggle {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      color: var(--muted);
      background: transparent;
      border: 1px solid transparent;
      border-radius: var(--r-xs);
      opacity: 0.72;
      transition: opacity 150ms var(--ease), color 150ms var(--ease), background-color 150ms var(--ease), border-color 150ms var(--ease);
    }
    .rail-toggle:hover {
      opacity: 1;
      color: var(--ink);
      background: var(--tint-hover);
      border-color: var(--line);
    }
    .sidebar.collapsed .rail-toggle,
    .sidebar.auto-collapsed .rail-toggle {
      width: 100%;
      height: 26px;
      opacity: 1;
      background: var(--surface-sunken);
      border-color: var(--line);
    }

    .brandrow {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 6px;
      margin-bottom: 12px;
      user-select: none;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: -0.015em;
      color: var(--ink);
    }
    .brand-mark {
      width: 26px;
      height: 26px;
      padding: 2px;
      border-radius: 7px;
      background: #ffffff;
      border: 1px solid var(--line-strong);
      box-shadow: var(--sh-ctl);
      object-fit: contain;
      flex: 0 0 auto;
      display: block;
    }
    :root[data-theme="dark"] .brand-mark {
      background: #e4e6eb;
      border-color: rgba(255, 255, 255, 0.14);
      filter: none;
    }
    .appversion {
      margin-left: auto;
      color: var(--faint);
      font: 400 11px/1 var(--mono);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .newrow {
      display: flex;
      gap: 6px;
      margin-bottom: 12px;
    }
    .newrow .newbtn {
      flex: 1;
      min-width: 0;
      height: 32px;
    }

    /* Buttons & Controls */
    .btn, .iconbtn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 30px;
      padding: 0 11px;
      color: var(--ink-soft);
      background: var(--ctl);
      border: 1px solid var(--ctl-border);
      border-radius: var(--r-sm);
      box-shadow: var(--sh-ctl);
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
      transition: background-color 160ms var(--ease-smooth), border-color 160ms var(--ease-smooth), color 160ms var(--ease-smooth), transform 110ms var(--ease-smooth);
    }
    .btn:hover:not(:disabled), .iconbtn:hover:not(:disabled) {
      background: var(--ctl-hover);
      border-color: var(--line-strong);
      color: var(--ink);
    }
    .btn:active:not(:disabled), .iconbtn:active:not(:disabled) {
      transform: scale(0.98);
    }
    .btn .icon { color: var(--muted); }
    .btn:hover:not(:disabled) .icon { color: currentColor; }

    .btn.primary {
      color: var(--on-fill);
      background: var(--accent-fill);
      border-color: var(--accent-fill);
      box-shadow: var(--sh-ctl);
    }
    .btn.primary .icon { color: currentColor; }
    .btn.primary:hover:not(:disabled) {
      background: var(--accent-fill-hover);
      border-color: var(--accent-fill-hover);
      color: var(--on-fill);
    }

    .btn.danger { color: var(--danger-ink); }
    .btn.danger .icon { color: var(--danger); }
    .btn.danger:hover:not(:disabled) {
      background: var(--danger-soft);
      border-color: var(--danger-line);
      color: var(--danger-ink);
    }
    .btn.solid-danger {
      color: #ffffff;
      background: var(--danger);
      border-color: var(--danger);
    }
    .btn.solid-danger:hover:not(:disabled) {
      background: var(--danger-hover);
      border-color: var(--danger-hover);
    }
    .btn.sm { height: 26px; padding: 0 9px; font-size: 12px; }
    .iconbtn { width: 32px; height: 32px; padding: 0; color: var(--muted); }
    .iconbtn.sm { width: 26px; height: 26px; }
    .iconbtn.on {
      color: var(--accent-ink);
      background: var(--accent-soft);
      border-color: var(--accent-line);
    }

    /* Sidebar Navigation */
    .sidenav {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-height: 0;
      overflow-y: auto;
    }
    .nav-indicator {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 32px;
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      border: 1px solid var(--line);
      pointer-events: none;
      z-index: 0;
      opacity: 0;
      transform: translate3d(0, 0, 0);
      transition: transform 280ms var(--ease-smooth), height 220ms var(--ease-smooth), opacity 160ms var(--ease-smooth);
      will-change: transform, height;
    }
    .nav-indicator.no-anim { transition: none !important; }
    .navitem {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      height: 32px;
      padding: 0 9px;
      border: 0;
      border-radius: var(--r-sm);
      color: var(--ink-soft);
      background: transparent;
      font-size: 13px;
      font-weight: 500;
      text-align: left;
      transition: background-color 180ms var(--ease-smooth), color 180ms var(--ease-smooth);
    }
    .navitem .icon { color: var(--muted); transition: color 180ms var(--ease-smooth); }
    .navitem:not(.active):hover { background: var(--tint-hover); color: var(--ink); }
    .navitem:hover .icon { color: var(--ink-soft); }
    .navitem.active {
      background: transparent;
      color: var(--ink);
      font-weight: 600;
    }
    .navitem.active .icon { color: var(--accent); }
    .navitem .cnt {
      margin-left: auto;
      color: var(--faint);
      font: 500 11px/1 var(--mono);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .navitem.active .cnt { color: var(--muted); }
    .navitem .cnt.nav-badge-alert {
      padding: 2px 6px;
      border-radius: var(--r-pill);
      background: var(--accent-soft);
      border: 1px solid var(--accent-line);
      color: var(--accent-ink);
      font-size: 10px;
      font-weight: 600;
    }
    .nav-section-label {
      padding: 12px 9px 4px;
      color: var(--faint);
      font-size: 11px;
      font-weight: 600;
      user-select: none;
    }
    .nav-section-label:first-of-type { padding-top: 2px; }
    .dot-live {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ok);
      flex: 0 0 auto;
    }

    .sidegroup {
      flex: 0 0 auto;
      display: flex;
      flex-direction: column;
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--line-soft);
    }
    .sidehead {
      padding: 0 9px 6px;
      color: var(--faint);
      font-size: 11px;
      font-weight: 600;
    }
    .grouplist {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .group-empty {
      padding: 4px 9px;
      font-size: 11.5px;
      color: var(--faint);
    }

    .sidefoot {
      margin-top: auto;
      padding-top: 10px;
      border-top: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .theme-seg {
      position: relative;
      display: flex;
      gap: 2px;
      padding: 2px;
      background: var(--surface-sunken);
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
    }
    .theme-thumb {
      position: absolute;
      top: 0;
      left: 0;
      z-index: 0;
      border-radius: 4px;
      background: var(--surface);
      border: 1px solid var(--line);
      box-shadow: 0 1px 2px rgba(var(--shadow-rgb), 0.08);
      pointer-events: none;
      opacity: 0;
      transform: translate3d(0, 0, 0);
      transition: transform 300ms var(--ease-spring), width 280ms var(--ease-spring), height 280ms var(--ease-spring), opacity 180ms var(--ease-smooth);
      will-change: transform, width, height;
    }
    .theme-thumb.no-anim { transition: none !important; }
    .theme-seg button {
      position: relative;
      z-index: 1;
      flex: 1;
      height: 26px;
      padding: 0 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      border: 1px solid transparent;
      border-radius: 4px;
      background: transparent;
      color: var(--muted);
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
      transition: color 180ms var(--ease-smooth);
    }
    .theme-seg button .icon.sm { width: 12px; height: 12px; }
    .theme-seg button:hover { color: var(--ink); }
    .theme-seg button.active {
      background: transparent;
      border-color: transparent;
      color: var(--ink);
    }
    .foot-status {
      padding: 0 4px;
      color: var(--faint);
      font: 400 11px/1.3 var(--mono);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Main Inset Sheet */
    .main {
      flex: 1;
      min-width: 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      margin: 8px 8px 8px 0;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--r-lg);
      box-shadow: var(--sh-sheet);
      overflow: hidden;
    }
    :root[data-theme="dark"] .main {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.045), var(--sh-sheet);
    }

    .pagehead {
      flex: 0 0 50px;
      height: 50px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 12px 0 18px;
      border-bottom: 1px solid var(--line);
      background: var(--surface-head);
      user-select: none;
    }
    .pagetitle-wrap {
      display: flex;
      align-items: baseline;
      gap: 10px;
      min-width: 0;
      flex: 1 1 auto;
    }
    .pagetitle-wrap h1 {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.015em;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pagesub {
      color: var(--muted);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      flex: 0 0 auto;
    }

    .pagehead-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 0 0 auto;
      min-width: 0;
    }
    .headactions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }
    .roster-toolbar {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 10px 16px;
      border-bottom: 1px solid var(--line);
      background: var(--surface-sunken);
    }
    .roster-toolbar-left {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1 1 300px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .roster-toolbar-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 1 auto;
      flex-wrap: wrap;
    }
    @keyframes title-swap {
      from { opacity: 0.25; transform: translate3d(0, 4px, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .pagetitle-wrap.swapping {
      animation: title-swap 260ms var(--ease-smooth);
    }
    .win-controls {
      display: none;
      align-items: center;
      gap: 2px;
      margin-left: 2px;
      padding-left: 10px;
      border-left: 1px solid var(--line);
      flex: 0 0 auto;
    }
    body.in-desktop .win-controls { display: inline-flex; }
    .win-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: var(--r-sm);
      background: transparent;
      color: var(--muted);
      transition: background-color 140ms var(--ease), color 140ms var(--ease), transform 90ms var(--ease);
    }
    .win-btn:hover { background: var(--tint-hover); color: var(--ink); }
    .win-btn:active { transform: scale(0.94); }
    .win-btn.close:hover { background: var(--danger); color: #ffffff; }

    .input, .select, .textarea {
      background: var(--surface-well);
      color: var(--ink);
      border: 1px solid var(--ctl-border);
      border-radius: var(--r-sm);
      box-shadow: var(--sh-inset);
      font-size: 12.5px;
      outline: none;
      transition: border-color 120ms var(--ease), box-shadow 120ms var(--ease), background-color 120ms var(--ease);
    }
    .input, .select { height: 30px; padding: 0 10px; }
    .textarea { padding: 8px 10px; resize: vertical; font-family: var(--mono); font-size: 12px; }
    .input::placeholder, .textarea::placeholder { color: var(--faint); }
    .input:hover:not(:disabled), .select:hover:not(:disabled), .textarea:hover:not(:disabled) {
      border-color: var(--line-strong);
    }
    .input:focus, .select:focus, .textarea:focus {
      border-color: var(--accent);
      box-shadow: var(--ring);
    }
    .input:disabled, .select:disabled {
      opacity: 0.55;
      background: var(--surface-sunken);
      cursor: default;
    }
    .select {
      padding-right: 30px;
      cursor: pointer;
      appearance: none;
      -webkit-appearance: none;
      -moz-appearance: none;
      background-image: var(--chevron);
      background-repeat: no-repeat;
      background-position: right 8px center;
      text-overflow: ellipsis;
    }
    .select::-ms-expand { display: none; }

    .searchfield {
      position: relative;
      display: flex;
      align-items: center;
      flex: 1 1 200px;
      max-width: 320px;
      min-width: 150px;
    }
    .searchfield .search-ico {
      position: absolute;
      left: 9px;
      color: var(--faint);
      pointer-events: none;
    }
    .searchfield .input {
      width: 100%;
      padding-left: 30px;
      padding-right: 28px;
    }
    .searchfield .kbd {
      position: absolute;
      right: 7px;
      pointer-events: none;
    }
    .searchfield:focus-within .kbd { opacity: 0; }
    .searchfield .clear-btn {
      position: absolute;
      right: 5px;
      display: none;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border: 0;
      background: transparent;
      color: var(--muted);
      border-radius: 4px;
    }
    .searchfield.has-val .kbd { display: none; }
    .searchfield.has-val .clear-btn { display: inline-flex; }
    .searchfield .clear-btn:hover { color: var(--ink); background: var(--surface-hover); }

    .kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: 4px;
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      color: var(--muted);
      font: 500 10.5px/1 var(--mono);
    }

    /* Bulk Selection Toolbar */
    .bulkbar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      flex: 0 0 auto;
      max-height: 0;
      padding: 0 18px;
      overflow: hidden;
      opacity: 0;
      pointer-events: none;
      background: var(--accent-soft);
      border-bottom: 0 solid transparent;
      font-size: 12.5px;
      transition: max-height 280ms var(--ease-smooth), padding 280ms var(--ease-smooth), opacity 220ms var(--ease-smooth), border-color 220ms var(--ease-smooth);
    }
    .bulkbar.open {
      max-height: 160px;
      padding: 8px 18px;
      opacity: 1;
      pointer-events: auto;
      border-bottom: 1px solid var(--accent-line);
    }
    .bulkbar strong { color: var(--accent-ink); font-weight: 600; margin-right: 4px; }
    .bulkbar .vsep { width: 1px; height: 18px; background: var(--accent-line); margin: 0 2px; }

    /* Layered View Stage */
    .view-stage {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    .view-layer {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translate3d(0, 10px, 0) scale(0.992);
      transition: opacity 240ms var(--ease-smooth), transform 320ms var(--ease-smooth), visibility 0s linear 240ms;
      will-change: opacity, transform;
    }
    .view-layer.is-active {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translate3d(0, 0, 0) scale(1);
      transition: opacity 260ms var(--ease-smooth) 35ms, transform 340ms var(--ease-smooth) 35ms, visibility 0s linear 0s;
    }
    @keyframes row-enter {
      from { opacity: 0; transform: translate3d(0, 6px, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    .roster-table tbody tr.row-enter {
      animation: row-enter 280ms var(--ease-smooth) both;
    }

    /* Workspace & High-Density Table */
    .workspace {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .tablewrap {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: auto;
      background: var(--surface);
    }
    .roster-table {
      flex: 0 0 auto;
      width: 100%;
      min-width: 0;
      table-layout: fixed;
      border-collapse: separate;
      border-spacing: 0;
    }
    .roster-table thead th {
      position: sticky;
      top: 0;
      z-index: 2;
      height: 36px;
      padding: 0 12px;
      background: var(--surface-sunken);
      border-bottom: 1px solid var(--line);
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      white-space: nowrap;
      user-select: none;
    }
    .roster-table thead th.sortable { cursor: pointer; }
    .roster-table thead th.sortable:hover { color: var(--ink); }
    .roster-table thead th.sorted { color: var(--ink); font-weight: 600; }

    .roster-table tbody td {
      min-height: 52px;
      height: 54px;
      padding: 6px 12px;
      border-bottom: 1px solid var(--line-soft);
      vertical-align: middle;
      white-space: nowrap;
      font-size: 12.5px;
      background: var(--surface);
      transition: background-color 150ms var(--ease);
    }
    .workbench .roster-table tbody td {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .roster-table tbody tr:hover td { background: var(--surface-sunken); }
    .roster-table tbody tr.selected td { background: var(--accent-soft); }
    .roster-table tbody tr.selected:hover td { background: var(--accent-soft-hover); }

    /* Signature 2px status rail */
    .roster-table tbody tr.running td:first-child { box-shadow: inset 2px 0 0 0 var(--ok); }
    .roster-table tbody tr.selected td:first-child { box-shadow: inset 2px 0 0 0 var(--accent); }

    .roster-table thead th.col-chk, .roster-table tbody td.col-chk { width: 38px; padding-left: 14px; padding-right: 4px; }
    .roster-table thead th.col-no, .roster-table tbody td.col-no { width: 44px; }
    .roster-table thead th.col-name, .roster-table tbody td.col-name { width: auto; }
    .roster-table thead th.col-group, .roster-table tbody td.col-group { width: 112px; }
    .roster-table thead th.col-proxy, .roster-table tbody td.col-proxy { width: 144px; }
    .roster-table thead th.col-isp, .roster-table tbody td.col-isp { width: 164px; }
    .roster-table thead th.col-shield, .roster-table tbody td.col-shield { width: 118px; }
    .roster-table thead th.col-action, .roster-table tbody td.col-action {
      width: 144px;
      position: sticky;
      right: 0;
      z-index: 1;
      text-align: right;
      padding: 0 14px 0 8px;
    }
    .roster-table thead th.col-action { z-index: 3; background: var(--surface-sunken); }
    .roster-table tbody tr:hover td.col-action { background: var(--surface-sunken); z-index: 2; }
    .roster-table tbody tr.selected td.col-action { background: var(--accent-soft); }
    .roster-table tbody tr.selected:hover td.col-action { background: var(--accent-soft-hover); }
    .tablewrap.scrolled th.col-action::before,
    .tablewrap.scrolled td.col-action::before {
      content: "";
      position: absolute;
      top: 0;
      bottom: 0;
      left: -12px;
      width: 12px;
      pointer-events: none;
      background: linear-gradient(to right, rgba(var(--shadow-rgb), 0), rgba(var(--shadow-rgb), 0.10));
    }

    .roster-table tbody td.col-name, .roster-table tbody td.col-group, .roster-table tbody td.col-proxy {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Flat custom checkbox */
    .chk {
      -webkit-appearance: none;
      appearance: none;
      width: 15px;
      height: 15px;
      margin: 0;
      border-radius: 4px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      cursor: pointer;
      display: inline-block;
      vertical-align: middle;
      background-position: center;
      background-repeat: no-repeat;
      background-size: 11px 11px;
      transition: background-color 120ms var(--ease), border-color 120ms var(--ease);
    }
    .chk:hover { border-color: var(--muted); }
    .chk:checked {
      background-color: var(--accent-fill);
      border-color: var(--accent-fill);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.4l2.3 2.3 4.7-5'/%3E%3C/svg%3E");
    }

    .name-cell { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .name-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .name-top .n {
      font-weight: 550;
      font-size: 13px;
      color: var(--ink);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .live-pid {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--ok-ink);
      font-size: 11px;
      font-weight: 500;
      font-family: var(--mono);
      flex: 0 0 auto;
    }
    .name-sub {
      color: var(--faint);
      font-size: 11.5px;
      font-family: var(--mono);
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .chip-quiet {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 7px;
      border-radius: 4px;
      border: 1px solid transparent;
      background: var(--surface-hover);
      color: var(--ink-soft);
      font-size: 11.5px;
      font-weight: 500;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chip-warm {
      background: var(--warm-soft);
      border-color: var(--warm-line);
      color: var(--warm-ink);
    }
    .ctl-pill.warm {
      background: var(--warm-soft);
      border-color: var(--warm-line);
      color: var(--warm-ink);
    }

    .proxy-cell { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
    .proto-tag {
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      color: var(--muted);
      font: 500 10.5px/1.3 var(--mono);
      flex: 0 0 auto;
    }
    .proxy-addr {
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--ink-soft);
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Inline ISP & Shield Toggle Pills */
    .isp-cell { display: inline-flex; align-items: center; gap: 5px; }
    .ctl-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 24px;
      padding: 0 8px;
      border-radius: var(--r-xs);
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      color: var(--muted);
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
      transition: background-color 180ms var(--ease-smooth), border-color 180ms var(--ease-smooth), color 180ms var(--ease-smooth), transform 120ms var(--ease-smooth);
    }
    .ctl-pill:hover { border-color: var(--line-strong); color: var(--ink); background: var(--surface-hover); }
    .ctl-pill:active { transform: scale(0.97); }
    .ctl-pill.accent {
      background: var(--accent-soft);
      border-color: var(--accent-line);
      color: var(--accent-ink);
    }
    .ctl-pill.ok {
      background: var(--ok-soft);
      border-color: var(--ok-line);
      color: var(--ok-ink);
    }

    .rowactions {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 3px;
    }
    .rowactions .iconbtn {
      width: 26px;
      height: 26px;
      border-color: transparent;
      background: transparent;
      border-radius: var(--r-xs);
    }
    .rowactions .iconbtn:hover { background: var(--surface-active); border-color: transparent; color: var(--ink); }
    .rowactions .verb-btn {
      height: 26px;
      min-width: 62px;
      padding: 0 9px;
      border-radius: var(--r-xs);
      font-size: 12px;
    }
    .rowactions .verb-btn.start-idle { color: var(--ink-soft); background: var(--ctl); border-color: var(--ctl-border); }
    .rowactions .verb-btn.start-idle .icon { color: var(--accent); }
    .rowactions .verb-btn.start-idle:hover {
      background: var(--accent-fill);
      border-color: var(--accent-fill);
      color: var(--on-fill);
    }
    .rowactions .verb-btn.start-idle:hover .icon { color: currentColor; }
    .rowactions .verb-btn.stop-idle { color: var(--ink-soft); background: var(--ctl); border-color: var(--ctl-border); }
    .rowactions .verb-btn.stop-idle .icon { color: var(--danger); }
    .rowactions .verb-btn.stop-idle:hover {
      background: var(--danger);
      border-color: var(--danger);
      color: #ffffff;
    }
    .rowactions .verb-btn.stop-idle:hover .icon { color: currentColor; }

    /* Empty Table State */
    .empty-layer {
      flex: 1;
      min-height: 280px;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 40px 24px;
      text-align: center;
      background: var(--surface);
    }
    .empty-layer.show {
      display: flex;
      animation: row-enter 260ms var(--ease-smooth);
    }
    .emptystate {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      max-width: 380px;
      color: var(--muted);
    }
    .emptystate-actions {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
    }
    .emptystate .glyph {
      width: 38px;
      height: 38px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--r-md);
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      color: var(--muted);
    }
    .emptystate strong { color: var(--ink); font-size: 13.5px; font-weight: 600; }
    .emptystate p { margin: 0; font-size: 12.5px; color: var(--muted); }

    /* Centered Fluid Workbench Views (Proxy, Browser Engine, Mobile, Updates) */
    .workbench {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 20px 24px 32px;
      background: var(--surface-sunken);
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .view-layer.workbench { overflow-y: auto; }
    .profile-bulk-group:not([hidden]) { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 16px; }
    .profile-bulk-group .input { width: min(240px, 100%); }
    .profile-tag-list { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 5px; }
    .profile-tag-list .chip-quiet { overflow-wrap: anywhere; }
    .profile-tag-list .totp-chip {
      height: 20px;
      padding: 0 7px;
      font-size: 10.5px;
      border-radius: var(--r-pill);
    }
    .profile-trash-table { overflow-x: auto; margin-bottom: 12px; }
    #f-profile-tags { resize: vertical; min-height: 52px; }
    .wb-container {
      width: 100%;
      max-width: 1440px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .wb-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      align-items: stretch;
    }
    .wb-grid-ide {
      display: grid;
      grid-template-columns: minmax(250px, 310px) minmax(0, 1fr);
      gap: 16px;
      align-items: stretch;
    }
    .wb-section {
      width: 100%;
      min-width: 0;
      display: flex;
      flex-direction: column;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--r-md);
      padding: 18px 20px;
      box-shadow: var(--sh-card);
    }
    .wb-section .card-foot-push {
      margin-top: auto;
      padding-top: 12px;
      border-top: 1px solid var(--line-soft);
    }
    .wb-card-divider {
      height: 1px;
      background: var(--line-soft);
      margin: 14px 0;
    }
    .wb-section.wb-table-card {
      padding: 0;
      overflow: hidden;
    }
    .wb-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 14px 18px;
      border-bottom: 1px solid var(--line);
    }
    .wb-card-head h2 { margin: 0; }
    .wb-section h2 {
      margin: 0 0 12px;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--ink);
    }
    .wb-toolbar-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .wb-subtabs {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 3px;
      border-radius: var(--r-md);
      border: 1px solid var(--line);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      flex-wrap: wrap;
    }
    .wb-subtab {
      height: 28px;
      padding: 0 12px;
      border: 1px solid transparent;
      border-radius: var(--r-sm);
      background: transparent;
      color: var(--muted);
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
      transition: background-color 160ms var(--ease), color 160ms var(--ease), border-color 160ms var(--ease), box-shadow 160ms var(--ease);
    }
    .wb-subtab:hover { color: var(--ink); background: var(--tint-hover); }
    .wb-subtab.active {
      background: var(--surface-raised);
      border-color: var(--accent-line);
      color: var(--accent-ink);
      box-shadow: var(--sh-ctl);
      font-weight: 600;
    }
    .wb-subpane {
      display: none;
      flex-direction: column;
      gap: 16px;
    }
    .wb-subpane.active { display: flex; }
    .wb-table-scroll {
      width: 100%;
      overflow-x: auto;
      max-height: 440px;
    }
    .wb-table-scroll .roster-table { min-width: 720px; }
    .inline-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .inline-row .input-grow { flex: 1 1 200px; min-width: 0; }
    .banner-result {
      margin-top: 12px;
      padding: 9px 12px;
      border-radius: var(--r-sm);
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      font-size: 12px;
      display: none;
    }
    .banner-result.show { display: block; }
    .banner-result.ok { background: var(--ok-soft); border-color: var(--ok-line); color: var(--ok-ink); }
    .banner-result.err { background: var(--danger-soft); border-color: var(--danger-line); color: var(--danger-ink); }
    .banner-result.warn { background: var(--warn-soft); border-color: var(--warn-line); color: var(--warn-ink); }

    /* Browser Engine, Mobile Bridge & Update Center */
    .engine-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .engine-head h2 { margin: 0; }
    .engine-head + .banner-result { margin-top: 0; }
    .engine-meta {
      margin-top: 8px;
      font-size: 12px;
      color: var(--muted);
      line-height: 1.55;
      word-break: break-word;
    }
    .engine-meta-line { margin-top: 4px; }
    .engine-meta-line strong { color: var(--ink); font-weight: 600; }
    .engine-candidates {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .engine-candidate {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      min-width: 0;
    }
    .engine-candidate-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }
    .engine-candidate.is-active {
      border-color: var(--accent-line);
      background: var(--accent-soft);
    }
    .engine-candidate-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .engine-candidate-title {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
    }
    .engine-candidate-path {
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--muted);
      overflow-wrap: anywhere;
      word-break: normal;
    }
    .engine-badge {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 7px;
      border-radius: var(--r-pill);
      border: 1px solid var(--line);
      background: var(--surface-sunken);
      color: var(--muted);
      font-size: 10.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .engine-badge.ok { background: var(--ok-soft); border-color: var(--ok-line); color: var(--ok-ink); }
    .engine-badge.warn { background: var(--warn-soft); border-color: var(--warn-line); color: var(--warn-ink); }
    .engine-badge.accent { background: var(--accent-soft); border-color: var(--accent-line); color: var(--accent-ink); }
    .engine-badge.warm { background: var(--warm-soft); border-color: var(--warm-line); color: var(--warm-ink); }
    .engine-link-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .engine-link-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
    }
    .engine-link-card strong { font-size: 12.5px; font-weight: 600; color: var(--ink); }
    .engine-link-card span { font-size: 11.5px; line-height: 1.45; color: var(--muted); }
    .engine-link-card button { align-self: flex-start; margin-top: auto; }
    .engine-progress-wrap {
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .engine-release-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 8px;
    }
    .engine-release-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      min-width: 0;
    }
    .engine-release-item.is-latest {
      border-color: var(--accent-line);
      background: var(--accent-soft);
    }
    .engine-release-item-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .engine-release-item-title {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
    }
    .engine-release-item-meta {
      font-size: 11.5px;
      color: var(--muted);
      word-break: break-all;
    }
    .progress-track {
      height: 8px;
      border-radius: var(--r-pill);
      background: var(--surface-active);
      overflow: hidden;
    }
    .progress-bar {
      height: 100%;
      width: 0%;
      border-radius: var(--r-pill);
      background: var(--accent);
      transition: width 180ms var(--ease-smooth);
    }
    .progress-bar.indeterminate { width: 40%; opacity: 0.75; }
    .engine-progress-wrap .banner-result { margin-top: 0; }

    /* Unified Update Center Cards */
    .update-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .update-ver-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .update-ver-box {
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .update-ver-box small {
      font-size: 11px;
      color: var(--muted);
      font-weight: 500;
    }
    .update-ver-box strong {
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
      font-family: var(--mono);
    }
    .update-notes {
      margin: 0;
      padding: 12px 14px;
      border-radius: var(--r-sm);
      border: 1px solid var(--line);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      font-family: var(--mono);
      font-size: 11.5px;
      line-height: 1.6;
      color: var(--ink-soft);
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 240px;
      overflow-y: auto;
    }
    .update-git-box {
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-sunken);
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }

    /* Bottom Statusbar */
    .statusbar {
      flex: 0 0 38px;
      height: 38px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 0 18px;
      border-top: 1px solid var(--line);
      background: var(--surface-head);
      color: var(--muted);
      font-size: 12px;
    }
    .status-group { display: flex; align-items: center; gap: 16px; min-width: 0; overflow: hidden; }
    .stat-item { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
    .stat-item b { color: var(--ink); font-weight: 600; font-family: var(--mono); font-variant-numeric: tabular-nums; }
    .status-right { display: inline-flex; align-items: center; gap: 12px; white-space: nowrap; }

    /* Popover */
    .popover {
      position: fixed;
      z-index: 60;
      min-width: 196px;
      padding: 4px;
      background: var(--surface);
      border: 1px solid var(--line-strong);
      border-radius: var(--r-md);
      box-shadow: var(--sh-pop);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translateY(-6px) scale(0.96);
      transform-origin: top right;
      transition: opacity 180ms var(--ease-smooth), transform 220ms var(--ease-smooth), visibility 0s linear 220ms;
    }
    .popover.open {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translateY(0) scale(1);
      transition: opacity 180ms var(--ease-smooth), transform 220ms var(--ease-smooth), visibility 0s linear 0s;
    }
    .pop-head {
      padding: 6px 9px 4px;
      color: var(--muted);
      font-size: 11px;
      font-weight: 500;
    }
    .pop-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 7px 9px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--ink-soft);
      font-size: 12.5px;
      text-align: left;
      transition: background-color 110ms var(--ease), color 110ms var(--ease);
    }
    .pop-item-left { display: inline-flex; align-items: center; gap: 8px; }
    .pop-item:hover:not(:disabled) { background: var(--surface-hover); color: var(--ink); }
    .pop-item .icon { color: var(--muted); }
    .pop-item.danger { color: var(--danger-ink); }
    .pop-item.danger .icon { color: var(--danger); }
    .pop-item.danger:hover:not(:disabled) { background: var(--danger-soft); }
    .pop-sep { height: 1px; background: var(--line); margin: 4px 0; }

    /* Right Slide-Over Drawer */
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: flex;
      justify-content: flex-end;
      background: var(--backdrop);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 280ms var(--ease-smooth), visibility 0s linear 280ms;
    }
    .drawer-backdrop.open {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transition: opacity 280ms var(--ease-smooth), visibility 0s linear 0s;
    }
    .drawer {
      width: min(560px, 94vw);
      height: 100%;
      display: flex;
      flex-direction: column;
      background: var(--surface);
      border-left: 1px solid var(--line-strong);
      box-shadow: var(--sh-drawer);
      transform: translateX(100%);
      transition: transform 340ms var(--ease-smooth);
      will-change: transform;
    }
    .drawer-backdrop.open .drawer {
      transform: translateX(0);
    }
    .drawer-head {
      flex: 0 0 auto;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 20px 12px;
      border-bottom: 1px solid var(--line);
    }
    .drawer-head h2 { margin: 0; font-size: 15px; font-weight: 600; color: var(--ink); }
    .drawer-sub { margin-top: 2px; font-size: 11.5px; color: var(--muted); font-family: var(--mono); }

    .tabs {
      position: relative;
      flex: 0 0 auto;
      display: flex;
      gap: 4px;
      padding: 0 14px;
      border-bottom: 1px solid var(--line);
      background: var(--surface);
    }
    .tab-indicator {
      position: absolute;
      left: 0;
      bottom: -1px;
      height: 2px;
      border-radius: 2px;
      background: var(--accent);
      pointer-events: none;
      transform: translate3d(0, 0, 0);
      transition: transform 300ms var(--ease-spring), width 300ms var(--ease-spring);
      will-change: transform, width;
    }
    .tab-indicator.no-anim { transition: none !important; }
    .tab-btn {
      position: relative;
      padding: 10px 8px;
      border: 0;
      background: transparent;
      color: var(--muted);
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
      transition: color 180ms var(--ease-smooth);
    }
    .tab-btn:hover { color: var(--ink); }
    .tab-btn.active { color: var(--ink); font-weight: 600; }

    .drawer-body {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
      padding: 18px 20px;
    }
    @keyframes tab-enter-right {
      from { opacity: 0; transform: translate3d(18px, 0, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes tab-enter-left {
      from { opacity: 0; transform: translate3d(-18px, 0, 0); }
      to { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes tab-leave-left {
      from { opacity: 1; transform: translate3d(0, 0, 0); }
      to { opacity: 0; transform: translate3d(-16px, 0, 0); }
    }
    @keyframes tab-leave-right {
      from { opacity: 1; transform: translate3d(0, 0, 0); }
      to { opacity: 0; transform: translate3d(16px, 0, 0); }
    }
    .tab-pane { display: none; }
    .tab-pane.active { display: block; }
    .tab-pane.enter-right { animation: tab-enter-right 300ms var(--ease-smooth) both; }
    .tab-pane.enter-left { animation: tab-enter-left 300ms var(--ease-smooth) both; }
    .tab-pane.leaving {
      display: block;
      position: absolute;
      top: 18px;
      left: 20px;
      right: 20px;
      pointer-events: none;
    }
    .tab-pane.leaving-left { animation: tab-leave-left 210ms var(--ease-smooth) both; }
    .tab-pane.leaving-right { animation: tab-leave-right 210ms var(--ease-smooth) both; }

    .form-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 10px 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin-bottom: 12px;
      min-width: 0;
    }
    .form-grid .field { margin-bottom: 0; }
    .field:last-child { margin-bottom: 0; }
    .field .input,
    .field .select,
    .field .textarea {
      width: 100%;
      max-width: 100%;
      min-width: 0;
    }
    .field .inline-row .input,
    .field .inline-row .select {
      width: auto;
      flex: 1 1 0;
    }
    .field.full { grid-column: 1 / -1; }
    .field label { font-size: 12px; font-weight: 500; color: var(--ink-soft); }

    .group-box {
      padding: 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-md);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      margin-bottom: 14px;
    }
    .group-title {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
      margin-bottom: 10px;
    }

    /* Native Switch Toggle */
    .switch-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      font-size: 12.5px;
      color: var(--ink-soft);
      cursor: pointer;
    }
    .switch-meta { display: flex; flex-direction: column; gap: 2px; }
    .switch-meta small { color: var(--muted); font-size: 11.5px; }
    .switch {
      -webkit-appearance: none;
      appearance: none;
      position: relative;
      width: 34px;
      height: 20px;
      flex: 0 0 34px;
      border-radius: 999px;
      background: var(--surface-active);
      border: 1px solid var(--line-strong);
      cursor: pointer;
      transition: background-color 240ms var(--ease-spring), border-color 240ms var(--ease-spring);
    }
    .switch::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
      transition: transform 240ms var(--ease-spring);
      will-change: transform;
    }
    .switch:checked {
      background: var(--accent-fill);
      border-color: var(--accent-fill);
    }
    .switch:checked::after { transform: translateX(14px); }

    .drawer-foot {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 20px;
      border-top: 1px solid var(--line);
      background: var(--surface);
    }

    /* Confirm Dialog */
    .confirm-backdrop {
      position: fixed;
      inset: 0;
      z-index: 80;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: var(--backdrop);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 240ms var(--ease-smooth), visibility 0s linear 240ms;
    }
    .confirm-backdrop.open {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transition: opacity 240ms var(--ease-smooth), visibility 0s linear 0s;
    }
    .confirm-card {
      width: min(440px, 100%);
      background: var(--surface);
      border: 1px solid var(--line-strong);
      border-radius: var(--r-lg);
      box-shadow: var(--sh-dialog);
      overflow: hidden;
      transform: scale(0.95) translateY(10px);
      opacity: 0;
      transition: transform 280ms var(--ease-smooth), opacity 220ms var(--ease-smooth);
    }
    .confirm-backdrop.open .confirm-card {
      transform: scale(1) translateY(0);
      opacity: 1;
    }
    .confirm-body { padding: 18px 20px 14px; }
    .confirm-body h3 { margin: 0 0 6px; font-size: 14.5px; font-weight: 600; color: var(--ink); }
    .confirm-body p { margin: 0; font-size: 12.5px; color: var(--ink-soft); line-height: 1.55; }
    .confirm-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 20px;
      background: var(--surface-sunken);
      border-top: 1px solid var(--line);
    }

    /* Toast */
    .toast {
      position: fixed;
      right: 18px;
      bottom: 48px;
      z-index: 90;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 420px;
      padding: 10px 14px;
      border-radius: var(--r-md);
      background: var(--surface);
      border: 1px solid var(--line-strong);
      box-shadow: var(--sh-pop);
      font-size: 12.5px;
      color: var(--ink);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translateY(10px) scale(0.98);
      transition: opacity 240ms var(--ease-smooth), transform 280ms var(--ease-smooth), visibility 0s linear 280ms;
    }
    .toast.show {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transform: translateY(0) scale(1);
      transition: opacity 240ms var(--ease-smooth), transform 280ms var(--ease-smooth), visibility 0s linear 0s;
    }
    .toast.ok { border-color: var(--ok-line); color: var(--ok-ink); background: var(--ok-soft); }
    .toast.err { border-color: var(--danger-line); color: var(--danger-ink); background: var(--danger-soft); }

    /* Command Palette, Modals, Synchronizer & Compact Lists */
    .tabs { overflow-x: auto; scrollbar-width: none; }
    .tabs::-webkit-scrollbar { display: none; }
    .cmd-backdrop, .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 75;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 68px 18px 18px;
      background: var(--backdrop);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 200ms var(--ease-smooth), visibility 0s linear 200ms;
    }
    .modal-backdrop { align-items: center; padding: 18px; z-index: 70; }
    .cmd-backdrop.open, .modal-backdrop.open {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      transition: opacity 200ms var(--ease-smooth), visibility 0s linear 0s;
    }
    .cmd-card {
      width: min(580px, 100%);
      background: var(--surface);
      border: 1px solid var(--line-strong);
      border-radius: var(--r-md);
      box-shadow: var(--sh-dialog);
      overflow: hidden;
    }
    .cmd-head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--line);
    }
    .cmd-input {
      flex: 1;
      border: 0;
      background: transparent;
      color: var(--ink);
      font-size: 13.5px;
      outline: none;
    }
    .cmd-list { max-height: 340px; overflow-y: auto; padding: 6px; }
    .cmd-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      padding: 8px 10px;
      border: 0;
      border-radius: var(--r-sm);
      background: transparent;
      color: var(--ink-soft);
      font-size: 12.5px;
      text-align: left;
    }
    .cmd-item:hover, .cmd-item.active {
      background: var(--accent-soft);
      color: var(--ink);
    }
    .cmd-meta { font-size: 11px; color: var(--muted); font-family: var(--mono); }
    .modal-card {
      width: min(540px, 100%);
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      background: var(--surface);
      border: 1px solid var(--line-strong);
      border-radius: var(--r-lg);
      box-shadow: var(--sh-dialog);
      overflow: hidden;
    }
    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      border-bottom: 1px solid var(--line);
    }
    .modal-head h3 { margin: 0; font-size: 14.5px; font-weight: 600; color: var(--ink); }
    .modal-body {
      padding: 16px 18px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .modal-body .group-box { margin-bottom: 0; }
    .qr-frame {
      display: inline-flex;
      padding: 10px;
      background: #ffffff;
      border: 1px solid var(--line-strong);
      border-radius: var(--r-md);
    }
    .syncbar {
      display: none;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 18px;
      background: var(--surface-sunken);
      border-bottom: 1px solid var(--line);
      font-size: 12px;
    }
    .syncbar.open { display: flex; }
    .badge-warn {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: var(--r-xs);
      background: var(--warn-soft);
      border: 1px solid var(--warn-line);
      color: var(--warn-ink);
      font: 500 10.5px/1.4 var(--mono);
    }
    .list-compact {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 8px;
    }
    .list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 9px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface);
      font-size: 12px;
    }
    .list-row-main { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    :root.theme-transition body,
    :root.theme-transition .sidebar,
    :root.theme-transition .main,
    :root.theme-transition .pagehead,
    :root.theme-transition .roster-toolbar,
    :root.theme-transition .statusbar,
    :root.theme-transition .tablewrap,
    :root.theme-transition .roster-table thead th,
    :root.theme-transition .roster-table tbody td,
    :root.theme-transition .drawer,
    :root.theme-transition .wb-section,
    :root.theme-transition .group-box,
    :root.theme-transition .theme-seg,
    :root.theme-transition .btn,
    :root.theme-transition .ctl-pill {
      transition: background-color 240ms var(--ease-smooth), color 220ms var(--ease-smooth), border-color 240ms var(--ease-smooth) !important;
    }

    /* Responsive Desktop & Window Breakpoints */
    @media (max-width: 1240px) {
      .roster-table thead th,
      .roster-table tbody td { padding-left: 8px; padding-right: 8px; }
      .roster-table thead th.col-chk, .roster-table tbody td.col-chk { width: 34px; padding-left: 10px; padding-right: 4px; }
      .roster-table thead th.col-no, .roster-table tbody td.col-no { width: 36px; }
      .roster-table thead th.col-group, .roster-table tbody td.col-group { width: 78px; }
      .roster-table thead th.col-proxy, .roster-table tbody td.col-proxy { width: 128px; }
      .roster-table thead th.col-isp, .roster-table tbody td.col-isp { width: 158px; }
      .roster-table thead th.col-shield, .roster-table tbody td.col-shield { width: 112px; }
      .roster-table thead th.col-action, .roster-table tbody td.col-action { width: 140px; padding-left: 6px; padding-right: 12px; }
    }
    @media (max-width: 1120px) {
      .stat-secondary { display: none; }
    }
    @media (max-width: 1100px) {
      .roster-table thead th.col-no,
      .roster-table tbody td.col-no { display: none; }
      .roster-toolbar { padding: 8px 14px; }
    }
    @media (max-width: 1080px) {
      .workbench { padding: 16px 16px 28px; }
      .wb-grid-2 { grid-template-columns: 1fr; }
      .engine-candidates { grid-template-columns: 1fr; }
    }
    @media (max-width: 1020px) {
      .roster-table thead th.col-group,
      .roster-table tbody td.col-group { display: none; }
    }
    @media (max-width: 960px) {
      .form-grid { grid-template-columns: 1fr; }
      .engine-link-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 860px) {
      .update-ver-row { grid-template-columns: 1fr; }
    }
    @media (max-width: 780px) {
      .engine-candidate { flex-direction: column; align-items: stretch; }
      .engine-candidate-actions { justify-content: flex-end; }
    }
    .roster-pager {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 16px;
      border-top: 1px solid var(--line);
      background: var(--surface-sunken);
      flex-wrap: wrap;
    }
    .sidehead-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 8px 4px;
    }
    .sidehead-row .sidehead { padding: 0; }
    .sidehead-btn {
      height: 20px;
      padding: 0 6px;
      border: 0;
      border-radius: var(--r-xs);
      background: transparent;
      color: var(--muted);
      font-size: 11px;
      font-weight: 500;
      transition: background-color 140ms var(--ease), color 140ms var(--ease);
    }
    .sidehead-btn:hover { background: var(--tint-hover); color: var(--ink); }
    .folder-row {
      position: relative;
      display: flex;
      align-items: center;
      min-width: 0;
    }
    .folder-row .navitem { flex: 1; min-width: 0; }
    .folder-row .folder-del {
      position: absolute;
      right: 4px;
      width: 20px;
      height: 20px;
      border: 0;
      border-radius: var(--r-xs);
      background: var(--surface-hover);
      color: var(--muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity 140ms var(--ease), color 140ms var(--ease), background-color 140ms var(--ease);
    }
    .folder-row:hover .folder-del,
    .folder-row:focus-within .folder-del {
      opacity: 1;
      pointer-events: auto;
    }
    .folder-row:hover .navitem .cnt,
    .folder-row:focus-within .navitem .cnt { opacity: 0; }
    .folder-row .folder-del:hover { background: var(--danger-soft); color: var(--danger-ink); }

    .parity-pill-grid {
      display: flex;
      flex-wrap: wrap;
      align-content: flex-start;
      gap: 6px;
      padding: 12px;
      border-radius: var(--r-sm);
      border: 1px solid var(--line);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      max-height: 256px;
      overflow-y: auto;
    }
    .parity-pill-grid .ctl-pill:not(.accent) {
      background: var(--surface-raised);
      border-color: var(--line);
      color: var(--ink-soft);
    }
    .parity-list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 12px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      font-size: 12px;
      min-width: 0;
    }
    .parity-list-row > span,
    .parity-list-row-main {
      min-width: 0;
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .parity-list-row .engine-badge {
      min-width: 64px;
      justify-content: center;
    }
    .parity-list-row .select {
      height: 26px;
      font-size: 11.5px;
      padding: 0 22px 0 8px;
    }
    .list-empty-box {
      display: flex;
      align-items: center;
      justify-content: center;
      flex: 1;
      min-height: 64px;
      padding: 14px 16px;
      border: 1px dashed var(--line-strong);
      border-radius: var(--r-sm);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      color: var(--muted);
      font-size: 12px;
      text-align: center;
    }
    .script-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 9px 11px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      color: var(--ink-soft);
      text-align: left;
      font-size: 12.5px;
      transition: background-color 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease);
    }
    .script-item:hover {
      background: var(--surface-hover);
      border-color: var(--line-strong);
      color: var(--ink);
    }
    .script-item.active {
      background: var(--accent-soft);
      border-color: var(--accent-line);
      color: var(--ink);
    }
    .script-item-name {
      min-width: 0;
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 500;
    }
    .runtime-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
      height: 100%;
      margin-bottom: 0;
      padding: 14px 16px;
      background: var(--surface-raised);
      border: 1px solid var(--line);
      box-shadow: var(--sh-ctl);
      transition: border-color 150ms var(--ease), background-color 150ms var(--ease);
    }
    .runtime-card:hover {
      border-color: var(--line-strong);
    }
    .runtime-card .engine-head { margin-bottom: 2px; }
    .runtime-card .engine-meta { margin-top: 0; line-height: 1.45; }
    .runtime-card .card-foot-push {
      margin-top: auto;
      padding-top: 10px;
      border-top: 1px solid var(--line-soft);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .service-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .service-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-raised);
      box-shadow: var(--sh-ctl);
      transition: border-color 140ms var(--ease), background-color 140ms var(--ease), box-shadow 140ms var(--ease);
    }
    .service-row:hover {
      border-color: var(--line-strong);
      background: var(--surface-hover);
    }
    .service-row-main {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .service-row-head {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .service-row-head strong { font-size: 13px; font-weight: 600; color: var(--ink); }
    .service-row-desc { font-size: 12px; color: var(--muted); line-height: 1.45; }
    .wb-path-line {
      font-family: var(--mono);
      font-size: 11px;
      color: var(--faint);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }
    .kv-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      border-radius: var(--r-sm);
      border: 1px solid var(--line);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
    }
    .kv-row {
      display: flex;
      align-items: baseline;
      gap: 10px;
      font-size: 12px;
      min-width: 0;
    }
    .kv-label {
      flex: 0 0 72px;
      color: var(--muted);
      font-weight: 500;
    }
    .kv-val {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--ink-soft);
    }
    .file-picker {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 30px;
      padding: 0 10px 0 3px;
      border: 1px solid var(--ctl-border);
      border-radius: var(--r-sm);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      min-width: 0;
    }
    .file-picker-input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      overflow: hidden;
      pointer-events: none;
    }
    .file-picker-btn {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 9px;
      border-radius: var(--r-xs);
      border: 1px solid var(--ctl-border);
      background: var(--ctl);
      color: var(--ink-soft);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease);
    }
    .file-picker-btn:hover { background: var(--ctl-hover); border-color: var(--line-strong); color: var(--ink); }
    .file-picker-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
      color: var(--muted);
    }
    .file-picker-name.has-file { color: var(--ink); font-family: var(--mono); font-size: 11.5px; }
    .wb-section-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
      flex: 1;
      min-height: 0;
    }
    .wb-section-stack + .card-foot-push {
      margin-top: 14px;
    }
    .ws-name-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-bottom: 12px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--line-soft);
    }
    .cloud-dimmed {
      opacity: 0.52;
      transition: opacity 180ms var(--ease);
    }
    .md-notes {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 12px 14px;
      border-radius: var(--r-sm);
      border: 1px solid var(--line);
      background: var(--surface-well);
      box-shadow: var(--sh-inset);
      font-size: 12.5px;
      line-height: 1.6;
      color: var(--ink-soft);
      max-height: 320px;
      overflow-y: auto;
    }
    .md-notes h3 { margin: 6px 0 2px; font-size: 13px; font-weight: 600; color: var(--ink); }
    .md-notes ul { margin: 2px 0 4px 18px; padding: 0; }
    .md-notes li { margin-bottom: 3px; }
    .md-notes code {
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--surface-hover);
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--ink);
    }
    .drawer-foot {
      box-shadow: 0 -8px 18px -10px rgba(var(--shadow-rgb), 0.35);
    }
    @media (max-width: 1080px) {
      .wb-grid-ide { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }`;
