import type { AdBlockLevel } from "../config/profile_schema";

export const STANDARD_AD_DOMAINS: readonly string[] = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "ads.pubmatic.com",
  "pubmatic.com",
  "adnxs.com",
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
  "popads.net",
  "popcash.net",
  "propellerads.com",
  "exoclick.com",
  "juicyads.com",
  "trafficjunky.net",
  "adsterra.com",
  "hilltopads.net",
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
];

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
