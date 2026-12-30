/**
 * Single source of truth for Nyxium MCP tool definitions and Playwright MCP filter settings.
 * Shared by both the stdio MCP host (`agent/nyxium-mcp.mjs`) and the Streamable HTTP MCP handler
 * (`control_plane/src/runtime/mcp_http.ts`).
 */

function createReadonlySet(values) {
  const set = new Set(values);
  const deny = () => {
    throw new TypeError("FILTERED_PLAYWRIGHT_TOOLS is readonly");
  };
  Object.defineProperties(set, {
    add: { value: deny },
    delete: { value: deny },
    clear: { value: deny },
  });
  return Object.freeze(set);
}

export const FILTERED_PLAYWRIGHT_TOOLS = createReadonlySet(["browser_close", "browser_install"]);

export const PLAYWRIGHT_CAPABILITIES = Object.freeze([
  "core",
  "core-tabs",
  "vision",
  "pdf",
  "testing",
  "tracing",
]);

const NYXIUM_TOOL_SPECS = [
  {
    name: "nyxium_list_profiles",
    method: "profiles.list",
    description:
      "List all Nyxium browser profiles with runtime, folder, tags, running status, and redacted proxy.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "nyxium_create_profile",
    method: "profiles.create",
    description:
      "Create a new browser profile with optional runtime (nyxium, chromium-159, firefox-159, cloakbrowser), proxy, group, or temporary flag.",
    inputSchema: {
      type: "object",
      properties: {
        input: { type: "object" },
        proxyFrom: { type: "string" },
        temporary: { type: "boolean" },
      },
    },
  },
  {
    name: "nyxium_update_profile",
    method: "profiles.update",
    description:
      "Update a closed profile's metadata, credentials, TOTP secret, proxy, tags, notes, resolution, or assigned extensions.",
    inputSchema: {
      type: "object",
      required: ["profileId", "set"],
      properties: {
        profileId: { type: "string" },
        expectedVersion: { type: "number" },
        proxyFrom: { type: "string" },
        set: { type: "object" },
      },
    },
  },
  {
    name: "nyxium_delete_profile",
    method: "profiles.delete",
    description: "Soft-delete a closed profile by moving it to Trash.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "nyxium_new_identity",
    method: "profiles.newIdentity",
    description: "Rotate fingerprint identity and wipe profile browser storage.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "nyxium_replace_proxies",
    method: "profiles.replaceProxies",
    description:
      "Bulk replace proxies across matching profiles via JSON or CSV payload with dry-run support.",
    inputSchema: {
      type: "object",
      properties: {
        dryRun: { type: "boolean" },
        format: { type: "string", enum: ["json", "csv"] },
        csv: { type: "string" },
        rows: { type: "array", items: { type: "object" } },
      },
    },
  },
  {
    name: "nyxium_get_totp",
    method: "profiles.totp",
    description: "Generate the current 6-digit RFC 6238 TOTP 2FA code for a profile.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "nyxium_open_profile",
    method: "browser.open",
    description: "Launch a browser profile and attach Playwright MCP tools to its CDP session.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "nyxium_browser_status",
    method: "browser.status",
    description:
      "Check whether a browser profile is currently running and retrieve its CDP endpoint.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "browser_close",
    method: "browser.close",
    description:
      "Close a running Nyxium browser profile (or the currently active Playwright profile).",
    inputSchema: {
      type: "object",
      properties: { profileId: { type: "string" } },
    },
  },
  {
    name: "nyxium_list_runtimes",
    method: "runtimes.list",
    description:
      "List available and installed browser runtimes (Nyxium 154, Chromium 159, Firefox 159, CloakBrowser).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "nyxium_list_scripts",
    method: "scripts.list",
    description: "List saved automation scripts and bundled public script library templates.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "nyxium_get_script",
    method: "scripts.get",
    description: "Read a script's full source code and metadata by scriptId.",
    inputSchema: {
      type: "object",
      required: ["scriptId"],
      properties: { scriptId: { type: "string" } },
    },
  },
  {
    name: "nyxium_save_script",
    method: "scripts.save",
    description: "Create or update a JavaScript or Python Playwright automation script.",
    inputSchema: {
      type: "object",
      required: ["name", "code"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        language: { type: "string", enum: ["javascript", "python"] },
        code: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "nyxium_run_script",
    method: "scripts.run",
    description: "Execute a Playwright JS/Python script across one or more profiles.",
    inputSchema: {
      type: "object",
      required: ["profileIds"],
      properties: {
        scriptId: { type: "string" },
        code: { type: "string" },
        language: { type: "string", enum: ["javascript", "python"] },
        profileIds: { type: "array", items: { type: "string" } },
        params: { type: "object" },
      },
    },
  },
  {
    name: "nyxium_script_status",
    method: "scripts.status",
    description: "List active and recent script execution runs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "nyxium_script_log",
    method: "scripts.log",
    description: "Read incremental live stdout/stderr log output for a script run.",
    inputSchema: {
      type: "object",
      required: ["runId"],
      properties: {
        runId: { type: "string" },
        offset: { type: "number" },
      },
    },
  },
  {
    name: "nyxium_stop_script",
    method: "scripts.stop",
    description: "Stop a running script execution by runId (or stop all running scripts).",
    inputSchema: {
      type: "object",
      properties: { runId: { type: "string" } },
    },
  },
  {
    name: "nyxium_set_on_open",
    method: "scripts.onOpen",
    description: "Bind or clear an automatic on-open script for a profile.",
    inputSchema: {
      type: "object",
      required: ["profileId"],
      properties: {
        profileId: { type: "string" },
        scriptId: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "nyxium_list_schedules",
    method: "schedules.list",
    description: "List scheduled automation jobs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "nyxium_save_schedule",
    method: "schedules.save",
    description:
      "Create or update a recurring schedule (everyHours or dailyAt) for a script.",
    inputSchema: {
      type: "object",
      required: ["name", "scriptId", "profileIds"],
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        scriptId: { type: "string" },
        profileIds: { type: "array", items: { type: "string" } },
        everyHours: { type: "number" },
        dailyAt: { type: "string" },
        enabled: { type: "boolean" },
      },
    },
  },
  {
    name: "nyxium_delete_schedule",
    method: "schedules.delete",
    description: "Delete a scheduled automation job by scheduleId.",
    inputSchema: {
      type: "object",
      required: ["scheduleId"],
      properties: { scheduleId: { type: "string" } },
    },
  },
];

export const NYXIUM_MCP_TOOLS = Object.freeze(
  NYXIUM_TOOL_SPECS.map(({ name, description, inputSchema }) =>
    Object.freeze({ name, description, inputSchema })
  )
);

export const NYXIUM_TOOL_TO_METHOD = Object.freeze(
  Object.fromEntries(NYXIUM_TOOL_SPECS.map((tool) => [tool.name, tool.method]))
);
