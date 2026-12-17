import { assertSafeProfileId } from "../config/profile_id";
import { coerceFiniteNumber } from "../config/profile_schema";
import { validateDestinationUrl, type SsrfValidationOptions } from "../network/ssrf_policy";
import type { CdpSessionDriver } from "./cdp_transport";
import type { NyxiumProcessOrchestrator } from "./process_orchestrator";

export type SynchronizerAction =
  | { type: "navigate"; url: string }
  | { type: "click"; x: number; y: number }
  | { type: "type"; text: string }
  | { type: "scroll"; deltaX?: number | undefined; deltaY: number };

export interface SynchronizerStatus {
  active: boolean;
  leaderProfileId: string | null;
  followerProfileIds: string[];
  jitterRangeMs: [number, number];
  actionsDispatched: number;
}

function clampJitterRange(
  raw?: readonly [number, number] | { minMs: number; maxMs: number }
): [number, number] {
  if (!raw) return [15, 65];
  const minRaw = Array.isArray(raw) ? raw[0] : (raw as { minMs: number; maxMs: number }).minMs;
  const maxRaw = Array.isArray(raw) ? raw[1] : (raw as { minMs: number; maxMs: number }).maxMs;
  const min = Number.isFinite(minRaw) ? Math.min(2000, Math.max(0, Math.trunc(minRaw))) : 0;
  const max = Number.isFinite(maxRaw) ? Math.min(2000, Math.max(min, Math.trunc(maxRaw))) : min;
  return [min, max];
}

function randomIntBetween(min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(Math.random() * (max - min + 1));
}

export class WindowSynchronizer {
  private active = false;
  private leaderProfileId: string | null = null;
  private followerProfileIds: string[] = [];
  private jitterRangeMs: [number, number] = [15, 65];
  private actionsDispatched = 0;
  private generation = 0;

  constructor(private readonly orchestrator: NyxiumProcessOrchestrator) {}

  async start(
    leaderProfileId: string,
    followerProfileIds: readonly string[],
    jitterRange?: readonly [number, number] | { minMs: number; maxMs: number }
  ): Promise<SynchronizerStatus> {
    const safeLeader = assertSafeProfileId(leaderProfileId);
    if (!Array.isArray(followerProfileIds) || followerProfileIds.length === 0) {
      throw new Error("WindowSynchronizer requires at least one follower profile");
    }
    if (followerProfileIds.length > 20) {
      throw new Error("WindowSynchronizer supports at most 20 followers");
    }

    const dedupFollowers: string[] = [];
    const seen = new Set<string>();
    for (const rawFid of followerProfileIds) {
      const fid = assertSafeProfileId(rawFid);
      if (fid === safeLeader) {
        throw new Error(`Synchronizer follower list cannot contain leader "${safeLeader}"`);
      }
      if (!seen.has(fid)) {
        seen.add(fid);
        dedupFollowers.push(fid);
      }
    }

    if (!this.orchestrator.getSession(safeLeader)) {
      throw new Error(`Leader profile "${safeLeader}" is not running`);
    }
    for (const fid of dedupFollowers) {
      if (!this.orchestrator.getSession(fid)) {
        throw new Error(`Follower profile "${fid}" is not running`);
      }
      await this.orchestrator.getCdpDriver(fid);
    }

    this.generation += 1;
    this.active = true;
    this.leaderProfileId = safeLeader;
    this.followerProfileIds = dedupFollowers;
    this.jitterRangeMs = clampJitterRange(jitterRange);
    this.actionsDispatched = 0;

    return this.getStatus();
  }

  stop(): SynchronizerStatus {
    this.generation += 1;
    this.active = false;
    this.leaderProfileId = null;
    this.followerProfileIds = [];
    return this.getStatus();
  }

  getStatus(): SynchronizerStatus {
    return {
      active: this.active,
      leaderProfileId: this.leaderProfileId,
      followerProfileIds: [...this.followerProfileIds],
      jitterRangeMs: [...this.jitterRangeMs] as [number, number],
      actionsDispatched: this.actionsDispatched,
    };
  }

  private async sendActionToDriver(
    driver: CdpSessionDriver,
    action: SynchronizerAction
  ): Promise<void> {
    switch (action.type) {
      case "navigate": {
        await driver.sendCommand("Page.navigate", { url: action.url }, "isolated_utility");
        return;
      }
      case "click": {
        const x = Math.trunc(coerceFiniteNumber(action.x, "x", -1_000_000, 1_000_000));
        const y = Math.trunc(coerceFiniteNumber(action.y, "y", -1_000_000, 1_000_000));
        await driver.sendCommand(
          "Input.dispatchMouseEvent",
          { type: "mousePressed", x, y, button: "left", clickCount: 1 },
          "browser_privileged"
        );
        await driver.sendCommand(
          "Input.dispatchMouseEvent",
          { type: "mouseReleased", x, y, button: "left", clickCount: 1 },
          "browser_privileged"
        );
        return;
      }
      case "type": {
        const text = typeof action.text === "string" ? action.text.slice(0, 4096) : "";
        await driver.sendCommand("Input.insertText", { text }, "browser_privileged");
        return;
      }
      case "scroll": {
        const deltaX =
          action.deltaX === undefined
            ? 0
            : Math.trunc(coerceFiniteNumber(action.deltaX, "deltaX", -1_000_000, 1_000_000));
        const deltaY = Math.trunc(coerceFiniteNumber(action.deltaY, "deltaY", -1_000_000, 1_000_000));
        await driver.sendCommand(
          "Input.dispatchMouseEvent",
          { type: "mouseWheel", x: 100, y: 100, deltaX, deltaY },
          "browser_privileged"
        );
        return;
      }
    }
  }

  async dispatchLeaderAction(
    action: SynchronizerAction,
    ssrfOpts: SsrfValidationOptions = {}
  ): Promise<{ dispatched: number; errors: Array<{ profileId: string; error: string }> }> {
    if (!this.active || !this.leaderProfileId) {
      throw new Error("WindowSynchronizer is not active");
    }

    if (action.type === "click") {
      coerceFiniteNumber(action.x, "x", -1_000_000, 1_000_000);
      coerceFiniteNumber(action.y, "y", -1_000_000, 1_000_000);
    } else if (action.type === "scroll") {
      if (action.deltaX !== undefined) {
        coerceFiniteNumber(action.deltaX, "deltaX", -1_000_000, 1_000_000);
      }
      coerceFiniteNumber(action.deltaY, "deltaY", -1_000_000, 1_000_000);
    }

    if (action.type === "navigate") {
      const parsed = new URL(action.url);
      const proto = parsed.protocol.toLowerCase();
      if (proto !== "http:" && proto !== "https:") {
        throw new Error(`Unsupported synchronizer navigate scheme: ${proto}`);
      }
      const ssrf = await validateDestinationUrl(action.url, ssrfOpts);
      if (!ssrf.allowed) {
        throw new Error(`Blocked synchronizer navigate URL by SSRF guard: ${ssrf.reason}`);
      }
    }

    const gen = this.generation;
    const [minMs, maxMs] = this.jitterRangeMs;
    const followers = [...this.followerProfileIds];
    let dispatched = 0;
    const errors: Array<{ profileId: string; error: string }> = [];

    await Promise.all(
      followers.map(async (fid) => {
        const delayMs = randomIntBetween(minMs, maxMs);
        if (delayMs > 0) {
          await Bun.sleep(delayMs);
        }
        if (!this.active || this.generation !== gen) {
          return;
        }
        try {
          const driver = await this.orchestrator.getCdpDriver(fid);
          await this.sendActionToDriver(driver, action);
          dispatched += 1;
        } catch (err) {
          errors.push({
            profileId: fid,
            error: err instanceof Error ? err.message : "Follower dispatch failed",
          });
        }
      })
    );

    if (this.active && this.generation === gen) {
      this.actionsDispatched += 1;
    }
    return { dispatched, errors };
  }
}
