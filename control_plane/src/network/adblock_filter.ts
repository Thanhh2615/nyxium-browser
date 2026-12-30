import type { AdBlockLevel } from "../config/profile_schema";

/**
 * High-confidence popunder, redirect, push-ad, and clickjacking ad networks.
 * Every entry is also included in `STANDARD_AD_DOMAINS` and blocked on `main_frame`
 * navigations by the MV3 privacy extension.
 */
export const POPUNDER_DOMAINS: readonly string[] = [
  "popads.net",
  "popcash.net",
  "popunder.net",
  "propellerads.com",
  "onclickalgo.com",
  "onclkds.com",
  "onclickmax.com",
  "onclickpredictiv.com",
  "monetag.com",
  "al5sm.com",
  "acscdn.com",
  "exoclick.com",
  "magsrv.com",
  "realsrv.com",
  "exosrv.com",
  "exdynsrv.com",
  "wpnsrv.com",
  "tsyndicate.com",
  "juicyads.com",
  "trafficjunky.net",
  "trafficjunky.com",
  "trafficstars.com",
  "trafficfactory.biz",
  "adsterra.com",
  "effectivegatecpm.com",
  "profitablecpmrate.com",
  "profitabledisplaynetwork.com",
  "highperformanceformat.com",
  "highcpmgate.com",
  "hilltopads.net",
  "hilltopads.com",
  "clickadu.com",
  "adcash.com",
  "galaksion.com",
  "richads.com",
  "richpush.co",
  "ero-advertising.com",
  "bidvertiser.com",
  "clickaine.com",
  "adxpansion.com",
  "adtng.com",
  "pushame.com",
  "pushengage.com",
  "pushground.com",
  "pushhouse.io",
  "evadav.com",
  "rollerads.com",
  "mondiad.com",
  "kadam.net",
  "zeropark.com",
  "plugrush.com",
  "syndication.exoclick.com",
  "a.realsrv.com",
  "syndication.realsrv.com",
  "a.magsrv.com",
  "pubfuture.com",
  "pubfuture-ad.com",
  "yadro.ru",
];

export const STANDARD_AD_DOMAINS: readonly string[] = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "imasdk.googleapis.com",
  "ads.pubmatic.com",
  "pubmatic.com",
  "adnxs.com",
  "adsrvr.org",
  "criteo.com",
  "criteo.net",
  "taboola.com",
  "outbrain.com",
  "openx.net",
  "rubiconproject.com",
  "casalemedia.com",
  "advertising.com",
  "amazon-adsystem.com",
  "media.net",
  "adform.net",
  "adroll.com",
  "revcontent.com",
  "mgid.com",
  "teads.tv",
  "yieldmo.com",
  "sovrn.com",
  "lijit.com",
  "smartadserver.com",
  "bidswitch.net",
  "sharethrough.com",
  "triplelift.com",
  "33across.com",
  "indexww.com",
  "demdex.net",
  "krxd.net",
  "rlcdn.com",
  "bluekai.com",
  "agkn.com",
  "tapad.com",
  "contextweb.com",
  "sonobi.com",
  "gumgum.com",
  "spotxchange.com",
  "springserve.com",
  "connatix.com",
  "eclick.vn",
  "admicro.vn",
  "vcmedia.vn",
  "ants.vn",
  "ambientdigitalgroup.com",
  "novanet.vn",
  "adtimaserver.vn",
  "adtima.vn",
  "blueseed.tv",
  "cleverads.vn",
  ...POPUNDER_DOMAINS,
  "ads.yahoo.com",
  "ads.twitter.com",
  "ads-api.twitter.com",
  "ads.tiktok.com",
  "analytics.tiktok.com",
  "bat.bing.com",
  "ads.pinterest.com",
  "ct.pinterest.com",
  "ads.linkedin.com",
  "px.ads.linkedin.com",
  "tr.snapchat.com",
  "sc-static.net",
  "moatads.com",
  "scorecardresearch.com",
  "quantserve.com",
  "doubleverify.com",
  "adsafeprotected.com",
  "serving-sys.com",
  "admantx.com",
  "zemanta.com",
  "infolinks.com",
  "buysellads.com",
  "carbonads.com",
  "carbonads.net",
  "statcounter.com",
  "histats.com",
  "adrecover.com",
  "blockthrough.com",
  "btloader.com",
];

export const STRICT_EXTRA_DOMAINS: readonly string[] = [
  "hotjar.com",
  "static.hotjar.com",
  "fullstory.com",
  "rs.fullstory.com",
  "logrocket.com",
  "cdn.lr-ingest.io",
  "mouseflow.com",
  "crazyegg.com",
  "luckyorange.com",
  "clarity.ms",
  "mixpanel.com",
  "segment.io",
  "api.segment.io",
  "amplitude.com",
  "heap.io",
  "heapanalytics.com",
  "sentry.io",
  "browser.sentry-cdn.com",
  "bugsnag.com",
  "newrelic.com",
  "nr-data.net",
  "chartbeat.com",
  "smartlook.com",
  "sessioncam.com",
  "inspectlet.com",
  "kissmetrics.com",
  "optimizely.com",
  "vwo.com",
  "onesignal.com",
  "intercom.io",
  "branch.io",
  "app.link",
  "adjust.com",
  "appsflyer.com",
  "kochava.com",
  "braze.com",
  "clevertap.com",
];

/**
 * Conservative third-party subresource URL filter patterns for MV3 DNR.
 * Applied with `domainType: "thirdParty"` and WITHOUT `main_frame` to avoid
 * breaking first-party articles or documentation pages.
 */
export const AD_URL_FILTER_PATTERNS: readonly string[] = [
  "*/popunder*.js",
  "*/popads*.js",
  "*/popcash*.js",
  "*/adserver/*",
  "*/pagead/*",
  "*/prebid*.js",
  "*/vast*.xml",
  "*/adsbygoogle.js",
  "*/gpt/pubads_impl*",
  "*/outbrain.js",
  "*/smartpop/*",
];

/** Standard cosmetic CSS selectors mirroring iOS `ShieldFilterEngine.swift` plus desktop ad slots. */
export const AD_COSMETIC_CSS_SELECTORS: readonly string[] = [
  "ins.adsbygoogle",
  ".adsbygoogle",
  '[id^="google_ads_"]',
  '[id^="div-gpt-ad"]',
  '[id^="google_ads_iframe"]',
  "[data-ad-slot]",
  "[data-ad-client]",
  "[data-google-query-id]",
  ".ad-banner",
  ".ad-container",
  ".ad-slot",
  ".ad-wrapper",
  ".adsbox",
  ".sponsored-ad",
  ".OUTBRAIN",
  '[id^="taboola-"]',
  ".taboola",
  ".banner-ads",
  ".ad-sticky",
  ".sticky-ad",
  ".floating-ad",
  ".interstitial-ad",
  ".popunder-overlay",
  ".ads-container",
  ".ad-overlay",
];

export const AD_COSMETIC_STRICT_CSS_SELECTORS: readonly string[] = [
  ".mgbox",
  ".rc-wc",
  '[id^="rc-widget-"]',
  ".native-ad-container",
  '[aria-label="Advertisement"]',
  '[aria-label="Sponsored"]',
  '[data-testid="ad-slot"]',
  ".ad-unit",
];

export function buildAdCosmeticCss(level: AdBlockLevel): string {
  const selectors =
    level === "strict"
      ? [...AD_COSMETIC_CSS_SELECTORS, ...AD_COSMETIC_STRICT_CSS_SELECTORS]
      : [...AD_COSMETIC_CSS_SELECTORS];
  return `${selectors.join(", ")} { display: none !important; visibility: hidden !important; pointer-events: none !important; }`;
}

const VALID_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function normalizeDomainRule(raw: string): string | null {
  let clean = raw.trim().toLowerCase();
  if (!clean || clean.length > 253) return null;
  if (clean.startsWith("||")) clean = clean.slice(2);
  if (clean.startsWith("*.")) clean = clean.slice(2);
  if (clean.startsWith(".")) clean = clean.slice(1);
  if (clean.endsWith("^")) clean = clean.slice(0, -1);
  const slashIdx = clean.indexOf("/");
  if (slashIdx !== -1) clean = clean.slice(0, slashIdx);
  clean = clean.replace(/\.+$/, "");
  if (clean.length === 0 || clean.length > 253) return null;
  return VALID_DOMAIN_RE.test(clean) ? clean : null;
}

export function isHostBlockedByDomainSet(
  host: string,
  blocked: ReadonlySet<string>
): boolean {
  if (blocked.size === 0) return false;
  let cur = host.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (!cur) return false;
  while (cur.length > 0) {
    if (blocked.has(cur)) return true;
    const dot = cur.indexOf(".");
    if (dot === -1) break;
    cur = cur.slice(dot + 1);
  }
  return false;
}

export interface BlockedDomainEvent {
  host: string;
  at: string;
}

export interface AdBlockConfigInput {
  enabled: boolean;
  level?: AdBlockLevel | undefined;
  customDomains?: readonly string[] | undefined;
  cnameUncloakEnabled?: boolean | undefined;
}

export interface AdBlockSnapshot {
  enabled: boolean;
  level: AdBlockLevel;
  customDomains: string[];
  cnameUncloakEnabled: boolean;
  ruleCount: number;
  blockedCount: number;
  recentBlocked: BlockedDomainEvent[];
}

export class AdBlockFilterState {
  private enabled = false;
  private level: AdBlockLevel = "standard";
  private customDomains: string[] = [];
  private cnameUncloakEnabled = true;
  private blockedSet = new Set<string>();
  private blockedCount = 0;
  private recentBlocked: BlockedDomainEvent[] = [];

  constructor(initial?: AdBlockConfigInput) {
    if (initial) {
      this.configure(initial);
    }
  }

  configure(cfg: AdBlockConfigInput): void {
    this.enabled = Boolean(cfg.enabled);
    this.level = cfg.level === "strict" ? "strict" : "standard";
    if (cfg.cnameUncloakEnabled !== undefined) {
      this.cnameUncloakEnabled = Boolean(cfg.cnameUncloakEnabled);
    }
    const normalizedCustom: string[] = [];
    const customSeen = new Set<string>();
    for (const raw of cfg.customDomains ?? []) {
      const norm = normalizeDomainRule(raw);
      if (norm && !customSeen.has(norm)) {
        customSeen.add(norm);
        normalizedCustom.push(norm);
        if (normalizedCustom.length >= 200) break;
      }
    }
    this.customDomains = normalizedCustom;

    const nextSet = new Set<string>();
    if (this.enabled) {
      for (const d of STANDARD_AD_DOMAINS) nextSet.add(d);
      if (this.level === "strict") {
        for (const d of STRICT_EXTRA_DOMAINS) nextSet.add(d);
      }
      for (const d of this.customDomains) nextSet.add(d);
    }
    this.blockedSet = nextSet;
  }

  shouldBlock(host: string): boolean {
    if (!this.enabled) return false;
    const matched = isHostBlockedByDomainSet(host, this.blockedSet);
    if (matched) {
      this.blockedCount += 1;
      this.recentBlocked.unshift({
        host: host.trim().toLowerCase(),
        at: new Date().toISOString(),
      });
      if (this.recentBlocked.length > 25) {
        this.recentBlocked.length = 25;
      }
    }
    return matched;
  }

  isCnameUncloakEnabled(): boolean {
    return this.cnameUncloakEnabled;
  }

  resetStats(): void {
    this.blockedCount = 0;
    this.recentBlocked = [];
  }

  getSnapshot(): AdBlockSnapshot {
    return {
      enabled: this.enabled,
      level: this.level,
      customDomains: [...this.customDomains],
      cnameUncloakEnabled: this.cnameUncloakEnabled,
      ruleCount: this.blockedSet.size,
      blockedCount: this.blockedCount,
      recentBlocked: this.recentBlocked.map((e) => ({ ...e })),
    };
  }
}
