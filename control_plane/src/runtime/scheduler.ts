import crypto from "node:crypto";
import type { ProfileStore } from "./profile_store";
import type { ScriptRunSnapshot, ScriptService } from "./scripts_runtime";

export interface ScheduleJob {
  id: string;
  name: string;
  scriptId: string;
  profileIds: string[];
  everyHours?: number;
  dailyAt?: string;
  inputs: Record<string, unknown>;
  headless: boolean;
  useCredentials: boolean;
  enabled: boolean;
  lastRunAt?: string;
  lastRunId?: string;
  lastError?: string;
  nextRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleListResult {
  jobs: ScheduleJob[];
  history: ScriptRunSnapshot[];
  onOpen: Record<string, string>;
}

const JOBS_KEY = "scheduler.jobs";
const DAILY_AT = /^([01]\d|2[0-3]):[0-5]\d$/;

function computeNextScheduleRun(
  job: Pick<ScheduleJob, "everyHours" | "dailyAt">,
  fromMs = Date.now()
): string | null {
  if (typeof job.everyHours === "number" && Number.isFinite(job.everyHours) && job.everyHours > 0) {
    return new Date(fromMs + job.everyHours * 3_600_000).toISOString();
  }
  if (typeof job.dailyAt === "string" && DAILY_AT.test(job.dailyAt)) {
    const [hoursRaw, minutesRaw] = job.dailyAt.split(":");
    const hours = Number(hoursRaw);
    const minutes = Number(minutesRaw);
    const next = new Date(fromMs);
    next.setHours(hours, minutes, 0, 0);
    if (next.getTime() <= fromMs) {
      next.setDate(next.getDate() + 1);
    }
    return next.toISOString();
  }
  return null;
}

export interface SchedulerOptions {
  tickIntervalMs?: number | undefined;
  autoStart?: boolean | undefined;
}

export class SchedulerService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly intervalMs: number;

  constructor(
    private readonly store: ProfileStore,
    private readonly scripts: ScriptService,
    opts: SchedulerOptions = {}
  ) {
    const envInterval = Number(process.env.NYXIUM_SCHEDULER_INTERVAL_MS ?? "");
    this.intervalMs =
      opts.tickIntervalMs && opts.tickIntervalMs >= 1000
        ? opts.tickIntervalMs
        : Number.isFinite(envInterval) && envInterval >= 1000
          ? envInterval
          : 30_000;
    if (opts.autoStart !== false) this.start();
  }

  private loadJobs(): ScheduleJob[] {
    const row = this.store.dbHandle()
      .query("SELECT value FROM settings WHERE key = ?1")
      .get(JOBS_KEY) as { value: string } | null;
    if (!row) return [];
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is ScheduleJob => typeof item === "object" && item !== null);
    } catch {
      return [];
    }
  }

  private saveJobs(jobs: readonly ScheduleJob[]): void {
    const now = new Date().toISOString();
    this.store.dbHandle()
      .query(
        `INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(JOBS_KEY, JSON.stringify(jobs), now);
  }

  list(): ScheduleListResult {
    const jobs = this.loadJobs().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const history = this.scripts
      .getStatus()
      .runs.filter((run) => run.triggerType === "schedule")
      .slice(0, 20);
    return { jobs, history, onOpen: this.scripts.listOnOpen() };
  }

  getJob(id: string): ScheduleJob | null {
    return this.loadJobs().find((job) => job.id === id) ?? null;
  }

  save(input: Record<string, unknown>): ScheduleJob {
    const jobs = this.loadJobs();
    const rawSchId = input.scheduleId ?? input.id;
    const scheduleId = typeof rawSchId === "string" && rawSchId.trim() ? rawSchId.trim() : undefined;
    const existing = scheduleId ? jobs.find((job) => job.id === scheduleId) : undefined;
    if (scheduleId && !existing) throw new Error(`Schedule "${scheduleId}" not found`);

    const scriptId =
      input.scriptId !== undefined ? String(input.scriptId).trim() : existing?.scriptId ?? "";
    if (!scriptId) throw new Error("scriptId is required");
    const script = this.scripts.getScript(scriptId);

    let profileIds = existing?.profileIds ?? [];
    if (input.profileIds !== undefined) {
      if (!Array.isArray(input.profileIds)) throw new Error("profileIds must be an array");
      profileIds = [...new Set(input.profileIds.map((id) => String(id)))];
      if (profileIds.length === 0) throw new Error("At least one profileId is required");
      for (const profileId of profileIds) {
        if (!this.store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
      }
    } else if (!existing && profileIds.length === 0) {
      throw new Error("At least one profileId is required");
    }

    const everyHoursRaw = input.everyHours !== undefined ? input.everyHours : existing?.everyHours;
    const dailyAtRaw = input.dailyAt !== undefined ? input.dailyAt : existing?.dailyAt;
    let everyHours: number | undefined;
    let dailyAt: string | undefined;
    if (everyHoursRaw !== undefined && everyHoursRaw !== null && everyHoursRaw !== "") {
      const hours = Number(everyHoursRaw);
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 365) {
        throw new Error("everyHours must be a positive number");
      }
      everyHours = hours;
    }
    if (dailyAtRaw !== undefined && dailyAtRaw !== null && dailyAtRaw !== "") {
      const text = String(dailyAtRaw).trim();
      if (!DAILY_AT.test(text)) throw new Error("dailyAt must be HH:MM (24-hour local time)");
      dailyAt = text;
    }
    if (everyHours !== undefined && dailyAt !== undefined) {
      throw new Error("Set either everyHours or dailyAt, not both");
    }
    if (everyHours === undefined && dailyAt === undefined) {
      throw new Error("Set everyHours or dailyAt");
    }

    const inputs =
      input.inputs === undefined
        ? existing?.inputs ?? {}
        : typeof input.inputs === "object" && input.inputs !== null && !Array.isArray(input.inputs)
          ? (input.inputs as Record<string, unknown>)
          : (() => {
              throw new Error("inputs must be an object");
            })();
    const headless = input.headless === undefined ? existing?.headless ?? false : Boolean(input.headless);
    const useCredentials =
      input.useCredentials === undefined ? existing?.useCredentials ?? false : Boolean(input.useCredentials);
    const enabled = input.enabled === undefined ? existing?.enabled ?? true : Boolean(input.enabled);
    const nameRaw = input.name === undefined ? existing?.name ?? `Schedule: ${script.name}` : String(input.name).trim();
    const name = nameRaw.slice(0, 120);
    if (!name) throw new Error("Schedule name cannot be empty");

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const timing = { ...(everyHours !== undefined ? { everyHours } : {}), ...(dailyAt !== undefined ? { dailyAt } : {}) };
    const nextRunAt = enabled ? computeNextScheduleRun(timing, nowMs) ?? undefined : undefined;

    const job: ScheduleJob = {
      id: existing?.id ?? `sch_${crypto.randomBytes(6).toString("hex")}`,
      name,
      scriptId,
      profileIds,
      ...timing,
      inputs,
      headless,
      useCredentials,
      enabled,
      ...(existing?.lastRunAt ? { lastRunAt: existing.lastRunAt } : {}),
      ...(existing?.lastRunId ? { lastRunId: existing.lastRunId } : {}),
      ...(existing?.lastError ? { lastError: existing.lastError } : {}),
      ...(nextRunAt ? { nextRunAt } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const nextJobs = existing ? jobs.map((item) => (item.id === existing.id ? job : item)) : [...jobs, job];
    this.saveJobs(nextJobs);
    return job;
  }

  delete(scheduleId: string): boolean {
    const jobs = this.loadJobs();
    const next = jobs.filter((job) => job.id !== scheduleId);
    if (next.length === jobs.length) return false;
    this.saveJobs(next);
    return true;
  }

  tick(nowMs = Date.now()): ScriptRunSnapshot[] {
    const jobs = this.loadJobs();
    if (jobs.length === 0) return [];
    const nowIso = new Date(nowMs).toISOString();
    const started: ScriptRunSnapshot[] = [];
    let changed = false;
    const nextJobs = jobs.map((job) => {
      if (!job.enabled) return job;
      const due = job.nextRunAt ? Date.parse(job.nextRunAt) : NaN;
      if (Number.isFinite(due) && due > nowMs) return job;
      changed = true;
      const timing = {
        ...(job.everyHours !== undefined ? { everyHours: job.everyHours } : {}),
        ...(job.dailyAt !== undefined ? { dailyAt: job.dailyAt } : {}),
      };
      const nextRunAt = computeNextScheduleRun(timing, nowMs) ?? undefined;
      try {
        const run = this.scripts.runScript({
          scriptId: job.scriptId,
          profileIds: job.profileIds,
          inputs: job.inputs,
          headless: job.headless,
          useCredentials: job.useCredentials,
          triggerType: "schedule",
          scheduleId: job.id,
        });
        started.push(run);
        const { lastError: _drop, ...rest } = job;
        return {
          ...rest,
          lastRunAt: nowIso,
          lastRunId: run.id,
          ...(nextRunAt ? { nextRunAt } : {}),
          updatedAt: nowIso,
        };
      } catch (err) {
        return {
          ...job,
          lastRunAt: nowIso,
          lastError: err instanceof Error ? err.message : String(err),
          ...(nextRunAt ? { nextRunAt } : {}),
          updatedAt: nowIso,
        };
      }
    });
    if (changed) this.saveJobs(nextJobs);
    return started;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch {
        // Never crash the server on a scheduler tick.
      }
    }, this.intervalMs);
    const maybeUnref = this.timer as unknown as { unref?: () => void };
    maybeUnref.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
