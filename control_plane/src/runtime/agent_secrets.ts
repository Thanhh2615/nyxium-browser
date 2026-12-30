import { decryptSecretValue, encryptSecretValue } from "./secret_crypto";
import type { ProfileStore } from "./profile_store";

export interface AgentSecretSummary {
  name: string;
  description?: string;
  updatedAt: string;
}

const SECRET_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export class AgentSecretStore {
  constructor(
    private readonly store: ProfileStore,
    private readonly keyPath: string
  ) {}

  list(): AgentSecretSummary[] {
    const rows = this.store.dbHandle()
      .query("SELECT name, description, updated_at FROM agent_secrets ORDER BY name ASC LIMIT 500")
      .all() as Array<{ name: string; description: string | null; updated_at: string }>;
    return rows.map((row) => ({
      name: row.name,
      ...(row.description ? { description: row.description } : {}),
      updatedAt: row.updated_at,
    }));
  }

  set(nameRaw: string, value: string, description?: string): AgentSecretSummary {
    const name = nameRaw.trim();
    if (!SECRET_NAME.test(name)) {
      throw new Error("Secret name must be 1..64 chars: letters, digits, dot, dash, underscore");
    }
    if (typeof value !== "string" || value.length === 0) throw new Error("Secret value is required");
    if (value.length > 16_384) throw new Error("Secret value exceeds 16 KB");
    const desc = typeof description === "string" && description.trim() ? description.trim().slice(0, 256) : null;
    const encrypted = encryptSecretValue(value, this.keyPath);
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        `INSERT INTO agent_secrets (name, value_encrypted, description, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(name) DO UPDATE SET value_encrypted = excluded.value_encrypted, description = excluded.description, updated_at = excluded.updated_at`
      )
      .run(name, encrypted, desc, now);
    return { name, ...(desc ? { description: desc } : {}), updatedAt: now };
  }

  getValue(name: string): string | null {
    const row = this.store.dbHandle()
      .query("SELECT value_encrypted FROM agent_secrets WHERE name = ?1")
      .get(name.trim()) as { value_encrypted: string } | null;
    if (!row) return null;
    return decryptSecretValue(row.value_encrypted, this.keyPath);
  }

  getAllValues(): Record<string, string> {
    const rows = this.store.dbHandle()
      .query("SELECT name, value_encrypted FROM agent_secrets ORDER BY name ASC LIMIT 500")
      .all() as Array<{ name: string; value_encrypted: string }>;
    const out: Record<string, string> = {};
    for (const row of rows) {
      try {
        out[row.name] = decryptSecretValue(row.value_encrypted, this.keyPath);
      } catch {
        // Skip unreadable secrets instead of failing the whole script run.
      }
    }
    return out;
  }

  delete(name: string): boolean {
    const info = this.store.dbHandle()
      .query("DELETE FROM agent_secrets WHERE name = ?1")
      .run(name.trim());
    return info.changes > 0;
  }
}
