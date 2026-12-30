import crypto from "node:crypto";
import type { NyxiumProfile } from "../config/profile_schema";
import { folderGrantPermission, type FolderRecord } from "./folders";
import type { ProfileStore } from "./profile_store";

export type TeamRole = "owner" | "admin" | "editor" | "viewer";
export type GrantPermission = "view" | "edit";

export interface TeamMember {
  id: string;
  name: string;
  email?: string;
  role: TeamRole;
  status: "active" | "invited" | "suspended";
  createdAt: string;
  updatedAt: string;
}

export interface TeamGrant {
  memberId: string;
  folderId: string | null;
  profileId: string | null;
  permission: GrantPermission;
  createdAt: string;
}

const ROLES: readonly TeamRole[] = ["owner", "admin", "editor", "viewer"];

export class TeamStore {
  constructor(private readonly store: ProfileStore) {}

  listMembers(): TeamMember[] {
    const rows = this.store.dbHandle()
      .query("SELECT id, name, email, role, status, created_at, updated_at FROM workspace_members ORDER BY created_at ASC LIMIT 500")
      .all() as Array<{
      id: string;
      name: string;
      email: string | null;
      role: string;
      status: string;
      created_at: string;
      updated_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ...(row.email ? { email: row.email } : {}),
      role: ROLES.includes(row.role as TeamRole) ? (row.role as TeamRole) : "viewer",
      status: row.status === "invited" || row.status === "suspended" ? row.status : "active",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  addMember(input: { name?: unknown; email?: unknown; role?: unknown }): TeamMember {
    const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
    if (!name) throw new Error("Member name is required");
    const email = typeof input.email === "string" && input.email.trim() ? input.email.trim().slice(0, 160) : undefined;
    const role = typeof input.role === "string" && ROLES.includes(input.role as TeamRole) ? (input.role as TeamRole) : "viewer";
    const id = `mem_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        "INSERT INTO workspace_members (id, name, email, role, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 'active', ?5, ?5)"
      )
      .run(id, name, email ?? null, role, now);
    return this.listMembers().find((m) => m.id === id)!;
  }

  updateMember(id: string, patch: { name?: unknown; email?: unknown; role?: unknown; status?: unknown }): TeamMember {
    const existing = this.listMembers().find((m) => m.id === id);
    if (!existing) throw new Error(`Team member "${id}" not found`);
    const name = patch.name === undefined ? existing.name : String(patch.name).trim().slice(0, 80);
    if (!name) throw new Error("Member name is required");
    const email = patch.email === undefined ? existing.email : String(patch.email).trim().slice(0, 160) || undefined;
    const role =
      typeof patch.role === "string" && ROLES.includes(patch.role as TeamRole) ? (patch.role as TeamRole) : existing.role;
    const status =
      patch.status === "active" || patch.status === "invited" || patch.status === "suspended"
        ? patch.status
        : existing.status;
    this.store.dbHandle()
      .query("UPDATE workspace_members SET name = ?1, email = ?2, role = ?3, status = ?4, updated_at = ?5 WHERE id = ?6")
      .run(name, email ?? null, role, status, new Date().toISOString(), id);
    return this.listMembers().find((m) => m.id === id)!;
  }

  removeMember(id: string): boolean {
    return this.store.dbHandle().query("DELETE FROM workspace_members WHERE id = ?1").run(id).changes > 0;
  }

  listGrants(memberId?: string): TeamGrant[] {
    const rows = (memberId
      ? this.store.dbHandle()
          .query("SELECT member_id, folder_id, profile_id, permission, created_at FROM workspace_grants WHERE member_id = ?1 LIMIT 500")
          .all(memberId)
      : this.store.dbHandle()
          .query("SELECT member_id, folder_id, profile_id, permission, created_at FROM workspace_grants LIMIT 1000")
          .all()) as Array<{
      member_id: string;
      folder_id: string | null;
      profile_id: string | null;
      permission: string;
      created_at: string;
    }>;
    return rows.map((row) => ({
      memberId: row.member_id,
      folderId: row.folder_id,
      profileId: row.profile_id,
      permission: row.permission === "edit" ? "edit" : "view",
      createdAt: row.created_at,
    }));
  }

  setGrant(input: {
    memberId?: unknown;
    folderId?: unknown;
    profileId?: unknown;
    permission?: unknown;
  }): TeamGrant {
    const memberId = typeof input.memberId === "string" ? input.memberId.trim() : "";
    if (!memberId) throw new Error("memberId is required");
    if (!this.listMembers().some((m) => m.id === memberId)) {
      throw new Error(`Team member "${memberId}" not found`);
    }
    const folderId = typeof input.folderId === "string" && input.folderId.trim() ? input.folderId.trim() : null;
    const profileId = typeof input.profileId === "string" && input.profileId.trim() ? input.profileId.trim() : null;
    if (!folderId && !profileId) throw new Error("Provide folderId or profileId for the grant");
    if (folderId && profileId) throw new Error("Provide either folderId or profileId, not both");
    if (profileId && !this.store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
    const permission: GrantPermission = input.permission === "edit" ? "edit" : "view";
    const now = new Date().toISOString();
    const db = this.store.dbHandle();
    db.transaction(() => {
      db.query(
        "DELETE FROM workspace_grants WHERE member_id = ?1 AND COALESCE(folder_id, '') = COALESCE(?2, '') AND COALESCE(profile_id, '') = COALESCE(?3, '')"
      ).run(memberId, folderId, profileId);
      db.query(
        "INSERT INTO workspace_grants (member_id, folder_id, profile_id, permission, created_at) VALUES (?1, ?2, ?3, ?4, ?5)"
      ).run(memberId, folderId, profileId, permission, now);
    })();
    return { memberId, folderId, profileId, permission, createdAt: now };
  }

  removeGrant(memberId: string, folderId: string | null, profileId: string | null): boolean {
    const info = this.store.dbHandle()
      .query(
        "DELETE FROM workspace_grants WHERE member_id = ?1 AND COALESCE(folder_id, '') = COALESCE(?2, '') AND COALESCE(profile_id, '') = COALESCE(?3, '')"
      )
      .run(memberId, folderId, profileId);
    return info.changes > 0;
  }

  /** Effective permission for a member on a profile: "" (none), "view", or "edit". */
  effectivePermission(
    memberId: string,
    profile: Pick<NyxiumProfile, "id" | "folderId">,
    folders: readonly FolderRecord[]
  ): "" | "view" | "edit" {
    const member = this.listMembers().find((m) => m.id === memberId);
    if (!member || member.status !== "active") return "";
    if (member.role === "owner" || member.role === "admin") return "edit";
    const grants = this.listGrants(memberId);
    const profileGrants = grants.filter((grant) => grant.profileId && grant.profileId === profile.id);
    // Only profile.folderId and its ANCESTOR folders inherit downward (never descendants — no upward escalation).
    const folderPerm = profile.folderId
      ? folderGrantPermission(folders, grants, profile.folderId, true)
      : "";
    if (profileGrants.some((grant) => grant.permission === "edit") || folderPerm === "edit") {
      return "edit";
    }
    if (profileGrants.length > 0 || folderPerm === "view") {
      return "view";
    }
    if (grants.length > 0) return "";
    return member.role === "editor" ? "edit" : "view";
  }
}
