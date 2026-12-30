import crypto from "node:crypto";
import net from "node:net";

import { resolveLocaleForCountry, validateIanaTimezone } from "../config/locale_tzdata";
import {
  parseProxyString,
  type NyxiumProfile,
  type ProxyProtocol,
  type UpstreamProxy,
} from "../config/profile_schema";
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, type ProfileStore } from "../runtime/profile_store";
import {
  TwoStageGeoIpResolver,
  createProxyRoutedGeoIpFetch,
  type GeoIpFetchFn,
} from "./geoip_locale";
import { startProxyRelay } from "./proxy_relay";
import { validateDestinationUrl, type SsrfValidationOptions } from "./ssrf_policy";

const MAX_BULK_PROXY_LINES = 2000;
const MAX_BATCH_CHECK_COUNT = 20;

export interface ProxyPoolEntry {
  id: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string | undefined;
  hasPassword: boolean;
  redactedUrl: string;
  rotationUrl?: string | undefined;
  label?: string | undefined;
  lastCountry?: string | undefined;
  lastTimezone?: string | undefined;
  lastIp?: string | undefined;
  lastLatencyMs?: number | undefined;
  lastCheckedAt?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateProxyConflict {
  hostPort: string;
  profileIds: string[];
  profileNames: string[];
}

export interface ProxyGeoCheckResult {
  ok: boolean;
  reachable: boolean;
  latencyMs?: number | undefined;
  exitIp?: string | undefined;
  countryCode?: string | undefined;
  timezoneId?: string | undefined;
  ssrfBlocked?: boolean | undefined;
  error?: string | undefined;
}

export interface CheckProxyOpts {
  allowPrivateTargetForTesting?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  geoIpFetchImpl?: GeoIpFetchFn | undefined;
  tlsRejectUnauthorized?: boolean | undefined;
  timeoutMs?: number | undefined;
}

interface RawProxyPoolRow {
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
}

function formatHostPort(host: string, port: number): string {
  const clean = host.trim().replace(/^\[|\]$/g, "").toLowerCase();
  return clean.includes(":") ? `[${clean}]:${port}` : `${clean}:${port}`;
}

function redactPoolRow(row: RawProxyPoolRow): ProxyPoolEntry {
  const proto =
    row.protocol === "https" || row.protocol === "socks5" ? row.protocol : "http";
  const hostFmt = row.host.includes(":") && !row.host.startsWith("[") ? `[${row.host}]` : row.host;
  const hasPassword = Boolean(row.password && row.password.length > 0);
  const authPart = row.username || hasPassword ? "***:***@" : "";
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
  };
}

export function applyGeoIpAlignmentToProfile(
  profile: NyxiumProfile,
  countryCode: string,
  timezoneId?: string
): NyxiumProfile {
  const spec = resolveLocaleForCountry(countryCode);
  const nextTimezone =
    timezoneId && validateIanaTimezone(timezoneId) ? timezoneId.trim() : spec.defaultTimezone;
  return {
    ...profile,
    fingerprint: {
      ...profile.fingerprint,
      locale: spec.primaryLocale,
      languages: [...spec.languages],
      timezoneId: nextTimezone,
    },
  };
}

export class ProxyPoolStore {
  private readonly allowPrivateProxyForTesting: boolean;

  constructor(
    private readonly store: ProfileStore,
    opts: { allowPrivateProxyForTesting?: boolean | undefined } = {}
  ) {
    this.allowPrivateProxyForTesting = Boolean(opts.allowPrivateProxyForTesting);
  }

  bulkImport(
    rawInput: readonly string[] | string,
    opts: { label?: string | undefined } = {}
  ): {
    imported: ProxyPoolEntry[];
    skipped: number;
    errors: Array<{ line: string; error: string }>;
  } {
    const rawLines =
      typeof rawInput === "string" ? rawInput.split(/\r?\n/) : [...rawInput];
    if (rawLines.length > MAX_BULK_PROXY_LINES) {
      throw new Error(`Bulk proxy import exceeds maximum of ${MAX_BULK_PROXY_LINES} lines`);
    }

    const label =
      typeof opts.label === "string" && opts.label.trim().length > 0
        ? opts.label.trim().slice(0, 64)
        : null;
    if (label && /[\x00-\x1f\x7f]/.test(label)) {
      throw new Error("Invalid control characters in proxy label");
    }

    const db = this.store.dbHandle();
    const importedIds: string[] = [];
    const errors: Array<{ line: string; error: string }> = [];
    let skipped = 0;

    const batchKeys = new Set<string>();
    const parsedBatch: Array<{ id: string; proxy: UpstreamProxy }> = [];

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
      let parsed: UpstreamProxy;
      try {
        parsed = parseProxyString(trimmed, {
          allowPrivateProxyForTesting: this.allowPrivateProxyForTesting,
        });
      } catch (err) {
        errors.push({
          line: trimmed,
          error: err instanceof Error ? err.message : "Invalid proxy string",
        });
        continue;
      }

      const normHost = parsed.host.trim().replace(/^\[|\]$/g, "").toLowerCase();
      const dedupKey = `${parsed.protocol}|${normHost}|${parsed.port}`;
      if (batchKeys.has(dedupKey)) {
        skipped += 1;
        continue;
      }
      batchKeys.add(dedupKey);
      parsedBatch.push({
        id: `px_${crypto.randomBytes(6).toString("hex")}`,
        proxy: { ...parsed, host: normHost },
      });
    }

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      const insertStmt = db.query(`
        INSERT OR IGNORE INTO proxy_pool (
          id, protocol, host, port, username, password, rotation_url, label, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      `);
      for (const item of parsedBatch) {
        const info = insertStmt.run(
          item.id,
          item.proxy.protocol,
          item.proxy.host,
          item.proxy.port,
          item.proxy.username ?? null,
          item.proxy.password ?? null,
          item.proxy.rotationUrl ?? null,
          label,
          now,
          now
        );
        if (info.changes > 0) {
          importedIds.push(item.id);
        } else {
          skipped += 1;
        }
      }
    });
    tx();

    const imported: ProxyPoolEntry[] = [];
    for (const id of importedIds) {
      const entry = this.get(id);
      if (entry) imported.push(entry);
    }

    return { imported, skipped, errors };
  }

  list(opts: { limit?: number | undefined; offset?: number | undefined } = {}): {
    items: ProxyPoolEntry[];
    total: number;
    appliedLimit: number;
    offset: number;
  } {
    const rawLimit =
      typeof opts.limit === "number" && Number.isFinite(opts.limit)
        ? Math.trunc(opts.limit)
        : DEFAULT_PAGE_LIMIT;
    const rawOffset =
      typeof opts.offset === "number" && Number.isFinite(opts.offset)
        ? Math.trunc(opts.offset)
        : 0;
    const appliedLimit = Math.min(MAX_PAGE_LIMIT, Math.max(1, rawLimit));
    const offset = Math.max(0, rawOffset);

    const db = this.store.dbHandle();
    const totalRow = db.query("SELECT COUNT(*) AS cnt FROM proxy_pool").get() as {
      cnt: number;
    } | null;
    const rows = db
      .query(
        "SELECT * FROM proxy_pool ORDER BY updated_at DESC, id ASC LIMIT ?1 OFFSET ?2"
      )
      .all(appliedLimit, offset) as RawProxyPoolRow[];

    return {
      items: rows.map(redactPoolRow),
      total: totalRow?.cnt ?? 0,
      appliedLimit,
      offset,
    };
  }

  get(id: string): ProxyPoolEntry | null {
    const row = this.store
      .dbHandle()
      .query("SELECT * FROM proxy_pool WHERE id = ?1")
      .get(id) as RawProxyPoolRow | null;
    return row ? redactPoolRow(row) : null;
  }

  delete(id: string): boolean {
    const info = this.store.dbHandle().query("DELETE FROM proxy_pool WHERE id = ?1").run(id);
    return info.changes > 0;
  }

  findDuplicateProfileAssignments(): DuplicateProxyConflict[] {
    const rows = this.store
      .dbHandle()
      .query("SELECT id, name, json_payload FROM profiles WHERE trashed_at IS NULL ORDER BY id ASC LIMIT 2000")
      .all() as Array<{ id: string; name: string; json_payload: string }>;

    const groups = new Map<string, { profileIds: string[]; profileNames: string[] }>();
    for (const row of rows) {
      let parsed: { proxy?: { host?: unknown; port?: unknown } } | null = null;
      try {
        parsed = JSON.parse(row.json_payload) as { proxy?: { host?: unknown; port?: unknown } };
      } catch {
        continue;
      }
      const proxy = parsed?.proxy;
      if (!proxy || typeof proxy.host !== "string" || typeof proxy.port !== "number") {
        continue;
      }
      const key = formatHostPort(proxy.host, proxy.port);
      const existing = groups.get(key) ?? { profileIds: [], profileNames: [] };
      existing.profileIds.push(row.id);
      existing.profileNames.push(row.name);
      groups.set(key, existing);
    }

    const conflicts: DuplicateProxyConflict[] = [];
    for (const [hostPort, info] of groups.entries()) {
      if (info.profileIds.length >= 2) {
        conflicts.push({
          hostPort,
          profileIds: info.profileIds,
          profileNames: info.profileNames,
        });
      }
    }
    conflicts.sort((a, b) => a.hostPort.localeCompare(b.hostPort));
    return conflicts;
  }

  private async probeUpstreamGeo(
    upstream: UpstreamProxy,
    opts: CheckProxyOpts = {}
  ): Promise<ProxyGeoCheckResult> {
    const allowPrivate = Boolean(
      opts.allowPrivateTargetForTesting ?? this.allowPrivateProxyForTesting
    );

    if (!allowPrivate) {
      const cleanHost = upstream.host.replace(/^\[|\]$/g, "");
      const hostFmt = cleanHost.includes(":") ? `[${cleanHost}]` : cleanHost;
      const ssrfCheck = await validateDestinationUrl(`https://${hostFmt}:${upstream.port}/`, {
        allowPrivate: false,
        dnsLookup: opts.dnsLookup,
      });
      if (!ssrfCheck.allowed) {
        return {
          ok: false,
          reachable: false,
          ssrfBlocked: true,
          error: `Blocked by SSRF guard: ${ssrfCheck.reason}`,
        };
      }
    }

    const startMs = Date.now();
    let relay: Awaited<ReturnType<typeof startProxyRelay>> | undefined;
    try {
      relay = await startProxyRelay({
        upstream,
        allowPrivateTargetForTesting: allowPrivate,
        dnsLookup: opts.dnsLookup,
        tlsRejectUnauthorized: opts.tlsRejectUnauthorized,
        handshakeTimeoutMs: opts.timeoutMs ?? 8_000,
      });

      const fetchFn =
        opts.geoIpFetchImpl ??
        createProxyRoutedGeoIpFetch(relay.localProxyUrl, {
          allowPrivateForTesting: allowPrivate,
          tlsRejectUnauthorized: opts.tlsRejectUnauthorized,
          timeoutMs: opts.timeoutMs ?? 8_000,
        });

      const resolver = new TwoStageGeoIpResolver(fetchFn, {
        isProxied: true,
        ssrfOpts: {
          allowPrivate,
          dnsLookup: opts.dnsLookup,
        },
      });
      const outcome = await resolver.pollOnce();
      const latencyMs = Math.max(1, Date.now() - startMs);

      if (outcome.status === "updated") {
        return {
          ok: true,
          reachable: true,
          latencyMs,
          exitIp: outcome.ip,
          countryCode: outcome.countryCode,
          timezoneId: outcome.timezoneId,
        };
      }
      if (outcome.status === "geo_failed") {
        return {
          ok: false,
          reachable: true,
          latencyMs,
          exitIp: outcome.ip,
          error: "GeoIP metadata lookup failed",
        };
      }
      return {
        ok: false,
        reachable: false,
        error: "Proxy exit IP probe failed",
      };
    } catch (err) {
      return {
        ok: false,
        reachable: false,
        error: err instanceof Error ? err.message : "Proxy relay probe failed",
      };
    } finally {
      if (relay) {
        await relay.stop().catch(() => undefined);
      }
    }
  }

  async probeUpstream(
    upstream: UpstreamProxy,
    opts: CheckProxyOpts = {}
  ): Promise<ProxyGeoCheckResult> {
    return this.probeUpstreamGeo(upstream, opts);
  }

  async checkEntryViaRelay(
    id: string,
    opts: CheckProxyOpts = {}
  ): Promise<ProxyGeoCheckResult> {
    const db = this.store.dbHandle();
    const row = db.query("SELECT * FROM proxy_pool WHERE id = ?1").get(id) as
      | RawProxyPoolRow
      | null;
    if (!row) {
      throw new Error(`Proxy pool entry "${id}" not found`);
    }
    const proto: ProxyProtocol =
      row.protocol === "https" || row.protocol === "socks5" ? row.protocol : "http";
    const upstream: UpstreamProxy = {
      protocol: proto,
      host: row.host,
      port: row.port,
      ...(row.username ? { username: row.username } : {}),
      ...(row.password ? { password: row.password } : {}),
      ...(row.rotation_url ? { rotationUrl: row.rotation_url } : {}),
    };

    const result = await this.probeUpstreamGeo(upstream, opts);
    const now = new Date().toISOString();
    db.query(
      `UPDATE proxy_pool
       SET last_country = COALESCE(?1, last_country),
           last_timezone = COALESCE(?2, last_timezone),
           last_ip = COALESCE(?3, last_ip),
           last_latency_ms = COALESCE(?4, last_latency_ms),
           last_checked_at = ?5,
           updated_at = ?5
       WHERE id = ?6`
    ).run(
      result.countryCode ?? null,
      result.timezoneId ?? null,
      result.exitIp ?? null,
      result.latencyMs ?? null,
      now,
      id
    );

    return result;
  }

  async checkBatch(
    ids: readonly string[],
    opts: CheckProxyOpts = {}
  ): Promise<Array<{ id: string; result: ProxyGeoCheckResult }>> {
    if (ids.length > MAX_BATCH_CHECK_COUNT) {
      throw new Error(`Batch proxy check exceeds maximum of ${MAX_BATCH_CHECK_COUNT} entries`);
    }
    const results: Array<{ id: string; result: ProxyGeoCheckResult }> = [];
    for (const id of ids) {
      if (typeof id !== "string" || id.trim().length === 0) continue;
      const result = await this.checkEntryViaRelay(id.trim(), opts);
      results.push({ id: id.trim(), result });
    }
    return results;
  }

  async alignProfileLocaleToGeoIp(
    profileId: string,
    opts: CheckProxyOpts = {}
  ): Promise<{ profile: NyxiumProfile; geo: ProxyGeoCheckResult }> {
    const profile = this.store.getProfile(profileId);
    if (!profile) {
      throw new Error(`Profile "${profileId}" not found`);
    }
    if (!profile.proxy) {
      throw new Error(`Profile "${profileId}" has no proxy configured for GeoIP alignment`);
    }

    const geo = await this.probeUpstreamGeo(profile.proxy, opts);
    if (!geo.ok || !geo.countryCode) {
      throw new Error(geo.error ?? "GeoIP probe failed while aligning profile locale");
    }

    const current = this.store.getProfile(profileId);
    if (!current) throw new Error(`Profile "${profileId}" not found`);
    const proxyChanged =
      current.proxy?.protocol !== profile.proxy?.protocol ||
      current.proxy?.host !== profile.proxy?.host ||
      current.proxy?.port !== profile.proxy?.port ||
      current.proxy?.username !== profile.proxy?.username ||
      current.proxy?.password !== profile.proxy?.password ||
      current.proxy?.rotationUrl !== profile.proxy?.rotationUrl;
    if (proxyChanged) {
      throw new Error("Proxy configuration changed during GeoIP probe; please retry");
    }
    const alignedCandidate = applyGeoIpAlignmentToProfile(
      current,
      geo.countryCode,
      geo.timezoneId
    );
    const saved = this.store.upsertProfile(alignedCandidate, "geoip_align");
    return { profile: saved, geo };
  }
}

export function isValidLoopbackIp(ip: string): boolean {
  return net.isIP(ip) !== 0;
}
