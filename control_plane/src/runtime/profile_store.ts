import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";

import { validateProfileCoherence } from "../config/coherence_validator";
import { assertSafeProfileId } from "../config/profile_id";
import { parseProfilePayload, type NyxiumProfile } from "../config/profile_schema";

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;
export const MAX_UI_PAGE_LIMIT = 200;

export interface ListProfilesOptions {
  limit?: number | undefined;
  offset?: number | undefined;
  /** Allows the dashboard to request pages up to MAX_UI_PAGE_LIMIT (200) while default API stays <= 50. */
  maxLimit?: number | undefined;
  group?: string | undefined;
  folderId?: string | undefined;
  folderIds?: readonly string[] | undefined;
  query?: string | undefined;
  tag?: string | undefined;
  browserRuntime?: string | undefined;
}

export interface ListProfilesPage {
  items: NyxiumProfile[];
  total: number;
  appliedLimit: number;
  offset: number;
}

export type ProfileTrashMutation = "changed" | "unchanged" | "missing";

export class ProfileInTrashError extends Error {
  constructor(profileId: string) {
    super(`Hồ sơ "${profileId}" đang trong Thùng rác`);
  }
}

export interface TrashedProfileView {
  id: string;
  name: string;
  group?: string | undefined;
  trashedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveProfilePage(opts: ListProfilesOptions) {
  const parseNumber = (value: unknown) => {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : undefined;
  };
  const requestedMax = parseNumber(opts.maxLimit) ?? MAX_PAGE_LIMIT;
  const cap = Math.min(MAX_UI_PAGE_LIMIT, Math.max(1, requestedMax));
  return {
    appliedLimit: Math.min(cap, Math.max(1, parseNumber(opts.limit) ?? DEFAULT_PAGE_LIMIT)),
    offset: Math.max(0, parseNumber(opts.offset) ?? 0),
  };
}

export interface ProfileStoreOptions {
  allowPrivateProxyForTesting?: boolean | undefined;
}

const PROXY_POOL_TABLE_DDL = `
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
`;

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
    try {
      this.initSchema();
    } catch (err) {
      this.db.close();
      throw err;
    }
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
          ${PROXY_POOL_TABLE_DDL}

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
    if (this.userVersion() < 3) {
      this.db.transaction(() => {
        this.db.exec(`
          ALTER TABLE profiles ADD COLUMN trashed_at TEXT;
          CREATE INDEX idx_profiles_trash ON profiles(trashed_at DESC, id ASC);
          PRAGMA user_version = 3;
        `);
      })();
    }
    if (this.userVersion() < 4) {
      this.db.transaction(() => {
        this.db.exec(`
          ALTER TABLE profiles ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE profiles ADD COLUMN folder_id TEXT;
          CREATE INDEX idx_profiles_folder ON profiles(folder_id, updated_at DESC);

          CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
            color TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          CREATE INDEX idx_folders_parent ON folders(parent_id, name ASC);

          CREATE TABLE IF NOT EXISTS registered_groups (
            name TEXT PRIMARY KEY,
            created_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS extensions (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'chromium',
            source TEXT NOT NULL DEFAULT 'archive',
            version TEXT,
            load_path TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS profile_extensions (
            profile_id TEXT NOT NULL,
            extension_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY(profile_id, extension_id),
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
            FOREIGN KEY(extension_id) REFERENCES extensions(id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS agent_secrets (
            name TEXT PRIMARY KEY,
            value_encrypted TEXT NOT NULL,
            description TEXT,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS workspace_members (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT,
            role TEXT NOT NULL DEFAULT 'viewer',
            status TEXT NOT NULL DEFAULT 'active',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS workspace_grants (
            member_id TEXT NOT NULL,
            folder_id TEXT,
            profile_id TEXT,
            permission TEXT NOT NULL DEFAULT 'view',
            created_at TEXT NOT NULL,
            PRIMARY KEY(member_id, folder_id, profile_id),
            FOREIGN KEY(member_id) REFERENCES workspace_members(id) ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS api_keys (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            prefix TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            scopes TEXT NOT NULL DEFAULT 'local-api',
            created_at TEXT NOT NULL,
            last_used_at TEXT,
            revoked_at TEXT
          );

          CREATE TABLE IF NOT EXISTS scripts (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            language TEXT NOT NULL,
            source TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 1,
            author TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS script_runs (
            id TEXT PRIMARY KEY,
            script_id TEXT NOT NULL,
            script_name TEXT NOT NULL,
            status TEXT NOT NULL,
            profiles_json TEXT NOT NULL,
            log_text TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            finished_at TEXT
          );
          CREATE INDEX IF NOT EXISTS idx_script_runs_created ON script_runs(created_at DESC);

          CREATE TABLE IF NOT EXISTS on_open_scripts (
            profile_id TEXT PRIMARY KEY,
            script_id TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
          );

          PRAGMA user_version = 4;
        `);
      })();
    }
    if (this.userVersion() < 5) {
      const hasProxyPool = Boolean(
        this.db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'proxy_pool'").get()
      );
      const hasCol = (table: string, col: string): boolean => {
        const cols = this.db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        return cols.some((c) => c.name === col);
      };
      this.db.transaction(() => {
        if (!hasProxyPool) {
          this.db.exec(PROXY_POOL_TABLE_DDL);
        }
        if (!hasCol("proxy_pool", "mark")) {
          this.db.exec("ALTER TABLE proxy_pool ADD COLUMN mark TEXT NOT NULL DEFAULT 'untested';");
        }
        if (!hasCol("proxy_pool", "change_ip_url")) {
          this.db.exec("ALTER TABLE proxy_pool ADD COLUMN change_ip_url TEXT;");
        }
        if (!hasCol("proxy_pool", "dismissed_country")) {
          this.db.exec("ALTER TABLE proxy_pool ADD COLUMN dismissed_country TEXT;");
        }
        if (!hasCol("proxy_pool", "last_detail_json")) {
          this.db.exec("ALTER TABLE proxy_pool ADD COLUMN last_detail_json TEXT;");
        }
        if (!hasCol("script_runs", "trigger_type")) {
          this.db.exec("ALTER TABLE script_runs ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'manual';");
        }
        if (!hasCol("script_runs", "schedule_id")) {
          this.db.exec("ALTER TABLE script_runs ADD COLUMN schedule_id TEXT;");
        }
        this.db.exec("PRAGMA user_version = 5;");
      })();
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
      .query(
        "SELECT json_extract(json_payload, '$.fingerprintSeed') AS fp_seed, id, json_extract(json_payload, '$.seed') AS raw_seed FROM profiles"
      )
      .all() as Array<{ fp_seed: unknown; id: string; raw_seed: unknown }>;
    const seeds = new Set<number>();
    for (const row of rows) {
      if (typeof row.fp_seed === "number" && Number.isInteger(row.fp_seed) && row.fp_seed > 0) {
        seeds.add(row.fp_seed);
      } else {
        const parsed = parseProfilePayload(
          JSON.parse(
            (this.db.query("SELECT json_payload FROM profiles WHERE id = ?1").get(row.id) as { json_payload: string })
              .json_payload
          ),
          { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting }
        );
        seeds.add(parsed.fingerprintSeed);
      }
    }
    return seeds;
  }

  nextCustomNo(): string {
    const row = this.db
      .query(
        "SELECT MAX(CAST(json_extract(json_payload, '$.customNo') AS INTEGER)) AS max_no FROM profiles WHERE json_extract(json_payload, '$.customNo') GLOB '[0-9]*' AND LENGTH(json_extract(json_payload, '$.customNo')) <= 12"
      )
      .get() as { max_no: number | null } | null;
    const maxNo =
      row && typeof row.max_no === "number" && Number.isSafeInteger(row.max_no) && row.max_no > 0
        ? row.max_no
        : 0;
    return String(maxNo + 1);
  }

  countProfiles(opts?: { includeTrashed?: boolean }): number {
    const whereClause = opts?.includeTrashed ? "" : "WHERE trashed_at IS NULL";
    const row = this.db
      .query(`SELECT COUNT(*) AS cnt FROM profiles ${whereClause}`)
      .get() as { cnt: number } | null;
    return row?.cnt ?? 0;
  }

  upsertProfile(rawPayload: unknown, eventType = "upsert"): NyxiumProfile {
    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    const profile = parseProfilePayload(rawPayload, parseOpts);
    const coherence = validateProfileCoherence(profile);
    if (!coherence.valid) {
      const msg = coherence.findings
        .filter((f) => f.severity === "error")
        .map((f) => `${f.code}: ${f.message}`)
        .join("; ");
      throw new Error(`Coherence validation failed: ${msg}`);
    }

    return this.db.transaction(() => {
      if (this.db.query("SELECT 1 FROM profiles WHERE LOWER(id) = LOWER(?1) AND trashed_at IS NOT NULL").get(profile.id)) {
        throw new ProfileInTrashError(profile.id);
      }
      const conflictId = this.findCaseInsensitiveConflict(profile.id);
      if (conflictId !== null) {
        throw new Error(`Profile ID "${profile.id}" collides case-insensitively with existing profile "${conflictId}"`);
      }
      const existingRow = this.db.query("SELECT json_payload, version FROM profiles WHERE id = ?1")
        .get(profile.id) as { json_payload: string; version: number } | null;
      const createdAt = existingRow ? parseProfilePayload(JSON.parse(existingRow.json_payload), parseOpts).createdAt : profile.createdAt;
      const updatedAt = new Date().toISOString();
      const nextVersion = existingRow ? Math.max(1, existingRow.version) + 1 : 1;
      const stored: NyxiumProfile = { ...profile, createdAt, updatedAt, revision: nextVersion };
      const serialized = JSON.stringify(stored);
      this.db
        .query(
          `INSERT INTO profiles (id, name, engine_version, json_payload, updated_at, version, folder_id)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             engine_version = excluded.engine_version,
             json_payload = excluded.json_payload,
             updated_at = excluded.updated_at,
             version = excluded.version,
             folder_id = excluded.folder_id`
        )
        .run(stored.id, stored.name, stored.engineVersion, serialized, updatedAt, nextVersion, stored.folderId ?? null);

      this.db
        .query(
          `INSERT INTO profile_events (profile_id, event_type, detail, created_at)
           VALUES (?1, ?2, ?3, ?4)`
        )
        .run(stored.id, eventType, `os=${stored.fingerprint.os},noise=${stored.fingerprint.noiseStrategy}`, updatedAt);
      return stored;
    })();
  }

  getProfile(profileId: string): NyxiumProfile | null {
    const safeId = assertSafeProfileId(profileId);
    const row = this.db
      .query("SELECT json_payload FROM profiles WHERE id = ?1 AND trashed_at IS NULL")
      .get(safeId) as { json_payload: string } | null;
    if (!row) return null;
    return parseProfilePayload(JSON.parse(row.json_payload), {
      allowPrivateProxyForTesting: this.allowPrivateProxyForTesting,
    });
  }

  deleteProfile(profileId: string): boolean {
    const safeId = assertSafeProfileId(profileId);
    const tx = this.db.transaction(() => {
      const info = this.db.query("DELETE FROM profiles WHERE id = ?1 AND trashed_at IS NULL").run(safeId);
      return info.changes > 0;
    });
    return tx();
  }

  purgeProfile(profileId: string): boolean {
    const safeId = assertSafeProfileId(profileId);
    const info = this.db.query("DELETE FROM profiles WHERE id = ?1 AND trashed_at IS NOT NULL").run(safeId);
    return info.changes > 0;
  }

  registerGroup(name: string): void {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 64 || /[\x00-\x1f\x7f]/.test(trimmed)) {
      throw new Error("Invalid group name");
    }
    this.db.query(
      "INSERT OR IGNORE INTO registered_groups (name, created_at) VALUES (?1, ?2)"
    ).run(trimmed, new Date().toISOString());
  }

  listGroups(): string[] {
    const rows = this.db
      .query(
        `SELECT DISTINCT group_name FROM (
           SELECT name AS group_name FROM registered_groups
           UNION
           SELECT json_extract(json_payload, '$.group') AS group_name FROM profiles WHERE trashed_at IS NULL
         ) WHERE group_name IS NOT NULL AND TRIM(group_name) != '' ORDER BY group_name ASC LIMIT 500`
      )
      .all() as Array<{ group_name: string }>;
    return rows.map((row) => row.group_name);
  }

  moveActiveProfilesToFolder(
    ids: readonly string[],
    folderId: string | undefined,
    groupName?: string | undefined
  ): { updated: number; unchanged: number } | null {
    const safeIds = ids.map((id) => assertSafeProfileId(id));
    if (safeIds.length === 0 || new Set(safeIds.map((id) => id.toLowerCase())).size !== safeIds.length) {
      throw new Error("Danh sách ID hồ sơ không hợp lệ hoặc bị trùng lặp");
    }
    const find = this.db.query("SELECT json_payload, version FROM profiles WHERE id = ?1 AND trashed_at IS NULL");
    const save = this.db.query(
      "UPDATE profiles SET json_payload = ?1, updated_at = ?2, version = ?3, folder_id = ?4 WHERE id = ?5 AND trashed_at IS NULL"
    );
    return this.db.transaction(() => {
      const rows = safeIds.map((id) => find.get(id) as { json_payload: string; version: number } | null);
      if (rows.some((row) => row === null)) return null;
      const now = new Date().toISOString();
      let updated = 0;
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const id = safeIds[i];
        if (!row || !id) continue;
        const parsed: unknown = JSON.parse(row.json_payload);
        if (!isRecord(parsed)) throw new Error(`Stored profile payload for "${id}" is invalid`);
        const nextFolder = folderId ?? undefined;
        const nextGroup = groupName !== undefined ? groupName : parsed.group;
        if (parsed.folderId === nextFolder && parsed.group === nextGroup) continue;
        const nextVersion = Math.max(1, row.version) + 1;
        const payload: Record<string, unknown> = { ...parsed, group: nextGroup, folderId: nextFolder, updatedAt: now, revision: nextVersion };
        if (nextGroup === undefined) delete payload.group;
        if (nextFolder === undefined) delete payload.folderId;
        save.run(JSON.stringify(payload), now, nextVersion, nextFolder ?? null, id);
        updated += 1;
      }
      return { updated, unchanged: safeIds.length - updated };
    })();
  }

  moveActiveProfilesToGroup(ids: readonly string[], group: string | undefined): { updated: number; unchanged: number } | null {
    const safeIds = ids.map((id) => assertSafeProfileId(id));
    if (safeIds.length === 0 || new Set(safeIds.map((id) => id.toLowerCase())).size !== safeIds.length) {
      throw new Error("Danh sách ID hồ sơ không hợp lệ hoặc bị trùng lặp");
    }
    const find = this.db.query(
      "SELECT json_payload, version FROM profiles WHERE id = ?1 AND trashed_at IS NULL"
    );
    const save = this.db.query(
      "UPDATE profiles SET json_payload = ?1, updated_at = ?2, version = ?3 WHERE id = ?4 AND trashed_at IS NULL"
    );
    return this.db.transaction(() => {
      const rows = safeIds.map((id) => find.get(id) as { json_payload: string; version: number } | null);
      if (rows.some((row) => row === null)) return null;
      const now = new Date().toISOString();
      const changes = rows.flatMap((row, index) => {
        const id = safeIds[index];
        if (!row || id === undefined) return [];
        const parsed: unknown = JSON.parse(row.json_payload);
        if (!isRecord(parsed)) {
          throw new Error(`Stored profile payload for "${id}" is invalid`);
        }
        if (parsed.group === group) return [];
        const nextVersion = Math.max(1, Number(row.version ?? 1)) + 1;
        return [
          save.run(
            JSON.stringify({ ...parsed, group, updatedAt: now, revision: nextVersion }),
            now,
            nextVersion,
            id
          ).changes,
        ];
      });
      return { updated: changes.length, unchanged: safeIds.length - changes.length };
    })();
  }

  hasStoredProfiles(): boolean {
    return this.db.query("SELECT 1 FROM profiles LIMIT 1").get() !== null;
  }

  trashProfile(profileId: string): ProfileTrashMutation {
    return this.setProfileTrashState(profileId, true);
  }

  restoreProfile(profileId: string): ProfileTrashMutation {
    return this.setProfileTrashState(profileId, false);
  }

  private setProfileTrashState(profileId: string, inTrash: boolean): ProfileTrashMutation {
    const safeId = assertSafeProfileId(profileId);
    return this.db.transaction(() => {
      const row = this.db.query("SELECT trashed_at FROM profiles WHERE id = ?1").get(safeId) as
        { trashed_at: string | null } | null;
      if (!row) return "missing";
      if ((row.trashed_at !== null) === inTrash) return "unchanged";
      const now = new Date().toISOString();
      this.db.query("UPDATE profiles SET trashed_at = ?1 WHERE id = ?2").run(inTrash ? now : null, safeId);
      this.db.query("INSERT INTO profile_events (profile_id, event_type, detail, created_at) VALUES (?1, ?2, '', ?3)")
        .run(safeId, inTrash ? "trash" : "restore", now);
      return "changed";
    })();
  }

  listTrashedProfiles(opts: ListProfilesOptions = {}) {
    const { appliedLimit, offset } = resolveProfilePage(opts);
    const total = this.db.query("SELECT COUNT(*) AS cnt FROM profiles WHERE trashed_at IS NOT NULL").get() as { cnt: number };
    const items = this.db.query(`
      SELECT id, name, json_extract(json_payload, '$.group') AS groupName, trashed_at AS trashedAt
      FROM profiles WHERE trashed_at IS NOT NULL ORDER BY trashed_at DESC, id ASC LIMIT ?1 OFFSET ?2
    `).all(appliedLimit, offset) as Array<{ id: string; name: string; groupName: string | null; trashedAt: string }>;
    return { appliedLimit, offset, total: total.cnt, items: items.map(({ id, name, groupName, trashedAt }): TrashedProfileView => ({
      id, name, trashedAt, ...(groupName === null ? {} : { group: groupName }),
    })) };
  }

  listProfiles(opts: ListProfilesOptions = {}): ListProfilesPage {
    const { appliedLimit, offset } = resolveProfilePage(opts);
    const clauses: string[] = ["trashed_at IS NULL"];
    const args: Array<string | number> = [];
    if (typeof opts.group === "string" && opts.group.trim().length > 0) {
      clauses.push("json_extract(json_payload, '$.group') = ?");
      args.push(opts.group.trim());
    }
    const folderFilter = [
      ...(opts.folderId ? [opts.folderId] : []),
      ...(opts.folderIds ?? []),
    ].filter((id) => typeof id === "string" && id.trim().length > 0);
    if (folderFilter.length > 0) {
      const placeholders = folderFilter.map(() => "?").join(", ");
      clauses.push(`(folder_id IN (${placeholders}) OR json_extract(json_payload, '$.folderId') IN (${placeholders}))`);
      args.push(...folderFilter, ...folderFilter);
    }
    if (typeof opts.tag === "string" && opts.tag.trim().length > 0) {
      clauses.push("EXISTS (SELECT 1 FROM json_each(json_payload, '$.tags') WHERE json_each.value = ?)");
      args.push(opts.tag.trim());
    }
    if (typeof opts.browserRuntime === "string" && opts.browserRuntime.trim().length > 0) {
      clauses.push("COALESCE(json_extract(json_payload, '$.browserRuntime'), 'nyxium') = ?");
      args.push(opts.browserRuntime.trim());
    }
    if (typeof opts.query === "string" && opts.query.trim().length > 0) {
      const like = `%${opts.query.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(id) LIKE ? OR LOWER(name) LIKE ? OR LOWER(COALESCE(json_extract(json_payload, '$.group'), '')) LIKE ? OR LOWER(COALESCE(json_extract(json_payload, '$.notes'), '')) LIKE ? OR LOWER(COALESCE(json_extract(json_payload, '$.username'), '')) LIKE ?)"
      );
      args.push(like, like, like, like, like);
    }
    const whereSql = clauses.join(" AND ");
    const totalRow = this.db.query(`SELECT COUNT(*) AS cnt FROM profiles WHERE ${whereSql}`).get(...args) as {
      cnt: number;
    } | null;
    const rows = this.db
      .query(
        `SELECT json_payload FROM profiles WHERE ${whereSql} ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`
      )
      .all(...args, appliedLimit, offset) as Array<{ json_payload: string }>;

    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    const items = rows.map((r) => parseProfilePayload(JSON.parse(r.json_payload), parseOpts));
    return {
      items,
      total: totalRow?.cnt ?? 0,
      appliedLimit,
      offset,
    };
  }

  listAllProfilesForExport(): NyxiumProfile[] {
    const rows = this.db
      .query("SELECT json_payload FROM profiles WHERE trashed_at IS NULL ORDER BY updated_at DESC, id ASC LIMIT 10000")
      .all() as Array<{ json_payload: string }>;
    const parseOpts = { allowPrivateProxyForTesting: this.allowPrivateProxyForTesting };
    return rows.map((row) => parseProfilePayload(JSON.parse(row.json_payload), parseOpts));
  }

  close(): void {
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // ignore if database is readonly or already finalized
    }
    this.db.close();
  }
}
