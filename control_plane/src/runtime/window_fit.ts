import type { NyxiumProfile } from "../config/profile_schema";
import { resolveScreenGeometry } from "../fingerprint/screen_geometry";

const RESIZE_BORDER = 8;
const SETTLE_READS = 4;

export interface WindowFitArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface WindowFitBounds {
  left?: number | undefined;
  top?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  windowState?: string | undefined;
}

export interface WindowFitTarget {
  area: WindowFitArea;
  scale: number;
  screen: { width: number; height: number };
}

export interface WindowFitWatcher {
  stop(): void;
}

export interface WindowFitWatcherOptions {
  fetchImpl?: typeof fetch | undefined;
  WebSocketCtor?: typeof WebSocket | undefined;
  intervalMs?: number | undefined;
  connectTimeoutMs?: number | undefined;
  commandTimeoutMs?: number | undefined;
}

export function resolveWindowFitTarget(profile: NyxiumProfile): WindowFitTarget {
  const fp = profile.fingerprint;
  const geometry = resolveScreenGeometry(fp.screen, fp.os);
  return {
    area: {
      left: geometry.availLeft,
      top: geometry.availTop,
      width: geometry.availWidth,
      height: geometry.availHeight,
    },
    scale: fp.screen.deviceScaleFactor,
    screen: {
      width: Math.trunc(fp.screen.width),
      height: Math.trunc(fp.screen.height),
    },
  };
}

function maximizedBorder(bounds: WindowFitBounds): number {
  const insets = [-(bounds.left ?? 0), -(bounds.top ?? 0)].filter((inset) => inset > 0 && inset <= 16);
  return insets.length > 0 ? Math.min(...insets) : 0;
}

function sizeAtScale(size: number, scale: number): number {
  let fitted = size;
  while (fitted > 1 && Math.ceil(Math.ceil(fitted * scale - 1e-6) / scale - 1e-6) > size) {
    fitted -= 1;
  }
  return fitted;
}

export function fitWindowBounds(bounds: WindowFitBounds, target: WindowFitTarget): WindowFitArea | null {
  if (bounds.windowState === "minimized" || bounds.windowState === "fullscreen") {
    return null;
  }
  if (
    bounds.left === undefined ||
    bounds.top === undefined ||
    bounds.width === undefined ||
    bounds.height === undefined
  ) {
    return null;
  }
  const maximized = bounds.windowState === "maximized";
  const border = maximized ? maximizedBorder(bounds) : 0;
  const left = bounds.left + border;
  const top = bounds.top + border;
  const width = bounds.width - 2 * border;
  const height = bounds.height - 2 * border;
  const slack = maximized ? (Number.isInteger(target.scale) ? 0 : 2) : RESIZE_BORDER;
  if (width <= target.screen.width + slack && height <= target.screen.height + slack) {
    return null;
  }
  return {
    left,
    top,
    width: Math.min(width, sizeAtScale(target.area.width, target.scale)),
    height: Math.min(height, sizeAtScale(target.area.height, target.scale)),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function validateLoopbackBrowserWsUrl(rawUrl: string, expectedPort: number): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol.toLowerCase() !== "ws:") {
    throw new Error(`CDP browser WebSocket must use ws://: ${parsed.protocol}`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error(`Rejected non-loopback CDP browser WebSocket host: ${host}`);
  }
  const port = parsed.port.length > 0 ? Number(parsed.port) : 80;
  if (port !== expectedPort) {
    throw new Error(`CDP browser WebSocket port mismatch: expected ${expectedPort}, got ${port}`);
  }
  return parsed.toString();
}

function coerceBounds(value: unknown): WindowFitBounds | null {
  if (!isRecord(value)) return null;
  const bounds: WindowFitBounds = {};
  if (typeof value.left === "number") bounds.left = value.left;
  if (typeof value.top === "number") bounds.top = value.top;
  if (typeof value.width === "number") bounds.width = value.width;
  if (typeof value.height === "number") bounds.height = value.height;
  if (typeof value.windowState === "string") bounds.windowState = value.windowState;
  return bounds;
}

interface PendingCommand {
  resolve: (value: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface WindowTrack {
  seen: string;
  stable: number;
  fixed: boolean;
  giveUp: string | undefined;
}

export function startWindowFitWatcher(
  cdpPort: number,
  target: WindowFitTarget,
  options: WindowFitWatcherOptions = {}
): WindowFitWatcher {
  const fetchFn = options.fetchImpl ?? fetch;
  const SocketCtor = options.WebSocketCtor ?? WebSocket;
  const intervalMs = options.intervalMs ?? 2000;
  const connectTimeoutMs = options.connectTimeoutMs ?? 20000;
  const commandTimeoutMs = options.commandTimeoutMs ?? 4000;
  const pending = new Map<number, PendingCommand>();
  const windows = new Map<number, WindowTrack>();
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let connectAbort: AbortController | undefined;
  let nextId = 1;
  let reads = 0;
  let windowIds: number[] = [];
  let stopped = false;

  const finishPending = () => {
    for (const [id, entry] of pending.entries()) {
      clearTimeout(entry.timer);
      entry.resolve(undefined);
      pending.delete(id);
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    connectAbort?.abort();
    connectAbort = undefined;
    finishPending();
    const current = socket;
    socket = undefined;
    if (current) {
      try {
        current.close();
      } catch {
        // Socket already closed
      }
    }
  };

  const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    const current = socket;
    if (stopped || !current) return Promise.resolve(undefined);
    const id = nextId++;
    return new Promise<unknown>((resolve) => {
      const commandTimer = setTimeout(() => {
        pending.delete(id);
        resolve(undefined);
      }, commandTimeoutMs);
      pending.set(id, { resolve, timer: commandTimer });
      try {
        current.send(JSON.stringify({ id, method, params }));
      } catch {
        clearTimeout(commandTimer);
        pending.delete(id);
        resolve(undefined);
      }
    });
  };

  const tick = async (): Promise<void> => {
    if (reads++ % 5 === 0) {
      const rawTargets = await send("Target.getTargets");
      const ids = new Set<number>();
      const targetInfos =
        isRecord(rawTargets) && Array.isArray(rawTargets.targetInfos) ? rawTargets.targetInfos : [];
      for (const candidate of targetInfos) {
        if (!isRecord(candidate) || candidate.type !== "page" || typeof candidate.targetId !== "string") {
          continue;
        }
        const found = await send("Browser.getWindowForTarget", { targetId: candidate.targetId });
        if (isRecord(found) && typeof found.windowId === "number") {
          ids.add(found.windowId);
        }
      }
      windowIds = Array.from(ids);
      for (const id of Array.from(windows.keys())) {
        if (!ids.has(id)) windows.delete(id);
      }
    }

    for (const windowId of windowIds) {
      if (stopped) return;
      const rawBounds = await send("Browser.getWindowBounds", { windowId });
      const bounds = coerceBounds(isRecord(rawBounds) ? rawBounds.bounds : undefined);
      if (!bounds) continue;
      const seen = JSON.stringify(bounds);
      const track = windows.get(windowId) ?? { seen: "", stable: 0, fixed: false, giveUp: undefined };
      windows.set(windowId, track);
      const fit = fitWindowBounds(bounds, target);
      track.stable = seen === track.seen ? track.stable + 1 : 0;
      track.seen = seen;
      if (!fit) {
        track.fixed = false;
        continue;
      }
      if (track.fixed) {
        track.fixed = false;
        track.giveUp = seen;
        continue;
      }
      if (seen === track.giveUp) continue;
      if (bounds.windowState === "normal" && track.stable < SETTLE_READS) continue;
      track.fixed = true;
      if (bounds.windowState === "maximized") {
        await send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
      }
      await send("Browser.setWindowBounds", { windowId, bounds: fit });
      const afterRaw = await send("Browser.getWindowBounds", { windowId });
      const after = coerceBounds(isRecord(afterRaw) ? afterRaw.bounds : undefined);
      if (after && fitWindowBounds(after, target) === null) {
        track.fixed = false;
        track.seen = JSON.stringify(after);
        track.stable = 0;
      }
    }
  };

  const loop = () => {
    if (stopped) return;
    tick()
      .catch(() => undefined)
      .finally(() => {
        if (!stopped) timer = setTimeout(loop, intervalMs);
      });
  };

  const handleMessage = (event: MessageEvent) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
    } catch {
      return;
    }
    if (!isRecord(parsed) || typeof parsed.id !== "number") return;
    const entry = pending.get(parsed.id);
    if (!entry) return;
    pending.delete(parsed.id);
    clearTimeout(entry.timer);
    entry.resolve(parsed.error ? undefined : (parsed.result ?? {}));
  };

  const attach = (opened: WebSocket) => {
    if (stopped) {
      try {
        opened.close();
      } catch {
        // Socket already closed
      }
      return;
    }
    socket = opened;
    opened.addEventListener("message", handleMessage);
    opened.addEventListener("close", stop);
    opened.addEventListener("error", stop);
    loop();
  };

  const openBrowserSocket = async (deadline: number): Promise<WebSocket | null> => {
    while (!stopped && Date.now() < deadline) {
      const controller = new AbortController();
      connectAbort = controller;
      const fetchTimer = setTimeout(() => controller.abort(), Math.max(100, Math.min(2000, deadline - Date.now())));
      try {
        const response = await fetchFn(`http://127.0.0.1:${cdpPort}/json/version`, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
        });
        if (response.ok) {
          const version: unknown = await response.json();
          const rawUrl =
            isRecord(version) && typeof version.webSocketDebuggerUrl === "string"
              ? version.webSocketDebuggerUrl
              : null;
          if (rawUrl) {
            const wsUrl = validateLoopbackBrowserWsUrl(rawUrl, cdpPort);
            const candidate = new SocketCtor(wsUrl);
            const ready = await new Promise<boolean>((resolve) => {
              let settled = false;
              const complete = (value: boolean) => {
                if (settled) return;
                settled = true;
                clearTimeout(openTimer);
                resolve(value);
              };
              const openTimer = setTimeout(
                () => complete(false),
                Math.max(100, Math.min(3000, deadline - Date.now()))
              );
              candidate.addEventListener("open", () => complete(true), { once: true });
              candidate.addEventListener("error", () => complete(false), { once: true });
            });
            if (ready) return candidate;
            try {
              candidate.close();
            } catch {
              // Socket already closed
            }
          }
        }
      } catch {
        // Browser is still starting or the endpoint refused the connection
      } finally {
        clearTimeout(fetchTimer);
        if (connectAbort === controller) connectAbort = undefined;
      }
      if (stopped) return null;
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(250, Math.max(0, deadline - Date.now()))));
    }
    return null;
  };

  const deadline = Date.now() + connectTimeoutMs;
  void openBrowserSocket(deadline)
    .then((opened) => {
      if (!opened) {
        stop();
        return;
      }
      attach(opened);
    })
    .catch(() => stop());

  return { stop };
}
