#!/usr/bin/env node
/**
 * Nyxium stdio MCP host (53 tools: 22 Nyxium management tools + 31 Playwright MCP tools).
 * Connects to the running Nyxium Control Center over `/api/agent/rpc` (auto-discovered via
 * `%LOCALAPPDATA%/Nyxium/agent-runtime.json` or configured via NYXIUM_CONTROL_URL + NYXIUM_MCP_TOKEN).
 */

import fs from "node:fs";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createConnection } from "@playwright/mcp";
import {
  FILTERED_PLAYWRIGHT_TOOLS,
  NYXIUM_MCP_TOOLS,
  NYXIUM_TOOL_TO_METHOD,
  PLAYWRIGHT_CAPABILITIES,
} from "./nyxium-tools.mjs";

function resolveRuntimeConnection() {
  const envUrl = process.env.NYXIUM_CONTROL_URL?.trim();
  const envToken = (process.env.NYXIUM_MCP_TOKEN ?? process.env.NYXIUM_API_KEY)?.trim();
  if (envUrl && envToken) {
    return { baseUrl: envUrl.replace(/\/+$/, ""), token: envToken };
  }
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const candidates = [
    process.env.NYXIUM_AGENT_RUNTIME_FILE?.trim(),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nyxium", "agent-runtime.json") : null,
    path.join(repoRoot, "build", "nyxium_ui_data", "agent-runtime.json"),
    path.join(process.cwd(), ".nyxium-state", "agent-runtime.json"),
  ].filter(Boolean);
  for (const runtimeFile of candidates) {
    if (fs.existsSync(runtimeFile)) {
      const raw = JSON.parse(fs.readFileSync(runtimeFile, "utf8"));
      if (raw && typeof raw.port === "number" && typeof raw.token === "string") {
        return {
          baseUrl: (envUrl || `http://127.0.0.1:${raw.port}`).replace(/\/+$/, ""),
          token: envToken || raw.token,
        };
      }
    }
  }
  throw new Error(
    "Nyxium Control Center is not running or NYXIUM_CONTROL_URL/NYXIUM_MCP_TOKEN is not set."
  );
}

async function callControlRpc(method, params) {
  const { baseUrl, token } = resolveRuntimeConnection();
  const response = await fetch(`${baseUrl}/api/agent/rpc`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "X-Nyxium-Token": token,
    },
    body: JSON.stringify({ method, params: params ?? {} }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    throw new Error(data.error?.message || `RPC ${method} failed (${response.status})`);
  }
  return data.result;
}

let cachedPlaywrightTools = null;
let activeProfileId = null;
let activeCdpEndpoint = null;
let pwConn = null;

async function getPlaywrightTools() {
  if (cachedPlaywrightTools) return cachedPlaywrightTools;
  const conn = await createConnection({ capabilities: PLAYWRIGHT_CAPABILITIES });
  try {
    const handler = conn._requestHandlers.get("tools/list");
    const raw = handler ? await handler({ method: "tools/list", params: {} }, {}) : { tools: [] };
    cachedPlaywrightTools = (raw.tools ?? [])
      .filter((t) => !FILTERED_PLAYWRIGHT_TOOLS.has(t.name))
      .map((t) => ({
        name: t.name,
        description: t.description ?? `Playwright tool ${t.name}`,
        inputSchema: t.inputSchema ?? { type: "object", properties: {} },
      }));
    return cachedPlaywrightTools;
  } finally {
    await conn.close().catch(() => undefined);
  }
}

async function closePlaywright() {
  if (pwConn) {
    const c = pwConn;
    pwConn = null;
    activeCdpEndpoint = null;
    await c.close().catch(() => undefined);
  }
}

async function ensurePlaywright() {
  if (!activeProfileId) {
    throw new Error("No active profile selected. Call nyxium_open_profile first.");
  }
  const status = await callControlRpc("browser.status", { profileId: activeProfileId });
  if (!status?.running || !status?.port) {
    throw new Error(`Profile "${activeProfileId}" is not running with CDP.`);
  }
  const endpoint = `http://127.0.0.1:${status.port}`;
  if (pwConn && activeCdpEndpoint === endpoint) return pwConn;
  await closePlaywright();
  pwConn = await createConnection({
    browser: { cdpEndpoint: endpoint },
    capabilities: PLAYWRIGHT_CAPABILITIES,
  });
  activeCdpEndpoint = endpoint;
  return pwConn;
}

const server = new Server(
  { name: "nyxium-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  const pwTools = await getPlaywrightTools();
  return {
    tools: [...NYXIUM_MCP_TOOLS, ...pwTools],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const toolName = request.params.name;
  const args = request.params.arguments ?? {};
  const nyxMethod = NYXIUM_TOOL_TO_METHOD[toolName];
  if (nyxMethod) {
    try {
      const effectiveArgs =
        toolName === "browser_close" && !args.profileId && activeProfileId
          ? { ...args, profileId: activeProfileId }
          : args;
      const result = await callControlRpc(nyxMethod, effectiveArgs);
      if (toolName === "nyxium_open_profile" && typeof args.profileId === "string") {
        if (activeProfileId !== args.profileId) {
          await closePlaywright();
          activeProfileId = args.profileId;
        }
      } else if (toolName === "browser_close") {
        if (!effectiveArgs.profileId || effectiveArgs.profileId === activeProfileId) {
          await closePlaywright();
          activeProfileId = null;
        }
      }
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    } catch (err) {
      return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
    }
  }

  try {
    const conn = await ensurePlaywright();
    const handler = conn._requestHandlers.get("tools/call");
    if (!handler) throw new Error("Playwright MCP handler unavailable");
    const res = await handler({ method: "tools/call", params: { name: toolName, arguments: args } }, {});
    return res;
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
