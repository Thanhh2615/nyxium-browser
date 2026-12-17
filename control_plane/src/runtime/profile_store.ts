import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";

import { validateProfileCoherence } from "../config/coherence_validator";
import { assertSafeProfileId } from "../config/profile_id";
import { parseProfilePayload, type NyxiumProfile } from "../config/profile_schema";

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;

export interface ListProfilesOptions {
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface ListProfilesPage {
  items: NyxiumProfile[];
  total: number;
  appliedLimit: number;
  offset: number;
}

export interface ProfileStoreOptions {
  allowPrivateProxyForTesting?: boolean | undefined;
}

export class ProfileStore {
  private readonly db: Database;
  private readonly allowPrivateProxyForTesting: boolean;

  constructor(dbPath: string, opts: ProfileStoreOptions = {}) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.allowPrivateProxyForTesting = Boolean(opts.allowPrivateProxyForTesting);
    this.db = new Database(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        json_payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profile_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        profile_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_profiles_updated ON profiles(updated_at DESC, id ASC);
    `);

    if (this.userVersion() < 2) {
      const migrateV2 = this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS proxy_pool (
            id TEXT PRIMARY KEY,
            protocol TEXT NOT NULL,
            host TEXT NOT NULL,
            port INTEGER NOT NULL,
            username TEXT,
            password TEXT,
            rotation_url TEXT,
            label TEXT,
            last_country TEXT,
            last_timezone TEXT,
            last_ip TEXT,
            last_latency_ms INTEGER,
            last_checked_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(protocol, host, port)
          );
          CREATE INDEX IF NOT EXISTS idx_proxy_pool_updated ON proxy_pool(updated_at DESC, id ASC);

          CREATE TABLE IF NOT EXISTS profile_templates (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            json_payload TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_templates_updated ON profile_templates(updated_at DESC, id ASC);

          CREATE TABLE IF NOT EXISTS profile_cookies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            profile_id TEXT NOT NULL,
            domain TEXT NOT NULL,
            name TEXT NOT NULL,
            value TEXT NOT NULL,
            path TEXT NOT NULL,
            secure INTEGER NOT NULL DEFAULT 0,
            http_only INTEGER NOT NULL DEFAULT 0,
            same_site TEXT,
            expires_at REAL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
            UNIQUE(profile_id, domain, path, name)
          );
          CREATE INDEX IF NOT EXISTS idx_profile_cookies_pid ON profile_cookies(profile_id, domain, name);

          CREATE TABLE IF NOT EXISTS profile_userscripts (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL,
            name TEXT NOT NULL,
            match_pattern TEXT NOT NULL,
            code TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            run_at TEXT NOT NULL DEFAULT 'document_idle',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_userscripts_pid ON profile_userscripts(profile_id, updated_at DESC, id ASC);

          CREATE TABLE IF NOT EXISTS zapper_rules (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL,
            host_pattern TEXT NOT NULL,
            css_selector TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_zapper_rules_pid ON zapper_rules(profile_id, created_at DESC, id ASC);

          PRAGMA user_version = 2;
        `);
      });
      migrateV2();
    }
  }

  dbHandle(): Database {
    return this.db;
  }

  userVersion(): number {
    const row = this.db.query("PRAGMA user_version;").get() as { user_version?: number } | null;
    return row?.user_version ?? 0;
  }

  journalMode(): string {
    const row = this.db.query("PRAGMA journal_mode;").get() as { journal_mode?: string } | null;
    return row?.journal_mode ?? "";
  }

  findCaseInsensitiveConflict(profileId: string): string | null {
    const safeId = assertSafeProfileId(profileId);
    const row = this.db
      .query("SELECT id FROM profiles WHERE LOWER(id) = LOWER(?1) AND id != ?2 LIMIT 1")
      .get(safeId, safeId) as { id: string } | null;
    return row?.id ?? null;
  }

  hasProfileCaseInsensitive(profileId: string): boolean {
    const safeId = assertSafeProfileId(profileId);
    const row = this.db
      .query("SELECT id FROM profiles WHERE LOWER(id) = LOWER(?1) LIMIT 1")
      .get(safeId) as { id: string } | null;
    return row !== null;
  }

  getAllFingerprintSeeds(): Set<number> {
    const rows = this.db
      .query("SELECT json_payload FROM profiles ORDER BY id ASC LIMIT 2000")
      .all() as Array<{
      json_payload: string;
    }>;
    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    const seeds = new Set<number>();
    for (const row of rows) {
      const parsed = parseProfilePayload(JSON.parse(row.json_payload), parseOpts);
      seeds.add(parsed.fingerprintSeed);
    }
    return seeds;
  }

  nextCustomNo(): string {
    const rows = this.db
      .query("SELECT json_payload FROM profiles ORDER BY id ASC LIMIT 2000")
      .all() as Array<{
      json_payload: string;
    }>;
    let maxNo = 0;
    for (const row of rows) {
      const obj = JSON.parse(row.json_payload) as { customNo?: unknown };
      if (typeof obj.customNo === "string" && /^\d{1,12}$/.test(obj.customNo)) {
        const val = Number(obj.customNo);
        if (Number.isSafeInteger(val) && val > maxNo) {
          maxNo = val;
        }
      }
    }
    return String(maxNo + 1);
  }

  upsertProfile(rawPayload: unknown, eventType = "upsert"): NyxiumProfile {
    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    const profile = parseProfilePayload(rawPayload, parseOpts);
    const conflictId = this.findCaseInsensitiveConflict(profile.id);
    if (conflictId !== null) {
      throw new Error(
        `Profile ID "${profile.id}" collides case-insensitively with existing profile "${conflictId}"`
      );
    }
    const coherence = validateProfileCoherence(profile);
    if (!coherence.valid) {
      const msg = coherence.findings
        .filter((f) => f.severity === "error")
        .map((f) => `${f.code}: ${f.message}`)
        .join("; ");
      throw new Error(`Coherence validation failed: ${msg}`);
    }

    const existingRow = this.db
      .query("SELECT json_payload FROM profiles WHERE id = ?1")
      .get(profile.id) as { json_payload: string } | null;
    const preservedCreatedAt = existingRow
      ? (parseProfilePayload(JSON.parse(existingRow.json_payload), parseOpts).createdAt)
      : profile.createdAt;

    const updatedAt = new Date().toISOString();
    const stored: NyxiumProfile = { ...profile, createdAt: preservedCreatedAt, updatedAt };
    const serialized = JSON.stringify(stored);

    const tx = this.db.transaction(() => {
      this.db
        .query(
          `INSERT INTO profiles (id, name, engine_version, json_payload, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             engine_version = excluded.engine_version,
             json_payload = excluded.json_payload,
             updated_at = excluded.updated_at`
        )
        .run(stored.id, stored.name, stored.engineVersion, serialized, updatedAt);

      this.db
        .query(
          `INSERT INTO profile_events (profile_id, event_type, detail, created_at)
           VALUES (?1, ?2, ?3, ?4)`
        )
        .run(stored.id, eventType, `os=${stored.fingerprint.os},noise=${stored.fingerprint.noiseStrategy}`, updatedAt);
    });
    tx();
    return stored;
  }

  getProfile(profileId: string): NyxiumProfile | null {
    const safeId = assertSafeProfileId(profileId);
    const row = this.db
      .query("SELECT json_payload FROM profiles WHERE id = ?1")
      .get(safeId) as { json_payload: string } | null;
    if (!row) return null;
    return parseProfilePayload(JSON.parse(row.json_payload), {
      allowPrivateProxyForTesting: this.allowPrivateProxyForTesting,
    });
  }

  deleteProfile(profileId: string): boolean {
    const safeId = assertSafeProfileId(profileId);
    const tx = this.db.transaction(() => {
      const info = this.db.query("DELETE FROM profiles WHERE id = ?1").run(safeId);
      return info.changes > 0;
    });
    return tx();
  }

  listProfiles(opts: ListProfilesOptions = {}): ListProfilesPage {
    const parseOptNum = (v: unknown): number | undefined => {
      if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
      if (typeof v === "string") {
        const t = v.trim();
        if (t.length === 0) return undefined;
        const n = Number(t);
        return Number.isFinite(n) ? n : undefined;
      }
      return undefined;
    };
    const rawLimit = parseOptNum(opts.limit);
    const rawOffset = parseOptNum(opts.offset);
    const safeLimit = rawLimit !== undefined ? Math.trunc(rawLimit) : DEFAULT_PAGE_LIMIT;
    const safeOffset = rawOffset !== undefined ? Math.trunc(rawOffset) : 0;
    const appliedLimit = Math.min(MAX_PAGE_LIMIT, Math.max(1, safeLimit));
    const offset = Math.max(0, safeOffset);

    const totalRow = this.db.query("SELECT COUNT(*) AS cnt FROM profiles").get() as {
      cnt: number;
    } | null;
    const rows = this.db
      .query(
        "SELECT json_payload FROM profiles ORDER BY updated_at DESC, id ASC LIMIT ?1 OFFSET ?2"
      )
      .all(appliedLimit, offset) as Array<{ json_payload: string }>;

    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    const items = rows.map((r) => parseProfilePayload(JSON.parse(r.json_payload), parseOpts));
    return {
      items,
      total: totalRow?.cnt ?? 0,
      appliedLimit,
      offset,
    };
  }

  close(): void {
    this.db.close();
  }
}
