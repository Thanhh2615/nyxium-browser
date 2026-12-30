import crypto from "node:crypto";
import type { ProfileStore } from "./profile_store";

export interface FolderRecord {
  id: string;
  name: string;
  parentId: string | null;
  color?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FolderTreeNode extends FolderRecord {
  depth: number;
  ancestors: string[];
  profileCount: number;
}

export interface FolderGrant {
  folderId: string | null;
  permission: "view" | "edit";
}

const SAFE_FOLDER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function validateFolderName(raw: unknown): string {
  if (typeof raw !== "string") throw new Error("Folder name is required");
  const name = raw.trim();
  if (!name) throw new Error("Folder name is required");
  if (name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error("Folder name must be 1..80 chars without control characters");
  }
  return name;
}

function validateFolderId(raw: unknown, allowNull = false): string | null {
  if (raw === null || raw === undefined || raw === "") {
    if (allowNull) return null;
    throw new Error("Invalid folder id");
  }
  if (typeof raw !== "string" || !SAFE_FOLDER_ID.test(raw.trim())) {
    throw new Error("Invalid folder id");
  }
  return raw.trim();
}

function validateColor(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new Error("Folder color must be a string");
  const color = raw.trim();
  if (!/^#[0-9a-fA-F]{3,8}$/.test(color)) throw new Error("Folder color must be a hex color");
  return color;
}

interface RawFolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  color: string | null;
  created_at: string;
  updated_at: string;
}

function mapFolderRow(row: RawFolderRow): FolderRecord {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    ...(row.color ? { color: row.color } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Depth-first pre-order tree with cycle protection (cycles become roots). */
function buildFolderTree(folders: readonly FolderRecord[]): Array<FolderRecord & { depth: number; ancestors: string[] }> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const children = new Map<string | null, FolderRecord[]>();
  const parentOf = new Map<string, string | null>();
  for (const folder of folders) {
    let parent = folder.parentId && byId.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null;
    // Break cycles by walking up from the candidate parent.
    const seen = new Set<string>([folder.id]);
    let cursor = parent;
    while (cursor) {
      if (seen.has(cursor)) {
        parent = null;
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }
    parentOf.set(folder.id, parent);
    const siblings = children.get(parent) ?? [];
    siblings.push(folder);
    children.set(parent, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => a.name.localeCompare(b.name));
  }
  const result: Array<FolderRecord & { depth: number; ancestors: string[] }> = [];
  const pending = (children.get(null) ?? []).slice().reverse().map((folder) => ({ folder, ancestors: [] as string[] }));
  while (pending.length > 0) {
    const { folder, ancestors } = pending.pop()!;
    result.push({ ...folder, depth: ancestors.length, ancestors });
    const next = children.get(folder.id) ?? [];
    for (let i = next.length - 1; i >= 0; i -= 1) {
      pending.push({ folder: next[i]!, ancestors: [...ancestors, folder.id] });
    }
  }
  // Any folder still missing (defensive) gets appended as a root.
  for (const folder of folders) {
    if (!result.some((entry) => entry.id === folder.id)) {
      result.push({ ...folder, parentId: parentOf.get(folder.id) ?? null, depth: 0, ancestors: [] });
    }
  }
  return result;
}

function folderDescendantIds(folders: readonly FolderRecord[], folderId: string): Set<string> {
  const tree = buildFolderTree(folders);
  const result = new Set<string>();
  for (const entry of tree) {
    if (entry.id === folderId || entry.ancestors.includes(folderId)) result.add(entry.id);
  }
  return result;
}

export function folderGrantPermission(
  folders: readonly FolderRecord[],
  grants: readonly FolderGrant[],
  folderId: string,
  includeSelf = true
): "view" | "edit" | "" {
  const entry = buildFolderTree(folders).find((item) => item.id === folderId);
  const ids = new Set<string>(includeSelf ? [folderId, ...(entry?.ancestors ?? [])] : entry?.ancestors ?? []);
  const matching = grants.filter((grant) => grant.folderId !== null && ids.has(grant.folderId));
  if (matching.some((grant) => grant.permission === "edit")) return "edit";
  return matching.length > 0 ? "view" : "";
}

export class FolderStore {
  constructor(private readonly store: ProfileStore) {}

  list(): FolderRecord[] {
    const rows = this.store.dbHandle()
      .query("SELECT id, name, parent_id, color, created_at, updated_at FROM folders ORDER BY name ASC LIMIT 1000")
      .all() as RawFolderRow[];
    return rows.map(mapFolderRow);
  }

  get(id: string): FolderRecord | null {
    const safe = validateFolderId(id);
    const row = this.store.dbHandle()
      .query("SELECT id, name, parent_id, color, created_at, updated_at FROM folders WHERE id = ?1")
      .get(safe) as RawFolderRow | null;
    return row ? mapFolderRow(row) : null;
  }

  tree(): FolderTreeNode[] {
    const folders = this.list();
    const counts = new Map<string, number>();
    const rows = this.store.dbHandle()
      .query(
        "SELECT COALESCE(folder_id, json_extract(json_payload, '$.folderId')) AS fid, COUNT(*) AS cnt FROM profiles WHERE trashed_at IS NULL GROUP BY fid"
      )
      .all() as Array<{ fid: string | null; cnt: number }>;
    for (const row of rows) {
      if (row.fid) counts.set(row.fid, row.cnt);
    }
    return buildFolderTree(folders).map((entry) => ({
      ...entry,
      profileCount: counts.get(entry.id) ?? 0,
    }));
  }

  create(raw: { name?: unknown; parentId?: unknown; color?: unknown }): FolderRecord {
    const name = validateFolderName(raw.name);
    const parentId = validateFolderId(raw.parentId, true);
    const color = validateColor(raw.color);
    if (parentId && !this.get(parentId)) throw new Error(`Parent folder "${parentId}" not found`);
    const duplicate = this.store.dbHandle()
      .query("SELECT id FROM folders WHERE LOWER(name) = LOWER(?1) AND COALESCE(parent_id, '') = COALESCE(?2, '') LIMIT 1")
      .get(name, parentId) as { id: string } | null;
    if (duplicate) throw new Error(`Folder "${name}" already exists at this level`);
    const id = `fl_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query("INSERT INTO folders (id, name, parent_id, color, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .run(id, name, parentId, color ?? null, now, now);
    try {
      this.store.registerGroup(name);
    } catch {
      // Non-fatal: registered_groups is only an AdsPower convenience registry.
    }
    return this.get(id)!;
  }

  update(id: string, patch: { name?: unknown; parentId?: unknown; color?: unknown }): FolderRecord {
    const existing = this.get(id);
    if (!existing) throw new Error(`Folder "${id}" not found`);
    const nextName = patch.name === undefined ? existing.name : validateFolderName(patch.name);
    const nextParent =
      patch.parentId === undefined ? existing.parentId : validateFolderId(patch.parentId, true);
    const nextColor = patch.color === undefined ? existing.color : validateColor(patch.color);
    if (nextParent) {
      if (nextParent === id) throw new Error("A folder cannot be its own parent");
      if (!this.get(nextParent)) throw new Error(`Parent folder "${nextParent}" not found`);
      const descendants = folderDescendantIds(this.list(), id);
      if (descendants.has(nextParent)) throw new Error("Cannot move a folder into its own descendant");
    }
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query("UPDATE folders SET name = ?1, parent_id = ?2, color = ?3, updated_at = ?4 WHERE id = ?5")
      .run(nextName, nextParent, nextColor ?? null, now, id);
    try {
      this.store.registerGroup(nextName);
    } catch {
      // ignore
    }
    return this.get(id)!;
  }

  delete(id: string): { deleted: true; reparentedProfiles: number } {
    const existing = this.get(id);
    if (!existing) throw new Error(`Folder "${id}" not found`);
    const db = this.store.dbHandle();
    let reparented = 0;
    db.transaction(() => {
      // Move child folders to this folder's parent so the tree stays intact.
      db.query("UPDATE folders SET parent_id = ?1, updated_at = ?2 WHERE parent_id = ?3")
        .run(existing.parentId, new Date().toISOString(), id);
      // Unassign profiles from the deleted folder in BOTH folder_id column and json_payload.
      reparented = db
        .query(
          "UPDATE profiles SET folder_id = NULL, json_payload = json_remove(json_payload, '$.folderId') WHERE folder_id = ?1 OR json_extract(json_payload, '$.folderId') = ?1"
        )
        .run(id).changes;
      db.query("DELETE FROM folders WHERE id = ?1").run(id);
    })();
    return { deleted: true, reparentedProfiles: reparented };
  }

  scopeIds(id: string): string[] {
    return [...folderDescendantIds(this.list(), id)];
  }
}
