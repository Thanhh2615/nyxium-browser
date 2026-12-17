import { assertSafeProfileId } from "../config/profile_id";
import { validateDestinationUrl, type SsrfValidationOptions } from "../network/ssrf_policy";
import type { CdpSessionDriver } from "./cdp_transport";
import type { NyxiumProcessOrchestrator } from "./process_orchestrator";
import type { ProfileStore } from "./profile_store";

const LOCALE_WARMUP_SITES: Record<string, readonly string[]> = {
  "vi-VN": [
    "https://vnexpress.net/",
    "https://tuoitre.vn/",
    "https://thanhnien.vn/",
    "https://vietnamnet.vn/",
    "https://kenh14.vn/",
    "https://dantri.com.vn/",
  ],
  "en-US": [
    "https://www.wikipedia.org/",
    "https://news.ycombinator.com/",
    "https://www.bbc.com/",
    "https://www.npr.org/",
    "https://www.reuters.com/",
  ],
  "en-GB": [
    "https://www.bbc.co.uk/",
    "https://www.theguardian.com/",
    "https://www.wikipedia.org/",
    "https://www.reuters.com/",
  ],
  "ja-JP": [
    "https://www.nhk.or.jp/",
    "https://www.yahoo.co.jp/",
    "https://ja.wikipedia.org/",
    "https://nikkei.com/",
  ],
  "ko-KR": [
    "https://www.naver.com/",
    "https://www.daum.net/",
    "https://ko.wikipedia.org/",
  ],
  "de-DE": [
    "https://www.spiegel.de/",
    "https://www.zeit.de/",
    "https://de.wikipedia.org/",
  ],
  "fr-FR": [
    "https://www.lemonde.fr/",
    "https://www.lefigaro.fr/",
    "https://fr.wikipedia.org/",
  ],
};

export interface WarmupStartOptions {
  urls?: readonly string[] | undefined;
  maxSites?: number | undefined;
  dwellMs?: number | undefined;
  ssrfOpts?: SsrfValidationOptions | undefined;
}

export interface WarmupStatus {
  profileId: string;
  state: "idle" | "running" | "completed" | "stopped" | "failed";
  completed: number;
  total: number;
  skipped: number;
  currentUrl?: string | undefined;
  error?: string | undefined;
}

interface InternalWarmupState {
  status: WarmupStatus;
  controller: AbortController;
  promise: Promise<void>;
}

async function sleepAbortable(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  if (ms <= 0) return true;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export class CookieWarmupRunner {
  private readonly jobs = new Map<string, InternalWarmupState>();

  constructor(
    private readonly store: ProfileStore,
    private readonly orchestrator: NyxiumProcessOrchestrator
  ) {}

  selectUrlsForLocale(locale: string, maxSites: number): string[] {
    const exact = LOCALE_WARMUP_SITES[locale];
    const langPrefix = locale.split("-")[0]?.toLowerCase() ?? "";
    const fallbackMatch =
      exact ??
      Object.entries(LOCALE_WARMUP_SITES).find(([k]) =>
        k.toLowerCase().startsWith(`${langPrefix}-`)
      )?.[1] ??
      LOCALE_WARMUP_SITES["en-US"] ??
      [];
    return fallbackMatch.slice(0, maxSites);
  }

  getStatus(profileId: string): WarmupStatus {
    const safeId = assertSafeProfileId(profileId);
    const existing = this.jobs.get(safeId);
    if (!existing) {
      return {
        profileId: safeId,
        state: "idle",
        completed: 0,
        total: 0,
        skipped: 0,
      };
    }
    return { ...existing.status };
  }

  async start(profileId: string, opts: WarmupStartOptions = {}): Promise<WarmupStatus> {
    const safeId = assertSafeProfileId(profileId);
    const profile = this.store.getProfile(safeId);
    if (!profile) {
      throw new Error(`Profile "${safeId}" not found`);
    }
    if (!this.orchestrator.getSession(safeId)) {
      throw new Error(`Profile "${safeId}" must be running before starting cookie warm-up`);
    }

    const previous = this.jobs.get(safeId);
    if (previous && previous.status.state === "running") {
      previous.controller.abort();
      await previous.promise.catch(() => undefined);
    }

    const maxSites =
      typeof opts.maxSites === "number" && Number.isFinite(opts.maxSites)
        ? Math.min(20, Math.max(1, Math.trunc(opts.maxSites)))
        : 5;
    const dwellMs =
      typeof opts.dwellMs === "number" && Number.isFinite(opts.dwellMs)
        ? Math.min(10_000, Math.max(0, Math.trunc(opts.dwellMs)))
        : 1200;

    const rawCandidates =
      opts.urls && opts.urls.length > 0
        ? opts.urls.slice(0, maxSites)
        : this.selectUrlsForLocale(profile.fingerprint.locale, maxSites);

    const safeUrls: string[] = [];
    let skipped = 0;
    for (const candidate of rawCandidates) {
      if (typeof candidate !== "string") {
        skipped += 1;
        continue;
      }
      const trimmed = candidate.trim();
      let parsed: URL | null = null;
      try {
        parsed = new URL(trimmed);
      } catch {
        skipped += 1;
        continue;
      }
      const proto = parsed.protocol.toLowerCase();
      if (proto !== "http:" && proto !== "https:") {
        skipped += 1;
        continue;
      }
      const ssrf = await validateDestinationUrl(trimmed, opts.ssrfOpts);
      if (!ssrf.allowed) {
        skipped += 1;
        continue;
      }
      safeUrls.push(trimmed);
    }

    const driver: CdpSessionDriver = await this.orchestrator.getCdpDriver(safeId);
    const controller = new AbortController();
    const status: WarmupStatus = {
      profileId: safeId,
      state: "running",
      completed: 0,
      total: safeUrls.length,
      skipped,
    };

    const runPromise = (async () => {
      try {
        for (const targetUrl of safeUrls) {
          if (controller.signal.aborted) {
            status.state = "stopped";
            delete status.currentUrl;
            return;
          }
          status.currentUrl = targetUrl;
          await driver.sendCommand("Page.navigate", { url: targetUrl }, "isolated_utility");
          const okToContinue = await sleepAbortable(dwellMs, controller.signal);
          if (!okToContinue) {
            status.state = "stopped";
            delete status.currentUrl;
            return;
          }
          status.completed += 1;
        }
        delete status.currentUrl;
        status.state = "completed";
      } catch (err) {
        delete status.currentUrl;
        if (controller.signal.aborted) {
          status.state = "stopped";
          return;
        }
        status.state = "failed";
        status.error = err instanceof Error ? err.message : "Warm-up execution failed";
      }
    })();

    this.jobs.set(safeId, { status, controller, promise: runPromise });
    return { ...status };
  }

  stop(profileId: string): boolean {
    const safeId = assertSafeProfileId(profileId);
    const job = this.jobs.get(safeId);
    if (!job || job.status.state !== "running") return false;
    job.controller.abort();
    job.status.state = "stopped";
    return true;
  }

  async waitForCompletion(profileId: string): Promise<WarmupStatus> {
    const safeId = assertSafeProfileId(profileId);
    const job = this.jobs.get(safeId);
    if (job) {
      await job.promise;
    }
    return this.getStatus(safeId);
  }

  stopAll(): void {
    for (const [id] of this.jobs.entries()) {
      this.stop(id);
    }
  }
}
