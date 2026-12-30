import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { decryptSecretValue, encryptSecretValue } from "./secret_crypto";
import type { ProfileStore } from "./profile_store";

export type AppMode = "local" | "cloud";
export type UiLanguage = "vi" | "en" | "ru" | "zh-CN" | "zh-TW";

export interface StorageConfig {
  dbPath: string;
  profilesDir: string;
  updatedAt?: string;
}

export interface CloudSettings {
  endpoint: string;
  workspaceId: string;
  email: string;
  signedIn: boolean;
  tokenEncrypted?: string;
  lastSyncAt?: string;
}

export interface PublicSettings {
  mode: AppMode;
  language: UiLanguage;
  theme: "dark" | "light";
  general: {
    language: UiLanguage;
    theme: "dark" | "light";
    startMinimized: boolean;
    minimizeToTray: boolean;
    confirmOnExit: boolean;
  };
  account: {
    displayName: string;
    email: string;
  };
  workspace: {
    id: string;
    name: string;
    plan: string;
  };
  cloud: {
    endpoint: string;
    workspaceId: string;
    email: string;
    signedIn: boolean;
    lastSyncAt?: string;
  };
  developer: {
    mcpEnabled: boolean;
    localApiEnabled: boolean;
    cloudSyncEnabled: boolean;
    autoCheckUpdates: boolean;
  };
  storage: {
    dbPath: string;
    profilesDir: string;
  };
}

const VALID_LANGUAGES: readonly UiLanguage[] = ["vi", "en", "ru", "zh-CN", "zh-TW"];

export function readStorageConfig(defaultDataRoot: string): StorageConfig {
  const configPath = path.join(defaultDataRoot, "storage.json");
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8")) as Partial<StorageConfig>;
      if (
        typeof parsed.dbPath === "string" &&
        parsed.dbPath.trim().length > 0 &&
        typeof parsed.profilesDir === "string" &&
        parsed.profilesDir.trim().length > 0
      ) {
        return {
          dbPath: parsed.dbPath,
          profilesDir: parsed.profilesDir,
          ...(typeof parsed.updatedAt === "string" ? { updatedAt: parsed.updatedAt } : {}),
        };
      }
    }
  } catch {
    // Fall back to defaults when storage.json is unreadable.
  }
  return {
    dbPath: path.join(defaultDataRoot, "nyxium_profiles.sqlite"),
    profilesDir: path.join(defaultDataRoot, "Profiles"),
  };
}

export function writeStorageConfig(defaultDataRoot: string, config: StorageConfig): void {
  const configPath = path.join(defaultDataRoot, "storage.json");
  fs.mkdirSync(defaultDataRoot, { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify({ ...config, updatedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

export class ApiKeyStore {
  constructor(private readonly store: ProfileStore) {}

  list(): ApiKeyRecord[] {
    const rows = this.store.dbHandle()
      .query("SELECT id, name, prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys ORDER BY created_at DESC LIMIT 200")
      .all() as Array<{
      id: string;
      name: string;
      prefix: string;
      scopes: string;
      created_at: string;
      last_used_at: string | null;
      revoked_at: string | null;
    }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scopes: row.scopes.split(",").map((s) => s.trim()).filter(Boolean),
      createdAt: row.created_at,
      ...(row.last_used_at ? { lastUsedAt: row.last_used_at } : {}),
      ...(row.revoked_at ? { revokedAt: row.revoked_at } : {}),
    }));
  }

  hasActiveKeyForScope(scope: string): boolean {
    const rows = this.store.dbHandle()
      .query("SELECT scopes FROM api_keys WHERE revoked_at IS NULL")
      .all() as Array<{ scopes: string }>;
    for (const row of rows) {
      const scopes = row.scopes.split(",").map((s) => s.trim()).filter(Boolean);
      if (scopes.includes("*") || scopes.includes(scope)) return true;
    }
    return false;
  }

  create(nameRaw: string, scopes: readonly string[] = ["local-api"]): { key: string; record: ApiKeyRecord } {
    const name = nameRaw.trim();
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
      throw new Error("API key name must be 1..80 characters");
    }
    const normalizedScopes = [...new Set(scopes.map((s) => s.trim()).filter((s) => /^[a-z0-9:_-]{1,32}$/i.test(s)))];
    if (normalizedScopes.length === 0) normalizedScopes.push("local-api");
    const key = `nyx_${crypto.randomBytes(24).toString("base64url")}`;
    const id = `key_${crypto.randomBytes(6).toString("hex")}`;
    const prefix = key.slice(0, 10);
    const hash = crypto.createHash("sha256").update(key).digest("hex");
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        "INSERT INTO api_keys (id, name, prefix, key_hash, scopes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
      )
      .run(id, name, prefix, hash, normalizedScopes.join(","), now);
    const record: ApiKeyRecord = {
      id,
      name,
      prefix,
      scopes: normalizedScopes,
      createdAt: now,
    };
    return { key, record };
  }

  verify(rawKey: string, requiredScope?: string): ApiKeyRecord | null {
    const trimmed = rawKey.trim();
    if (!trimmed) return null;
    const hash = crypto.createHash("sha256").update(trimmed).digest("hex");
    const row = this.store.dbHandle()
      .query(
        "SELECT id, name, prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys WHERE key_hash = ?1 AND revoked_at IS NULL"
      )
      .get(hash) as {
      id: string;
      name: string;
      prefix: string;
      scopes: string;
      created_at: string;
      last_used_at: string | null;
      revoked_at: string | null;
    } | null;
    if (!row) return null;
    const scopes = row.scopes.split(",").map((s) => s.trim()).filter(Boolean);
    if (requiredScope && !scopes.includes(requiredScope) && !scopes.includes("*")) {
      return null;
    }
    const now = new Date().toISOString();
    this.store.dbHandle().query("UPDATE api_keys SET last_used_at = ?1 WHERE id = ?2").run(now, row.id);
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scopes,
      createdAt: row.created_at,
      lastUsedAt: now,
    };
  }

  revoke(id: string): boolean {
    const info = this.store.dbHandle()
      .query("UPDATE api_keys SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL")
      .run(new Date().toISOString(), id);
    return info.changes > 0;
  }

  delete(id: string): boolean {
    return this.store.dbHandle().query("DELETE FROM api_keys WHERE id = ?1").run(id).changes > 0;
  }
}

export interface SettingsStoreOptions {
  defaultDataRoot: string;
  secretKeyPath: string;
  initialStorage: StorageConfig;
}

export class SettingsStore {
  constructor(
    private readonly store: ProfileStore,
    private readonly opts: SettingsStoreOptions
  ) {}

  private readJson<T>(key: string, fallback: T): T {
    const row = this.store.dbHandle()
      .query("SELECT value FROM settings WHERE key = ?1")
      .get(key) as { value: string } | null;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(key: string, value: unknown): void {
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), now);
  }

  getMode(): AppMode {
    const value = this.readJson<AppMode>("mode", "local");
    return value === "cloud" ? "cloud" : "local";
  }

  setMode(mode: AppMode): void {
    if (mode !== "local" && mode !== "cloud") throw new Error("Mode must be local or cloud");
    this.writeJson("mode", mode);
  }

  getLanguage(): UiLanguage {
    const value = this.readJson<UiLanguage>("language", "vi");
    return VALID_LANGUAGES.includes(value) ? value : "vi";
  }

  setLanguage(language: string): UiLanguage {
    if (!VALID_LANGUAGES.includes(language as UiLanguage)) {
      throw new Error(`Unsupported language: ${language}`);
    }
    this.writeJson("language", language);
    return language as UiLanguage;
  }

  getPublicSettings(): PublicSettings {
    const general = this.readJson("general", {
      language: this.getLanguage(),
      theme: "dark",
      startMinimized: false,
      minimizeToTray: true,
      confirmOnExit: true,
    });
    const account = this.readJson("account", { displayName: "", email: "" });
    const workspace = this.readJson("workspace", {
      id: `ws_${crypto.createHash("sha256").update(this.opts.defaultDataRoot).digest("hex").slice(0, 10)}`,
      name: "Local Workspace",
      plan: "local",
    });
    const cloud = this.readJson<CloudSettings>("cloud", {
      endpoint: "",
      workspaceId: workspace.id,
      email: account.email ?? "",
      signedIn: false,
    });
    const developer = this.readJson("developer", {
      mcpEnabled: true,
      localApiEnabled: true,
      cloudSyncEnabled: false,
      autoCheckUpdates: true,
    });
    return {
      mode: this.getMode(),
      language: VALID_LANGUAGES.includes(general.language) ? general.language : this.getLanguage(),
      theme: general.theme === "light" ? "light" : "dark",
      general: {
        language: VALID_LANGUAGES.includes(general.language) ? general.language : this.getLanguage(),
        theme: general.theme === "light" ? "light" : "dark",
        startMinimized: Boolean(general.startMinimized),
        minimizeToTray: general.minimizeToTray !== false,
        confirmOnExit: general.confirmOnExit !== false,
      },
      account: {
        displayName: typeof account.displayName === "string" ? account.displayName : "",
        email: typeof account.email === "string" ? account.email : "",
      },
      workspace: {
        id: typeof workspace.id === "string" ? workspace.id : "",
        name: typeof workspace.name === "string" ? workspace.name : "Local Workspace",
        plan: typeof workspace.plan === "string" ? workspace.plan : "local",
      },
      cloud: {
        endpoint: typeof cloud.endpoint === "string" ? cloud.endpoint : "",
        workspaceId: typeof cloud.workspaceId === "string" ? cloud.workspaceId : workspace.id,
        email: typeof cloud.email === "string" ? cloud.email : "",
        signedIn: Boolean(cloud.signedIn),
        ...(cloud.lastSyncAt ? { lastSyncAt: cloud.lastSyncAt } : {}),
      },
      developer: {
        mcpEnabled: developer.mcpEnabled !== false,
        localApiEnabled: developer.localApiEnabled !== false,
        cloudSyncEnabled: Boolean(developer.cloudSyncEnabled),
        autoCheckUpdates: developer.autoCheckUpdates !== false,
      },
      storage: {
        dbPath: this.opts.initialStorage.dbPath,
        profilesDir: this.opts.initialStorage.profilesDir,
      },
    };
  }

  updateGeneral(patch: Record<string, unknown>): PublicSettings {
    const current = this.getPublicSettings();
    const next = {
      language: patch.language !== undefined ? String(patch.language) : current.general.language,
      theme: patch.theme === "light" || patch.theme === "dark" ? patch.theme : current.general.theme,
      startMinimized:
        patch.startMinimized === undefined ? current.general.startMinimized : Boolean(patch.startMinimized),
      minimizeToTray:
        patch.minimizeToTray === undefined ? current.general.minimizeToTray : Boolean(patch.minimizeToTray),
      confirmOnExit:
        patch.confirmOnExit === undefined ? current.general.confirmOnExit : Boolean(patch.confirmOnExit),
    };
    if (!VALID_LANGUAGES.includes(next.language as UiLanguage)) {
      throw new Error(`Unsupported language: ${next.language}`);
    }
    this.writeJson("general", next);
    this.writeJson("language", next.language);
    return this.getPublicSettings();
  }

  updateAccount(patch: { displayName?: unknown; email?: unknown }): PublicSettings {
    const current = this.getPublicSettings();
    const displayName =
      patch.displayName === undefined ? current.account.displayName : String(patch.displayName).trim().slice(0, 80);
    const email = patch.email === undefined ? current.account.email : String(patch.email).trim().slice(0, 160);
    this.writeJson("account", { displayName, email });
    return this.getPublicSettings();
  }

  updateWorkspace(patch: { name?: unknown; plan?: unknown }): PublicSettings {
    const current = this.getPublicSettings();
    const name = patch.name === undefined ? current.workspace.name : String(patch.name).trim().slice(0, 80);
    if (!name) throw new Error("Workspace name is required");
    const plan = patch.plan === undefined ? current.workspace.plan : String(patch.plan).trim().slice(0, 32);
    this.writeJson("workspace", { ...current.workspace, name, plan });
    return this.getPublicSettings();
  }

  updateDeveloper(patch: Record<string, unknown>): PublicSettings {
    const current = this.getPublicSettings();
    const next = {
      mcpEnabled: patch.mcpEnabled === undefined ? current.developer.mcpEnabled : Boolean(patch.mcpEnabled),
      localApiEnabled:
        patch.localApiEnabled === undefined ? current.developer.localApiEnabled : Boolean(patch.localApiEnabled),
      cloudSyncEnabled:
        patch.cloudSyncEnabled === undefined ? current.developer.cloudSyncEnabled : Boolean(patch.cloudSyncEnabled),
      autoCheckUpdates:
        patch.autoCheckUpdates === undefined ? current.developer.autoCheckUpdates : Boolean(patch.autoCheckUpdates),
    };
    this.writeJson("developer", next);
    return this.getPublicSettings();
  }

  cloudLogin(input: { email?: unknown; password?: unknown; token?: unknown; endpoint?: unknown; workspaceId?: unknown }): PublicSettings {
    const email = typeof input.email === "string" ? input.email.trim().slice(0, 160) : "";
    const tokenRaw =
      typeof input.token === "string" && input.token.trim()
        ? input.token.trim()
        : typeof input.password === "string" && input.password.trim()
          ? input.password.trim()
          : "";
    if (!email || !email.includes("@")) throw new Error("A valid account email is required");
    if (!tokenRaw) throw new Error("Password or access token is required");
    const current = this.getPublicSettings();
    const endpoint =
      typeof input.endpoint === "string" && input.endpoint.trim()
        ? input.endpoint.trim()
        : current.cloud.endpoint;
    if (endpoint) {
      let parsed: URL;
      try {
        parsed = new URL(endpoint);
      } catch {
        throw new Error("Invalid cloud endpoint URL");
      }
      const isLoopback = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
      if (parsed.protocol !== "https:" && !(isLoopback && parsed.protocol === "http:")) {
        throw new Error("Cloud endpoint must use https://");
      }
    }
    const cloud: CloudSettings = {
      endpoint,
      workspaceId:
        typeof input.workspaceId === "string" && input.workspaceId.trim()
          ? input.workspaceId.trim().slice(0, 80)
          : current.cloud.workspaceId || current.workspace.id,
      email,
      signedIn: true,
      tokenEncrypted: encryptSecretValue(tokenRaw, this.opts.secretKeyPath),
      lastSyncAt: new Date().toISOString(),
    };
    this.writeJson("cloud", cloud);
    this.writeJson("account", { displayName: email.split("@")[0] ?? "", email });
    return this.getPublicSettings();
  }

  cloudLogout(): PublicSettings {
    const current = this.getPublicSettings();
    this.writeJson("cloud", {
      endpoint: current.cloud.endpoint,
      workspaceId: current.cloud.workspaceId,
      email: "",
      signedIn: false,
    });
    return this.getPublicSettings();
  }

  getCloudToken(): string | null {
    const cloud = this.readJson<CloudSettings>("cloud", {
      endpoint: "",
      workspaceId: "",
      email: "",
      signedIn: false,
    });
    if (!cloud.tokenEncrypted) return null;
    try {
      return decryptSecretValue(cloud.tokenEncrypted, this.opts.secretKeyPath);
    } catch {
      return null;
    }
  }

  migrateStorage(rawNewDir: string): { migrated: true; restartRequired: true; dbPath: string; profilesDir: string } {
    const trimmed = rawNewDir.trim();
    if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed) || !path.isAbsolute(trimmed)) {
      throw new Error("New storage directory must be an absolute path");
    }
    if (trimmed.startsWith("\\\\") || trimmed.startsWith("//")) {
      throw new Error("UNC and network share storage paths are not permitted");
    }
    const resolvedTarget = path.resolve(trimmed);
    const nextProfilesDir = path.join(resolvedTarget, "Profiles");
    const nextDbPath = path.join(resolvedTarget, "nyxium_profiles.sqlite");
    const current = this.opts.initialStorage;
    const resolvedCurrentProfiles = path.resolve(current.profilesDir);
    const normCmp = (p: string): string => (process.platform === "win32" ? p.toLowerCase() : p);
    if (normCmp(path.resolve(nextProfilesDir)) === normCmp(resolvedCurrentProfiles)) {
      throw new Error("Profiles are already stored in this directory");
    }
    if (normCmp(resolvedTarget).startsWith(normCmp(resolvedCurrentProfiles + path.sep))) {
      throw new Error("New storage directory cannot be nested inside the current Profiles directory");
    }
    fs.mkdirSync(nextProfilesDir, { recursive: true });
    if (fs.existsSync(current.profilesDir)) {
      fs.cpSync(current.profilesDir, nextProfilesDir, { recursive: true, force: false, errorOnExist: false });
    }
    if (fs.existsSync(current.dbPath)) {
      try {
        this.store.dbHandle().exec("PRAGMA wal_checkpoint(TRUNCATE);");
      } catch {
        // Best-effort WAL flush before snapshot copy.
      }
      fs.copyFileSync(current.dbPath, nextDbPath);
      for (const suffix of ["-wal", "-shm"]) {
        const staleSide = `${nextDbPath}${suffix}`;
        if (fs.existsSync(staleSide)) {
          try { fs.rmSync(staleSide, { force: true }); } catch {}
        }
      }
    }
    writeStorageConfig(this.opts.defaultDataRoot, { dbPath: nextDbPath, profilesDir: nextProfilesDir });
    return { migrated: true, restartRequired: true, dbPath: nextDbPath, profilesDir: nextProfilesDir };
  }
}
