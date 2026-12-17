import crypto from "node:crypto";
import vm from "node:vm";

import { assertSafeProfileId, generateSafeProfileId, validateCustomNo } from "../config/profile_id";
import {
  parseProfilePayload,
  type NoiseStrategy,
  type NyxiumProfile,
  type OsType,
  type ProfileBookmark,
  type ProfilePolicyConfig,
  type UpstreamProxy,
} from "../config/profile_schema";
import { createNyxiumProfilePreset, generateUniqueFingerprintSeed } from "../fingerprint/presets";
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, type ProfileStore } from "./profile_store";

export const MAX_USERSCRIPT_CODE_BYTES = 262_144;
const MAX_ZAPPER_SELECTOR_LEN = 512;

export interface ProfileTemplateRecord {
  id: string;
  name: string;
  description?: string | undefined;
  os: OsType;
  countryCode: string;
  noiseStrategy: NoiseStrategy;
  group?: string | undefined;
  notes?: string | undefined;
  bookmarks?: ProfileBookmark[] | undefined;
  policy: ProfilePolicyConfig;
  createdAt: string;
  updatedAt: string;
}

export interface SaveTemplateInput {
  id?: string | undefined;
  name: string;
  description?: string | undefined;
  os?: OsType | undefined;
  countryCode?: string | undefined;
  noiseStrategy?: NoiseStrategy | undefined;
  group?: string | undefined;
  notes?: string | undefined;
  bookmarks?: ProfileBookmark[] | undefined;
  policy?: Partial<ProfilePolicyConfig> | undefined;
}

export interface UserScriptRecord {
  id: string;
  profileId: string;
  name: string;
  matchPattern: string;
  code: string;
  enabled: boolean;
  runAt: "document_start" | "document_idle";
  createdAt: string;
  updatedAt: string;
}

export interface UpsertUserScriptInput {
  id?: string | undefined;
  name: string;
  matchPattern: string;
  code: string;
  enabled?: boolean | undefined;
  runAt?: "document_start" | "document_idle" | undefined;
}

export interface ZapperRuleRecord {
  id: string;
  profileId: string;
  hostPattern: string;
  cssSelector: string;
  createdAt: string;
}

export interface AddZapperRuleInput {
  id?: string | undefined;
  hostPattern: string;
  cssSelector: string;
}

interface RawTemplateRow {
  id: string;
  name: string;
  description: string | null;
  json_payload: string;
  created_at: string;
  updated_at: string;
}

interface RawUserScriptRow {
  id: string;
  profile_id: string;
  name: string;
  match_pattern: string;
  code: string;
  enabled: number;
  run_at: string;
  created_at: string;
  updated_at: string;
}

interface RawZapperRuleRow {
  id: string;
  profile_id: string;
  host_pattern: string;
  css_selector: string;
  created_at: string;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Runtime parser for OS type values from untrusted JSON payloads.
 */
export function parseOsType(raw: unknown): OsType | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error("Invalid os: expected string");
  }
  const low = raw.trim().toLowerCase();
  if (low === "windows" || low === "macos" || low === "linux") {
    return low;
  }
  throw new Error(`Unsupported os: ${raw}`);
}

/**
 * Runtime parser for noiseStrategy values from untrusted JSON payloads.
 */
export function parseNoiseStrategy(raw: unknown): NoiseStrategy | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error("Invalid noiseStrategy: expected string");
  }
  const low = raw.trim().toLowerCase();
  if (low === "zero-pixel-noise" || low === "noise-pro" || low === "noise-brave") {
    return low;
  }
  throw new Error(`Unsupported noiseStrategy: ${raw}`);
}

/**
 * Validates and extracts a partial ProfilePolicyConfig from untrusted JSON.
 */
export function parsePartialPolicy(
  raw: unknown,
  allowPrivateProxyForTesting = false
): Partial<ProfilePolicyConfig> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isPlainRecord(raw)) {
    throw new Error("Template policy must be a JSON object");
  }
  const probe = createNyxiumProfilePreset({
    id: "tpl_policy_probe",
    name: "Template Policy Probe",
    os: "windows",
  });
  const normalized = parseProfilePayload(
    {
      ...probe,
      policy: {
        ...probe.policy,
        ...raw,
      },
    },
    { allowPrivateProxyForTesting }
  ).policy;

  const out: Partial<ProfilePolicyConfig> = {};
  if (raw.hideInspector !== undefined) out.hideInspector = normalized.hideInspector;
  if (raw.disableAiMode !== undefined) out.disableAiMode = normalized.disableAiMode;
  if (raw.disableMachineId !== undefined) out.disableMachineId = normalized.disableMachineId;
  if (raw.popupMode !== undefined) out.popupMode = normalized.popupMode;
  if (raw.clipboardMode !== undefined) out.clipboardMode = normalized.clipboardMode;
  if (raw.maxCookieAgeDays !== undefined) out.maxCookieAgeDays = normalized.maxCookieAgeDays;
  if (raw.adBlockEnabled !== undefined) out.adBlockEnabled = normalized.adBlockEnabled;
  if (raw.adBlockLevel !== undefined) out.adBlockLevel = normalized.adBlockLevel;
  if (raw.adBlockCustomDomains !== undefined) out.adBlockCustomDomains = normalized.adBlockCustomDomains;
  if (raw.dohMode !== undefined) out.dohMode = normalized.dohMode;
  if (raw.dohCustomUrl !== undefined) out.dohCustomUrl = normalized.dohCustomUrl;
  if (raw.tlsFragmentEnabled !== undefined) out.tlsFragmentEnabled = normalized.tlsFragmentEnabled;
  if (raw.tlsFragmentSize !== undefined) out.tlsFragmentSize = normalized.tlsFragmentSize;
  if (raw.stripTrackingParams !== undefined) out.stripTrackingParams = normalized.stripTrackingParams;
  if (raw.cnameUncloakEnabled !== undefined) out.cnameUncloakEnabled = normalized.cnameUncloakEnabled;
  if (raw.blockCookieBanners !== undefined) out.blockCookieBanners = normalized.blockCookieBanners;
  if (raw.httpsOnlyMode !== undefined) out.httpsOnlyMode = normalized.httpsOnlyMode;
  return out;
}

/**
 * Parses and validates a serialized ProfileTemplateRecord JSON string from SQLite.
 */
export function parseStoredTemplateJson(rawJson: string): ProfileTemplateRecord {
  const parsed: unknown = JSON.parse(rawJson);
  if (!isPlainRecord(parsed)) {
    throw new Error("Stored template payload must be a JSON object");
  }
  const id = assertSafeProfileId(parsed.id);
  const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
  if (name.length === 0 || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error("Stored template has invalid name");
  }
  const description =
    typeof parsed.description === "string" && parsed.description.trim().length > 0
      ? parsed.description.trim().slice(0, 500)
      : undefined;
  const os = parseOsType(parsed.os) ?? "windows";
  const countryCode =
    typeof parsed.countryCode === "string" && /^[A-Za-z]{2}$/.test(parsed.countryCode.trim())
      ? parsed.countryCode.trim().toUpperCase()
      : "US";
  const noiseStrategy = parseNoiseStrategy(parsed.noiseStrategy) ?? "zero-pixel-noise";

  const probe = createNyxiumProfilePreset({
    id: "tpl_stored_probe",
    name,
    os,
    countryCode,
    noiseStrategy,
    ...(typeof parsed.group === "string" ? { group: parsed.group } : {}),
  });
  const validated = parseProfilePayload({
    ...probe,
    ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
    ...(parsed.bookmarks !== undefined ? { bookmarks: parsed.bookmarks } : {}),
    policy: {
      ...probe.policy,
      ...(isPlainRecord(parsed.policy) ? parsed.policy : {}),
    },
  });

  const nowIso = new Date().toISOString();
  const createdAt = typeof parsed.createdAt === "string" ? parsed.createdAt : nowIso;
  const updatedAt = typeof parsed.updatedAt === "string" ? parsed.updatedAt : createdAt;

  return {
    id,
    name,
    ...(description !== undefined ? { description } : {}),
    os,
    countryCode,
    noiseStrategy,
    ...(validated.group !== undefined ? { group: validated.group } : {}),
    ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
    ...(validated.bookmarks !== undefined ? { bookmarks: validated.bookmarks } : {}),
    policy: validated.policy,
    createdAt,
    updatedAt,
  };
}

function clampPagination(opts: { limit?: number | undefined; offset?: number | undefined } = {}): {
  limit: number;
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
  return {
    limit: Math.min(MAX_PAGE_LIMIT, Math.max(1, rawLimit)),
    offset: Math.max(0, rawOffset),
  };
}

function normalizeHostPattern(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 253) {
    throw new Error("hostPattern must be 1..253 characters");
  }
  if (/[\s\x00-\x1f\x7f\/\\<>{};"'`]/.test(trimmed)) {
    throw new Error("Invalid characters in hostPattern");
  }
  return trimmed;
}

function normalizeCssSelector(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ZAPPER_SELECTOR_LEN) {
    throw new Error(`cssSelector must be 1..${MAX_ZAPPER_SELECTOR_LEN} characters`);
  }
  if (/[\x00-\x1f\x7f{}<>;]|\/\*|\*\//.test(trimmed)) {
    throw new Error("cssSelector contains forbidden characters");
  }
  return trimmed;
}

export class TemplateAndScriptStore {
  constructor(private readonly store: ProfileStore) {}

  saveTemplate(input: SaveTemplateInput): ProfileTemplateRecord {
    const id = input.id ? assertSafeProfileId(input.id) : `tpl_${crypto.randomBytes(6).toString("hex")}`;
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length === 0 || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("Template name must be 1..128 characters without control chars");
    }
    const description =
      typeof input.description === "string" && input.description.trim().length > 0
        ? input.description.trim().slice(0, 500)
        : undefined;
    const os: OsType =
      input.os === "macos" || input.os === "linux" ? input.os : "windows";
    const countryCode =
      typeof input.countryCode === "string" && /^[A-Za-z]{2}$/.test(input.countryCode.trim())
        ? input.countryCode.trim().toUpperCase()
        : "US";
    const noiseStrategy: NoiseStrategy =
      input.noiseStrategy === "noise-pro" || input.noiseStrategy === "noise-brave"
        ? input.noiseStrategy
        : "zero-pixel-noise";

    const probePreset = createNyxiumProfilePreset({
      id: "tpl_validate_probe",
      name,
      os,
      countryCode,
      noiseStrategy,
      ...(input.group ? { group: input.group } : {}),
    });
    const validatedProfile = parseProfilePayload({
      ...probePreset,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.bookmarks !== undefined ? { bookmarks: input.bookmarks } : {}),
      policy: {
        ...probePreset.policy,
        ...(input.policy ?? {}),
      },
    });

    const db = this.store.dbHandle();
    const existing = db
      .query("SELECT created_at FROM profile_templates WHERE id = ?1")
      .get(id) as { created_at: string } | null;
    const now = new Date().toISOString();
    const createdAt = existing?.created_at ?? now;

    const record: ProfileTemplateRecord = {
      id,
      name,
      ...(description !== undefined ? { description } : {}),
      os,
      countryCode,
      noiseStrategy,
      ...(validatedProfile.group !== undefined ? { group: validatedProfile.group } : {}),
      ...(validatedProfile.notes !== undefined ? { notes: validatedProfile.notes } : {}),
      ...(validatedProfile.bookmarks !== undefined
        ? { bookmarks: validatedProfile.bookmarks }
        : {}),
      policy: validatedProfile.policy,
      createdAt,
      updatedAt: now,
    };

    db.query(
      `INSERT INTO profile_templates (id, name, description, json_payload, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         json_payload = excluded.json_payload,
         updated_at = excluded.updated_at`
    ).run(id, name, description ?? null, JSON.stringify(record), createdAt, now);

    return record;
  }

  getTemplate(id: string): ProfileTemplateRecord | null {
    const safeId = assertSafeProfileId(id);
    const row = this.store
      .dbHandle()
      .query("SELECT * FROM profile_templates WHERE id = ?1")
      .get(safeId) as RawTemplateRow | null;
    if (!row) return null;
    return parseStoredTemplateJson(row.json_payload);
  }

  listTemplates(opts: { limit?: number | undefined; offset?: number | undefined } = {}): {
    items: ProfileTemplateRecord[];
    total: number;
    appliedLimit: number;
    offset: number;
  } {
    const { limit, offset } = clampPagination(opts);
    const db = this.store.dbHandle();
    const totalRow = db.query("SELECT COUNT(*) AS cnt FROM profile_templates").get() as {
      cnt: number;
    } | null;
    const rows = db
      .query("SELECT * FROM profile_templates ORDER BY updated_at DESC, id ASC LIMIT ?1 OFFSET ?2")
      .all(limit, offset) as RawTemplateRow[];
    return {
      items: rows.map((r) => parseStoredTemplateJson(r.json_payload)),
      total: totalRow?.cnt ?? 0,
      appliedLimit: limit,
      offset,
    };
  }

  deleteTemplate(id: string): boolean {
    const safeId = assertSafeProfileId(id);
    const info = this.store
      .dbHandle()
      .query("DELETE FROM profile_templates WHERE id = ?1")
      .run(safeId);
    return info.changes > 0;
  }

  createProfileFromTemplate(
    templateId: string,
    overrides: {
      id?: string | undefined;
      name?: string | undefined;
      customNo?: string | undefined;
      group?: string | undefined;
      proxy?: UpstreamProxy | undefined;
    } = {}
  ): NyxiumProfile {
    const tpl = this.getTemplate(templateId);
    if (!tpl) {
      throw new Error(`Template "${templateId}" not found`);
    }

    const id = overrides.id
      ? assertSafeProfileId(overrides.id)
      : generateSafeProfileId((cand) => this.store.hasProfileCaseInsensitive(cand));
    const name =
      typeof overrides.name === "string" && overrides.name.trim().length > 0
        ? overrides.name.trim()
        : `${tpl.name} (${id})`;
    const customNo =
      overrides.customNo !== undefined
        ? validateCustomNo(overrides.customNo)
        : this.store.nextCustomNo();
    const fingerprintSeed = generateUniqueFingerprintSeed(this.store.getAllFingerprintSeeds());

    const preset = createNyxiumProfilePreset({
      id,
      name,
      os: tpl.os,
      countryCode: tpl.countryCode,
      noiseStrategy: tpl.noiseStrategy,
      seed: String(fingerprintSeed),
      fingerprintSeed,
      ...(customNo !== undefined ? { customNo } : {}),
      ...(overrides.group ?? tpl.group ? { group: overrides.group ?? tpl.group } : {}),
      ...(overrides.proxy ? { proxy: overrides.proxy } : {}),
    });

    return this.store.upsertProfile(
      {
        ...preset,
        ...(tpl.notes !== undefined ? { notes: tpl.notes } : {}),
        ...(tpl.bookmarks !== undefined ? { bookmarks: tpl.bookmarks } : {}),
        policy: { ...tpl.policy },
      },
      "template_create"
    );
  }

  upsertUserScript(profileId: string, input: UpsertUserScriptInput): UserScriptRecord {
    const safeProfileId = assertSafeProfileId(profileId);
    if (!this.store.getProfile(safeProfileId)) {
      throw new Error(`Profile "${safeProfileId}" not found`);
    }
    const id = input.id ? assertSafeProfileId(input.id) : `us_${crypto.randomBytes(6).toString("hex")}`;
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length === 0 || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("UserScript name must be 1..128 characters without control chars");
    }
    const matchPattern = typeof input.matchPattern === "string" ? input.matchPattern.trim() : "";
    if (
      matchPattern.length === 0 ||
      matchPattern.length > 512 ||
      /[\x00-\x1f\x7f\s]/.test(matchPattern)
    ) {
      throw new Error("Invalid UserScript matchPattern");
    }
    const code = typeof input.code === "string" ? input.code : "";
    if (code.trim().length === 0) {
      throw new Error("UserScript code must not be empty");
    }
    if (Buffer.byteLength(code, "utf8") > MAX_USERSCRIPT_CODE_BYTES) {
      throw new Error(`UserScript code exceeds ${MAX_USERSCRIPT_CODE_BYTES} bytes limit`);
    }
    // Validate JS syntax up front so injected wrapper functions cannot break extension syntax.
    new vm.Script(code);

    const runAt: "document_start" | "document_idle" =
      input.runAt === "document_start" ? "document_start" : "document_idle";
    const enabled = input.enabled ?? true;

    const db = this.store.dbHandle();
    const existing = db
      .query("SELECT profile_id, created_at FROM profile_userscripts WHERE id = ?1")
      .get(id) as { profile_id: string; created_at: string } | null;
    if (existing && existing.profile_id !== safeProfileId) {
      throw new Error(`UserScript ID "${id}" belongs to another profile`);
    }
    const now = new Date().toISOString();
    const createdAt = existing?.created_at ?? now;

    db.query(
      `INSERT INTO profile_userscripts (
         id, profile_id, name, match_pattern, code, enabled, run_at, created_at, updated_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         match_pattern = excluded.match_pattern,
         code = excluded.code,
         enabled = excluded.enabled,
         run_at = excluded.run_at,
         updated_at = excluded.updated_at`
    ).run(id, safeProfileId, name, matchPattern, code, enabled ? 1 : 0, runAt, createdAt, now);

    return {
      id,
      profileId: safeProfileId,
      name,
      matchPattern,
      code,
      enabled,
      runAt,
      createdAt,
      updatedAt: now,
    };
  }

  listUserScripts(
    profileId: string,
    opts: { limit?: number | undefined; offset?: number | undefined } = {}
  ): {
    items: UserScriptRecord[];
    total: number;
    appliedLimit: number;
    offset: number;
  } {
    const safeProfileId = assertSafeProfileId(profileId);
    const { limit, offset } = clampPagination(opts);
    const db = this.store.dbHandle();
    const totalRow = db
      .query("SELECT COUNT(*) AS cnt FROM profile_userscripts WHERE profile_id = ?1")
      .get(safeProfileId) as { cnt: number } | null;
    const rows = db
      .query(
        "SELECT * FROM profile_userscripts WHERE profile_id = ?1 ORDER BY updated_at DESC, id ASC LIMIT ?2 OFFSET ?3"
      )
      .all(safeProfileId, limit, offset) as RawUserScriptRow[];

    return {
      items: rows.map((r) => ({
        id: r.id,
        profileId: r.profile_id,
        name: r.name,
        matchPattern: r.match_pattern,
        code: r.code,
        enabled: r.enabled === 1,
        runAt: r.run_at === "document_start" ? "document_start" : "document_idle",
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      total: totalRow?.cnt ?? 0,
      appliedLimit: limit,
      offset,
    };
  }

  deleteUserScript(profileId: string, scriptId: string): boolean {
    const safeProfileId = assertSafeProfileId(profileId);
    const safeScriptId = assertSafeProfileId(scriptId);
    const info = this.store
      .dbHandle()
      .query("DELETE FROM profile_userscripts WHERE id = ?1 AND profile_id = ?2")
      .run(safeScriptId, safeProfileId);
    return info.changes > 0;
  }

  addZapperRule(profileId: string, input: AddZapperRuleInput): ZapperRuleRecord {
    const safeProfileId = assertSafeProfileId(profileId);
    if (!this.store.getProfile(safeProfileId)) {
      throw new Error(`Profile "${safeProfileId}" not found`);
    }
    const id = input.id
      ? assertSafeProfileId(input.id)
      : `zap_${crypto.randomBytes(6).toString("hex")}`;
    const hostPattern = normalizeHostPattern(input.hostPattern);
    const cssSelector = normalizeCssSelector(input.cssSelector);
    const createdAt = new Date().toISOString();

    this.store
      .dbHandle()
      .query(
        `INSERT INTO zapper_rules (id, profile_id, host_pattern, css_selector, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)`
      )
      .run(id, safeProfileId, hostPattern, cssSelector, createdAt);

    return {
      id,
      profileId: safeProfileId,
      hostPattern,
      cssSelector,
      createdAt,
    };
  }

  listZapperRules(
    profileId: string,
    opts: { limit?: number | undefined; offset?: number | undefined } = {}
  ): {
    items: ZapperRuleRecord[];
    total: number;
    appliedLimit: number;
    offset: number;
  } {
    const safeProfileId = assertSafeProfileId(profileId);
    const { limit, offset } = clampPagination(opts);
    const db = this.store.dbHandle();
    const totalRow = db
      .query("SELECT COUNT(*) AS cnt FROM zapper_rules WHERE profile_id = ?1")
      .get(safeProfileId) as { cnt: number } | null;
    const rows = db
      .query(
        "SELECT * FROM zapper_rules WHERE profile_id = ?1 ORDER BY created_at DESC, id ASC LIMIT ?2 OFFSET ?3"
      )
      .all(safeProfileId, limit, offset) as RawZapperRuleRow[];

    return {
      items: rows.map((r) => ({
        id: r.id,
        profileId: r.profile_id,
        hostPattern: r.host_pattern,
        cssSelector: r.css_selector,
        createdAt: r.created_at,
      })),
      total: totalRow?.cnt ?? 0,
      appliedLimit: limit,
      offset,
    };
  }

  deleteZapperRule(profileId: string, ruleId: string): boolean {
    const safeProfileId = assertSafeProfileId(profileId);
    const safeRuleId = assertSafeProfileId(ruleId);
    const info = this.store
      .dbHandle()
      .query("DELETE FROM zapper_rules WHERE id = ?1 AND profile_id = ?2")
      .run(safeRuleId, safeProfileId);
    return info.changes > 0;
  }
}
