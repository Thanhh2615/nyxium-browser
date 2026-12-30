import fs from "node:fs";
import path from "node:path";

import type { NyxiumProfile } from "../config/profile_schema";
import {
  STANDARD_AD_DOMAINS,
  STRICT_EXTRA_DOMAINS,
  normalizeDomainRule,
} from "../network/adblock_filter";
import { TRACKING_QUERY_PARAMS } from "../network/url_sanitizer";
import type { UserScriptRecord, ZapperRuleRecord } from "./template_and_script_store";

const UTM_PARAMS: readonly string[] = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "utm_name",
  "utm_reader",
  "utm_referrer",
  "utm_social",
  "utm_social-type",
  "utm_brand",
  "utm_cid",
  "utm_pubreferrer",
  "utm_swu",
];

const COOKIE_BANNER_CSS =
  "#onetrust-banner-sdk, .onetrust-pc-dark-filter, #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay, .qc-cmp2-container, .fc-consent-root, #didomi-host, .cc-window, #cookie-banner, .cookie-banner, [aria-label*=\"cookie\" i][role=\"dialog\"] { display: none !important; visibility: hidden !important; pointer-events: none !important; }";

interface DnrRule {
  id: number;
  priority: number;
  action:
    | {
        type: "redirect";
        redirect: {
          transform: {
            queryTransform: {
              removeParams: string[];
            };
          };
        };
      }
    | {
        type: "upgradeScheme";
      }
    | {
        type: "block";
      };
  condition: {
    urlFilter?: string;
    requestDomains?: string[];
    excludedRequestDomains?: string[];
    resourceTypes?: string[];
  };
}

function buildDnrRules(profile: NyxiumProfile): DnrRule[] {
  const rules: DnrRule[] = [];
  if (profile.policy.stripTrackingParams) {
    const removeParams = Array.from(new Set([...TRACKING_QUERY_PARAMS, ...UTM_PARAMS]));
    rules.push({
      id: 1,
      priority: 1,
      action: {
        type: "redirect",
        redirect: {
          transform: {
            queryTransform: {
              removeParams,
            },
          },
        },
      },
      condition: {
        urlFilter: "*",
        resourceTypes: ["main_frame", "sub_frame"],
      },
    });
  }
  if (profile.policy.httpsOnlyMode) {
    rules.push({
      id: 2,
      priority: 2,
      action: {
        type: "upgradeScheme",
      },
      condition: {
        urlFilter: "http://*",
        excludedRequestDomains: ["127.0.0.1", "localhost"],
        resourceTypes: ["main_frame", "sub_frame"],
      },
    });
  }
  if (profile.policy.adBlockEnabled) {
    const blocked = new Set<string>(STANDARD_AD_DOMAINS);
    if (profile.policy.adBlockLevel === "strict") {
      for (const domain of STRICT_EXTRA_DOMAINS) blocked.add(domain);
    }
    for (const raw of profile.policy.adBlockCustomDomains ?? []) {
      const normalized = normalizeDomainRule(raw);
      if (normalized) blocked.add(normalized);
    }
    const requestDomains = Array.from(blocked);
    if (requestDomains.length > 0) {
      rules.push({
        id: 3,
        priority: 3,
        action: { type: "block" },
        condition: {
          requestDomains,
          excludedRequestDomains: ["127.0.0.1", "localhost"],
        },
      });
    }
  }
  return rules;
}

function buildContentPrivacyScript(
  userScripts: readonly UserScriptRecord[],
  zapperRules: readonly ZapperRuleRecord[]
): string {
  const enabledScripts = userScripts.filter((s) => s.enabled);
  const zapperData = zapperRules.map((z) => ({
    hostPattern: z.hostPattern,
    cssSelector: z.cssSelector,
  }));

  const scriptEntries = enabledScripts
    .map((s) => {
      return `{
    id: ${JSON.stringify(s.id)},
    matchPattern: ${JSON.stringify(s.matchPattern)},
    runAt: ${JSON.stringify(s.runAt)},
    fn: function(chrome, browser) {
      "use strict";
${s.code}
    }
  }`;
    })
    .join(",\n  ");

  return `(function() {
  "use strict";
  function injectStyle(cssText) {
    try {
      var style = document.createElement("style");
      style.textContent = cssText;
      var root = document.head || document.documentElement;
      if (root) {
        root.appendChild(style);
      } else {
        document.addEventListener("DOMContentLoaded", function() {
          (document.head || document.documentElement).appendChild(style);
        }, { once: true });
      }
    } catch (_) {}
  }

  function hostMatches(pattern, host) {
    if (!pattern) return false;
    var p = String(pattern).toLowerCase();
    var h = String(host || "").toLowerCase();
    if (p === "*") return true;
    return h === p || h.endsWith("." + p);
  }

  function globMatches(pattern, urlStr) {
    if (pattern === "*" || pattern === "<all_urls>") return true;
    var escaped = String(pattern).replace(/[.+^$()|[\\]\\\\{}]/g, "\\\\$&");
    var regexStr = "^" + escaped.replace(/\\*/g, ".*").replace(/\\?/g, ".") + "$";
    try {
      return new RegExp(regexStr, "i").test(urlStr);
    } catch (_) {
      return false;
    }
  }

  var zapperRules = ${JSON.stringify(zapperData)};
  if (zapperRules.length > 0) {
    var curHost = (location && location.hostname) ? location.hostname : "";
    var activeSelectors = [];
    for (var i = 0; i < zapperRules.length; i += 1) {
      if (hostMatches(zapperRules[i].hostPattern, curHost)) {
        activeSelectors.push(zapperRules[i].cssSelector + " { display: none !important; visibility: hidden !important; }");
      }
    }
    if (activeSelectors.length > 0) {
      injectStyle(activeSelectors.join("\\n"));
    }
  }

  var userScripts = [
  ${scriptEntries}
  ];

  function runMatchingScripts(targetPhase) {
    var href = (location && location.href) ? location.href : "";
    for (var j = 0; j < userScripts.length; j += 1) {
      var entry = userScripts[j];
      if (entry.runAt !== targetPhase) continue;
      if (!globMatches(entry.matchPattern, href)) continue;
      try {
        entry.fn.call(globalThis, undefined, undefined);
      } catch (_) {}
    }
  }

  if (userScripts.length > 0) {
    runMatchingScripts("document_start");
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function() {
        runMatchingScripts("document_idle");
      }, { once: true });
    } else {
      runMatchingScripts("document_idle");
    }
  }
})();
`;
}

export function profileNeedsPrivacyExtension(
  profile: NyxiumProfile,
  userScripts: readonly UserScriptRecord[],
  zapperRules: readonly ZapperRuleRecord[]
): boolean {
  const pol = profile.policy;
  if (pol.adBlockEnabled || pol.stripTrackingParams || pol.httpsOnlyMode || pol.blockCookieBanners) {
    return true;
  }
  if (zapperRules.length > 0) return true;
  return userScripts.some((s) => s.enabled);
}

export function buildProfilePrivacyExtension(
  userDataDir: string,
  profile: NyxiumProfile,
  userScripts: readonly UserScriptRecord[],
  zapperRules: readonly ZapperRuleRecord[]
): string {
  const resolvedRoot = path.resolve(userDataDir);
  const extDir = path.resolve(resolvedRoot, "nyxium_ext");
  const rel = path.relative(resolvedRoot, extDir);
  if (rel.length === 0 || rel === "." || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Extension directory escapes userDataDir boundary: ${extDir}`);
  }

  fs.mkdirSync(extDir, { recursive: true });

  const hasJsPayload = userScripts.some((s) => s.enabled) || zapperRules.length > 0;
  const contentScripts: Array<{
    matches: string[];
    css?: string[];
    js?: string[];
    run_at: string;
    all_frames: boolean;
  }> = [];

  const cookieCssPath = path.join(extDir, "cookie_banners.css");
  if (profile.policy.blockCookieBanners) {
    // MV3 content_scripts CSS injects via Blink's internal extension stylesheet (zero DOM <style> nodes).
    fs.writeFileSync(cookieCssPath, `${COOKIE_BANNER_CSS}\n`, "utf8");
    contentScripts.push({
      matches: ["http://*/*", "https://*/*"],
      css: ["cookie_banners.css"],
      run_at: "document_start",
      all_frames: true,
    });
  } else if (fs.existsSync(cookieCssPath)) {
    fs.rmSync(cookieCssPath, { force: true });
  }

  if (hasJsPayload) {
    contentScripts.push({
      matches: ["http://*/*", "https://*/*"],
      js: ["content_privacy.js"],
      run_at: "document_start",
      all_frames: true,
    });
  }

  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: "Nyxium Privacy Shield",
    version: "1.1.0",
    permissions: ["declarativeNetRequest"],
    host_permissions: ["http://*/*", "https://*/*"],
    declarative_net_request: {
      rule_resources: [
        {
          id: "nyxium_privacy_rules",
          enabled: true,
          path: "dnr_rules.json",
        },
      ],
    },
  };
  if (contentScripts.length > 0) {
    manifest.content_scripts = contentScripts;
  }

  const dnrRules = buildDnrRules(profile);
  const contentScript = buildContentPrivacyScript(userScripts, zapperRules);

  fs.writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  fs.writeFileSync(path.join(extDir, "dnr_rules.json"), JSON.stringify(dnrRules, null, 2), "utf8");
  fs.writeFileSync(path.join(extDir, "content_privacy.js"), contentScript, "utf8");

  return extDir;
}
