import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ProfileStore } from "./profile_store";
import {
  extensionControlsProxy,
  extensionControlsProxySync,
  inspectFirefoxAddon,
  installAmoAddon,
  installExtension,
  installFirefoxAddon,
  installWebStoreExtension,
  isFirefoxAddonId,
  removeExtensionFiles,
  type ExtensionFetch,
  type InspectedFirefoxAddon,
} from "./extensions";

export type ExtensionKind = "chromium" | "firefox";

export interface ExtensionRecord {
  id: string;
  name: string;
  kind: ExtensionKind;
  source: string;
  version?: string;
  loadPath: string;
  enabled: boolean;
  assignedProfiles: number;
  controlsProxy: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RawExtensionRow {
  id: string;
  name: string;
  kind: string;
  source: string;
  version: string | null;
  load_path: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

function readManifestVersion(loadPath: string): string | undefined {
  try {
    if (loadPath.endsWith(".xpi")) return undefined;
    const manifestPath = path.join(loadPath, "manifest.json");
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
    return typeof parsed.version === "string" && parsed.version.trim() ? parsed.version.trim().slice(0, 32) : undefined;
  } catch {
    return undefined;
  }
}

export class ExtensionStore {
  readonly root: string;

  constructor(
    private readonly store: ProfileStore,
    extensionsRoot: string
  ) {
    this.root = path.resolve(extensionsRoot);
    fs.mkdirSync(this.root, { recursive: true });
  }

  private mapRow(row: RawExtensionRow): ExtensionRecord {
    const countRow = this.store.dbHandle()
      .query("SELECT COUNT(*) AS cnt FROM profile_extensions WHERE extension_id = ?1")
      .get(row.id) as { cnt: number } | null;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind === "firefox" ? "firefox" : "chromium",
      source: row.source,
      ...(row.version ? { version: row.version } : {}),
      loadPath: row.load_path,
      enabled: row.enabled === 1,
      assignedProfiles: countRow?.cnt ?? 0,
      controlsProxy: extensionControlsProxySync(row.load_path),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(): ExtensionRecord[] {
    const rows = this.store.dbHandle()
      .query("SELECT id, name, kind, source, version, load_path, enabled, created_at, updated_at FROM extensions ORDER BY created_at DESC, id ASC LIMIT 500")
      .all() as RawExtensionRow[];
    return rows.map((row) => this.mapRow(row));
  }

  get(id: string): ExtensionRecord | null {
    const row = this.store.dbHandle()
      .query("SELECT id, name, kind, source, version, load_path, enabled, created_at, updated_at FROM extensions WHERE id = ?1")
      .get(id) as RawExtensionRow | null;
    return row ? this.mapRow(row) : null;
  }

  private upsertRecord(input: {
    id: string;
    name: string;
    kind: ExtensionKind;
    source: string;
    version?: string;
    loadPath: string;
  }): ExtensionRecord {
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        `INSERT INTO extensions (id, name, kind, source, version, load_path, enabled, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           kind = excluded.kind,
           source = excluded.source,
           version = excluded.version,
           load_path = excluded.load_path,
           enabled = 1,
           updated_at = excluded.updated_at`
      )
      .run(input.id, input.name, input.kind, input.source, input.version ?? null, input.loadPath, now);
    return this.get(input.id)!;
  }

  async installArchive(
    bytes: Uint8Array,
    opts: { fallbackName?: string; kind?: ExtensionKind; source?: string } = {}
  ): Promise<ExtensionRecord> {
    const fallback = (opts.fallbackName ?? "Extension").trim().slice(0, 120) || "Extension";
    let kind: ExtensionKind = opts.kind ?? "chromium";
    let inspectedFirefox: InspectedFirefoxAddon | undefined;
    if (!opts.kind) {
      // Auto-detect Firefox signed add-ons in a single ZIP pass when manifest has a gecko ID.
      try {
        inspectedFirefox = await inspectFirefoxAddon(bytes);
        if (inspectedFirefox.id && isFirefoxAddonId(inspectedFirefox.id)) kind = "firefox";
      } catch {
        inspectedFirefox = undefined;
        // Fall back to Chromium.
      }
    }
    if (kind === "firefox") {
      const inspected = inspectedFirefox ?? (await inspectFirefoxAddon(bytes));
      const installed = await installFirefoxAddon(bytes, fallback, this.root, inspected.id, inspected);
      const record = this.upsertRecord({
        id: installed.id,
        name: installed.name,
        kind: "firefox",
        source: opts.source ?? "archive",
        ...(installed.version !== undefined ? { version: installed.version } : {}),
        loadPath: installed.loadDir,
      });
      return { ...record, controlsProxy: await extensionControlsProxy(record.loadPath) };
    }
    const uploadTmpId = `upload-${crypto.randomBytes(6).toString("hex")}`;
    let extensionId: string | undefined;
    let movedToTarget = false;
    let name = fallback;
    try {
      const installed = await installExtension(bytes, uploadTmpId, fallback, this.root);
      extensionId = installed.extensionId ?? `ext_${crypto.randomBytes(6).toString("hex")}`;
      name = installed.name;
      // Always re-home from uploadTmpId under final extensionId (for both ZIP and signed CRX).
      const uploadDirPath = path.resolve(this.root, uploadTmpId);
      const targetDir = path.resolve(this.root, extensionId);
      const sourceDir = path.resolve(installed.loadDir);
      const insideUpload = sourceDir === uploadDirPath || sourceDir.startsWith(uploadDirPath + path.sep);
      if (fs.existsSync(uploadDirPath) && insideUpload) {
        const inner = path.relative(uploadDirPath, sourceDir);
        fs.rmSync(targetDir, { recursive: true, force: true });
        fs.renameSync(uploadDirPath, targetDir);
        movedToTarget = true;
        installed.loadDir = inner ? path.join(targetDir, inner) : targetDir;
      }
      const version = readManifestVersion(installed.loadDir);
      const record = this.upsertRecord({
        id: extensionId,
        name,
        kind: "chromium",
        source: opts.source ?? "archive",
        ...(version !== undefined ? { version } : {}),
        loadPath: installed.loadDir,
      });
      return { ...record, controlsProxy: await extensionControlsProxy(record.loadPath) };
    } catch (err) {
      removeExtensionFiles(uploadTmpId, this.root);
      if (extensionId && movedToTarget) removeExtensionFiles(extensionId, this.root);
      throw err;
    }
  }

  async installWebStore(source: string, fetcher?: ExtensionFetch): Promise<ExtensionRecord> {
    const installed = await installWebStoreExtension(source, this.root, fetcher);
    const version = readManifestVersion(installed.loadDir);
    const record = this.upsertRecord({
      id: installed.id,
      name: installed.name,
      kind: "chromium",
      source: "chrome-web-store",
      ...(version !== undefined ? { version } : {}),
      loadPath: installed.loadDir,
    });
    return { ...record, controlsProxy: await extensionControlsProxy(record.loadPath) };
  }

  async installAmo(source: string, fetcher?: ExtensionFetch): Promise<ExtensionRecord> {
    const installed = await installAmoAddon(source, this.root, fetcher);
    const record = this.upsertRecord({
      id: installed.id,
      name: installed.name,
      kind: "firefox",
      source: "addons.mozilla.org",
      ...(installed.version !== undefined ? { version: installed.version } : {}),
      loadPath: installed.loadDir,
    });
    return { ...record, controlsProxy: await extensionControlsProxy(record.loadPath) };
  }

  remove(id: string): boolean {
    const existing = this.get(id);
    if (!existing) return false;
    this.store.dbHandle().query("DELETE FROM extensions WHERE id = ?1").run(id);
    try {
      const resolvedRoot = path.resolve(this.root);
      const resolvedLoad = path.resolve(existing.loadPath);
      if (resolvedLoad.startsWith(resolvedRoot + path.sep)) {
        const topSegment = path.relative(resolvedRoot, resolvedLoad).split(path.sep)[0] ?? "";
        removeExtensionFiles(topSegment, resolvedRoot);
      }
    } catch {
      // DB row is already gone; filesystem cleanup is best-effort.
    }
    return true;
  }

  setEnabled(id: string, enabled: boolean): ExtensionRecord | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.store.dbHandle()
      .query("UPDATE extensions SET enabled = ?1, updated_at = ?2 WHERE id = ?3")
      .run(enabled ? 1 : 0, new Date().toISOString(), id);
    return this.get(id);
  }

  setAssignments(extensionId: string, profileIds: readonly string[]): { assigned: number } {
    const existing = this.get(extensionId);
    if (!existing) throw new Error(`Extension "${extensionId}" not found`);
    const db = this.store.dbHandle();
    const now = new Date().toISOString();
    let assigned = 0;
    db.transaction(() => {
      db.query("DELETE FROM profile_extensions WHERE extension_id = ?1").run(extensionId);
      const insert = db.query("INSERT OR IGNORE INTO profile_extensions (profile_id, extension_id, created_at) VALUES (?1, ?2, ?3)");
      for (const profileId of [...new Set(profileIds)]) {
        if (!this.store.getProfile(profileId)) continue;
        insert.run(profileId, extensionId, now);
        assigned += 1;
      }
    })();
    return { assigned };
  }

  assignProfiles(extensionId: string, profileIds: readonly string[]): { assigned: number } {
    const existing = this.get(extensionId);
    if (!existing) throw new Error(`Extension "${extensionId}" not found`);
    const db = this.store.dbHandle();
    const now = new Date().toISOString();
    let assigned = 0;
    db.transaction(() => {
      const insert = db.query("INSERT OR IGNORE INTO profile_extensions (profile_id, extension_id, created_at) VALUES (?1, ?2, ?3)");
      for (const profileId of [...new Set(profileIds)]) {
        if (!this.store.getProfile(profileId)) continue;
        if (insert.run(profileId, extensionId, now).changes > 0) assigned += 1;
      }
    })();
    return { assigned };
  }

  assignByGroup(extensionId: string, groupName: string): { assigned: number } {
    const page = this.store.listProfiles({ limit: 200, offset: 0, maxLimit: 200, group: groupName });
    return this.assignProfiles(extensionId, page.items.map((profile) => profile.id));
  }

  assignByFolder(extensionId: string, folderIds: readonly string[]): { assigned: number } {
    const page = this.store.listProfiles({ limit: 200, offset: 0, maxLimit: 200, folderIds });
    return this.assignProfiles(extensionId, page.items.map((profile) => profile.id));
  }

  getProfileExtensions(profileId: string): ExtensionRecord[] {
    const rows = this.store.dbHandle()
      .query(
        `SELECT e.id, e.name, e.kind, e.source, e.version, e.load_path, e.enabled, e.created_at, e.updated_at
         FROM extensions e
         JOIN profile_extensions pe ON pe.extension_id = e.id
         WHERE pe.profile_id = ?1 AND e.enabled = 1
         ORDER BY e.name ASC LIMIT 200`
      )
      .all(profileId) as RawExtensionRow[];
    return rows.map((row) => this.mapRow(row));
  }

  getLoadPathsForProfile(profileId: string, kind: ExtensionKind): string[] {
    return this.getProfileExtensions(profileId)
      .filter((ext) => ext.kind === kind)
      .map((ext) => ext.loadPath);
  }
}
