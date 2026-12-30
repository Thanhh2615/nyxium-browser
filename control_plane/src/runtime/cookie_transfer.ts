import { assertSafeProfileId } from "../config/profile_id";
import type { CdpSessionDriver } from "./cdp_transport";
import type { ProfileStore } from "./profile_store";

export interface CookieOrchestratorLike {
  getSession(profileId: string): unknown;
  getCdpDriver(profileId: string): Promise<CdpSessionDriver>;
}

const MAX_COOKIES_BATCH = 10_000;

export interface CookieRecord {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: "Strict" | "Lax" | "None" | undefined;
  expires?: number | undefined;
}

interface RawCookieRow {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: number;
  http_only: number;
  same_site: string | null;
  expires_at: number | null;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function normalizeSameSite(raw: unknown): "Strict" | "Lax" | "None" | undefined {
  if (typeof raw !== "string") return undefined;
  const low = raw.trim().toLowerCase();
  if (low === "strict") return "Strict";
  if (low === "lax") return "Lax";
  if (low === "none" || low === "no_restriction") return "None";
  return undefined;
}

/**
 * Validates and normalizes an untrusted cookie object into a strict CookieRecord.
 */
export function normalizeCookieRecord(raw: unknown): CookieRecord {
  if (!isPlainRecord(raw)) {
    throw new Error("Cookie entry must be a JSON object");
  }
  const domain = typeof raw.domain === "string" ? raw.domain.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!domain || !name) {
    throw new Error("Cookie entry requires non-empty domain and name");
  }
  if (typeof raw.value !== "string") {
    throw new Error("Cookie entry requires string value");
  }
  const value = raw.value;
  let cookiePath = "/";
  if (raw.path !== undefined && raw.path !== null) {
    if (typeof raw.path !== "string") {
      throw new Error("Cookie entry path must be a string");
    }
    cookiePath = raw.path.trim().length > 0 ? raw.path.trim() : "/";
  }
  if (/[\r\n\0]/.test(domain) || /[\r\n\0]/.test(name) || /[\r\n\0]/.test(cookiePath)) {
    throw new Error("Cookie entry contains invalid control characters");
  }
  if (typeof raw.secure !== "boolean") {
    throw new Error("Cookie entry requires boolean secure flag");
  }
  if (typeof raw.httpOnly !== "boolean") {
    throw new Error("Cookie entry requires boolean httpOnly flag");
  }

  let sameSite: "Strict" | "Lax" | "None" | undefined;
  if (raw.sameSite !== undefined && raw.sameSite !== null) {
    if (typeof raw.sameSite !== "string") {
      throw new Error("Cookie entry sameSite must be a string");
    }
    sameSite = normalizeSameSite(raw.sameSite);
    if (sameSite === undefined) {
      throw new Error(`Invalid cookie sameSite value: ${raw.sameSite}`);
    }
  }

  const expRaw = raw.expires ?? raw.expiresAt ?? raw.expirationDate;
  let expires: number | undefined;
  if (expRaw !== undefined && expRaw !== null) {
    if (typeof expRaw !== "number" || !Number.isFinite(expRaw) || !Number.isInteger(expRaw) || expRaw < 0) {
      throw new Error(`Invalid cookie expires value: ${String(expRaw)}`);
    }
    expires = expRaw;
  }

  return {
    domain,
    name,
    value,
    path: cookiePath,
    secure: raw.secure,
    httpOnly: raw.httpOnly,
    ...(sameSite !== undefined ? { sameSite } : {}),
    ...(expires !== undefined ? { expires } : {}),
  };
}

export function exportCookiesJson(cookies: readonly CookieRecord[]): string {
  return JSON.stringify(cookies, null, 2);
}

export function exportCookiesNetscape(cookies: readonly CookieRecord[]): string {
  const lines = ["# Netscape HTTP Cookie File"];
  for (const c of cookies) {
    const cleanDomain = c.domain.replace(/[\r\n\t]/g, "");
    const domainCol = c.httpOnly ? `#HttpOnly_${cleanDomain}` : cleanDomain;
    const flagCol = cleanDomain.startsWith(".") ? "TRUE" : "FALSE";
    const pathCol = (c.path || "/").replace(/[\r\n\t]/g, "");
    const secureCol = c.secure ? "TRUE" : "FALSE";
    const expCol =
      c.expires !== undefined && Number.isFinite(c.expires) && c.expires > 0
        ? String(Math.trunc(c.expires))
        : "0";
    const nameCol = c.name.replace(/[\r\n\t]/g, "");
    const valCol = c.value.replace(/[\r\n\t]/g, "");
    lines.push(`${domainCol}\t${flagCol}\t${pathCol}\t${secureCol}\t${expCol}\t${nameCol}\t${valCol}`);
  }
  return lines.join("\n") + "\n";
}

export function parseCookiesJson(rawJson: string): CookieRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON cookie payload");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Cookie JSON payload must be an array");
  }
  if (parsed.length > MAX_COOKIES_BATCH) {
    throw new Error(`Cookie import exceeds maximum of ${MAX_COOKIES_BATCH} cookies`);
  }
  return parsed.map(normalizeCookieRecord);
}

export function parseCookiesNetscape(rawText: string): CookieRecord[] {
  const lines = rawText.split(/\r?\n/);
  const cookies: CookieRecord[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.trim().length === 0) continue;

    let httpOnly = false;
    let bodyLine = line;
    if (bodyLine.startsWith("#HttpOnly_")) {
      httpOnly = true;
      bodyLine = bodyLine.slice("#HttpOnly_".length);
    } else if (bodyLine.trimStart().startsWith("#")) {
      continue;
    }

    const cols = bodyLine.split("\t");
    if (cols.length < 7) {
      throw new Error(`Malformed Netscape cookie line (expected 7 tab columns): ${rawLine.slice(0, 60)}`);
    }
    const domain = (cols[0] ?? "").trim();
    const cookiePath = (cols[2] ?? "/").trim() || "/";
    const secure = (cols[3] ?? "").trim().toUpperCase() === "TRUE";
    const expNum = Number((cols[4] ?? "0").trim());
    const expires = Number.isFinite(expNum) && expNum > 0 ? Math.trunc(expNum) : undefined;
    const name = (cols[5] ?? "").trim();
    const value = cols.slice(6).join("\t");
    if (!domain || !name) {
      throw new Error("Netscape cookie line missing domain or name");
    }
    cookies.push(
      normalizeCookieRecord({
        domain,
        name,
        value,
        path: cookiePath,
        secure,
        httpOnly,
        ...(expires !== undefined ? { expires } : {}),
      })
    );
    if (cookies.length > MAX_COOKIES_BATCH) {
      throw new Error(`Cookie import exceeds maximum of ${MAX_COOKIES_BATCH} cookies`);
    }
  }
  return cookies;
}

export function loadCookiesFromStore(store: ProfileStore, profileId: string): CookieRecord[] {
  const safeId = assertSafeProfileId(profileId);
  const rows = store
    .dbHandle()
    .query(
      "SELECT domain, name, value, path, secure, http_only, same_site, expires_at FROM profile_cookies WHERE profile_id = ?1 ORDER BY domain ASC, path ASC, name ASC LIMIT 5000"
    )
    .all(safeId) as RawCookieRow[];
  return rows.map((r) => {
    const sameSite = normalizeSameSite(r.same_site);
    return {
      domain: r.domain,
      name: r.name,
      value: r.value,
      path: r.path,
      secure: r.secure === 1,
      httpOnly: r.http_only === 1,
      ...(sameSite !== undefined ? { sameSite } : {}),
      ...(r.expires_at !== null && Number.isFinite(r.expires_at) && r.expires_at > 0
        ? { expires: Math.trunc(r.expires_at) }
        : {}),
    };
  });
}

export function saveCookiesToStore(
  store: ProfileStore,
  profileId: string,
  cookies: readonly CookieRecord[],
  replaceExisting = false
): number {
  const safeId = assertSafeProfileId(profileId);
  const normalized = cookies.map(normalizeCookieRecord);
  const db = store.dbHandle();
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    if (replaceExisting) {
      db.query("DELETE FROM profile_cookies WHERE profile_id = ?1").run(safeId);
    }
    const stmt = db.query(`
      INSERT INTO profile_cookies (
        profile_id, domain, name, value, path, secure, http_only, same_site, expires_at, updated_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      ON CONFLICT(profile_id, domain, path, name) DO UPDATE SET
        value = excluded.value,
        secure = excluded.secure,
        http_only = excluded.http_only,
        same_site = excluded.same_site,
        expires_at = excluded.expires_at,
        updated_at = excluded.updated_at
    `);
    for (const c of normalized) {
      stmt.run(
        safeId,
        c.domain,
        c.name,
        c.value,
        c.path,
        c.secure ? 1 : 0,
        c.httpOnly ? 1 : 0,
        c.sameSite ?? null,
        c.expires ?? null,
        now
      );
    }
  });
  tx();
  return normalized.length;
}

export async function replayStagedCookies(
  store: ProfileStore,
  profileId: string,
  driver: CdpSessionDriver
): Promise<number> {
  const staged = loadCookiesFromStore(store, profileId);
  if (staged.length === 0) return 0;
  await driver.sendCommand(
    "Network.setCookies",
    { cookies: staged },
    "browser_privileged"
  );
  return staged.length;
}

export async function exportProfileCookies(
  store: ProfileStore,
  orchestrator: CookieOrchestratorLike,
  profileId: string,
  format: "json" | "netscape" = "json"
): Promise<{
  format: "json" | "netscape";
  count: number;
  content: string;
  cookies: CookieRecord[];
  source: "cdp" | "sqlite";
}> {
  const safeId = assertSafeProfileId(profileId);
  if (!store.getProfile(safeId)) {
    throw new Error(`Profile "${safeId}" not found`);
  }

  let cookies: CookieRecord[];
  let source: "cdp" | "sqlite" = "sqlite";

  if (orchestrator.getSession(safeId)) {
    const driver = await orchestrator.getCdpDriver(safeId);
    const res = await driver.sendCommand<{ cookies?: unknown[] }>(
      "Network.getAllCookies",
      {},
      "browser_privileged"
    );
    const rawList = Array.isArray(res?.cookies) ? res.cookies : [];
    cookies = rawList.map(normalizeCookieRecord);
    saveCookiesToStore(store, safeId, cookies, false);
    source = "cdp";
  } else {
    cookies = loadCookiesFromStore(store, safeId);
  }

  const content =
    format === "netscape" ? exportCookiesNetscape(cookies) : exportCookiesJson(cookies);
  return {
    format,
    count: cookies.length,
    content,
    cookies,
    source,
  };
}

export async function importProfileCookies(
  store: ProfileStore,
  orchestrator: CookieOrchestratorLike,
  profileId: string,
  rawData: string,
  format: "json" | "netscape" | "auto" = "auto"
): Promise<{ importedCount: number; appliedLive: boolean }> {
  const safeId = assertSafeProfileId(profileId);
  if (!store.getProfile(safeId)) {
    throw new Error(`Profile "${safeId}" not found`);
  }
  const trimmed = rawData.trim();
  if (trimmed.length === 0) {
    throw new Error("Cookie import data is empty");
  }

  const resolvedFormat: "json" | "netscape" =
    format === "auto" ? (trimmed.startsWith("[") ? "json" : "netscape") : format;

  const cookies =
    resolvedFormat === "json" ? parseCookiesJson(trimmed) : parseCookiesNetscape(trimmed);

  saveCookiesToStore(store, safeId, cookies, false);

  let appliedLive = false;
  if (orchestrator.getSession(safeId)) {
    const driver = await orchestrator.getCdpDriver(safeId);
    await driver.sendCommand("Network.setCookies", { cookies }, "browser_privileged");
    appliedLive = true;
  }

  return { importedCount: cookies.length, appliedLive };
}
