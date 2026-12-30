import fs from "node:fs";
import path from "node:path";
import { parse as parseCsv } from "csv-parse/sync";
import { Database } from "bun:sqlite";
import { assertSafeProfileId, generateSafeProfileId, isSafeProfileId } from "../config/profile_id";
import { parseProfilePayload, type NyxiumProfile } from "../config/profile_schema";
import { buildPresetOrMergedProfile } from "../ui/profile_serializer";
import {
  exportCookiesNetscape,
  loadCookiesFromStore,
  normalizeSameSite as normalizeCookieSameSite,
  saveCookiesToStore,
  type CookieRecord,
} from "./cookie_transfer";
import { zipEntries } from "./unzip";
import type { ProfileStore } from "./profile_store";

export interface ImportSummary {
  format: string;
  recordCount: number;
  profiles: NyxiumProfile[];
  warnings: string[];
  portableCookies?: Record<string, ParsedCookie[]> | undefined;
}

export interface ImportApplyResult {
  imported: string[];
  skipped: string[];
  warnings: string[];
}

export interface PortableProfilePayload {
  kind: "nyxium-portable-profile";
  schemaVersion: 1;
  exportedAt: string;
  profile: Record<string, unknown>;
  cookies: ParsedCookie[];
}

export interface ParsedCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None" | null;
  expires: number | null;
}

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[normalizeKey(key)] = value;
  }
  return out;
}

function text(row: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function mapRuntime(row: Record<string, unknown>): string | undefined {
  const raw = text(row, "browser_runtime", "browserruntime", "chromium_runtime", "engine");
  if (!raw) return undefined;
  const value = raw.toLowerCase();
  if (value === "firefox" || value === "camoufox") return "firefox-159";
  if (value === "chromium") return "chromium-159";
  if (value === "cloakbrowser" || value === "cloak") return "cloakbrowser";
  if (value === "nyxium" || value === "chromium-154") return "nyxium";
  return raw;
}

function parseProxyFromRecord(row: Record<string, unknown>): unknown {
  const direct = row.proxy;
  const cfgRaw = row.user_proxy_config ?? row.proxy_config;
  const source =
    typeof cfgRaw === "object" && cfgRaw !== null && !Array.isArray(cfgRaw)
      ? (cfgRaw as Record<string, unknown>)
      : typeof direct === "object" && direct !== null && !Array.isArray(direct)
        ? (direct as Record<string, unknown>)
        : null;
  if (source) {
    const norm = normalizeRow(source);
    if (norm.host !== undefined && norm.port !== undefined) {
      return {
        protocol: text(norm, "protocol", "type") ?? "http",
        host: text(norm, "host"),
        port: Number(norm.port),
        ...(text(norm, "username", "user") ? { username: text(norm, "username", "user") } : {}),
        ...(text(norm, "password", "pass") ? { password: text(norm, "password", "pass") } : {}),
        ...(text(norm, "rotationurl", "rotation_url") ? { rotationUrl: text(norm, "rotationurl", "rotation_url") } : {}),
      };
    }
    const soft = String(norm.proxy_soft ?? norm.proxy_type ?? "").toLowerCase();
    if (soft === "noproxy" || soft === "direct" || soft === "no_proxy") return null;
    const host = text(norm, "proxy_host", "host");
    const port = Number(text(norm, "proxy_port", "port") ?? "");
    if (host && Number.isFinite(port)) {
      const type = String(norm.proxy_type ?? "http").toLowerCase();
      return {
        protocol: type.includes("socks5") ? "socks5" : type === "https" ? "https" : "http",
        host,
        port,
        ...(text(norm, "proxy_user", "username") ? { username: text(norm, "proxy_user", "username") } : {}),
        ...(text(norm, "proxy_password", "password") ? { password: text(norm, "proxy_password", "password") } : {}),
      };
    }
  }
  if (typeof direct === "string" && direct.trim()) {
    const value = direct.trim();
    if (value.toLowerCase() === "noproxy" || value.toLowerCase() === "direct") return null;
    if (/^(https?|socks5):\/\//i.test(value)) {
      const parsed = new URL(value);
      const protocol = parsed.protocol.replace(":", "").toLowerCase();
      return {
        protocol,
        host: parsed.hostname.replace(/^\[|\]$/g, ""),
        port: Number(parsed.port || (protocol === "https" ? 443 : 80)),
        ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
        ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      };
    }
  }
  if (typeof cfgRaw === "string" && cfgRaw.trim()) {
    const value = cfgRaw.trim();
    if (value.toLowerCase() === "noproxy" || value.toLowerCase() === "direct") return null;
    if (/^(https?|socks5):\/\//i.test(value)) {
      const parsed = new URL(value);
      const protocol = parsed.protocol.replace(":", "").toLowerCase();
      return {
        protocol,
        host: parsed.hostname.replace(/^\[|\]$/g, ""),
        port: Number(parsed.port || (protocol === "https" ? 443 : 80)),
        ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
        ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      };
    }
  }
  const host = text(row, "proxy_host", "proxyhost");
  const port = Number(text(row, "proxy_port", "proxyport") ?? "");
  if (host && Number.isFinite(port)) {
    const type = String(row.proxy_type ?? row.protocol ?? "http").toLowerCase();
    return {
      protocol: type.includes("socks5") ? "socks5" : type === "https" ? "https" : "http",
      host,
      port,
      ...(text(row, "proxy_user", "proxy_username") ? { username: text(row, "proxy_user", "proxy_username") } : {}),
      ...(text(row, "proxy_password", "proxy_pass") ? { password: text(row, "proxy_password", "proxy_pass") } : {}),
    };
  }
  return undefined;
}

function rowToProfile(
  rawRow: Record<string, unknown>,
  store: ProfileStore,
  allowPrivate: boolean,
  index: number
): NyxiumProfile {
  const row = normalizeRow(rawRow);
  const rawId = text(row, "id", "user_id", "profile_id");
  const name = text(row, "name", "user_name", "title") ?? `Imported Profile ${index + 1}`;
  const groupRaw = text(row, "group", "group_id", "group_name");
  const group = groupRaw && groupRaw !== "0" ? groupRaw : undefined;
  const tagsRaw = row.tags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.map(String).filter(Boolean)
    : typeof tagsRaw === "string" && tagsRaw.trim()
      ? tagsRaw.split(/[,;|]/).map((t) => t.trim()).filter(Boolean)
      : undefined;
  const proxy = parseProxyFromRecord(row);
  const runtime = mapRuntime(row);
  const fakey = text(row, "fakey", "totp_secret", "totpsecret", "twofa", "totp");
  const payload: Record<string, unknown> = {
    name,
    ...(rawId && isSafeProfileId(rawId) && !store.hasProfileCaseInsensitive(rawId) ? { id: rawId } : {}),
    ...(group ? { group } : {}),
    ...(text(row, "folder_id", "folderid") ? { folderId: text(row, "folder_id", "folderid") } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(text(row, "notes", "remark", "description") ? { notes: text(row, "notes", "remark", "description") } : {}),
    ...(text(row, "username", "login", "account") ? { username: text(row, "username", "login", "account") } : {}),
    ...(text(row, "password", "pass") ? { password: text(row, "password", "pass") } : {}),
    ...(text(row, "email") ? { email: text(row, "email") } : {}),
    ...(text(row, "email_password", "emailpassword") ? { emailPassword: text(row, "email_password", "emailpassword") } : {}),
    ...(fakey ? { totpSecret: fakey } : {}),
    ...(text(row, "platform", "platform_name") ? { platform: text(row, "platform", "platform_name") } : {}),
    ...(text(row, "acc_id", "accid") ? { accId: text(row, "acc_id", "accid") } : {}),
    ...(runtime ? { browserRuntime: runtime } : {}),
    ...(proxy !== undefined ? { proxy } : {}),
  };
  if (
    typeof row.fingerprint === "object" &&
    row.fingerprint !== null &&
    !Array.isArray(row.fingerprint) &&
    (row.seed !== undefined || row.fingerprintseed !== undefined || row.fingerprint_seed !== undefined)
  ) {
    payload.fingerprint = row.fingerprint;
    payload.seed = text(row, "seed");
    payload.fingerprintSeed = row.fingerprintseed ?? row.fingerprint_seed;
  }
  return buildPresetOrMergedProfile(payload, null, allowPrivate, store);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
}

function parseKeyValueBlocks(textContent: string): Array<Record<string, unknown>> {
  const blocks = textContent.split(/\r?\n\s*\r?\n/);
  const records: Array<Record<string, unknown>> = [];
  for (const block of blocks) {
    const record: Record<string, unknown> = {};
    for (const line of block.split(/\r?\n/)) {
      const match = /^\s*([A-Za-z0-9_ -]+?)\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      record[match[1]!.trim().replace(/\s+/g, "_")] = match[2] ?? "";
    }
    if (Object.keys(record).length > 0) records.push(record);
  }
  return records;
}

function parseCsvRecords(textContent: string): Array<Record<string, unknown>> {
  return parseCsv(textContent, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
  }) as Array<Record<string, unknown>>;
}

function colIndexFromRef(ref: string): number {
  const letters = /^([A-Z]+)/i.exec(ref)?.[1]?.toUpperCase() ?? "A";
  let index = 0;
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
}

async function parseXlsxRecords(bytes: Uint8Array): Promise<Array<Record<string, unknown>>> {
  const shared: string[] = [];
  let sheetXml = "";
  for await (const entry of zipEntries(bytes)) {
    if (entry.name === "xl/sharedStrings.xml") {
      const xml = new TextDecoder().decode(await entry.bytes());
      for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
        const textParts = [...(si[1] ?? "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1] ?? "");
        shared.push(textParts.join("").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
      }
    } else if (/^xl\/worksheets\/sheet1\.xml$/i.test(entry.name)) {
      sheetXml = new TextDecoder().decode(await entry.bytes());
    }
  }
  if (!sheetXml) throw new Error("Unsupported ZIP archive (no xlsx sheet1.xml found)");
  const rows: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of (rowMatch[1] ?? "").matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1] ?? "";
      const body = cellMatch[2] ?? "";
      const ref = /r="([A-Z]+\d+)"/i.exec(attrs)?.[1] ?? "";
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "";
      let value = "";
      if (type === "inlineStr") {
        value = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1] ?? "").join("");
      } else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
        value = type === "s" ? (shared[Number(v)] ?? "") : v;
      }
      const idx = ref ? colIndexFromRef(ref) : cells.length;
      cells[idx] = value;
    }
    if (cells.some((c) => (c ?? "").trim().length > 0)) rows.push(cells);
  }
  if (rows.length < 2) return [];
  const headers = (rows[0] ?? []).map((h) => normalizeKey(h ?? ""));
  return rows.slice(1).map((cells) => {
    const record: Record<string, unknown> = {};
    headers.forEach((header, idx) => {
      if (header) record[header] = cells[idx] ?? "";
    });
    return record;
  });
}

export async function parseImportBytes(
  name: string,
  bytes: Uint8Array,
  store: ProfileStore,
  opts: { allowPrivateProxyForTesting?: boolean | undefined } = {}
): Promise<ImportSummary> {
  if (bytes.length === 0) throw new Error(`${name}: file is empty`);
  const allowPrivate = Boolean(opts.allowPrivateProxyForTesting);
  const warnings: string[] = [];
  let format = "unknown";
  let records: Array<Record<string, unknown>> = [];

  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    format = "xlsx";
    records = await parseXlsxRecords(bytes);
  } else {
    const content = decodeUtf8(bytes);
    if (!content.trim()) throw new Error(`${name}: file is empty`);
    const first = content.trimStart()[0];
    if (first === "{" || first === "[") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch (err) {
        throw new Error(`${name}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
      }
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        (parsed as { kind?: string }).kind === "nyxium-portable-profile"
      ) {
        const decoded = decodePortableProfile(parsed as PortableProfilePayload);
        const profile = parseProfilePayload(
          { ...decoded.profile, ...(isSafeProfileId(String(decoded.profile.id ?? "")) && !store.hasProfileCaseInsensitive(String(decoded.profile.id)) ? {} : { id: generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand)) }) },
          { allowPrivateProxyForTesting: allowPrivate }
        );
        return {
          format: "portable-profile",
          recordCount: 1,
          profiles: [profile],
          warnings,
          ...(decoded.cookies.length > 0 ? { portableCookies: { [profile.id]: decoded.cookies } } : {}),
        };
      }
      if (Array.isArray(parsed)) {
        records = parsed.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
        format = "json";
      } else if (typeof parsed === "object" && parsed !== null) {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.profiles)) {
          records = obj.profiles.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
        } else if (Array.isArray(obj.data)) {
          records = obj.data.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
        } else if (Array.isArray(obj.list)) {
          records = obj.list.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
        } else {
          records = [obj];
        }
        format = "json";
      }
    } else if (/(?:^|\r?\n)id=/.test(content)) {
      format = "keyvalue";
      records = parseKeyValueBlocks(content);
    } else {
      format = "csv";
      try {
        records = parseCsvRecords(content);
      } catch (err) {
        throw new Error(`${name}: unsupported format (${err instanceof Error ? err.message : String(err)})`);
      }
    }
  }

  if (records.length === 0) throw new Error(`${name}: no profiles found`);
  if (records.length > 5000) throw new Error(`${name}: exceeds maximum of 5000 records`);
  const profiles: NyxiumProfile[] = [];
  for (let i = 0; i < records.length; i += 1) {
    try {
      profiles.push(rowToProfile(records[i]!, store, allowPrivate, i));
    } catch (err) {
      warnings.push(`Row ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (profiles.length === 0) {
    throw new Error(`${name}: no valid profiles found (${warnings[0] ?? "unknown error"})`);
  }
  return { format, recordCount: records.length, profiles, warnings };
}

export function applyImportedProfiles(
  store: ProfileStore,
  profiles: readonly NyxiumProfile[],
  opts: { allowPrivateProxyForTesting?: boolean | undefined } = {}
): ImportApplyResult {
  const imported: string[] = [];
  const skipped: string[] = [];
  const warnings: string[] = [];
  const takenCustomNos = new Set<string>();
  const allowPrivate = Boolean(opts.allowPrivateProxyForTesting);
  for (const candidate of profiles) {
    try {
      let id = candidate.id;
      if (store.hasProfileCaseInsensitive(id)) {
        id = generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand));
      }
      let customNo = candidate.customNo;
      if (customNo && takenCustomNos.has(customNo)) {
        customNo = undefined;
      }
      if (customNo) takenCustomNos.add(customNo);
      const { customNo: _old, ...rest } = candidate;
      const next = parseProfilePayload(
        { ...rest, id, ...(customNo ? { customNo } : {}) },
        { allowPrivateProxyForTesting: allowPrivate }
      );
      store.upsertProfile(next, "import");
      imported.push(next.id);
    } catch (err) {
      skipped.push(candidate.id);
      warnings.push(`Profile ${candidate.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { imported, skipped, warnings };
}

export function exportProfilesJson(store: ProfileStore, profileIds?: readonly string[]): string {
  const all = store.listAllProfilesForExport();
  const selected = profileIds && profileIds.length > 0
    ? all.filter((profile) => profileIds.includes(profile.id))
    : all;
  return JSON.stringify(
    {
      schemaVersion: 1,
      kind: "nyxium-profiles-export",
      exportedAt: new Date().toISOString(),
      profiles: selected,
    },
    null,
    2
  );
}

export function exportAdsPowerJson(store: ProfileStore, profileIds?: readonly string[]): string {
  const all = store.listAllProfilesForExport();
  const selected = profileIds && profileIds.length > 0
    ? all.filter((profile) => profileIds.includes(profile.id))
    : all;
  return JSON.stringify(
    selected.map((profile) => ({
      user_id: profile.id,
      name: profile.name,
      group_id: profile.group ?? "",
      username: profile.username ?? "",
      password: profile.password ?? "",
      fakey: profile.totpSecret ?? "",
      remark: profile.notes ?? "",
      platform: profile.platform ?? "",
      browser_runtime: profile.browserRuntime ?? "nyxium",
      user_proxy_config: profile.proxy
        ? {
            proxy_soft: "other",
            proxy_type: profile.proxy.protocol,
            proxy_host: profile.proxy.host,
            proxy_port: String(profile.proxy.port),
            proxy_user: profile.proxy.username ?? "",
            proxy_password: profile.proxy.password ?? "",
          }
        : { proxy_soft: "noproxy" },
    })),
    null,
    2
  );
}

export function encodePortableProfile(profile: NyxiumProfile, cookies: readonly ParsedCookie[] = []): PortableProfilePayload {
  const { createdAt: _c, updatedAt: _u, ...rest } = profile;
  return {
    kind: "nyxium-portable-profile",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profile: { ...rest },
    cookies: [...cookies],
  };
}

export function decodePortableProfile(payload: PortableProfilePayload): {
  profile: Record<string, unknown>;
  cookies: ParsedCookie[];
} {
  if (!payload || typeof payload !== "object" || payload.kind !== "nyxium-portable-profile") {
    throw new Error("Unsupported portable profile payload");
  }
  if (!payload.profile || typeof payload.profile !== "object" || Array.isArray(payload.profile)) {
    throw new Error("Portable profile is missing profile data");
  }
  return {
    profile: payload.profile,
    cookies: Array.isArray(payload.cookies) ? normalizeCookies(payload.cookies) : [],
  };
}

export function exportDeleteCachePack(profileIds: readonly string[]): string {
  return JSON.stringify(
    {
      kind: "nyxium-delete-cache-pack",
      version: 1,
      createdAt: new Date().toISOString(),
      profileIds: [...new Set(profileIds.map((id) => assertSafeProfileId(id)))],
    },
    null,
    2
  );
}

export function parseDeleteCachePack(raw: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid delete-cache pack JSON");
  }
  const obj = parsed as { kind?: unknown; profileIds?: unknown };
  if (obj?.kind !== "nyxium-delete-cache-pack" || !Array.isArray(obj.profileIds)) {
    throw new Error("Unsupported delete-cache pack");
  }
  return [...new Set(obj.profileIds.map((id) => assertSafeProfileId(String(id))))];
}

function normalizeSameSite(raw: unknown): "Strict" | "Lax" | "None" | null {
  return normalizeCookieSameSite(raw) ?? null;
}

function normalizeCookies(raw: unknown): ParsedCookie[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "object" && raw !== null && Array.isArray((raw as { cookies?: unknown }).cookies)
      ? (raw as { cookies: unknown[] }).cookies
      : null;
  if (!list) throw new Error("Cookie JSON must be an array or { cookies: [] }");
  const out: ParsedCookie[] = [];
  for (const item of list.slice(0, 5000)) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const value = typeof obj.value === "string" ? obj.value : "";
    const domain = typeof obj.domain === "string" ? obj.domain.trim() : "";
    const cookiePath = typeof obj.path === "string" && obj.path.trim().startsWith("/") ? obj.path.trim() : "/";
    if (!name || !domain || /[\r\n\0]/.test(name) || /[\r\n\0]/.test(domain) || /[\r\n\0]/.test(cookiePath)) {
      continue;
    }
    const expiresRaw = obj.expires ?? obj.expirationDate;
    const expires =
      typeof expiresRaw === "number" && Number.isFinite(expiresRaw) && expiresRaw >= 1
        ? Math.trunc(expiresRaw)
        : null;
    out.push({
      name,
      value,
      domain,
      path: cookiePath,
      httpOnly: Boolean(obj.httpOnly ?? obj.http_only),
      secure: Boolean(obj.secure),
      sameSite: normalizeSameSite(obj.sameSite ?? obj.same_site),
      expires,
    });
  }
  return out;
}

function parseCookieNetscape(content: string): ParsedCookie[] {
  const out: ParsedCookie[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line) continue;
    let httpOnly = false;
    if (line.startsWith("#HttpOnly_")) {
      httpOnly = true;
      line = line.slice("#HttpOnly_".length);
    } else if (line.startsWith("#")) {
      continue;
    }
    const parts = line.split("\t");
    if (parts.length < 7) continue;
    const [rawDomain, _flag, rawPath, secureRaw, expiresRaw, rawName, ...valueParts] = parts;
    const domain = (rawDomain ?? "").trim();
    const name = (rawName ?? "").trim();
    const cookiePath = (rawPath ?? "").trim() || "/";
    if (!domain || !name || /[\r\n\0]/.test(domain) || /[\r\n\0]/.test(name) || /[\r\n\0]/.test(cookiePath)) {
      continue;
    }
    const expiresNum = Number(expiresRaw);
    out.push({
      name,
      value: valueParts.join("\t"),
      domain,
      path: cookiePath,
      httpOnly,
      secure: (secureRaw ?? "").toUpperCase() === "TRUE",
      sameSite: null,
      expires: Number.isFinite(expiresNum) && expiresNum >= 1 ? Math.trunc(expiresNum) : null,
    });
    if (out.length >= 5000) break;
  }
  return out;
}

export function parseCookiesPayload(content: string, format?: "json" | "netscape" | undefined): ParsedCookie[] {
  const trimmed = content.trim();
  if (!trimmed) throw new Error("Cookie payload is empty");
  if (format === "netscape" || (!format && trimmed.includes("\t") && !trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    const parsed = parseCookieNetscape(content);
    if (parsed.length === 0) throw new Error("No valid Netscape cookies found");
    return parsed;
  }
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(`Invalid cookie JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const cookies = normalizeCookies(json);
  if (cookies.length === 0) throw new Error("No valid cookies found");
  return cookies;
}

export function saveCookiesForProfile(store: ProfileStore, profileId: string, cookies: readonly ParsedCookie[]): number {
  const profile = store.getProfile(profileId);
  if (!profile) throw new Error(`Profile "${profileId}" not found`);
  const records: CookieRecord[] = cookies.map((cookie) => ({
    domain: cookie.domain,
    name: cookie.name,
    value: cookie.value,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    ...(cookie.sameSite !== null ? { sameSite: cookie.sameSite } : {}),
    ...(cookie.expires !== null && Number.isFinite(cookie.expires) && cookie.expires > 0
      ? { expires: Math.trunc(cookie.expires) }
      : {}),
  }));
  return saveCookiesToStore(store, profileId, records, false);
}

export function listStoredCookies(store: ProfileStore, profileId: string): ParsedCookie[] {
  return loadCookiesFromStore(store, profileId).map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite ?? null,
    expires: cookie.expires ?? null,
  }));
}

export function exportCookies(store: ProfileStore, profileId: string, format: "json" | "netscape" = "json"): string {
  if (format === "netscape") {
    return exportCookiesNetscape(loadCookiesFromStore(store, profileId));
  }
  const cookies = listStoredCookies(store, profileId);
  return JSON.stringify({ cookies }, null, 2);
}

export interface CloakpitImportResult {
  ok: boolean;
  profileCount: number;
  skipped: number;
  profiles: string[];
  message: string;
}

export function importCloakpit(options: {
  sourceDir: string;
  profileRoot?: string | undefined;
  dbPath?: string | undefined;
  store: ProfileStore;
  userDataRoot?: string | undefined;
  allowPrivateProxyForTesting?: boolean | undefined;
}): CloakpitImportResult {
  const rawSourceDir = options.sourceDir.trim();
  if (!rawSourceDir || rawSourceDir.startsWith("\\\\") || rawSourceDir.startsWith("//")) {
    return { ok: false, profileCount: 0, skipped: 0, profiles: [], message: "UNC/network Cloakpit source paths are not permitted" };
  }
  const sourceDir = path.resolve(rawSourceDir);
  if (!fs.existsSync(sourceDir)) {
    return { ok: false, profileCount: 0, skipped: 0, profiles: [], message: `Cloakpit source not found: ${sourceDir}` };
  }
  let dbFile = options.dbPath ? path.resolve(options.dbPath) : "";
  if (dbFile) {
    const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
    if (norm(dbFile) !== norm(sourceDir) && !norm(dbFile).startsWith(norm(sourceDir + path.sep))) {
      return { ok: false, profileCount: 0, skipped: 0, profiles: [], message: "Cloakpit dbPath must stay inside sourceDir" };
    }
  }
  if (!dbFile) {
    for (const candidate of ["profiles.sqlite", "profiles.db", "cloakpit.sqlite", "data.sqlite"]) {
      const full = path.join(sourceDir, candidate);
      if (fs.existsSync(full)) {
        dbFile = full;
        break;
      }
    }
  }
  if (!dbFile) {
    try {
      const found = fs.readdirSync(sourceDir).find((name) => /\.(sqlite|db)$/i.test(name));
      if (found) dbFile = path.join(sourceDir, found);
    } catch {
      // ignore
    }
  }
  if (!dbFile || !fs.existsSync(dbFile)) {
    return { ok: false, profileCount: 0, skipped: 0, profiles: [], message: `No Cloakpit SQLite database found in ${sourceDir}` };
  }

  const db = new Database(dbFile, { readonly: true });
  let records: Array<Record<string, unknown>> = [];
  try {
    const tables = db.query("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>;
    const preferred = tables.find((t) => /profile/i.test(t.name)) ?? tables[0];
    if (!preferred) throw new Error("Cloakpit database has no tables");
    const rows = db.query(`SELECT * FROM "${preferred.name.replace(/"/g, '""')}" LIMIT 2000`).all() as Array<Record<string, unknown>>;
    records = rows;
  } finally {
    db.close();
  }
  if (records.length === 0) {
    return { ok: false, profileCount: 0, skipped: 0, profiles: [], message: "Cloakpit database contains no profiles" };
  }

  const allowPrivate = Boolean(options.allowPrivateProxyForTesting);
  const imported: string[] = [];
  let skipped = 0;
  for (let i = 0; i < records.length; i += 1) {
    const raw = records[i]!;
    try {
      const row = normalizeRow(raw);
      const sourceId = text(row, "id", "uuid", "profile_id", "user_id");
      let targetId = generateSafeProfileId((cand) => options.store.hasProfileCaseInsensitive(cand));
      if (sourceId && isSafeProfileId(sourceId) && !options.store.hasProfileCaseInsensitive(sourceId)) {
        targetId = sourceId;
      }
      const profile = rowToProfile(
        {
          ...raw,
          id: targetId,
          name: text(row, "name", "profile_name", "title") ?? `Cloakpit ${sourceId ?? i + 1}`,
          group: text(row, "group", "group_id", "group_name", "folder"),
          notes: text(row, "notes", "remark", "description"),
          browser_runtime: text(row, "browser_runtime", "engine", "runtime") ?? "cloakbrowser",
          ...(sourceId ? { _cloakpit_source_id: sourceId } : {}),
        },
        options.store,
        allowPrivate,
        i
      );
      options.store.upsertProfile(profile, "cloakpit_import");
      imported.push(profile.id);
      if (options.profileRoot && options.userDataRoot && sourceId && isSafeProfileId(sourceId)) {
        try {
          const srcProfileDir = path.resolve(options.profileRoot, sourceId);
          const rootResolved = path.resolve(options.profileRoot);
          if (srcProfileDir.startsWith(rootResolved + path.sep) && fs.existsSync(srcProfileDir)) {
            const destDir = path.resolve(options.userDataRoot, targetId);
            const destRoot = path.resolve(options.userDataRoot);
            if (destDir.startsWith(destRoot + path.sep) && !fs.existsSync(destDir)) {
              fs.cpSync(srcProfileDir, destDir, { recursive: true, force: false });
            }
          }
        } catch {
          // Profile data copy is best-effort.
        }
      }
    } catch {
      skipped += 1;
    }
  }
  return {
    ok: imported.length > 0,
    profileCount: imported.length,
    skipped,
    profiles: imported,
    message: `Imported ${imported.length} Cloakpit profile(s), skipped ${skipped}.`,
  };
}
