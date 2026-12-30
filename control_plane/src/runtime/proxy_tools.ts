import { parse as parseCsv } from "csv-parse/sync";
import {
  parseProfilePayload,
  type NyxiumProfile,
  type UpstreamProxy,
} from "../config/profile_schema";
import {
  createProxyRoutedGeoIpFetch,
  type GeoIpFetchFn,
} from "../network/geoip_locale";
import { startProxyRelay } from "../network/proxy_relay";
import type {
  CheckProxyOpts,
  ProxyGeoCheckResult,
  ProxyPoolEntry,
  ProxyPoolStore,
} from "../network/proxy_pool";
import { validateDestinationUrl, type SsrfValidationOptions } from "../network/ssrf_policy";
import type { ProfileStore } from "./profile_store";

export type ProxyMark = "untested" | "ok" | "bad" | "slow";
export const PROXY_MARKS: readonly ProxyMark[] = ["untested", "ok", "bad", "slow"];

export interface ProxyPoolEnrichedEntry extends ProxyPoolEntry {
  mark: ProxyMark;
  hasChangeIpUrl: boolean;
  dismissedCountry?: string;
  lastDetail?: Record<string, unknown>;
  assignedProfiles: Array<{ id: string; name: string }>;
}

export interface DetailedIpCheckResult {
  ok: boolean;
  reachable: boolean;
  latencyMs?: number;
  ip?: string;
  countryCode?: string;
  timezoneId?: string;
  city?: string;
  region?: string;
  isp?: string;
  loc?: string;
  proxyProtocol?: string;
  host?: string;
  port?: number;
  ssrfBlocked?: boolean;
  error?: string;
  checkedAt: string;
  sourceUrl: string;
}

export interface ProxyReplacementInputRow {
  profileId?: string;
  username?: string;
  expectedVersion?: number;
  proxy: {
    protocol?: string;
    host: string;
    port: number | string;
    username?: string;
    password?: string;
  };
}

export interface ProxyReplacementResultRow {
  index: number;
  profileId?: string;
  username?: string;
  status:
    | "updated"
    | "would_update"
    | "unchanged"
    | "missing"
    | "version_conflict"
    | "skipped_open"
    | "error";
  code?: string;
  message?: string;
  revision?: number;
}

export interface ProxyReplacementResponse {
  dryRun: boolean;
  total: number;
  updated: number;
  wouldUpdate: number;
  unchanged: number;
  missing: number;
  versionConflicts: number;
  skippedOpen: number;
  errors: number;
  results: ProxyReplacementResultRow[];
}

interface RawPoolRow {
  id: string;
  protocol: string;
  host: string;
  port: number;
  username: string | null;
  password: string | null;
  rotation_url: string | null;
  label: string | null;
  last_country: string | null;
  last_timezone: string | null;
  last_ip: string | null;
  last_latency_ms: number | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
  mark: string | null;
  change_ip_url: string | null;
  dismissed_country: string | null;
  last_detail_json: string | null;
}

function normalizeHeader(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function parseCsvReplacements(csv: string): ProxyReplacementInputRow[] {
  if (csv.length > 2_000_000) throw new Error("CSV payload exceeds 2 MB");
  let records: Array<Record<string, string>>;
  try {
    records = parseCsv(csv, {
      columns: (header: string[]) => header.map((h) => normalizeHeader(h)),
      skip_empty_lines: true,
      relax_column_count: true,
      bom: true,
    }) as Array<Record<string, string>>;
  } catch (err) {
    throw new Error(`Invalid CSV: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (records.length > 2000) throw new Error("CSV exceeds maximum of 2000 rows");
  const pick = (row: Record<string, string>, keys: string[]): string | undefined => {
    for (const key of keys) {
      const val = row[key];
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    }
    return undefined;
  };
  const rows: ProxyReplacementInputRow[] = [];
  for (const row of records) {
    const profileId = pick(row, ["profileid", "userid", "id"]);
    const username = pick(row, ["username", "login", "account"]);
    const expectedRaw = pick(row, ["expectedversion", "revision", "version"]);
    const directProxy = pick(row, ["proxy", "proxyurl"]);
    let proxy: ProxyReplacementInputRow["proxy"];
    if (directProxy) {
      proxy = { host: directProxy, port: 0 };
      // Mark as URL string; parsed later by parseProxyString.
      (proxy as { url?: string }).url = directProxy;
    } else {
      const host = pick(row, ["proxyhost", "host"]);
      const port = pick(row, ["proxyport", "port"]);
      if (!host || !port) {
        throw new Error(`CSV row is missing proxy_host/proxy_port (username=${username ?? "?"})`);
      }
      const u = pick(row, ["proxyuser", "user", "proxyusername"]);
      const pw = pick(row, ["proxypassword", "pass", "password"]);
      proxy = {
        protocol: pick(row, ["proxytype", "protocol", "type"]) ?? "http",
        host,
        port,
        ...(u !== undefined ? { username: u } : {}),
        ...(pw !== undefined ? { password: pw } : {}),
      };
    }
    const expectedVersion = expectedRaw && /^\d+$/.test(expectedRaw) ? Number(expectedRaw) : undefined;
    rows.push({
      ...(profileId ? { profileId } : {}),
      ...(username ? { username } : {}),
      ...(expectedVersion ? { expectedVersion } : {}),
      proxy,
    });
  }
  return rows;
}

function validateReplacementProxy(
  raw: ProxyReplacementInputRow["proxy"],
  allowPrivate: boolean
): UpstreamProxy {
  const url = (raw as { url?: string }).url;
  const protocol = (raw.protocol ?? "http").trim().toLowerCase();
  if (url) {
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      throw new Error("Proxy URL must include protocol://");
    }
    const parsedUrl = new URL(url);
    const parsedProtocol = parsedUrl.protocol.replace(":", "").toLowerCase();
    if (!["http", "https", "socks5"].includes(parsedProtocol)) {
      throw new Error(`Unsupported proxy protocol: ${parsedProtocol}`);
    }
    const proxyObj = parseProfilePayload(
      {
        id: "tmp_proxy_check",
        name: "tmp",
        proxy: {
          protocol: parsedProtocol,
          host: parsedUrl.hostname.replace(/^\[|\]$/g, ""),
          port: Number(parsedUrl.port || (parsedProtocol === "https" ? 443 : 80)),
          ...(parsedUrl.username ? { username: decodeURIComponent(parsedUrl.username) } : {}),
          ...(parsedUrl.password ? { password: decodeURIComponent(parsedUrl.password) } : {}),
        },
        fingerprint: {
          os: "windows",
          gpuAnchor: "windows-d3d11-intel-79dfeb5b4f99",
          webglVendor: "Google Inc. (Intel)",
          webglRenderer: "ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
          userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/154.0.0.0 Safari/537.36",
          platform: "Win32",
        },
      },
      { allowPrivateProxyForTesting: allowPrivate }
    );
    if (!proxyObj.proxy) throw new Error("Invalid proxy configuration");
    return proxyObj.proxy;
  }
  if (!["http", "https", "socks5"].includes(protocol)) {
    throw new Error(`Unsupported proxy protocol: ${raw.protocol ?? ""}`);
  }
  const proxyObj = parseProfilePayload(
    {
      id: "tmp_proxy_check",
      name: "tmp",
      proxy: {
        protocol,
        host: String(raw.host ?? "").trim(),
        port: raw.port,
        ...(raw.username ? { username: raw.username } : {}),
        ...(raw.password ? { password: raw.password } : {}),
      },
      fingerprint: {
        os: "windows",
        gpuAnchor: "windows-d3d11-intel-79dfeb5b4f99",
        webglVendor: "Google Inc. (Intel)",
        webglRenderer: "ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/154.0.0.0 Safari/537.36",
        platform: "Win32",
      },
    },
    { allowPrivateProxyForTesting: allowPrivate }
  );
  if (!proxyObj.proxy) throw new Error("Invalid proxy configuration");
  return proxyObj.proxy;
}

function sameProxy(a: UpstreamProxy | undefined, b: UpstreamProxy): boolean {
  if (!a) return false;
  return (
    a.protocol === b.protocol &&
    a.host.toLowerCase() === b.host.toLowerCase() &&
    a.port === b.port &&
    (a.username ?? "") === (b.username ?? "") &&
    (a.password ?? "") === (b.password ?? "")
  );
}

export interface ProxyToolsOptions {
  allowPrivateProxyForTesting?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  geoIpFetchImpl?: GeoIpFetchFn | undefined;
}

export class ProxyToolsService {
  constructor(
    private readonly store: ProfileStore,
    private readonly proxyPool: ProxyPoolStore,
    private readonly opts: ProxyToolsOptions = {}
  ) {}

  listEnriched(opts: { mark?: string | undefined; query?: string | undefined } = {}): {
    items: ProxyPoolEnrichedEntry[];
    total: number;
  } {
    const db = this.store.dbHandle();
    const rows = db
      .query("SELECT * FROM proxy_pool ORDER BY updated_at DESC, id ASC LIMIT 500")
      .all() as RawPoolRow[];
    const profiles = this.store.listAllProfilesForExport();
    const assignedByHostPort = new Map<string, Array<{ id: string; name: string }>>();
    for (const profile of profiles) {
      if (!profile.proxy) continue;
      const key = `${profile.proxy.host.toLowerCase()}:${profile.proxy.port}`;
      const list = assignedByHostPort.get(key) ?? [];
      list.push({ id: profile.id, name: profile.name });
      assignedByHostPort.set(key, list);
    }
    const markFilter = opts.mark && PROXY_MARKS.includes(opts.mark as ProxyMark) ? opts.mark : undefined;
    const query = opts.query?.trim().toLowerCase() ?? "";
    let items: ProxyPoolEnrichedEntry[] = rows.map((row) => {
      const proto = row.protocol === "https" || row.protocol === "socks5" ? row.protocol : "http";
      const hasPassword = Boolean(row.password && row.password.length > 0);
      const hostFmt = row.host.includes(":") && !row.host.startsWith("[") ? `[${row.host}]` : row.host;
      const authPart = row.username || hasPassword ? "***:***@" : "";
      const mark = PROXY_MARKS.includes(row.mark as ProxyMark) ? (row.mark as ProxyMark) : "untested";
      let lastDetail: Record<string, unknown> | undefined;
      if (row.last_detail_json) {
        try {
          const parsed: unknown = JSON.parse(row.last_detail_json);
          if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            lastDetail = parsed as Record<string, unknown>;
          }
        } catch {
          // ignore malformed detail JSON
        }
      }
      return {
        id: row.id,
        protocol: proto,
        host: row.host,
        port: row.port,
        ...(row.username ? { username: row.username } : {}),
        hasPassword,
        redactedUrl: `${proto}://${authPart}${hostFmt}:${row.port}`,
        ...(row.rotation_url ? { rotationUrl: row.rotation_url } : {}),
        ...(row.label ? { label: row.label } : {}),
        ...(row.last_country ? { lastCountry: row.last_country } : {}),
        ...(row.last_timezone ? { lastTimezone: row.last_timezone } : {}),
        ...(row.last_ip ? { lastIp: row.last_ip } : {}),
        ...(row.last_latency_ms !== null ? { lastLatencyMs: row.last_latency_ms } : {}),
        ...(row.last_checked_at ? { lastCheckedAt: row.last_checked_at } : {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        mark,
        hasChangeIpUrl: Boolean(row.change_ip_url),
        ...(row.dismissed_country ? { dismissedCountry: row.dismissed_country } : {}),
        ...(lastDetail ? { lastDetail } : {}),
        assignedProfiles: assignedByHostPort.get(`${row.host.toLowerCase()}:${row.port}`) ?? [],
      };
    });
    if (markFilter) items = items.filter((item) => item.mark === markFilter);
    if (query) {
      items = items.filter((item) =>
        `${item.id} ${item.host} ${item.port} ${item.label ?? ""} ${item.lastCountry ?? ""} ${item.redactedUrl}`
          .toLowerCase()
          .includes(query)
      );
    }
    return { items, total: items.length };
  }

  setMark(proxyId: string, mark: string): { id: string; mark: ProxyMark } {
    if (!PROXY_MARKS.includes(mark as ProxyMark)) throw new Error(`Invalid proxy mark: ${mark}`);
    const info = this.store.dbHandle()
      .query("UPDATE proxy_pool SET mark = ?1, updated_at = ?2 WHERE id = ?3")
      .run(mark, new Date().toISOString(), proxyId);
    if (info.changes === 0) throw new Error(`Proxy pool entry "${proxyId}" not found`);
    return { id: proxyId, mark: mark as ProxyMark };
  }

  async setChangeIpUrl(proxyId: string, rawUrl: string | null): Promise<{ id: string; hasChangeIpUrl: boolean }> {
    const existing = this.store.dbHandle().query("SELECT id FROM proxy_pool WHERE id = ?1").get(proxyId);
    if (!existing) throw new Error(`Proxy pool entry "${proxyId}" not found`);
    let normalized: string | null = null;
    if (rawUrl !== null && rawUrl.trim().length > 0) {
      const trimmed = rawUrl.trim();
      if (/[\x00-\x1f\x7f\\]/.test(trimmed)) throw new Error("Invalid control character in change-IP URL");
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error("Invalid change-IP URL");
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Change-IP URL must use http:// or https://");
      }
      const ssrf = await validateDestinationUrl(trimmed, {
        allowPrivate: Boolean(this.opts.allowPrivateProxyForTesting),
        dnsLookup: this.opts.dnsLookup,
      });
      if (!ssrf.allowed) {
        throw new Error(`Change-IP URL blocked by SSRF guard: ${ssrf.reason ?? "private/forbidden target"}`);
      }
      normalized = trimmed;
    }
    this.store.dbHandle()
      .query("UPDATE proxy_pool SET change_ip_url = ?1, updated_at = ?2 WHERE id = ?3")
      .run(normalized, new Date().toISOString(), proxyId);
    return { id: proxyId, hasChangeIpUrl: normalized !== null };
  }

  async triggerChangeIp(proxyId: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string; ok: boolean; status?: number; error?: string }> {
    const row = this.store.dbHandle()
      .query("SELECT change_ip_url FROM proxy_pool WHERE id = ?1")
      .get(proxyId) as { change_ip_url: string | null } | null;
    if (!row) throw new Error(`Proxy pool entry "${proxyId}" not found`);
    if (!row.change_ip_url) return { id: proxyId, ok: false, error: "No change-IP URL configured" };
    const ssrf = await validateDestinationUrl(row.change_ip_url, {
      allowPrivate: Boolean(this.opts.allowPrivateProxyForTesting),
      dnsLookup: this.opts.dnsLookup,
    });
    if (!ssrf.allowed) {
      return { id: proxyId, ok: false, error: `Change-IP URL blocked by SSRF guard: ${ssrf.reason ?? "forbidden target"}` };
    }
    try {
      const response = await fetchImpl(row.change_ip_url, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      return { id: proxyId, ok: response.ok, status: response.status };
    } catch (err) {
      return { id: proxyId, ok: false, error: err instanceof Error ? err.message : "Change-IP request failed" };
    }
  }

  dismissCountryChange(proxyId: string): { id: string; dismissedCountry?: string } {
    const row = this.store.dbHandle()
      .query("SELECT last_country FROM proxy_pool WHERE id = ?1")
      .get(proxyId) as { last_country: string | null } | null;
    if (!row) throw new Error(`Proxy pool entry "${proxyId}" not found`);
    this.store.dbHandle()
      .query("UPDATE proxy_pool SET dismissed_country = ?1, updated_at = ?2 WHERE id = ?3")
      .run(row.last_country, new Date().toISOString(), proxyId);
    return { id: proxyId, ...(row.last_country ? { dismissedCountry: row.last_country } : {}) };
  }

  async checkDetailed(
    upstream: UpstreamProxy,
    opts: CheckProxyOpts = {}
  ): Promise<DetailedIpCheckResult> {
    const checkOpts: CheckProxyOpts = {
      ...opts,
      allowPrivateTargetForTesting: opts.allowPrivateTargetForTesting ?? this.opts.allowPrivateProxyForTesting,
      dnsLookup: opts.dnsLookup ?? this.opts.dnsLookup,
      geoIpFetchImpl: opts.geoIpFetchImpl ?? this.opts.geoIpFetchImpl,
    };
    const base: ProxyGeoCheckResult = await this.proxyPool.probeUpstream(upstream, checkOpts);
    let detail: Record<string, unknown> = {};
    if (base.ok) {
      let relay: Awaited<ReturnType<typeof startProxyRelay>> | undefined;
      try {
        const allowPrivate = Boolean(checkOpts.allowPrivateTargetForTesting);
        relay = await startProxyRelay({
          upstream,
          allowPrivateTargetForTesting: allowPrivate,
          dnsLookup: checkOpts.dnsLookup,
          tlsRejectUnauthorized: checkOpts.tlsRejectUnauthorized,
          handshakeTimeoutMs: checkOpts.timeoutMs ?? 8_000,
        });
        const fetchFn =
          checkOpts.geoIpFetchImpl ??
          createProxyRoutedGeoIpFetch(relay.localProxyUrl, {
            allowPrivateForTesting: allowPrivate,
            tlsRejectUnauthorized: checkOpts.tlsRejectUnauthorized,
            timeoutMs: checkOpts.timeoutMs ?? 8_000,
          });
        const raw = await fetchFn("https://ipinfo.io/json");
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            detail = parsed as Record<string, unknown>;
          }
        }
      } catch {
        // Detail lookup is best-effort; base probe result is still returned.
      } finally {
        if (relay) await relay.stop().catch(() => undefined);
      }
    }
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const resolvedIp = base.exitIp ?? str(detail.ip);
    const resolvedCountry = base.countryCode ?? str(detail.country);
    const resolvedTimezone = base.timezoneId ?? str(detail.timezone);
    const resolvedCity = str(detail.city);
    const resolvedRegion = str(detail.region);
    const resolvedIsp = str(detail.org);
    const resolvedLoc = str(detail.loc);
    return {
      ok: base.ok,
      reachable: base.reachable,
      ...(base.latencyMs !== undefined ? { latencyMs: base.latencyMs } : {}),
      ...(resolvedIp !== undefined ? { ip: resolvedIp } : {}),
      ...(resolvedCountry !== undefined ? { countryCode: resolvedCountry } : {}),
      ...(resolvedTimezone !== undefined ? { timezoneId: resolvedTimezone } : {}),
      ...(resolvedCity !== undefined ? { city: resolvedCity } : {}),
      ...(resolvedRegion !== undefined ? { region: resolvedRegion } : {}),
      ...(resolvedIsp !== undefined ? { isp: resolvedIsp } : {}),
      ...(resolvedLoc !== undefined ? { loc: resolvedLoc } : {}),
      proxyProtocol: upstream.protocol,
      host: upstream.host,
      port: upstream.port,
      ...(base.ssrfBlocked ? { ssrfBlocked: true } : {}),
      ...(base.error ? { error: base.error } : {}),
      checkedAt: new Date().toISOString(),
      sourceUrl: "https://ipinfo.io/json",
    };
  }

  async checkPoolEntryDetail(id: string, opts: CheckProxyOpts = {}): Promise<DetailedIpCheckResult & { id: string }> {
    const row = this.store.dbHandle()
      .query("SELECT * FROM proxy_pool WHERE id = ?1")
      .get(id) as RawPoolRow | null;
    if (!row) throw new Error(`Proxy pool entry "${id}" not found`);
    const proto = row.protocol === "https" || row.protocol === "socks5" ? row.protocol : "http";
    const upstream: UpstreamProxy = {
      protocol: proto,
      host: row.host,
      port: row.port,
      ...(row.username ? { username: row.username } : {}),
      ...(row.password ? { password: row.password } : {}),
      ...(row.rotation_url ? { rotationUrl: row.rotation_url } : {}),
    };
    const result = await this.checkDetailed(upstream, opts);
    const now = new Date().toISOString();
    const detail = {
      ip: result.ip,
      countryCode: result.countryCode,
      city: result.city,
      region: result.region,
      isp: result.isp,
      loc: result.loc,
      latencyMs: result.latencyMs,
      sourceUrl: result.sourceUrl,
      checkedAt: result.checkedAt,
    };
    this.store.dbHandle()
      .query(
        `UPDATE proxy_pool
         SET last_country = COALESCE(?1, last_country),
             last_timezone = COALESCE(?2, last_timezone),
             last_ip = COALESCE(?3, last_ip),
             last_latency_ms = COALESCE(?4, last_latency_ms),
             last_checked_at = ?5,
             last_detail_json = ?6,
             updated_at = ?5
         WHERE id = ?7`
      )
      .run(
        result.countryCode ?? null,
        result.timezoneId ?? null,
        result.ip ?? null,
        result.latencyMs ?? null,
        now,
        JSON.stringify(detail),
        id
      );
    return { id, ...result };
  }

  async checkProfileEgress(profileId: string, opts: CheckProxyOpts = {}): Promise<DetailedIpCheckResult> {
    const profile = this.store.getProfile(profileId);
    if (!profile) throw new Error(`Profile "${profileId}" not found`);
    if (!profile.proxy) {
      return {
        ok: false,
        reachable: false,
        error: "Profile has no proxy configured",
        checkedAt: new Date().toISOString(),
        sourceUrl: "https://ipinfo.io/json",
      };
    }
    return this.checkDetailed(profile.proxy, opts);
  }

  replaceProxies(
    input: { dryRun?: boolean | undefined; replacements?: unknown; rows?: unknown; csv?: string | undefined },
    opts: { isProfileRunning?: ((profileId: string) => boolean) | undefined } = {}
  ): ProxyReplacementResponse {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      throw new Error("Proxy replacement payload must be an object");
    }
    const dryRun = input.dryRun === undefined ? true : Boolean(input.dryRun);
    const rawArray = Array.isArray(input.replacements)
      ? input.replacements
      : Array.isArray(input.rows)
        ? input.rows
        : null;
    let rows: ProxyReplacementInputRow[];
    if (typeof input.csv === "string" && input.csv.trim().length > 0) {
      rows = parseCsvReplacements(input.csv);
    } else if (rawArray) {
      rows = rawArray.map((raw) => {
        const obj = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
        const rawProxy = obj.proxy;
        let proxyField: ProxyReplacementInputRow["proxy"];
        if (typeof rawProxy === "string" && rawProxy.trim()) {
          proxyField = { host: rawProxy.trim(), port: 0 };
          (proxyField as { url?: string }).url = rawProxy.trim();
        } else {
          const proxyObj = (typeof rawProxy === "object" && rawProxy !== null ? rawProxy : {}) as Record<string, unknown>;
          if (typeof proxyObj.url === "string" && proxyObj.url.trim()) {
            proxyField = { host: proxyObj.url.trim(), port: 0 };
            (proxyField as { url?: string }).url = proxyObj.url.trim();
          } else {
            proxyField = {
              ...(typeof proxyObj.protocol === "string"
                ? { protocol: proxyObj.protocol }
                : typeof proxyObj.type === "string"
                  ? { protocol: proxyObj.type }
                  : {}),
              host: String(proxyObj.host ?? ""),
              port: proxyObj.port as number | string,
              ...(typeof proxyObj.username === "string"
                ? { username: proxyObj.username }
                : typeof proxyObj.user === "string"
                  ? { username: proxyObj.user }
                  : {}),
              ...(typeof proxyObj.password === "string"
                ? { password: proxyObj.password }
                : typeof proxyObj.pass === "string"
                  ? { password: proxyObj.pass }
                  : {}),
            };
          }
        }
        return {
          ...(typeof obj.profileId === "string" ? { profileId: obj.profileId } : {}),
          ...(typeof obj.username === "string" ? { username: obj.username } : {}),
          ...(typeof obj.expectedVersion === "number" ? { expectedVersion: obj.expectedVersion } : {}),
          proxy: proxyField,
        };
      });
    } else {
      throw new Error("Provide replacements[] or csv");
    }
    if (rows.length === 0) throw new Error("No proxy replacements provided");
    if (rows.length > 2000) throw new Error("Too many proxy replacements (max 2000)");

    const allProfiles = this.store.listAllProfilesForExport();
    const byId = new Map(allProfiles.map((p) => [p.id, p]));
    const byUsername = new Map<string, NyxiumProfile>();
    for (const p of allProfiles) {
      if (p.username) byUsername.set(p.username.toLowerCase(), p);
    }
    const allowPrivate = Boolean(this.opts.allowPrivateProxyForTesting);
    const results: ProxyReplacementResultRow[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      let target: NyxiumProfile | undefined;
      if (row.profileId) target = byId.get(row.profileId);
      else if (row.username) target = byUsername.get(row.username.toLowerCase());
      if (!target) {
        results.push({
          index: i,
          ...(row.profileId ? { profileId: row.profileId } : {}),
          ...(row.username ? { username: row.username } : {}),
          status: "missing",
          code: "profile_missing",
          message: "Profile not found",
        });
        continue;
      }
      let proxy: UpstreamProxy;
      try {
        proxy = validateReplacementProxy(row.proxy, allowPrivate);
      } catch (err) {
        results.push({
          index: i,
          profileId: target.id,
          ...(row.username ? { username: row.username } : {}),
          status: "error",
          code: "invalid_proxy",
          message: err instanceof Error ? err.message : String(err),
        });
        continue;
      }
      const currentRevision = target.revision ?? 1;
      if (row.expectedVersion !== undefined && row.expectedVersion !== currentRevision) {
        results.push({
          index: i,
          profileId: target.id,
          ...(row.username ? { username: row.username } : {}),
          status: "version_conflict",
          code: "version_conflict",
          message: `Expected revision ${row.expectedVersion}, current is ${currentRevision}`,
          revision: currentRevision,
        });
        continue;
      }
      if (sameProxy(target.proxy, proxy)) {
        results.push({
          index: i,
          profileId: target.id,
          ...(row.username ? { username: row.username } : {}),
          status: "unchanged",
          revision: currentRevision,
        });
        continue;
      }
      if (!dryRun) {
        if (opts.isProfileRunning?.(target.id)) {
          results.push({
            index: i,
            profileId: target.id,
            ...(row.username ? { username: row.username } : {}),
            status: "skipped_open",
            code: "profile_open",
            message: "Close the profile before replacing its proxy",
            revision: currentRevision,
          });
          continue;
        }
        try {
          const saved = this.store.upsertProfile({ ...target, proxy }, "proxy_replace");
          byId.set(saved.id, saved);
          if (saved.username) byUsername.set(saved.username.toLowerCase(), saved);
          results.push({
            index: i,
            profileId: saved.id,
            ...(row.username ? { username: row.username } : {}),
            status: "updated",
            revision: saved.revision ?? currentRevision + 1,
          });
        } catch (err) {
          results.push({
            index: i,
            profileId: target.id,
            ...(row.username ? { username: row.username } : {}),
            status: "error",
            code: "update_failed",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      } else {
        results.push({
          index: i,
          profileId: target.id,
          ...(row.username ? { username: row.username } : {}),
          status: "would_update",
          revision: currentRevision,
        });
      }
    }

    const count = (status: ProxyReplacementResultRow["status"]) =>
      results.filter((r) => r.status === status).length;
    return {
      dryRun,
      total: results.length,
      updated: count("updated"),
      wouldUpdate: count("would_update"),
      unchanged: count("unchanged"),
      missing: count("missing"),
      versionConflicts: count("version_conflict"),
      skippedOpen: count("skipped_open"),
      errors: count("error"),
      results,
    };
  }
}
