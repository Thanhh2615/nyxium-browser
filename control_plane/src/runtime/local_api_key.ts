/**
 * Optional key for the Local API. Off until the user turns it on in Settings.
 * The file is read on every request, so a change works at once.
 */

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface LocalApiKey {
  required: boolean;
  /** Kept while the requirement is off, so turning it on again keeps clients working. */
  key?: string;
}

export function readLocalApiKey(path: string): LocalApiKey {
  if (!existsSync(path)) return { required: false };
  const { required, key } = JSON.parse(readFileSync(path, "utf8")) as LocalApiKey;
  return { required: required === true, ...(typeof key === "string" && key ? { key } : {}) };
}

function write(path: string, value: LocalApiKey): LocalApiKey {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value)}\n`, { mode: 0o600 });
  // Windows chmod is best-effort.
  try { chmodSync(temporary, 0o600); } catch {}
  renameSync(temporary, path);
  return value;
}

const createKey = () => randomBytes(32).toString("base64url");

export function setLocalApiKeyRequired(path: string, required: boolean): LocalApiKey {
  return write(path, { required, key: readLocalApiKey(path).key ?? createKey() });
}

export function newLocalApiKey(path: string): LocalApiKey {
  return write(path, { required: readLocalApiKey(path).required, key: createKey() });
}
