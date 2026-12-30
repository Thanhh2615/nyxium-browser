import { DASHBOARD_CLIENT_SCRIPT_BODY } from "./dashboard_client_script";
import { DASHBOARD_I18N_SCRIPT } from "./dashboard_i18n";
import { DASHBOARD_BODY_HTML } from "./dashboard_markup";
import { DASHBOARD_PARITY_SCRIPT_BODY } from "./dashboard_parity_script";
import { DASHBOARD_STYLES } from "./dashboard_styles";

/** Optional content-hash query versions for branding assets. */
export interface DashboardAssetVersions {
  logoVersion?: string | undefined;
  icoVersion?: string | undefined;
}

const HEX8_PATTERN = /^[0-9a-f]{8}$/;

/** Render the complete Nyxium Control Center HTML document with embedded session token. */
export function renderDashboardHtml(
  sessionToken: string,
  assets?: DashboardAssetVersions
): string {
  const safeTokenJson = JSON.stringify(sessionToken).replace(
    /[<>&\u2028\u2029]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`
  );
  const logoQuery =
    assets?.logoVersion && HEX8_PATTERN.test(assets.logoVersion)
      ? `?v=${assets.logoVersion}`
      : "";
  const icoQuery =
    assets?.icoVersion && HEX8_PATTERN.test(assets.icoVersion)
      ? `?v=${assets.icoVersion}`
      : "";
  const bodyHtml = logoQuery
    ? DASHBOARD_BODY_HTML.replace(
        'src="/assets/logo.png"',
        `src="/assets/logo.png${logoQuery}"`
      )
    : DASHBOARD_BODY_HTML;
  const parityMarker = "/*__NYXIUM_PARITY_INIT__*/";
  if (!DASHBOARD_CLIENT_SCRIPT_BODY.includes(parityMarker)) {
    throw new Error("Missing parity script injection marker in DASHBOARD_CLIENT_SCRIPT_BODY");
  }
  const combinedScript = DASHBOARD_CLIENT_SCRIPT_BODY.replace(
    parityMarker,
    () => `\n${DASHBOARD_I18N_SCRIPT}\n${DASHBOARD_PARITY_SCRIPT_BODY}`
  );
  return `<!DOCTYPE html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="/favicon.ico${icoQuery}" />
  <title>Nyxium Control Center</title>
  <script>
    (function () {
      try {
        var pref = localStorage.getItem("nyxium.ui.theme") || "dark";
        var resolved = pref === "light" || pref === "dark"
          ? pref
          : (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
        document.documentElement.setAttribute("data-theme", resolved);
        document.documentElement.setAttribute("data-theme-pref", pref);
      } catch (e) {}
    })();
  </script>
  <style>
${DASHBOARD_STYLES}
  </style>
</head>
<body>
${bodyHtml}
  <script>
    (function () {
      const TOKEN = ${safeTokenJson};${combinedScript}
  </script>
</body>
</html>`;
}
