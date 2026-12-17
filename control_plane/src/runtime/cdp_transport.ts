import net from "node:net";

import { HardenedCdpClient, type AutomationWorld } from "./cdp_client";
import type { SsrfValidationOptions } from "../network/ssrf_policy";

export interface CdpSessionDriver {
  sendCommand<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    world?: AutomationWorld
  ): Promise<T>;
  close(): Promise<void>;
}

export interface LoopbackCdpConnectOptions {
  cdpPort: number;
  expectedToken: string;
  allowedOrigins?: readonly string[] | undefined;
  targetType?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  wsFactory?: ((url: string) => WebSocket) | undefined;
  timeoutMs?: number | undefined;
  ssrfOpts?: SsrfValidationOptions | undefined;
}

interface CdpTargetEntry {
  id?: string;
  type?: string;
  webSocketDebuggerUrl?: string;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export async function allocateLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Failed to allocate loopback port")));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

function validateLoopbackWsUrl(rawUrl: string, expectedPort: number): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Malformed CDP webSocketDebuggerUrl: ${rawUrl}`);
  }
  if (parsed.protocol.toLowerCase() !== "ws:") {
    throw new Error(`CDP WebSocket must use ws:// on loopback: ${parsed.protocol}`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error(`Rejected non-loopback CDP WebSocket host: ${host}`);
  }
  const port = parsed.port.length > 0 ? Number(parsed.port) : 80;
  if (port !== expectedPort) {
    throw new Error(`CDP WebSocket port mismatch: expected ${expectedPort}, got ${port}`);
  }
  return parsed.toString();
}

export class LoopbackCdpTransport implements CdpSessionDriver {
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<number, PendingRpc>();

  private constructor(
    private readonly ws: WebSocket,
    private readonly cdpClient: HardenedCdpClient,
    private readonly bearerToken: string,
    private readonly origin: string | undefined,
    private readonly timeoutMs: number,
    private readonly ssrfOpts: SsrfValidationOptions
  ) {
    this.ws.addEventListener("message", (event) => {
      this.handleMessage(typeof event.data === "string" ? event.data : String(event.data));
    });
    this.ws.addEventListener("close", () => {
      this.rejectAll(new Error("CDP WebSocket connection closed"));
    });
    this.ws.addEventListener("error", () => {
      this.rejectAll(new Error("CDP WebSocket error"));
    });
  }

  static async connect(opts: LoopbackCdpConnectOptions): Promise<LoopbackCdpTransport> {
    if (!Number.isInteger(opts.cdpPort) || opts.cdpPort < 1 || opts.cdpPort > 65535) {
      throw new Error(`Invalid cdpPort: ${String(opts.cdpPort)}`);
    }
    const fetchFn = opts.fetchImpl ?? fetch;
    const timeoutMs = opts.timeoutMs ?? 8000;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let targets: CdpTargetEntry[] = [];
    try {
      const res = await fetchFn(`http://127.0.0.1:${opts.cdpPort}/json/list`, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`CDP /json/list returned HTTP ${res.status}`);
      }
      const parsed: unknown = await res.json();
      if (!Array.isArray(parsed)) {
        throw new Error("CDP /json/list must return an array");
      }
      targets = parsed as CdpTargetEntry[];
    } finally {
      clearTimeout(timer);
    }

    const desiredType = opts.targetType ?? "page";
    const picked =
      targets.find((t) => t.type === desiredType && typeof t.webSocketDebuggerUrl === "string") ??
      targets.find((t) => typeof t.webSocketDebuggerUrl === "string");
    if (!picked || typeof picked.webSocketDebuggerUrl !== "string") {
      throw new Error(`No inspectable CDP target found on 127.0.0.1:${opts.cdpPort}`);
    }

    const wsUrl = validateLoopbackWsUrl(picked.webSocketDebuggerUrl, opts.cdpPort);
    const allowedOrigins = opts.allowedOrigins ?? [`http://127.0.0.1:${opts.cdpPort}`];
    const origin = allowedOrigins[0];
    const cdpClient = new HardenedCdpClient(opts.expectedToken, allowedOrigins);
    const ws = opts.wsFactory ? opts.wsFactory(wsUrl) : new WebSocket(wsUrl);

    await new Promise<void>((resolve, reject) => {
      if (ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }
      const openTimer = setTimeout(() => reject(new Error("CDP WebSocket connect timeout")), timeoutMs);
      ws.addEventListener(
        "open",
        () => {
          clearTimeout(openTimer);
          resolve();
        },
        { once: true }
      );
      ws.addEventListener(
        "error",
        () => {
          clearTimeout(openTimer);
          reject(new Error("Failed to open loopback CDP WebSocket"));
        },
        { once: true }
      );
    });

    return new LoopbackCdpTransport(
      ws,
      cdpClient,
      opts.expectedToken,
      origin,
      timeoutMs,
      opts.ssrfOpts ?? {}
    );
  }

  private handleMessage(raw: string): void {
    let msg: { id?: unknown; result?: unknown; error?: { message?: unknown } } | null = null;
    try {
      msg = JSON.parse(raw) as { id?: unknown; result?: unknown; error?: { message?: unknown } };
    } catch {
      return;
    }
    if (typeof msg?.id !== "number") return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) {
      const errMsg = typeof msg.error.message === "string" ? msg.error.message : "CDP command error";
      entry.reject(new Error(errMsg));
      return;
    }
    entry.resolve(msg.result ?? {});
  }

  private rejectAll(err: Error): void {
    this.closed = true;
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  async sendCommand<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    world: AutomationWorld = "isolated_utility"
  ): Promise<T> {
    if (this.closed) {
      throw new Error("CDP transport is closed");
    }

    const hasUrl = typeof params?.url === "string";
    if (hasUrl) {
      await this.cdpClient.dispatchWithUrlCheck(
        this.bearerToken,
        { method, params, world },
        this.origin,
        this.ssrfOpts
      );
    } else {
      this.cdpClient.dispatch(
        this.bearerToken,
        { method, params, world },
        this.origin
      );
    }

    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, ...(params !== undefined ? { params } : {}) });
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command "${method}" timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      this.pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject,
        timer,
      });

      try {
        this.ws.send(payload);
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error("Failed to send CDP message"));
      }
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.rejectAll(new Error("CDP transport closed by caller"));
    try {
      this.ws.close();
    } catch {
      // Ignore already closed socket
    }
  }
}
