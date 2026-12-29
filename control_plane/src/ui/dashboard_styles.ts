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
      --bg: #f4f4f6;
      --surface: #ffffff;
      --surface-sunken: #fafafb;
      --surface-hover: #f0f1f4;
      --surface-active: #e6e8ee;
      --tint-hover: rgba(17, 18, 22, 0.05);
      --tint-active: rgba(17, 18, 22, 0.085);

      --ink: #111216;
      --ink-soft: #373a42;
      --muted: #656a78;
      --faint: #8e94a3;

      --line: rgba(17, 18, 22, 0.11);
      --line-soft: rgba(17, 18, 22, 0.065);
      --line-strong: rgba(17, 18, 22, 0.21);

      --accent: #2f5399;
      --accent-hover: #25437d;
      --accent-press: #1e3869;
      --accent-fill: #2f5399;
      --accent-fill-hover: #25437d;
      --accent-soft: #edf2fb;
      --accent-soft-hover: #e1eaf8;
      --accent-line: #bfd0ee;
      --accent-ink: #233f75;
      --on-fill: #ffffff;

      --ok: #15803d;
      --ok-soft: #edf9f1;
      --ok-line: #b4e4c4;
      --ok-ink: #116832;

      --warn: #b45309;
      --warn-soft: #fef7eb;
      --warn-line: #f3d6a2;
      --warn-ink: #92400e;

      --danger: #dc2626;
      --danger-hover: #b91c1c;
      --danger-soft: #fef2f2;
      --danger-line: #f7c5c5;
      --danger-ink: #b91c1c;

      --ctl: #ffffff;
      --ctl-hover: #f4f5f8;
      --ctl-border: rgba(17, 18, 22, 0.14);

      --shadow-rgb: 17, 18, 22;
      --sh-sheet: 0 1px 2px rgba(var(--shadow-rgb), 0.04), 0 8px 24px -16px rgba(var(--shadow-rgb), 0.09);
      --sh-pop: 0 12px 32px rgba(var(--shadow-rgb), 0.13), 0 2px 6px rgba(var(--shadow-rgb), 0.05);
      --sh-drawer: -12px 0 36px rgba(var(--shadow-rgb), 0.16);
      --sh-dialog: 0 24px 60px rgba(var(--shadow-rgb), 0.22);
      --backdrop: rgba(17, 18, 22, 0.42);
      --ring: 0 0 0 3px rgba(47, 83, 153, 0.18);
      --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23656a78' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");

      --scroll-thumb: rgba(17, 18, 22, 0.18);
      --scroll-thumb-hover: rgba(17, 18, 22, 0.32);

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
      --bg: #09090b;
      --surface: #111114;
      --surface-sunken: #0d0d10;
      --surface-hover: #19191e;
      --surface-active: #222229;
      --tint-hover: rgba(255, 255, 255, 0.05);
      --tint-active: rgba(255, 255, 255, 0.085);

      --ink: #f0f0f3;
      --ink-soft: #c4c4cd;
      --muted: #8c8c98;
      --faint: #676773;

      --line: rgba(255, 255, 255, 0.09);
      --line-soft: rgba(255, 255, 255, 0.055);
      --line-strong: rgba(255, 255, 255, 0.18);

      --accent: #5b85d6;
      --accent-hover: #7097e0;
      --accent-press: #4670c2;
      --accent-fill: #315499;
      --accent-fill-hover: #3d65b3;
      --accent-soft: #141e33;
      --accent-soft-hover: #1b2844;
      --accent-line: #283f6b;
      --accent-ink: #b2caf7;
      --on-fill: #f6f8fc;

      --ok: #34d399;
      --ok-soft: #0c2219;
      --ok-line: #1d4d3a;
      --ok-ink: #6ee7b7;

      --warn: #fbbf24;
      --warn-soft: #241b0c;
      --warn-line: #523b16;
      --warn-ink: #fcd34d;

      --danger: #f0584d;
      --danger-hover: #dc3b32;
      --danger-soft: #261314;
      --danger-line: #542528;
      --danger-ink: #fca5a5;

      --ctl: #17171c;
      --ctl-hover: #202027;
      --ctl-border: rgba(255, 255, 255, 0.11);

      --shadow-rgb: 0, 0, 0;
      --sh-sheet: 0 0 #0000;
      --sh-pop: 0 14px 36px rgba(0, 0, 0, 0.62), 0 0 0 1px var(--line);
      --sh-drawer: -14px 0 42px rgba(0, 0, 0, 0.66);
      --sh-dialog: 0 24px 64px rgba(0, 0, 0, 0.72);
      --backdrop: rgba(4, 4, 6, 0.72);
      --ring: 0 0 0 3px rgba(91, 133, 214, 0.28);
      --chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238c8c98' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");

      --scroll-thumb: rgba(255, 255, 255, 0.16);
      --scroll-thumb-hover: rgba(255, 255, 255, 0.28);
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
    .sidebar.collapsed {
      --sidebar-w: 58px;
      padding-left: 8px;
      padding-right: 8px;
    }
    .sidebar.collapsed .navlabel,
    .sidebar.collapsed .appversion,
    .sidebar.collapsed .sidegroup,
    .sidebar.collapsed .navitem .cnt,
    .sidebar.collapsed .foot-status,
    .sidebar.collapsed .theme-label {
      display: none;
    }
    .sidebar.collapsed .brandrow {
      flex-direction: column;
      height: auto;
      gap: 6px;
      padding: 0;
      justify-content: center;
    }
    .sidebar.collapsed .brand { gap: 0; }
    .sidebar.collapsed .newrow { flex-direction: column; gap: 6px; }
    .sidebar.collapsed .newrow .newbtn { width: 100%; flex: 0 0 32px; padding: 0; }
    .sidebar.collapsed .newrow .iconbtn { width: 100%; }
    .sidebar.collapsed .navitem { justify-content: center; padding: 7px 0; }
    .sidebar.collapsed .theme-seg { flex-direction: column; padding: 2px; }
    .sidebar.collapsed .theme-seg button { width: 100%; justify-content: center; }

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
    .sidebar.collapsed .rail-toggle {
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
      background: #f2f2f5;
      border: 1px solid var(--line-strong);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
      object-fit: contain;
      flex: 0 0 auto;
      display: block;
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
      font-size: 12.5px;
      font-weight: 500;
      white-space: nowrap;
      transition: background-color 180ms var(--ease-smooth), border-color 180ms var(--ease-smooth), color 180ms var(--ease-smooth), box-shadow 180ms var(--ease-smooth), transform 120ms var(--ease-smooth);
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
    }
    :root[data-theme="dark"] .btn.primary {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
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
      background: var(--tint-active);
      pointer-events: none;
      z-index: 0;
      opacity: 0;
      transform: translate3d(0, 0, 0);
      transition: transform 320ms var(--ease-spring), height 260ms var(--ease-spring), opacity 180ms var(--ease-smooth);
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
      font: 500 11.5px/1 var(--mono);
      font-variant-numeric: tabular-nums;
    }
    .navitem.active .cnt { color: var(--muted); }
    @keyframes live-pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.42); }
      50% { box-shadow: 0 0 0 4px rgba(52, 211, 153, 0); }
    }
    .dot-live {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ok);
      flex: 0 0 auto;
    }
    .live-pid .dot-live {
      animation: live-pulse 2.4s ease-in-out infinite;
    }

    .sidegroup {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      margin-top: 20px;
    }
    .sidehead {
      padding: 0 9px 6px;
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
    }
    .grouplist {
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-y: auto;
      min-height: 0;
    }
    .group-empty {
      padding: 4px 9px;
      font-size: 11.5px;
      color: var(--faint);
      font-style: italic;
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
      flex: 0 0 52px;
      height: 52px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 14px 0 18px;
      border-bottom: 1px solid var(--line);
      background: var(--surface);
      user-select: none;
    }
    .pagetitle-wrap {
      display: flex;
      align-items: baseline;
      gap: 10px;
      min-width: 0;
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
      font-size: 12.5px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      flex: 0 0 auto;
    }

    .pagehead-right {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 0 1 auto;
      min-width: 0;
    }
    .headactions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 0 1 auto;
      min-width: 0;
      max-width: 560px;
      opacity: 1;
      transform: translate3d(0, 0, 0);
      transition: opacity 240ms var(--ease-smooth), transform 280ms var(--ease-smooth), max-width 280ms var(--ease-smooth);
    }
    .headactions.is-hidden {
      opacity: 0;
      transform: translate3d(10px, 0, 0);
      max-width: 0;
      overflow: hidden;
      pointer-events: none;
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
      background: var(--surface);
      color: var(--ink);
      border: 1px solid var(--ctl-border);
      border-radius: var(--r-sm);
      font-size: 12.5px;
      outline: none;
      transition: border-color 120ms var(--ease), box-shadow 120ms var(--ease);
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
      background-image: var(--chevron);
      background-repeat: no-repeat;
      background-position: right 8px center;
      text-overflow: ellipsis;
    }

    .searchfield {
      position: relative;
      display: flex;
      align-items: center;
      width: 240px;
      min-width: 140px;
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
      max-height: 52px;
      padding: 7px 18px;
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
      min-width: 1020px;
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
      height: 52px;
      padding: 0 12px;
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

    .roster-table thead th.col-chk, .roster-table tbody td.col-chk { width: 40px; padding-left: 16px; padding-right: 4px; }
    .roster-table thead th.col-no, .roster-table tbody td.col-no { width: 48px; }
    .roster-table thead th.col-name, .roster-table tbody td.col-name { min-width: 310px; }
    .roster-table thead th.col-group, .roster-table tbody td.col-group { width: 92px; }
    .roster-table thead th.col-proxy, .roster-table tbody td.col-proxy { width: 152px; }
    .roster-table thead th.col-isp, .roster-table tbody td.col-isp { width: 160px; }
    .roster-table thead th.col-shield, .roster-table tbody td.col-shield { width: 118px; }
    .roster-table thead th.col-action, .roster-table tbody td.col-action {
      width: 138px;
      position: sticky;
      right: 0;
      z-index: 1;
      text-align: right;
      padding: 0 16px 0 8px;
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
      background: var(--surface-hover);
      color: var(--ink-soft);
      font-size: 11.5px;
      font-weight: 500;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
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

    /* Proxy Workbench View */
    .workbench {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 22px 24px 32px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .view-layer.workbench { overflow-y: auto; }
    .wb-section {
      max-width: 900px;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--r-md);
      padding: 16px 18px;
    }
    .wb-section h2 {
      margin: 0 0 12px;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--ink);
    }
    .inline-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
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

    /* Browser Engine & Mobile Bridge View */
    .engine-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .engine-head h2 { margin: 0; }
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
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 10px;
    }
    .engine-candidate {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-sunken);
    }
    .engine-candidate.is-active {
      border-color: var(--accent-line);
      background: var(--accent-soft);
    }
    .engine-candidate-main {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 3px;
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
      word-break: break-all;
    }
    .engine-badge {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: var(--r-pill);
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--muted);
      font-size: 10.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .engine-badge.ok { background: var(--ok-soft); border-color: var(--ok-line); color: var(--ok-ink); }
    .engine-badge.warn { background: var(--warn-soft); border-color: var(--warn-line); color: var(--warn-ink); }
    .engine-badge.accent { background: var(--accent-soft); border-color: var(--accent-line); color: var(--accent-ink); }
    .engine-link-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .engine-link-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--r-sm);
      background: var(--surface-sunken);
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
      background: var(--surface);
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
      width: min(560px, 100vw);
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
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin-bottom: 12px;
    }
    .field.full { grid-column: 1 / -1; }
    .field label { font-size: 12px; font-weight: 500; color: var(--ink-soft); }

    .group-box {
      padding: 14px;
      border: 1px solid var(--line);
      border-radius: var(--r-md);
      background: var(--surface-sunken);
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
    .modal-body { padding: 16px 18px; overflow-y: auto; }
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
    .headactions { max-width: 780px; }

    :root.theme-transition body,
    :root.theme-transition .sidebar,
    :root.theme-transition .main,
    :root.theme-transition .pagehead,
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

    @media (max-width: 820px) {
      .sidebar:not(.user-expanded) { --sidebar-w: 58px; padding-left: 8px; padding-right: 8px; }
      .searchfield { width: 170px; }
      .form-grid { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
    }`;
