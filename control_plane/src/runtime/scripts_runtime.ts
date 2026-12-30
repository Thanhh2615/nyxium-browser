import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NyxiumProfile } from "../config/profile_schema";
import type { AgentSecretStore } from "./agent_secrets";
import type { NyxiumProcessOrchestrator } from "./process_orchestrator";
import type { ProfileStore } from "./profile_store";
import { generateTotp } from "./totp";

export type ScriptLanguage = "javascript" | "python";
export type ScriptTriggerType = "manual" | "schedule" | "on_open" | "mcp";
export type ScriptRunStatus = "running" | "stopping" | "finished";
export type ScriptRunProfileStatus = "queued" | "running" | "completed" | "failed" | "stopped";

export interface ScriptRecord {
  id: string;
  name: string;
  description: string;
  language: ScriptLanguage;
  source: string;
  revision: number;
  author: string;
  builtin: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ScriptSummary = Omit<ScriptRecord, "source">;

export interface ScriptRunProfileState {
  profileId: string;
  status: ScriptRunProfileStatus;
  error?: string;
}

export interface ScriptRunSnapshot {
  id: string;
  scriptId: string;
  scriptName: string;
  status: ScriptRunStatus;
  triggerType: ScriptTriggerType;
  scheduleId?: string;
  profiles: ScriptRunProfileState[];
  createdAt: string;
  finishedAt?: string;
}

export interface ScriptRunLogResponse {
  runId: string;
  log: string;
  nextOffset: number;
  status: ScriptRunStatus;
}

export interface RunnerRequest {
  endpoint: string;
  language: ScriptLanguage;
  source: string;
  profile: Record<string, unknown>;
  inputs: Record<string, unknown>;
  credentials: Record<string, string>;
  secrets: Record<string, string>;
  connectTimeoutMs?: number;
}

export interface RunnerResult {
  ok: boolean;
  error?: string;
  logs: string[];
}

export type RunnerSpawner = (
  request: RunnerRequest,
  opts: { onLog: (message: string) => void; onChild?: (child: ChildProcess) => void }
) => Promise<RunnerResult>;

interface ActiveRun extends ScriptRunSnapshot {
  scriptSource: string;
  scriptLanguage: ScriptLanguage;
  inputs: Record<string, unknown>;
  useCredentials: boolean;
  logText: string;
  stopRequested: boolean;
  launchedByRun: Set<string>;
  children: Set<ChildProcess>;
  subscribers: Set<(event: { type: "log"; line: string } | { type: "state"; run: ScriptRunSnapshot }) => void>;
  donePromise?: Promise<void>;
}

interface RawScriptRow {
  id: string;
  name: string;
  description: string;
  language: string;
  source: string;
  revision: number;
  author: string | null;
  created_at: string;
  updated_at: string;
}

const SCRIPT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_SOURCE_CHARS = 200_000;
const MAX_LOG_CHARS = 200_000;
const MAX_PROFILES_PER_RUN = 50;

function mapScriptRow(row: RawScriptRow): ScriptRecord {
  const author = row.author ?? "user";
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    language: row.language === "python" ? "python" : "javascript",
    source: row.source,
    revision: row.revision,
    author,
    builtin: author === "Nyxium Public Library",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toSummary(script: ScriptRecord): ScriptSummary {
  const { source: _source, ...summary } = script;
  return summary;
}

function redactText(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 3 && out.includes(secret)) {
      out = out.split(secret).join("***");
    }
  }
  return out;
}

function safeProfilePayload(profile: NyxiumProfile): Record<string, unknown> {
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.group ? { group: profile.group } : {}),
    ...(profile.folderId ? { folderId: profile.folderId } : {}),
    ...(profile.tags ? { tags: profile.tags } : {}),
    ...(profile.notes ? { notes: profile.notes } : {}),
    browserRuntime: profile.browserRuntime ?? "nyxium",
    fingerprint: {
      locale: profile.fingerprint.locale,
      timezoneId: profile.fingerprint.timezoneId,
      os: profile.fingerprint.os,
      screen: profile.fingerprint.screen,
    },
    ...(profile.proxy
      ? {
          proxy: {
            protocol: profile.proxy.protocol,
            host: profile.proxy.host,
            port: profile.proxy.port,
          },
        }
      : {}),
  };
}

async function waitForCdpEndpoint(endpoint: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "CDP endpoint not ready";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${endpoint.replace(/\/+$/, "")}/json/version`, {
        signal: AbortSignal.timeout(1_500),
        redirect: "manual",
      });
      if (response.ok) return;
      lastError = `CDP /json/version returned HTTP ${response.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "CDP connection failed";
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Browser CDP endpoint did not become ready: ${lastError}`);
}

function defaultRunnerSpawner(request: RunnerRequest, opts: { onLog: (message: string) => void; onChild?: (child: ChildProcess) => void }): Promise<RunnerResult> {
  return new Promise((resolve) => {
    const repoRoot = process.env.NYXIUM_REPO_ROOT ?? path.resolve(import.meta.dir, "..", "..", "..");
    const agentDir = process.env.NYXIUM_AGENT_DIR ?? path.join(repoRoot, "agent");
    const isBun = typeof process.versions.bun === "string";
    const env: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v === undefined) continue;
      if (/^(NYXIUM_SECRET_KEY|NYXIUM_MCP_TOKEN|NYXIUM_SESSION_TOKEN|GITHUB_TOKEN|GH_TOKEN)$/i.test(k)) {
        continue;
      }
      env[k] = v;
    }
    let executable: string;
    let args: string[];
    if (request.language === "python") {
      executable = process.env.NYXIUM_PYTHON_PATH ?? (process.platform === "win32" ? "python" : "python3");
      const runner = path.join(agentDir, "script-runner.py");
      args = [runner];
      const pythonLibs =
        process.env.NYXIUM_PYTHON_LIBS ??
        (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nyxium", "python-libs") : "");
      if (pythonLibs && fs.existsSync(pythonLibs)) {
        env.PYTHONPATH = env.PYTHONPATH ? `${pythonLibs}${path.delimiter}${env.PYTHONPATH}` : pythonLibs;
      }
      env.PYTHONIOENCODING = "utf-8";
      env.PYTHONUNBUFFERED = "1";
    } else {
      executable = isBun ? process.execPath : "node";
      args = [path.join(agentDir, "script-runner.mjs")];
    }
    const child = spawn(executable, args, {
      cwd: repoRoot,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    opts.onChild?.(child);
    const logs: string[] = [];
    let errorMessage: string | undefined;
    let stdoutBuffer = "";
    let stderr = "";
    let settled = false;
    const finish = (result: RunnerResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        logs.push(trimmed);
        opts.onLog(trimmed);
        return;
      }
      if (parsed.type === "log" && typeof parsed.message === "string") {
        logs.push(parsed.message);
        opts.onLog(parsed.message);
      } else if (parsed.type === "result") {
        const text = `Result: ${JSON.stringify(parsed.data ?? null)}`;
        logs.push(text);
        opts.onLog(text);
      } else if (parsed.type === "error") {
        errorMessage = typeof parsed.message === "string" ? parsed.message : "Script failed";
      } else if (parsed.type === "done") {
        // Completion marker; exit code still decides success.
      } else {
        logs.push(trimmed);
        opts.onLog(trimmed);
      }
    };
    child.stdout?.on("data", (chunk) => {
      stdoutBuffer += String(chunk);
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.once("error", (err) => {
      const code = (err as NodeJS.ErrnoException).code;
      const message =
        code === "ENOENT"
          ? request.language === "python"
            ? "Python executable not found. Install Python 3 or set NYXIUM_PYTHON_PATH."
            : "JavaScript runtime executable not found."
          : err.message;
      finish({ ok: false, error: message, logs });
    });
    child.once("close", (code) => {
      if (stdoutBuffer.trim()) handleLine(stdoutBuffer);
      if (code === 0 && !errorMessage) {
        finish({ ok: true, logs });
        return;
      }
      const detail = errorMessage || stderr.trim().slice(-1000) || `Script process exited with code ${code}`;
      finish({ ok: false, error: detail, logs });
    });
    try {
      child.stdin?.write(JSON.stringify(request));
      child.stdin?.end();
    } catch (err) {
      finish({ ok: false, error: err instanceof Error ? err.message : "Failed to send script request", logs });
    }
  });
}

export interface ScriptServiceOptions {
  store: ProfileStore;
  orchestrator: NyxiumProcessOrchestrator;
  agentSecrets?: AgentSecretStore | undefined;
  runnerSpawner?: RunnerSpawner | undefined;
}

export class ScriptService {
  private readonly runs = new Map<string, ActiveRun>();
  private readonly runnerSpawner: RunnerSpawner;

  constructor(private readonly opts: ScriptServiceOptions) {
    this.runnerSpawner = opts.runnerSpawner ?? defaultRunnerSpawner;
    this.seedPublicLibrary();
  }

  private seedPublicLibrary(): void {
    const count = this.opts.store.dbHandle()
      .query("SELECT COUNT(*) AS cnt FROM scripts WHERE author = 'Nyxium Public Library'")
      .get() as { cnt: number };
    if (count.cnt > 0) return;
    const now = new Date().toISOString();
    const samples: Array<{ id: string; name: string; description: string; language: ScriptLanguage; source: string }> = [
      {
        id: "sample_check_page",
        name: "Kiểm tra trang hiện tại",
        description: "Ghi lại URL, tiêu đề và số lượng tab đang mở của hồ sơ.",
        language: "javascript",
        source: `export default async function ({ page, profile, log }) {
  log("Profile:", profile.name, "(" + profile.id + ")");
  log("URL:", page.url());
  log("Title:", await page.title());
  log("Open tabs:", page.context().pages().length);
  return { url: page.url(), title: await page.title() };
}
`,
      },
      {
        id: "sample_open_urls",
        name: "Mở danh sách URL",
        description: "Mở lần lượt các URL trong inputs.urls và ghi lại tiêu đề từng trang.",
        language: "javascript",
        source: `export default async function ({ context, page, inputs, log }) {
  const urls = Array.isArray(inputs.urls) ? inputs.urls : ["https://example.com"];
  for (const url of urls) {
    log("Opening:", url);
    const tab = await context.newPage();
    await tab.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    log("Title:", await tab.title());
    await tab.close();
  }
  return { opened: urls.length };
}
`,
      },
      {
        id: "sample_python_title",
        name: "Python: đọc tiêu đề trang",
        description: "Mẫu script Python Playwright kết nối CDP và in tiêu đề trang hiện tại.",
        language: "python",
        source: `async def run(browser, context, page, profile, inputs, log):
    log("Profile:", profile.get("name"))
    log("URL:", page.url)
    log("Title:", await page.title())
    return {"url": page.url, "title": await page.title()}
`,
      },
    ];
    const insert = this.opts.store.dbHandle().query(
      `INSERT OR IGNORE INTO scripts (id, name, description, language, source, revision, author, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 1, 'Nyxium Public Library', ?6, ?6)`
    );
    for (const sample of samples) {
      insert.run(sample.id, sample.name, sample.description, sample.language, sample.source, now);
    }
  }

  listScripts(opts: { scope?: "all" | "mine" | "public" | undefined } = {}): ScriptSummary[] {
    const rows = this.opts.store.dbHandle()
      .query("SELECT id, name, description, language, source, revision, author, created_at, updated_at FROM scripts ORDER BY updated_at DESC, id ASC LIMIT 500")
      .all() as RawScriptRow[];
    const scripts = rows.map(mapScriptRow);
    const scope = opts.scope ?? "all";
    return scripts
      .filter((script) => (scope === "public" ? script.builtin : scope === "mine" ? !script.builtin : true))
      .map(toSummary);
  }

  getScript(scriptId: string): ScriptRecord {
    const row = this.opts.store.dbHandle()
      .query("SELECT id, name, description, language, source, revision, author, created_at, updated_at FROM scripts WHERE id = ?1")
      .get(scriptId) as RawScriptRow | null;
    if (!row) throw new Error(`Script "${scriptId}" not found`);
    return mapScriptRow(row);
  }

  saveScript(input: Record<string, unknown>): ScriptRecord {
    const rawId = input.scriptId ?? input.id;
    const scriptId = typeof rawId === "string" && rawId.trim() ? rawId.trim() : undefined;
    const rawSource = input.source !== undefined ? input.source : input.code;
    if (scriptId) {
      const existing = this.getScript(scriptId);
      if (existing.builtin) {
        throw new Error("Built-in public library scripts cannot be overwritten; save as a new script instead");
      }
      if (input.expectedRevision !== undefined) {
        const expected = Number(input.expectedRevision);
        if (!Number.isInteger(expected) || expected !== existing.revision) {
          throw new Error(`Script revision conflict: expected ${String(input.expectedRevision)}, current is ${existing.revision}`);
        }
      }
      const name = input.name === undefined ? existing.name : String(input.name).trim();
      if (!name || name.length > 120) throw new Error("Script name must be 1..120 characters");
      const description = input.description === undefined ? existing.description : String(input.description).trim().slice(0, 500);
      const language =
        input.language === undefined ? existing.language : input.language === "python" ? "python" : input.language === "javascript" ? "javascript" : null;
      if (!language) throw new Error("Script language must be javascript or python");
      const source = rawSource === undefined ? existing.source : String(rawSource);
      if (!source.trim()) throw new Error("Script source cannot be empty");
      if (source.length > MAX_SOURCE_CHARS) throw new Error("Script source exceeds 200 KB");
      const now = new Date().toISOString();
      const nextRevision = existing.revision + 1;
      this.opts.store.dbHandle()
        .query("UPDATE scripts SET name = ?1, description = ?2, language = ?3, source = ?4, revision = ?5, updated_at = ?6 WHERE id = ?7")
        .run(name, description, language, source, nextRevision, now, scriptId);
      return this.getScript(scriptId);
    }
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 120) throw new Error("Script name must be 1..120 characters");
    const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
    const language = input.language === "python" ? "python" : input.language === "javascript" || input.language === undefined ? "javascript" : null;
    if (!language) throw new Error("Script language must be javascript or python");
    const source = typeof rawSource === "string" ? rawSource : "";
    if (!source.trim()) throw new Error("Script source cannot be empty");
    if (source.length > MAX_SOURCE_CHARS) throw new Error("Script source exceeds 200 KB");
    const id = `sc_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    this.opts.store.dbHandle()
      .query(
        "INSERT INTO scripts (id, name, description, language, source, revision, author, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, 'user', ?6, ?6)"
      )
      .run(id, name, description, language, source, now);
    return this.getScript(id);
  }

  deleteScript(scriptId: string): boolean {
    const existing = this.getScript(scriptId);
    if (existing.builtin) throw new Error("Public library scripts cannot be deleted; save a copy instead");
    const db = this.opts.store.dbHandle();
    db.query("DELETE FROM on_open_scripts WHERE script_id = ?1").run(scriptId);
    return db.query("DELETE FROM scripts WHERE id = ?1").run(scriptId).changes > 0;
  }

  listOnOpen(): Record<string, string> {
    const rows = this.opts.store.dbHandle()
      .query("SELECT profile_id, script_id FROM on_open_scripts LIMIT 2000")
      .all() as Array<{ profile_id: string; script_id: string }>;
    return Object.fromEntries(rows.map((row) => [row.profile_id, row.script_id]));
  }

  getOnOpen(profileId: string): string | null {
    const row = this.opts.store.dbHandle()
      .query("SELECT script_id FROM on_open_scripts WHERE profile_id = ?1")
      .get(profileId) as { script_id: string } | null;
    return row?.script_id ?? null;
  }

  setOnOpen(profileId: string, scriptId: string | null): { profileId: string; scriptId: string | null } {
    if (!this.opts.store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
    const db = this.opts.store.dbHandle();
    if (scriptId === null || scriptId === "") {
      db.query("DELETE FROM on_open_scripts WHERE profile_id = ?1").run(profileId);
      return { profileId, scriptId: null };
    }
    this.getScript(scriptId);
    db.query(
      `INSERT INTO on_open_scripts (profile_id, script_id, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(profile_id) DO UPDATE SET script_id = excluded.script_id, updated_at = excluded.updated_at`
    ).run(profileId, scriptId, new Date().toISOString());
    return { profileId, scriptId };
  }

  async runOnOpen(profileId: string): Promise<ScriptRunSnapshot | null> {
    const scriptId = this.getOnOpen(profileId);
    if (!scriptId) return null;
    try {
      this.getScript(scriptId);
    } catch {
      return null;
    }
    return this.runScript({ scriptId, profileIds: [profileId], triggerType: "on_open" });
  }

  runScript(input: {
    scriptId?: unknown;
    code?: unknown;
    source?: unknown;
    language?: unknown;
    profileIds?: unknown;
    inputs?: unknown;
    params?: unknown;
    headless?: unknown;
    useCredentials?: unknown;
    triggerType?: ScriptTriggerType | undefined;
    scheduleId?: string | undefined;
  }): ScriptRunSnapshot {
    const scriptId = typeof input.scriptId === "string" ? input.scriptId.trim() : "";
    const inlineCode = typeof input.code === "string" ? input.code : typeof input.source === "string" ? input.source : "";
    let script: Pick<ScriptRecord, "id" | "name" | "language" | "source">;
    if (scriptId) {
      script = this.getScript(scriptId);
    } else if (inlineCode.trim()) {
      if (inlineCode.length > MAX_SOURCE_CHARS) throw new Error("Inline script source exceeds 200 KB");
      const lang: ScriptLanguage = input.language === "python" ? "python" : "javascript";
      script = { id: "inline", name: `Inline (${lang})`, language: lang, source: inlineCode };
    } else {
      throw new Error("Either scriptId or inline code is required");
    }
    if (!Array.isArray(input.profileIds)) throw new Error("profileIds must be an array");
    const profileIds = [...new Set(input.profileIds.map((id) => String(id)))];
    if (profileIds.length === 0) throw new Error("At least one profileId is required");
    if (profileIds.length > MAX_PROFILES_PER_RUN) {
      throw new Error(`A script run supports at most ${MAX_PROFILES_PER_RUN} profiles`);
    }
    for (const profileId of profileIds) {
      if (!this.opts.store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
    }
    const rawInputs = input.inputs !== undefined ? input.inputs : input.params;
    const inputs =
      typeof rawInputs === "object" && rawInputs !== null && !Array.isArray(rawInputs)
        ? (rawInputs as Record<string, unknown>)
        : {};
    const triggerType: ScriptTriggerType =
      input.triggerType === "schedule" || input.triggerType === "on_open" || input.triggerType === "mcp"
        ? input.triggerType
        : "manual";
    const id = `run_${crypto.randomBytes(6).toString("hex")}`;
    const createdAt = new Date().toISOString();
    const snapshot: ScriptRunSnapshot = {
      id,
      scriptId: script.id,
      scriptName: script.name,
      status: "running",
      triggerType,
      ...(input.scheduleId ? { scheduleId: input.scheduleId } : {}),
      profiles: profileIds.map((profileId) => ({ profileId, status: "queued" as const })),
      createdAt,
    };
    const active: ActiveRun = {
      ...snapshot,
      scriptSource: script.source,
      scriptLanguage: script.language,
      inputs,
      useCredentials: Boolean(input.useCredentials),
      logText: "",
      stopRequested: false,
      launchedByRun: new Set(),
      children: new Set(),
      subscribers: new Set(),
    };
    this.runs.set(id, active);
    this.persistRun(active);
    active.donePromise = this.processRun(active).catch((err) => {
      this.appendLog(active, undefined, `Run failed: ${err instanceof Error ? err.message : String(err)}`);
      this.finishRun(active);
    });
    return this.toSnapshot(active);
  }

  private toSnapshot(run: ActiveRun): ScriptRunSnapshot {
    return {
      id: run.id,
      scriptId: run.scriptId,
      scriptName: run.scriptName,
      status: run.status,
      triggerType: run.triggerType,
      ...(run.scheduleId ? { scheduleId: run.scheduleId } : {}),
      profiles: run.profiles.map((state) => ({ ...state })),
      createdAt: run.createdAt,
      ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
    };
  }

  private persistRun(run: ActiveRun): void {
    this.opts.store.dbHandle()
      .query(
        `INSERT INTO script_runs (id, script_id, script_name, status, profiles_json, log_text, created_at, finished_at, trigger_type, schedule_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           profiles_json = excluded.profiles_json,
           log_text = excluded.log_text,
           finished_at = excluded.finished_at`
      )
      .run(
        run.id,
        run.scriptId,
        run.scriptName,
        run.status,
        JSON.stringify(run.profiles),
        run.logText,
        run.createdAt,
        run.finishedAt ?? null,
        run.triggerType,
        run.scheduleId ?? null
      );
  }

  private emitState(run: ActiveRun): void {
    const snapshot = this.toSnapshot(run);
    for (const subscriber of run.subscribers) {
      try {
        subscriber({ type: "state", run: snapshot });
      } catch {
        // Subscriber errors must not break a run.
      }
    }
  }

  private appendLog(run: ActiveRun, profileId: string | undefined, message: string, redactions: readonly string[] = []): void {
    const time = new Date().toTimeString().slice(0, 8);
    const prefix = profileId ? `[${time}] [${profileId}] ` : `[${time}] `;
    const line = `${prefix}${redactText(message, redactions)}\n`;
    run.logText += line;
    if (run.logText.length > MAX_LOG_CHARS) {
      run.logText = `... (earlier log truncated) ...\n${run.logText.slice(-MAX_LOG_CHARS + 64)}`;
    }
    this.opts.store.dbHandle().query("UPDATE script_runs SET log_text = ?1 WHERE id = ?2").run(run.logText, run.id);
    for (const subscriber of run.subscribers) {
      try {
        subscriber({ type: "log", line });
      } catch {
        // ignore
      }
    }
  }

  private finishRun(run: ActiveRun): void {
    if (run.status === "finished") return;
    run.status = "finished";
    run.finishedAt = new Date().toISOString();
    this.persistRun(run);
    this.emitState(run);
    // Evict oldest finished runs from memory beyond 50 (they remain in SQLite).
    const finishedIds = [...this.runs.values()]
      .filter((r) => r.status === "finished")
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    while (finishedIds.length > 50) {
      const oldest = finishedIds.shift();
      if (oldest) this.runs.delete(oldest.id);
    }
  }

  private async processRun(run: ActiveRun): Promise<void> {
    const concurrency = Math.min(10, Math.max(1, Number(process.env.NYXIUM_SCRIPT_CONCURRENCY ?? 3) || 3));
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, run.profiles.length) }, async () => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        if (index >= run.profiles.length) return;
        const state = run.profiles[index]!;
        if (run.stopRequested) {
          state.status = "stopped";
          continue;
        }
        await this.executeProfile(run, state);
      }
    });
    await Promise.all(workers);
    this.finishRun(run);
  }

  private async executeProfile(run: ActiveRun, state: ScriptRunProfileState): Promise<void> {
    const profileId = state.profileId;
    state.status = "running";
    this.persistRun(run);
    this.emitState(run);
    const redactions: string[] = [];
    let launchedByRun = false;
    try {
      const profile = this.opts.store.getProfile(profileId);
      if (!profile) throw new Error(`Profile "${profileId}" not found`);
      this.appendLog(run, profileId, `Starting script "${run.scriptName}" (${run.scriptLanguage})`, redactions);
      const wasRunning = Boolean(this.opts.orchestrator.getSession(profileId));
      if (!wasRunning) {
        await this.opts.orchestrator.launchProfile(profileId);
        launchedByRun = true;
        run.launchedByRun.add(profileId);
      }
      if (run.stopRequested) {
        state.status = "stopped";
        return;
      }
      const endpoint = this.opts.orchestrator.getCdpEndpoint(profileId);
      if (!endpoint) {
        throw new Error(`Profile runtime "${profile.browserRuntime ?? "nyxium"}" does not expose a CDP endpoint for Playwright`);
      }
      if (!this.opts.runnerSpawner) {
        await waitForCdpEndpoint(endpoint, 15_000);
      }
      if (run.stopRequested) {
        state.status = "stopped";
        return;
      }
      const credentials: Record<string, string> = {};
      if (run.useCredentials) {
        if (profile.username) credentials.username = profile.username;
        if (profile.password) credentials.password = profile.password;
        if (profile.email) credentials.email = profile.email;
        if (profile.emailPassword) credentials.emailPassword = profile.emailPassword;
        if (profile.totpSecret) {
          const totp = generateTotp(profile.totpSecret);
          if (totp) credentials.twofa = totp.code;
        }
        for (const [key, value] of Object.entries(credentials)) {
          if (key !== "twofa") redactions.push(value);
        }
      }
      const secrets = this.opts.agentSecrets?.getAllValues() ?? {};
      for (const value of Object.values(secrets)) {
        if (value.length >= 3) redactions.push(value);
      }
      if (profile.password) redactions.push(profile.password);
      if (profile.emailPassword) redactions.push(profile.emailPassword);

      const request: RunnerRequest = {
        endpoint,
        language: run.scriptLanguage,
        source: run.scriptSource,
        profile: safeProfilePayload(profile),
        inputs: run.inputs,
        credentials,
        secrets,
        connectTimeoutMs: 20_000,
      };
      const result = await this.runnerSpawner(request, {
        onLog: (message) => this.appendLog(run, profileId, message, redactions),
        onChild: (child) => {
          run.children.add(child);
          child.once("close", () => run.children.delete(child));
        },
      });
      if (run.stopRequested) {
        state.status = "stopped";
        this.appendLog(run, profileId, "Stopped", redactions);
      } else if (result.ok) {
        state.status = "completed";
        this.appendLog(run, profileId, "Completed", redactions);
      } else {
        state.status = "failed";
        state.error = redactText(result.error ?? "Script failed", redactions);
        this.appendLog(run, profileId, `Failed: ${state.error}`, redactions);
      }
    } catch (err) {
      if (run.stopRequested) {
        state.status = "stopped";
      } else {
        state.status = "failed";
        state.error = redactText(err instanceof Error ? err.message : String(err), redactions);
        this.appendLog(run, profileId, `Failed: ${state.error}`, redactions);
      }
    } finally {
      if (launchedByRun) {
        await this.opts.orchestrator.stopProfile(profileId).catch(() => undefined);
        run.launchedByRun.delete(profileId);
      }
      this.persistRun(run);
      this.emitState(run);
    }
  }

  getStatus(): { run: ScriptRunSnapshot | null; runs: ScriptRunSnapshot[] } {
    const activeSnapshots = [...this.runs.values()]
      .filter((run) => run.status !== "finished")
      .map((run) => this.toSnapshot(run));
    const dbRows = this.opts.store.dbHandle()
      .query(
        "SELECT id, script_id, script_name, status, profiles_json, created_at, finished_at, trigger_type, schedule_id FROM script_runs ORDER BY created_at DESC LIMIT 30"
      )
      .all() as Array<{
      id: string;
      script_id: string;
      script_name: string;
      status: string;
      profiles_json: string;
      created_at: string;
      finished_at: string | null;
      trigger_type: string;
      schedule_id: string | null;
    }>;
    const recent: ScriptRunSnapshot[] = dbRows.map((row) => {
      let profiles: ScriptRunProfileState[] = [];
      try {
        const parsed: unknown = JSON.parse(row.profiles_json);
        if (Array.isArray(parsed)) profiles = parsed as ScriptRunProfileState[];
      } catch {
        // ignore malformed profiles json
      }
      return {
        id: row.id,
        scriptId: row.script_id,
        scriptName: row.script_name,
        status: row.status === "running" || row.status === "stopping" ? row.status : "finished",
        triggerType:
          row.trigger_type === "schedule" || row.trigger_type === "on_open" || row.trigger_type === "mcp"
            ? row.trigger_type
            : "manual",
        ...(row.schedule_id ? { scheduleId: row.schedule_id } : {}),
        profiles,
        createdAt: row.created_at,
        ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
      };
    });
    const byId = new Map<string, ScriptRunSnapshot>();
    for (const item of recent) byId.set(item.id, item);
    for (const item of activeSnapshots) byId.set(item.id, item);
    const runs = [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 30);
    return { run: runs[0] ?? null, runs };
  }

  getLog(runId: string, offset = 0): ScriptRunLogResponse {
    const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0;
    const active = this.runs.get(runId);
    if (active) {
      const log = active.logText.slice(safeOffset);
      return { runId, log, nextOffset: active.logText.length, status: active.status };
    }
    const row = this.opts.store.dbHandle()
      .query("SELECT log_text, status FROM script_runs WHERE id = ?1")
      .get(runId) as { log_text: string; status: string } | null;
    if (!row) throw new Error(`Script run "${runId}" not found`);
    const log = row.log_text.slice(safeOffset);
    return {
      runId,
      log,
      nextOffset: row.log_text.length,
      status: row.status === "running" || row.status === "stopping" ? row.status : "finished",
    };
  }

  async stopRun(runId?: string): Promise<{ stoppedRunIds: string[]; run: ScriptRunSnapshot | null }> {
    const single = runId ? this.runs.get(runId) : undefined;
    if (runId && !single) throw new Error(`Active script run "${runId}" not found`);
    const targets = runId
      ? single && single.status !== "finished"
        ? [single]
        : []
      : [...this.runs.values()].filter((r) => r.status !== "finished");
    for (const run of targets) {
      run.status = "stopping";
      run.stopRequested = true;
      for (const child of run.children) {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
      this.emitState(run);
    }
    await Promise.all(targets.map((run) => run.donePromise ?? Promise.resolve()));
    return {
      stoppedRunIds: targets.map((run) => run.id),
      run: targets.length === 1 ? this.toSnapshot(targets[0]!) : null,
    };
  }

  subscribe(
    runId: string,
    listener: (event: { type: "log"; line: string } | { type: "state"; run: ScriptRunSnapshot }) => void
  ): () => void {
    const run = this.runs.get(runId);
    if (!run) return () => {};
    run.subscribers.add(listener);
    return () => {
      run.subscribers.delete(listener);
    };
  }
}
