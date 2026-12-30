import crypto from "node:crypto";
import type http from "node:http";
import { createConnection, type PlaywrightMcpConnection, type PlaywrightMcpTool } from "@playwright/mcp";
import {
  FILTERED_PLAYWRIGHT_TOOLS,
  NYXIUM_MCP_TOOLS,
  NYXIUM_TOOL_TO_METHOD,
  PLAYWRIGHT_CAPABILITIES,
  type McpToolDefinition,
} from "../../../agent/nyxium-tools.mjs";
import { constantTimeTokenMatch, extractBearerHeader } from "./cdp_client";
import { dispatchAgentMcpMethod, type AgentMcpServices } from "./mcp_gateway";
import type { ApiKeyStore } from "./settings_store";

export { NYXIUM_MCP_TOOLS, type McpToolDefinition } from "../../../agent/nyxium-tools.mjs";

interface McpSessionState {
  id: string;
  activeProfileId: string | null;
  activeCdpEndpoint: string | null;
  pwConnection: PlaywrightMcpConnection | null;
}

export class McpHttpHandler {
  private readonly sessions = new Map<string, McpSessionState>();
  private cachedPlaywrightTools: McpToolDefinition[] | null = null;
  private playwrightToolsPromise: Promise<McpToolDefinition[]> | null = null;

  constructor(
    private readonly services: AgentMcpServices,
    private readonly sessionToken: string,
    private readonly apiKeys: ApiKeyStore
  ) {}

  private isAuthorized(req: http.IncomingMessage): boolean {
    const authHdr = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const bearer = extractBearerHeader(authHdr);
    const xApiKey = typeof req.headers["x-api-key"] === "string" ? req.headers["x-api-key"].trim() : "";
    const xTok = typeof req.headers["x-nyxium-token"] === "string" ? req.headers["x-nyxium-token"].trim() : "";
    const candidate = bearer || xApiKey || xTok;
    if (!candidate) return false;
    if (constantTimeTokenMatch(candidate, this.sessionToken)) return true;
    return this.apiKeys.verify(candidate, "mcp") !== null;
  }

  async getPlaywrightTools(): Promise<McpToolDefinition[]> {
    if (this.cachedPlaywrightTools) return this.cachedPlaywrightTools;
    if (!this.playwrightToolsPromise) {
      this.playwrightToolsPromise = (async () => {
        const conn = await createConnection({ capabilities: [...PLAYWRIGHT_CAPABILITIES] });
        try {
          const listHandler = conn._requestHandlers?.get("tools/list");
          const raw = listHandler
            ? ((await listHandler({ method: "tools/list", params: {} }, {})) as { tools?: PlaywrightMcpTool[] })
            : { tools: [] };
          const filtered = (raw.tools ?? [])
            .filter((t) => !FILTERED_PLAYWRIGHT_TOOLS.has(t.name))
            .map((t) => ({
              name: t.name,
              description: t.description ?? `Playwright MCP tool ${t.name}`,
              inputSchema: t.inputSchema ?? { type: "object", properties: {} },
            }));
          this.cachedPlaywrightTools = filtered;
          return filtered;
        } finally {
          await conn.close().catch(() => undefined);
        }
      })().catch((err) => {
        this.playwrightToolsPromise = null;
        throw err;
      });
    }
    return this.playwrightToolsPromise;
  }

  async listAllTools(): Promise<McpToolDefinition[]> {
    const pwTools = await this.getPlaywrightTools();
    return [...NYXIUM_MCP_TOOLS, ...pwTools];
  }

  async getSummary(): Promise<{
    protocolVersion: string;
    totalTools: number;
    nyxiumToolsCount: number;
    playwrightToolsCount: number;
    nyxiumTools: string[];
    playwrightTools: string[];
  }> {
    const pwTools = await this.getPlaywrightTools();
    return {
      protocolVersion: "2025-03-26",
      totalTools: NYXIUM_MCP_TOOLS.length + pwTools.length,
      nyxiumToolsCount: NYXIUM_MCP_TOOLS.length,
      playwrightToolsCount: pwTools.length,
      nyxiumTools: NYXIUM_MCP_TOOLS.map((t) => t.name),
      playwrightTools: pwTools.map((t) => t.name),
    };
  }

  private getOrCreateSession(sessionId?: string): McpSessionState {
    if (sessionId && this.sessions.has(sessionId)) {
      return this.sessions.get(sessionId)!;
    }
    const MAX_SESSIONS = 64;
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey !== undefined) {
        const oldest = this.sessions.get(oldestKey);
        this.sessions.delete(oldestKey);
        if (oldest) void this.closeSessionPlaywright(oldest);
      }
    }
    const id = sessionId || crypto.randomBytes(16).toString("hex");
    const state: McpSessionState = {
      id,
      activeProfileId: null,
      activeCdpEndpoint: null,
      pwConnection: null,
    };
    this.sessions.set(id, state);
    return state;
  }

  private async closeSessionPlaywright(state: McpSessionState): Promise<void> {
    if (state.pwConnection) {
      const conn = state.pwConnection;
      state.pwConnection = null;
      state.activeCdpEndpoint = null;
      await conn.close().catch(() => undefined);
    }
  }

  private async ensurePlaywrightConnection(state: McpSessionState): Promise<PlaywrightMcpConnection> {
    let profileId = state.activeProfileId;
    if (!profileId) {
      const running = this.services.orchestrator.listSessions()[0];
      if (!running) {
        throw new Error("No running profile selected. Call nyxium_open_profile first.");
      }
      profileId = running.profileId;
      state.activeProfileId = profileId;
    }
    const cdpEndpoint = this.services.orchestrator.getCdpEndpoint(profileId);
    if (!cdpEndpoint) {
      throw new Error(`Profile "${profileId}" has no active CDP endpoint (Firefox profiles do not expose CDP).`);
    }
    if (state.pwConnection && state.activeCdpEndpoint === cdpEndpoint) {
      return state.pwConnection;
    }
    await this.closeSessionPlaywright(state);
    state.pwConnection = await createConnection({
      browser: { cdpEndpoint },
      capabilities: [...PLAYWRIGHT_CAPABILITIES],
    });
    state.activeCdpEndpoint = cdpEndpoint;
    return state.pwConnection;
  }

  async callTool(
    toolName: string,
    args: Record<string, unknown>,
    session: McpSessionState
  ): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
    const nyxMethod = NYXIUM_TOOL_TO_METHOD[toolName];
    if (nyxMethod) {
      try {
        const effectiveArgs =
          toolName === "browser_close" && !args.profileId && session.activeProfileId
            ? { ...args, profileId: session.activeProfileId }
            : args;
        const result = await dispatchAgentMcpMethod(this.services, nyxMethod, effectiveArgs);
        if (toolName === "nyxium_open_profile" && typeof args.profileId === "string") {
          if (session.activeProfileId !== args.profileId) {
            await this.closeSessionPlaywright(session);
            session.activeProfileId = args.profileId;
          }
        } else if (toolName === "browser_close") {
          const closedId = typeof effectiveArgs.profileId === "string" ? effectiveArgs.profileId : null;
          if (!closedId || closedId === session.activeProfileId) {
            await this.closeSessionPlaywright(session);
            session.activeProfileId = null;
          }
        }
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    }

    const pwTools = await this.getPlaywrightTools();
    if (!pwTools.some((t) => t.name === toolName)) {
      return {
        isError: true,
        content: [{ type: "text", text: `Unknown MCP tool: ${toolName}` }],
      };
    }

    try {
      const conn = await this.ensurePlaywrightConnection(session);
      const callHandler = conn._requestHandlers?.get("tools/call");
      if (!callHandler) {
        throw new Error("Playwright MCP tools/call handler unavailable");
      }
      const res = (await callHandler(
        { method: "tools/call", params: { name: toolName, arguments: args } },
        {}
      )) as { content?: Array<{ type: "text"; text: string }>; isError?: boolean };
      return {
        content: Array.isArray(res.content) ? res.content : [{ type: "text", text: JSON.stringify(res) }],
        ...(res.isError ? { isError: true } : {}),
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
      };
    }
  }

  async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse, bodyText?: string): Promise<void> {
    if (!this.isAuthorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized MCP request" } }));
      return;
    }

    const method = req.method ?? "GET";
    const hdrSession = typeof req.headers["mcp-session-id"] === "string" ? req.headers["mcp-session-id"].trim() : "";

    if (method === "DELETE") {
      if (hdrSession && this.sessions.has(hdrSession)) {
        const state = this.sessions.get(hdrSession)!;
        await this.closeSessionPlaywright(state);
        this.sessions.delete(hdrSession);
      }
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET") {
      const summary = await this.getSummary();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, transport: "streamable-http", ...summary }));
      return;
    }

    if (method !== "POST") {
      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Method Not Allowed" }));
      return;
    }

    let raw = bodyText;
    if (raw === undefined) {
      raw = await new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let settled = false;
        req.on("data", (chunk: Buffer) => {
          if (settled) return;
          total += chunk.length;
          if (total > 2_000_000) {
            settled = true;
            req.destroy();
            reject(new Error("MCP request body too large"));
            return;
          }
          chunks.push(chunk);
        });
        req.on("end", () => {
          if (settled) return;
          settled = true;
          resolve(Buffer.concat(chunks).toString("utf8"));
        });
        req.on("error", (err) => {
          if (settled) return;
          settled = true;
          reject(err);
        });
      });
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
      return;
    }

    const rpcId = msg.id ?? null;
    const rpcMethod = typeof msg.method === "string" ? msg.method : "";
    const params =
      typeof msg.params === "object" && msg.params !== null && !Array.isArray(msg.params)
        ? (msg.params as Record<string, unknown>)
        : {};
    const session = this.getOrCreateSession(hdrSession || undefined);

    const reply = (status: number, payload: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Mcp-Session-Id": session.id,
      });
      res.end(JSON.stringify(payload));
    };

    if (rpcMethod === "notifications/initialized" || rpcMethod === "notifications/cancelled") {
      res.writeHead(202, { "Mcp-Session-Id": session.id });
      res.end();
      return;
    }

    if (rpcMethod === "initialize") {
      reply(200, {
        jsonrpc: "2.0",
        id: rpcId,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "nyxium-mcp", version: "1.0.0" },
        },
      });
      return;
    }

    if (rpcMethod === "ping") {
      reply(200, { jsonrpc: "2.0", id: rpcId, result: {} });
      return;
    }

    if (rpcMethod === "tools/list") {
      const tools = await this.listAllTools();
      reply(200, { jsonrpc: "2.0", id: rpcId, result: { tools } });
      return;
    }

    if (rpcMethod === "tools/call") {
      const name = typeof params.name === "string" ? params.name : "";
      const args =
        typeof params.arguments === "object" && params.arguments !== null && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      const result = await this.callTool(name, args, session);
      reply(200, { jsonrpc: "2.0", id: rpcId, result });
      return;
    }

    reply(200, {
      jsonrpc: "2.0",
      id: rpcId,
      error: { code: -32601, message: `Method not found: ${rpcMethod}` },
    });
  }

  async close(): Promise<void> {
    for (const state of this.sessions.values()) {
      await this.closeSessionPlaywright(state);
    }
    this.sessions.clear();
  }
}
