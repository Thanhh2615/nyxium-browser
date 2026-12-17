import { DASHBOARD_CLIENT_SCRIPT_BODY } from "./dashboard_client_script";
import { DASHBOARD_BODY_HTML } from "./dashboard_markup";
import { DASHBOARD_STYLES } from "./dashboard_styles";

/** Render the complete Nyxium Control Center HTML document with embedded session token. */
export function renderDashboardHtml(sessionToken: string): string {
  const safeTokenJson = JSON.stringify(sessionToken).replace(
    /[<>&\u2028\u2029]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`
  );
  return `<!DOCTYPE html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="/favicon.ico" />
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
${DASHBOARD_BODY_HTML}
  <script>
    (function () {
      const TOKEN = ${safeTokenJson};${DASHBOARD_CLIENT_SCRIPT_BODY}
  </script>
</body>
</html>`;
}
