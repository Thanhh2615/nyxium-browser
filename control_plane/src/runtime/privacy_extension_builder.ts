import fs from "node:fs";
import path from "node:path";

import type { NyxiumProfile } from "../config/profile_schema";
import {
  AD_URL_FILTER_PATTERNS,
  POPUNDER_DOMAINS,
  STANDARD_AD_DOMAINS,
  STRICT_EXTRA_DOMAINS,
  buildAdCosmeticCss,
  normalizeDomainRule,
} from "../network/adblock_filter";
import { TRACKING_QUERY_PARAMS } from "../network/url_sanitizer";
import type { UserScriptRecord, ZapperRuleRecord } from "./template_and_script_store";

const SUBRESOURCE_TYPES: readonly string[] = [
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "csp_report",
  "media",
  "websocket",
  "webtransport",
  "webbundle",
  "other",
];

const MAIN_FRAME_AD_DOMAINS: readonly string[] = [
  ...POPUNDER_DOMAINS,
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "taboola.com",
  "outbrain.com",
  "mgid.com",
  "revcontent.com",
  "criteo.com",
  "criteo.net",
  "adnxs.com",
  "adsrvr.org",
  "eclick.vn",
  "admicro.vn",
  "ants.vn",
];

const ALLOWED_POPUP_AUTH_HOSTS: readonly string[] = [
  "accounts.google.com",
  "appleid.apple.com",
  "login.microsoftonline.com",
  "paypal.com",
  "www.paypal.com",
  "stripe.com",
  "checkout.stripe.com",
];

const EXCLUDED_LOOPBACK_DOMAINS: readonly string[] = ["127.0.0.1", "localhost", "::1"];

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

/**
 * Auth, search, and anti-bot challenge origins excluded from MAIN-world
 * popup scripts and cosmetic CSS so BotGuard / Turnstile never observe
 * unnecessary extension footprints on clean login or verification flows.
 */
const ANTI_BOT_EXCLUDE_MATCHES: readonly string[] = [
  "*://*.google.com/*",
  "*://*.gstatic.com/*",
  "*://*.recaptcha.net/*",
  "*://challenges.cloudflare.com/*",
  "*://login.microsoftonline.com/*",
  "*://appleid.apple.com/*",
];

const VAST_SURROGATE_PATTERNS: readonly string[] = ["*/vast*.xml", "*/vmap*.xml"];
const AD_SCRIPT_SURROGATE_PATTERNS: readonly string[] = [
  "*/adsbygoogle.js",
  "*/gpt/pubads_impl*",
  "*/prebid*.js",
  "*/outbrain.js",
];

// Chromium-verified 1054-byte spec-valid 16x16 H.264 Baseline I_PCM (0.05s) blank MP4.
// Plays cleanly through loadedmetadata -> canplay -> ended so pre-roll video players advance without deadlock.
const NOOP_MP4_BASE64 =
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAGSbWRhdAAAAYZliIQIaBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAAAAJsbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAADIAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAfh0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAADIAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAGUbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAAADJVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABP21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAP9zdGJsAAAAg3N0c2QAAAAAAAAAAQAAAHNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAHWF2Y0MBQsAK/+EABmdCwAr7yAEABGjOOIAAAAAYc3R0cwAAAAAAAAABAAAAAQAAADIAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAQAAAAEAAAAYc3RzegAAAAAAAAAAAAAAAQAAAYoAAAAUc3RjbwAAAAAAAAABAAAAKA==";
const NOOP_VAST_XML = '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"/>\n';
const NOOP_JS = '"use strict";\n';

interface DnrRule {
  id: number;
  priority: number;
  action:
    | {
        type: "redirect";
        redirect:
          | {
              transform: {
                queryTransform: {
                  removeParams: string[];
                };
              };
            }
          | {
              extensionPath: string;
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
    domainType?: "firstParty" | "thirdParty";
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
    const customNormalized: string[] = [];
    for (const raw of profile.policy.adBlockCustomDomains ?? []) {
      const normalized = normalizeDomainRule(raw);
      if (normalized) {
        blocked.add(normalized);
        customNormalized.push(normalized);
      }
    }
    const requestDomains = Array.from(blocked);
    if (requestDomains.length > 0) {
      rules.push({
        id: 3,
        priority: 3,
        action: { type: "block" },
        condition: {
          requestDomains,
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: [...SUBRESOURCE_TYPES],
        },
      });
    }
    const mainFrameDomains = Array.from(new Set([...MAIN_FRAME_AD_DOMAINS, ...customNormalized]));
    if (mainFrameDomains.length > 0) {
      rules.push({
        id: 4,
        priority: 4,
        action: { type: "block" },
        condition: {
          requestDomains: mainFrameDomains,
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: ["main_frame"],
        },
      });
    }
    let nextRuleId = 5;
    for (const urlFilter of AD_URL_FILTER_PATTERNS) {
      rules.push({
        id: nextRuleId,
        priority: 5,
        action: { type: "block" },
        condition: {
          urlFilter,
          domainType: "thirdParty",
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: [...SUBRESOURCE_TYPES],
        },
      });
      nextRuleId += 1;
    }

    // Surrogate redirects (priority 10-12 > block priority 3-5) prevent video/VAST/SDK deadlocks
    // generically across HTML5/HLS players without site-specific hardcoding.
    if (requestDomains.length > 0) {
      rules.push({
        id: nextRuleId,
        priority: 10,
        action: { type: "redirect", redirect: { extensionPath: "/surrogates/noop.mp4" } },
        condition: {
          requestDomains,
          domainType: "thirdParty",
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: ["media"],
        },
      });
      nextRuleId += 1;
    }
    for (const vastPattern of VAST_SURROGATE_PATTERNS) {
      rules.push({
        id: nextRuleId,
        priority: 11,
        action: { type: "redirect", redirect: { extensionPath: "/surrogates/noop.xml" } },
        condition: {
          urlFilter: vastPattern,
          domainType: "thirdParty",
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: ["xmlhttprequest", "other", "sub_frame"],
        },
      });
      nextRuleId += 1;
    }
    for (const scriptPattern of AD_SCRIPT_SURROGATE_PATTERNS) {
      rules.push({
        id: nextRuleId,
        priority: 12,
        action: { type: "redirect", redirect: { extensionPath: "/surrogates/noop.js" } },
        condition: {
          urlFilter: scriptPattern,
          domainType: "thirdParty",
          excludedRequestDomains: [...EXCLUDED_LOOPBACK_DOMAINS],
          resourceTypes: ["script"],
        },
      });
      nextRuleId += 1;
    }
  }
  return rules;
}

function buildAntiPopupMainScript(profile: NyxiumProfile): string {
  const blockedHosts = new Set<string>(POPUNDER_DOMAINS);
  if (profile.policy.adBlockEnabled) {
    for (const d of STANDARD_AD_DOMAINS) blockedHosts.add(d);
    for (const raw of profile.policy.adBlockCustomDomains ?? []) {
      const normalized = normalizeDomainRule(raw);
      if (normalized) blockedHosts.add(normalized);
    }
  }
  const popunderList = Array.from(POPUNDER_DOMAINS);
  const strictCrossOrigin = Boolean(
    profile.policy.adBlockEnabled && profile.policy.adBlockLevel === "strict"
  );
  return `(function() {
  "use strict";
  var blockedHosts = ${JSON.stringify(Array.from(blockedHosts))};
  var popunderHosts = ${JSON.stringify(popunderList)};
  var authHosts = ${JSON.stringify(ALLOWED_POPUP_AUTH_HOSTS)};
  var strictCrossOrigin = ${JSON.stringify(strictCrossOrigin)};
  var blockedSet = new Set(blockedHosts);
  var popunderSet = new Set(popunderHosts);
  var authSet = new Set(authHosts);
  var lastGestureAt = 0;
  var gesturePopups = 0;
  var lastClickWasExplicitControl = false;
  var lastClickAnchorHost = "";
  var maskedToString = new WeakMap();

  function maskNative(wrapped, nativeFn) {
    try {
      maskedToString.set(wrapped, Function.prototype.toString.call(nativeFn));
    } catch (_) {}
    return wrapped;
  }

  if (typeof Function === "function" && Function.prototype && typeof Function.prototype.toString === "function") {
    var nativeFnToString = Function.prototype.toString;
    var patchedFnToString = ({
      toString() {
        if (maskedToString.has(this)) return maskedToString.get(this);
        return nativeFnToString.apply(this, arguments);
      }
    }).toString;
    maskNative(patchedFnToString, nativeFnToString);
    try {
      Function.prototype.toString = patchedFnToString;
    } catch (_) {}
  }

  function isLoopbackHost(h) {
    var low = String(h || "").replace(/^\\[|\\]$/g, "").toLowerCase();
    return low === "127.0.0.1" || low === "localhost" || low === "::1" || low.endsWith(".localhost");
  }

  function hostInSet(host, targetSet) {
    var cur = String(host || "").replace(/^\\[|\\]$/g, "").replace(/\\.+$/, "").toLowerCase();
    while (cur.length > 0) {
      if (targetSet.has(cur)) return true;
      var dot = cur.indexOf(".");
      if (dot === -1) break;
      cur = cur.slice(dot + 1);
    }
    return false;
  }

  function parseTargetUrl(rawUrl) {
    if (rawUrl === undefined || rawUrl === null) return null;
    var str = String(rawUrl).trim();
    if (!str || str.toLowerCase() === "about:blank") return null;
    try {
      var u = new URL(str, (location && location.href) ? location.href : undefined);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return u;
    } catch (_) {
      return null;
    }
  }

  function parseNestedHttpUrl(rawVal) {
    if (!rawVal) return null;
    var candidate = String(rawVal).trim();
    if (!candidate) return null;
    if (!/^https?:\\/\\//i.test(candidate)) {
      try {
        var decoded = decodeURIComponent(candidate).trim();
        if (/^https?:\\/\\//i.test(decoded)) candidate = decoded;
      } catch (_) {}
    }
    if (!/^https?:\\/\\//i.test(candidate)) return null;
    try {
      var nested = new URL(candidate);
      return (nested.protocol === "http:" || nested.protocol === "https:") ? nested : null;
    } catch (_) {
      return null;
    }
  }

  function unwrapTrampolineUrl(parsedUrl) {
    if (!parsedUrl || !parsedUrl.searchParams) return { url: parsedUrl, isTrampoline: false };
    var curOrigin = (location && location.origin) ? String(location.origin).toLowerCase() : "";
    if (!curOrigin || String(parsedUrl.origin || "").toLowerCase() !== curOrigin) {
      return { url: parsedUrl, isTrampoline: false };
    }
    try {
      var entries = parsedUrl.searchParams.entries();
      var step = entries.next();
      while (!step.done) {
        var nested = parseNestedHttpUrl(step.value && step.value[1]);
        if (nested && String(nested.origin || "").toLowerCase() !== curOrigin) {
          return { url: nested, isTrampoline: true };
        }
        step = entries.next();
      }
    } catch (_) {}
    return { url: parsedUrl, isTrampoline: false };
  }

  function isInsideMediaPlayer(el) {
    var cur = el;
    for (var depth = 0; cur && depth < 5; depth += 1) {
      var tag = String(cur.tagName || "").toUpperCase();
      if (tag === "VIDEO" || tag === "AUDIO") return true;
      if (tag === "BODY" || tag === "HTML" || tag === "MAIN" || tag === "ARTICLE" || tag === "NAV" || tag === "HEADER" || tag === "FOOTER") {
        return false;
      }
      try {
        if (typeof cur.querySelector === "function" && cur.querySelector("video, audio") && !cur.querySelector("main, article, nav, header, footer")) {
          return true;
        }
      } catch (_) {}
      cur = cur.parentElement;
    }
    return false;
  }

  function isNewContextTarget(anchor, rawTarget) {
    var t = String(rawTarget || "").trim().toLowerCase();
    if (!t && typeof document.querySelector === "function") {
      try {
        var base = document.querySelector("base[target]");
        if (base && typeof base.getAttribute === "function") {
          t = String(base.getAttribute("target") || "").trim().toLowerCase();
        }
      } catch (_) {}
    }
    if (!t || t === "_self" || t === "_top" || t === "_parent") return false;
    return true;
  }

  function isAllowedOriginUrl(u) {
    if (!u) return false;
    var host = String(u.hostname || "").toLowerCase();
    if (isLoopbackHost(host)) return true;
    var curOrigin = (location && location.origin) ? String(location.origin).toLowerCase() : "";
    if (curOrigin && String(u.origin || "").toLowerCase() === curOrigin) return true;
    if (host === "github.com") {
      var p = String(u.pathname || "");
      return p.startsWith("/login") || p.startsWith("/sessions");
    }
    return hostInSet(host, authSet);
  }

  function hasOpenModalInDoc() {
    try {
      if (typeof document.querySelector === "function") {
        return Boolean(document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]'));
      }
    } catch (_) {}
    return false;
  }

  function isTransparentOverlayTrap(el) {
    if (!el || typeof el.getBoundingClientRect !== "function" || typeof getComputedStyle !== "function") {
      return false;
    }
    try {
      var tag = String(el.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "DIALOG" || tag === "BODY" || tag === "HTML") {
        return false;
      }
      if (typeof el.closest === "function" && el.closest('[role="dialog"], [aria-modal="true"], dialog')) {
        return false;
      }
      if (hasOpenModalInDoc()) return false;
      var cs = getComputedStyle(el);
      var pos = String(cs.position || "").toLowerCase();
      if (pos !== "fixed" && pos !== "absolute") return false;
      var zIdx = Number(cs.zIndex);
      if (!Number.isFinite(zIdx) || zIdx < 100) return false;
      var vw = Number(window.innerWidth || 0);
      var vh = Number(window.innerHeight || 0);
      if (vw <= 0 || vh <= 0) return false;
      var rect = el.getBoundingClientRect();
      if (rect.width < vw * 0.3 || rect.height < vh * 0.3) return false;
      var opacity = Number(cs.opacity);
      var bg = String(cs.backgroundColor || "").replace(/\\s+/g, "").toLowerCase();
      var transparentBg = bg === "" || bg === "transparent" || bg === "rgba(0,0,0,0)" || bg === "hsla(0,0%,0%,0)";
      var hasContentChild = Boolean(el.children && el.children.length > 0);
      var textLen = String(el.textContent || "").trim().length;
      if (Number.isFinite(opacity) && opacity <= 0.05) return true;
      return tag === "A" && transparentBg && (!hasContentChild || textLen === 0);
    } catch (_) {
      return false;
    }
  }

  document.addEventListener("click", function(ev) {
    var target = ev && ev.target;
    var anchor = null;
    try {
      if (target && typeof target.closest === "function") {
        anchor = target.closest("a[href]");
      }
    } catch (_) {}
    var overlayCandidate = anchor || target;
    if (isTransparentOverlayTrap(overlayCandidate)) {
      if (typeof ev.preventDefault === "function") ev.preventDefault();
      if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
      if (overlayCandidate && overlayCandidate.style) overlayCandidate.style.pointerEvents = "none";
      return;
    }
    if (!ev || ev.isTrusted !== false) {
      gesturePopups = 0;
    }
    lastGestureAt = Date.now();
    if (anchor) {
      var rawAnchor = parseTargetUrl(anchor.href || (typeof anchor.getAttribute === "function" ? anchor.getAttribute("href") : ""));
      var unwrappedAnchor = unwrapTrampolineUrl(rawAnchor);
      var parsedAnchor = unwrappedAnchor.url;
      var anchorHost = parsedAnchor ? String(parsedAnchor.hostname || "").toLowerCase() : "";
      var targetAttr = anchor.target || (typeof anchor.getAttribute === "function" ? anchor.getAttribute("target") : "");
      var opensNewCtx = isNewContextTarget(anchor, targetAttr);
      if (anchorHost && !isLoopbackHost(anchorHost) && (hostInSet(anchorHost, popunderSet) || (opensNewCtx && hostInSet(anchorHost, blockedSet)))) {
        if (typeof ev.preventDefault === "function") ev.preventDefault();
        if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
        return;
      }
      lastClickWasExplicitControl = true;
      lastClickAnchorHost = anchorHost;
      return;
    }
    var btn = null;
    try {
      if (target && typeof target.closest === "function") {
        btn = target.closest("button, [role=\\"button\\"]");
      }
    } catch (_) {}
    lastClickWasExplicitControl = Boolean(btn) && !isInsideMediaPlayer(btn) && !isInsideMediaPlayer(target);
    lastClickAnchorHost = "";
  }, true);

  if (typeof window.open === "function") {
    var nativeOpen = window.open;
    var wrappedOpen = ({
      open() {
        var url = arguments[0];
        var target = arguments[1];
        var features = arguments[2];
        var rawParsed = parseTargetUrl(url);
        var unwrapped = unwrapTrampolineUrl(rawParsed);
        var parsedDest = unwrapped.url;
        var isTrampoline = unwrapped.isTrampoline;
        if (!parsedDest) {
          var blankGestureFresh = (Date.now() - lastGestureAt) <= 1500;
          if (strictCrossOrigin || !blankGestureFresh || gesturePopups >= 1 || !lastClickWasExplicitControl) {
            return null;
          }
          gesturePopups += 1;
          return nativeOpen.apply(window, arguments);
        }
        var destHost = String(parsedDest.hostname || "").toLowerCase();
        if (destHost && !isLoopbackHost(destHost) && hostInSet(destHost, blockedSet)) {
          return null;
        }
        if (!isAllowedOriginUrl(parsedDest)) {
          var gestureFresh = (Date.now() - lastGestureAt) <= 1500;
          var explicitAnchorMatch = lastClickAnchorHost === destHost && gestureFresh;
          if ((strictCrossOrigin || isTrampoline) && !explicitAnchorMatch) {
            return null;
          }
          if (!gestureFresh || gesturePopups >= 1 || (!lastClickWasExplicitControl && !explicitAnchorMatch)) {
            return null;
          }
          gesturePopups += 1;
        }
        return nativeOpen.call(window, url, target, features);
      }
    }).open;
    window.open = maskNative(wrappedOpen, nativeOpen);
  }

  if (typeof HTMLAnchorElement === "function" && HTMLAnchorElement.prototype && typeof HTMLAnchorElement.prototype.click === "function") {
    var nativeAnchorClick = HTMLAnchorElement.prototype.click;
    var wrappedAnchorClick = ({
      click() {
        var href = this.href || (typeof this.getAttribute === "function" ? this.getAttribute("href") : "");
        var targetAttr = this.target || (typeof this.getAttribute === "function" ? this.getAttribute("target") : "");
        var opensNewCtx = isNewContextTarget(this, targetAttr);
        var unwrappedDest = unwrapTrampolineUrl(parseTargetUrl(href));
        var parsedDest = unwrappedDest.url;
        var destHost = parsedDest ? String(parsedDest.hostname || "").toLowerCase() : "";
        var detached = (typeof document.contains === "function") ? !document.contains(this) : false;
        var offscreen = false;
        try {
          if (!detached && typeof this.getBoundingClientRect === "function") {
            var r = this.getBoundingClientRect();
            offscreen = r.right < 0 || r.bottom < 0;
          }
        } catch (_) {}
        if (destHost && !isLoopbackHost(destHost)) {
          if (hostInSet(destHost, popunderSet) || (opensNewCtx && hostInSet(destHost, blockedSet))) {
            return;
          }
          if ((detached || offscreen) && opensNewCtx && !isAllowedOriginUrl(parsedDest)) {
            return;
          }
        }
        return nativeAnchorClick.apply(this, arguments);
      }
    }).click;
    HTMLAnchorElement.prototype.click = maskNative(wrappedAnchorClick, nativeAnchorClick);
  }

  function stripBlockedMetaRefresh() {
    try {
      var metas = document.querySelectorAll('meta[http-equiv]');
      for (var i = 0; i < metas.length; i += 1) {
        var m = metas[i];
        var eq = String(m.getAttribute("http-equiv") || "").toLowerCase();
        if (eq !== "refresh") continue;
        var content = String(m.getAttribute("content") || "");
        var match = content.match(/url\\s*=\\s*['"]?([^'";\\s]+)/i);
        if (!match || !match[1]) continue;
        var parsedMeta = parseTargetUrl(match[1]);
        var destHost = parsedMeta ? String(parsedMeta.hostname || "").toLowerCase() : "";
        if (destHost && !isLoopbackHost(destHost) && hostInSet(destHost, blockedSet)) {
          m.remove();
        }
      }
    } catch (_) {}
  }

  if (typeof document.addEventListener === "function") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", stripBlockedMetaRefresh, { once: true });
    } else {
      stripBlockedMetaRefresh();
    }
  }
})();
`;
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
  if (
    pol.adBlockEnabled ||
    pol.stripTrackingParams ||
    pol.httpsOnlyMode ||
    pol.blockCookieBanners ||
    pol.popupMode === "block"
  ) {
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
    exclude_matches?: string[];
    css?: string[];
    js?: string[];
    world?: "MAIN" | "ISOLATED";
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

  const adCssPath = path.join(extDir, "ad_cosmetics.css");
  const surrogatesDir = path.join(extDir, "surrogates");
  if (profile.policy.adBlockEnabled) {
    fs.writeFileSync(adCssPath, `${buildAdCosmeticCss(profile.policy.adBlockLevel)}\n`, "utf8");
    fs.mkdirSync(surrogatesDir, { recursive: true });
    fs.writeFileSync(path.join(surrogatesDir, "noop.mp4"), Buffer.from(NOOP_MP4_BASE64, "base64"));
    fs.writeFileSync(path.join(surrogatesDir, "noop.xml"), NOOP_VAST_XML, "utf8");
    fs.writeFileSync(path.join(surrogatesDir, "noop.js"), NOOP_JS, "utf8");
    contentScripts.push({
      matches: ["http://*/*", "https://*/*"],
      exclude_matches: [...ANTI_BOT_EXCLUDE_MATCHES],
      css: ["ad_cosmetics.css"],
      run_at: "document_start",
      all_frames: true,
    });
  } else {
    if (fs.existsSync(adCssPath)) fs.rmSync(adCssPath, { force: true });
    if (fs.existsSync(surrogatesDir)) fs.rmSync(surrogatesDir, { recursive: true, force: true });
  }

  const antiPopupPath = path.join(extDir, "anti_popup_main.js");
  if (profile.policy.popupMode === "block") {
    fs.writeFileSync(antiPopupPath, buildAntiPopupMainScript(profile), "utf8");
    contentScripts.push({
      matches: ["http://*/*", "https://*/*"],
      exclude_matches: [...ANTI_BOT_EXCLUDE_MATCHES],
      js: ["anti_popup_main.js"],
      world: "MAIN",
      run_at: "document_start",
      all_frames: true,
    });
  } else if (fs.existsSync(antiPopupPath)) {
    fs.rmSync(antiPopupPath, { force: true });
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
  if (profile.policy.adBlockEnabled) {
    manifest.web_accessible_resources = [
      {
        resources: ["surrogates/*"],
        matches: ["http://*/*", "https://*/*"],
        use_dynamic_url: true,
      },
    ];
  }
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
