import crypto from "node:crypto";
import {
  isForbiddenIp,
  isLocalhostName,
  validateDestinationUrl,
  type SsrfValidationOptions,
} from "../network/ssrf_policy";

export type AutomationWorld = "page_main" | "isolated_utility" | "browser_privileged";

export interface CdpCommand {
  method: string;
  url?: string | undefined;
  expression?: string | undefined;
  params?: Record<string, unknown> | undefined;
  world?: AutomationWorld | undefined;
}

export interface CdpDispatchResult {
  ok: boolean;
  method: string;
  world: AutomationWorld;
  evaluated: boolean;
}

export function constantTimeTokenMatch(provided: string, expected: string): boolean {
  if (expected.length === 0 || provided.length === 0) return false;
  const a = crypto.createHash("sha256").update(provided, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

export function extractBearerHeader(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith("bearer ")) {
    return trimmed.slice(7).trim();
  }
  return trimmed;
}

export class HardenedCdpClient {
  constructor(
    private readonly expectedToken: string,
    private readonly allowedOrigins: readonly string[] = []
  ) {
    if (expectedToken.length < 32) {
      throw new Error("HardenedCdpClient requires a >= 32-char bearer token");
    }
  }

  private assertAuthAndOrigin(bearerOrToken: string, origin?: string): void {
    const token = extractBearerHeader(bearerOrToken);
    if (!constantTimeTokenMatch(token, this.expectedToken)) {
      throw new Error("Unauthorized CDP loopback token");
    }
    const originOk =
      this.allowedOrigins.length > 0
        ? origin !== undefined && origin.length > 0 && this.allowedOrigins.includes(origin)
        : origin === undefined || origin.length === 0;
    if (!originOk) {
      throw new Error(`Forbidden CDP origin: ${String(origin)}`);
    }
  }

  dispatch(bearerOrToken: string, cmd: CdpCommand, origin?: string): CdpDispatchResult {
    this.assertAuthAndOrigin(bearerOrToken, origin);

    const world: AutomationWorld = cmd.world ?? "isolated_utility";
    const paramWorld =
      typeof cmd.params?.worldName === "string" ? cmd.params.worldName.trim() : "";
    if (world === "page_main" || paramWorld === "page_main") {
      throw new Error("Forbidden page_main escalation: automation must run inside isolated_utility");
    }
    const paramExpression =
      typeof cmd.params?.expression === "string" ? cmd.params.expression : "";
    const paramSource =
      typeof cmd.params?.source === "string" ? cmd.params.source : "";
    if (
      world === "browser_privileged" &&
      (cmd.method === "Runtime.evaluate" ||
        (typeof cmd.expression === "string" && cmd.expression.length > 0) ||
        paramExpression.length > 0 ||
        paramSource.length > 0)
    ) {
      throw new Error("Forbidden arbitrary expression evaluation inside browser_privileged world");
    }
    const urlsToCheck: string[] = [];
    if (cmd.url !== undefined) urlsToCheck.push(cmd.url);
    if (typeof cmd.params?.url === "string") urlsToCheck.push(cmd.params.url);
    for (const candidateUrl of urlsToCheck) {
      if (/[\x00-\x1f\x7f\\]/.test(candidateUrl)) {
        throw new Error("Invalid control or backslash characters in CDP URL");
      }
      let parsed: URL;
      try {
        parsed = new URL(candidateUrl.trim());
      } catch {
        throw new Error("Invalid URL in CDP command");
      }
      const proto = parsed.protocol.toLowerCase();
      if (proto !== "http:" && proto !== "https:" && proto !== "ws:" && proto !== "wss:") {
        throw new Error(`Blocked CDP URL scheme by synchronous SSRF guard: ${proto}`);
      }
      const host = parsed.hostname.replace(/^\[|\]$/g, "");
      if (host.length === 0 || isLocalhostName(host) || isForbiddenIp(host)) {
        throw new Error(`Blocked CDP URL by synchronous SSRF guard: ${host}`);
      }
    }

    return {
      ok: true,
      method: cmd.method,
      world,
      evaluated:
        (typeof cmd.expression === "string" && cmd.expression.length > 0) ||
        paramExpression.length > 0 ||
        paramSource.length > 0,
    };
  }

  async dispatchWithUrlCheck(
    bearerOrToken: string,
    cmd: CdpCommand,
    origin?: string,
    ssrfOpts: SsrfValidationOptions = {}
  ): Promise<CdpDispatchResult> {
    this.assertAuthAndOrigin(bearerOrToken, origin);
    const urlsToCheck: string[] = [];
    if (cmd.url !== undefined) urlsToCheck.push(cmd.url);
    if (typeof cmd.params?.url === "string") urlsToCheck.push(cmd.params.url);
    for (const candidateUrl of urlsToCheck) {
      const ssrf = await validateDestinationUrl(candidateUrl, ssrfOpts);
      if (!ssrf.allowed) {
        throw new Error(`Blocked navigation by SSRF guard: ${ssrf.reason}`);
      }
    }
    return this.dispatch(bearerOrToken, cmd, origin);
  }

  createIsolatedWorld(bearerOrToken: string, frameId: string, origin?: string): CdpDispatchResult {
    return this.dispatch(
      bearerOrToken,
      {
        method: "Page.createIsolatedWorld",
        expression: frameId,
        world: "isolated_utility",
      },
      origin
    );
  }

  setUserAgentOverride(
    bearerOrToken: string,
    userAgent: string,
    origin?: string
  ): CdpDispatchResult {
    return this.dispatch(
      bearerOrToken,
      {
        method: "Emulation.setUserAgentOverride",
        params: { userAgent },
        world: "browser_privileged",
      },
      origin
    );
  }

  async navigateAndEvaluate(
    bearerOrToken: string,
    targetUrl: string,
    expression: string,
    ssrfOpts: SsrfValidationOptions = {},
    origin?: string
  ): Promise<CdpDispatchResult> {
    return this.dispatchWithUrlCheck(
      bearerOrToken,
      {
        method: "Runtime.evaluate",
        url: targetUrl,
        expression,
        world: "isolated_utility",
      },
      origin,
      ssrfOpts
    );
  }
}
