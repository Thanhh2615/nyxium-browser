import { describe, expect, test } from "bun:test";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import {
  fitWindowBounds,
  resolveWindowFitTarget,
  startWindowFitWatcher,
  type WindowFitBounds,
  type WindowFitTarget,
} from "../../control_plane/src/runtime/window_fit";

const AREA = { left: 0, top: 0, width: 1440, height: 852 };
const TARGET: WindowFitTarget = { area: AREA, scale: 1, screen: { width: 1440, height: 900 } };

const tick = (count = 1) => new Promise((resolve) => setTimeout(resolve, count * 5 + 5));

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !check()) {
    await tick();
  }
  expect(check()).toBe(true);
}

describe("Window-fit CDP bounds parity", () => {
  test("resolves profile screen area, scale, and whole screen coherently", () => {
    const base = createNyxiumProfilePreset({
      id: "window_fit_target",
      name: "Window Fit Target",
      os: "windows",
      countryCode: "US",
      noiseStrategy: "noise-pro",
    });
    const profile = {
      ...base,
      fingerprint: {
        ...base.fingerprint,
        os: "windows" as const,
        screen: { width: 1536, height: 864, colorDepth: 24, deviceScaleFactor: 1.25 },
      },
    };
    expect(resolveWindowFitTarget(profile)).toEqual({
      area: { left: 0, top: 0, width: 1536, height: 816 },
      scale: 1.25,
      screen: { width: 1536, height: 864 },
    });
  });

  test("fitWindowBounds matches maximized borders, normal shrink-only, and fractional rounding", () => {
    expect(
      fitWindowBounds({ left: -4, top: -4, width: 1928, height: 1040, windowState: "maximized" }, TARGET)
    ).toEqual(AREA);
    expect(
      fitWindowBounds({ left: 1916, top: -8, width: 1936, height: 1048, windowState: "maximized" }, TARGET)
    ).toEqual({ left: 1924, top: 0, width: 1440, height: 852 });
    expect(
      fitWindowBounds({ left: -4, top: -4, width: 1374, height: 736, windowState: "maximized" }, TARGET)
    ).toBeNull();
    expect(
      fitWindowBounds({ left: 100, top: 20, width: 1700, height: 1000, windowState: "normal" }, TARGET)
    ).toEqual({ left: 100, top: 20, width: 1440, height: 852 });
    expect(
      fitWindowBounds({ left: 0, top: 0, width: 960, height: 1032, windowState: "normal" }, TARGET)
    ).toEqual({ left: 0, top: 0, width: 960, height: 852 });
    expect(
      fitWindowBounds({ left: 2400, top: 300, width: 936, height: 810, windowState: "normal" }, TARGET)
    ).toBeNull();
    expect(
      fitWindowBounds({ left: 0, top: 0, width: 1920, height: 1080, windowState: "fullscreen" }, TARGET)
    ).toBeNull();
    expect(
      fitWindowBounds({ left: -32000, top: -32000, width: 160, height: 28, windowState: "minimized" }, TARGET)
    ).toBeNull();

    const scaled: WindowFitTarget = {
      area: { left: 0, top: 0, width: 1536, height: 826 },
      scale: 1.25,
      screen: { width: 1536, height: 826 },
    };
    expect(
      fitWindowBounds({ left: -6, top: -6, width: 1550, height: 839, windowState: "maximized" }, scaled)
    ).toBeNull();
    expect(
      fitWindowBounds(
        { left: -6, top: -6, width: 1550, height: 839, windowState: "maximized" },
        { area: { left: 0, top: 0, width: 1536, height: 816 }, scale: 1.25, screen: { width: 1536, height: 816 } }
      )
    ).toEqual({ left: 0, top: 0, width: 1536, height: 816 });
    expect(
      fitWindowBounds(
        { left: -6, top: -6, width: 1550, height: 839, windowState: "maximized" },
        { area: { left: 0, top: 0, width: 1093, height: 566 }, scale: 1.25, screen: { width: 1093, height: 566 } }
      )
    ).toEqual({ left: 0, top: 0, width: 1092, height: 565 });
    expect(
      fitWindowBounds(
        { left: 0, top: 0, width: 1700, height: 900, windowState: "normal" },
        { area: { left: 0, top: 0, width: 1093, height: 566 }, scale: 1.5, screen: { width: 1093, height: 566 } }
      )
    ).toEqual({ left: 0, top: 0, width: 1092, height: 566 });
  });
});

type SocketListener = (event: { data?: unknown }) => void;
interface RecordedSet {
  windowId: number;
  bounds: WindowFitBounds;
}

function fakeWebSocketClass(
  windows: Map<number, WindowFitBounds>,
  sets: RecordedSet[],
  refuse = false
): { SocketCtor: typeof WebSocket; socketRef: { current: { closed: boolean; url: string } | null } } {
  const socketRef: { current: { closed: boolean; url: string } | null } = { current: null };
  class FakeSocket {
    private readonly listeners = new Map<string, Array<{ fn: SocketListener; once: boolean }>>();
    closed = false;

    constructor(public readonly url: string) {
      socketRef.current = this;
      queueMicrotask(() => this.emit("open", {}));
    }

    addEventListener(type: string, listener: SocketListener, options?: { once?: boolean } | boolean): void {
      const once = typeof options === "boolean" ? options : Boolean(options?.once);
      const current = this.listeners.get(type) ?? [];
      current.push({ fn: listener, once });
      this.listeners.set(type, current);
    }

    emit(type: string, event: { data?: unknown }): void {
      const current = this.listeners.get(type) ?? [];
      this.listeners.set(
        type,
        current.filter((entry) => !entry.once)
      );
      for (const entry of current) {
        entry.fn(event);
      }
    }

    send(raw: string): void {
      const message = JSON.parse(raw) as { id: number; method: string; params?: Record<string, unknown> };
      const params = message.params ?? {};
      const windowId = typeof params.windowId === "number" ? params.windowId : 0;
      let result: unknown = {};
      if (message.method === "Target.getTargets") {
        result = {
          targetInfos: Array.from(windows.keys()).map((id) => ({ type: "page", targetId: `t${id}` })),
        };
      } else if (message.method === "Browser.getWindowForTarget") {
        const targetId = typeof params.targetId === "string" ? params.targetId : "";
        result = { windowId: Number(targetId.slice(1)) };
      } else if (message.method === "Browser.getWindowBounds") {
        result = { bounds: windows.get(windowId) };
      } else if (message.method === "Browser.setWindowBounds") {
        const next = (params.bounds ?? {}) as WindowFitBounds;
        sets.push({ windowId, bounds: next });
        if (!refuse) {
          const current = windows.get(windowId) ?? {};
          windows.set(windowId, { ...current, ...next });
        }
      }
      queueMicrotask(() => this.emit("message", { data: JSON.stringify({ id: message.id, result }) }));
    }

    close(): void {
      if (this.closed) return;
      this.closed = true;
      this.emit("close", {});
    }
  }
  return { SocketCtor: FakeSocket as unknown as typeof WebSocket, socketRef };
}

const fakeFetch = (async () => ({
  ok: true,
  json: async () => ({ webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/test" }),
})) as unknown as typeof fetch;

describe("Window-fit CDP watcher", () => {
  test("fixes maximize immediately, shrinks oversized normal windows after settling, and stops cleanly", async () => {
    const windows = new Map<number, WindowFitBounds>([
      [1, { left: 0, top: 0, width: 936, height: 810, windowState: "normal" }],
    ]);
    const sets: RecordedSet[] = [];
    const { SocketCtor, socketRef } = fakeWebSocketClass(windows, sets);
    const watcher = startWindowFitWatcher(9222, TARGET, {
      fetchImpl: fakeFetch,
      WebSocketCtor: SocketCtor,
      intervalMs: 5,
      connectTimeoutMs: 1000,
      commandTimeoutMs: 1000,
    });

    await waitFor(() => socketRef.current !== null);
    await tick(3);
    expect(sets).toEqual([]);

    windows.set(1, { left: -4, top: -4, width: 1928, height: 1040, windowState: "maximized" });
    await waitFor(() => sets.length === 2);
    expect(sets).toEqual([
      { windowId: 1, bounds: { windowState: "normal" } },
      { windowId: 1, bounds: AREA },
    ]);

    windows.set(1, { left: 0, top: 0, width: 1700, height: 1000, windowState: "normal" });
    await waitFor(() => sets.length === 3);
    expect(sets[2]).toEqual({
      windowId: 1,
      bounds: { left: 0, top: 0, width: 1440, height: 852 },
    });

    watcher.stop();
    expect(socketRef.current?.closed).toBe(true);
  });

  test("does not repeat a refused resize until the window bounds change", async () => {
    const windows = new Map<number, WindowFitBounds>([
      [1, { left: -4, top: -4, width: 1928, height: 1040, windowState: "maximized" }],
    ]);
    const sets: RecordedSet[] = [];
    const { SocketCtor } = fakeWebSocketClass(windows, sets, true);
    const watcher = startWindowFitWatcher(9222, TARGET, {
      fetchImpl: fakeFetch,
      WebSocketCtor: SocketCtor,
      intervalMs: 5,
      connectTimeoutMs: 1000,
      commandTimeoutMs: 1000,
    });

    await waitFor(() => sets.length === 2);
    await tick(6);
    expect(sets.length).toBe(2);

    windows.set(1, { left: -4, top: -4, width: 1928, height: 1041, windowState: "maximized" });
    await waitFor(() => sets.length === 4);
    watcher.stop();
  });
});
