import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { buildChromiumRuntimeExtraArgs, writeFirefoxUserPrefs } from "../../control_plane/src/runtime/browser_runtimes";
import { generateTotp } from "../../control_plane/src/runtime/totp";
import { renderDashboardHtml } from "../../control_plane/src/ui/dashboard_html";
import { startNyxiumUiServer, type UiServerHandle } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore on Windows locked handles
    }
  });
  return dir;
}

/** Build a valid minimal uncompressed (STORE) ZIP archive for extension upload testing. */
function makeMinimalZip(files: Record<string, string>): Uint8Array {
  const entries: Array<{ name: Buffer; data: Buffer; offset: number; crc: number }> = [];
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunks: Buffer[] = [];
  let offset = 0;
  for (const [nameStr, content] of Object.entries(files)) {
    const name = Buffer.from(nameStr, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    entries.push({ name, data, offset, crc });
    chunks.push(local, data);
    offset += local.length + data.length;
  }
  const cdStart = offset;
  for (const entry of entries) {
    const cd = Buffer.alloc(46 + entry.name.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(entry.crc, 16);
    cd.writeUInt32LE(entry.data.length, 20);
    cd.writeUInt32LE(entry.data.length, 24);
    cd.writeUInt16LE(entry.name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(entry.offset, 42);
    entry.name.copy(cd, 46);
    chunks.push(cd);
    offset += cd.length;
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(offset - cdStart, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);
  chunks.push(eocd);
  return new Uint8Array(Buffer.concat(chunks));
}

async function startTestServer(): Promise<{ ui: UiServerHandle; tmpDir: string; authHeaders: Record<string, string> }> {
  const tmpDir = createTempDir("nyxium_parity_");
  const fakeChrome = path.join(tmpDir, "fake-chrome.exe");
  fs.writeFileSync(fakeChrome, "stub", "utf8");
  const ui = await startNyxiumUiServer({
    port: 0,
    dbPath: path.join(tmpDir, "profiles.sqlite"),
    userDataRoot: path.join(tmpDir, "Profiles"),
    engineStateDir: path.join(tmpDir, "EngineState"),
    browserExecutablePath: fakeChrome,
    allowPrivateProxyForTesting: true,
    disableSchedulerAutoStart: true,
    spawnBrowser: async () => ({
      pid: 42424,
      stop: async () => undefined,
      onExit: () => undefined,
    }),
    cdpDriverFactory: async () =>
      ({
        sendCommand: async (method: string) => {
          if (method === "Network.getAllCookies") {
            return {
              cookies: [
                {
                  name: "sid",
                  value: "abc123",
                  domain: ".example.com",
                  path: "/",
                  secure: true,
                  httpOnly: true,
                  sameSite: "Lax",
                },
              ],
            };
          }
          return {};
        },
        close: async () => undefined,
      }) as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof startNyxiumUiServer>[0]>["cdpDriverFactory"] extends (...args: never[]) => infer R ? () => R : never>>,
    scriptRunnerSpawner: async (req, opts) => {
      opts.onLog(`ran ${req.language} for ${String(req.profile.id ?? "")}`);
      return { ok: true, logs: [`ran ${req.language}`] };
    },
  });
  cleanups.push(() => ui.stop());
  return {
    ui,
    tmpDir,
    authHeaders: {
      "X-Nyxium-Token": ui.sessionToken,
      "Content-Type": "application/json",
    },
  };
}

describe("Nyxium full parity suite", () => {
  test("Dashboard HTML compiles cleanly via vm.Script, contains all 8 views, 4 Settings subtabs, and 5 languages", () => {
    const html = renderDashboardHtml("a".repeat(48));
    for (const viewId of [
      "view-roster",
      "view-agent",
      "view-proxies",
      "view-scripts",
      "view-extensions",
      "view-services",
      "view-trash",
      "view-settings",
    ]) {
      expect(html).toContain(`id="${viewId}"`);
    }
    for (const subId of ["set-tab-general", "set-tab-account", "set-tab-workspace", "set-tab-developer"]) {
      expect(html).toContain(`id="${subId}"`);
    }
    for (const lang of ['"vi"', '"en"', '"ru"', '"zh-CN"', '"zh-TW"']) {
      expect(html).toContain(lang);
    }
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const m of scripts) {
      new vm.Script(m[1] ?? "");
    }
  });

  test("Streamable HTTP /mcp serves all 53 tools (22 Nyxium + 31 Playwright) and executes Nyxium RPC tools", async () => {
    const { ui, authHeaders } = await startTestServer();
    const created = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "MCP Profile",
        browserRuntime: "chromium-159",
        totpSecret: "JBSWY3DPEHPK3PXP",
      }),
    });
    expect(created.status).toBe(201);
    const prof = (await created.json()) as { id: string; hasTotp: boolean; browserRuntime: string };
    expect(prof.hasTotp).toBe(true);
    expect(prof.browserRuntime).toBe("chromium-159");

    // Unauthorized request is rejected
    const unauth = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauth.status).toBe(401);

    const mcpHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ui.sessionToken}`,
    };
    const initRes = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: mcpHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id") ?? "";
    expect(sessionId.length).toBeGreaterThan(8);

    const listRes = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: { ...mcpHeaders, "Mcp-Session-Id": sessionId },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.length).toBe(53);

    const totpCall = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: { ...mcpHeaders, "Mcp-Session-Id": sessionId },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "nyxium_get_totp", arguments: { profileId: prof.id } },
      }),
    });
    expect(totpCall.status).toBe(200);
    const totpJson = (await totpCall.json()) as { result: { content: Array<{ text: string }> } };
    const parsedTotp = JSON.parse(totpJson.result.content[0]!.text) as { code: string };
    expect(parsedTotp.code).toMatch(/^\d{6}$/);

    // Agent secrets vault
    const secSet = await fetch(`${ui.url}/api/agent/secrets`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ name: "TEST_API_KEY", value: "super-secret-value-123", description: "unit" }),
    });
    expect(secSet.status).toBe(201);
    const secList = (await (await fetch(`${ui.url}/api/agent/secrets`, { headers: authHeaders })).json()) as {
      items: Array<{ name: string }>;
    };
    expect(secList.items.some((s) => s.name === "TEST_API_KEY")).toBe(true);
    expect(ui.agentSecrets.getValue("TEST_API_KEY")).toBe("super-secret-value-123");
  });

  test("14 AdsPower-compatible Local API endpoints + OpenAPI 3.1 + optional API key auth", async () => {
    const { ui, authHeaders } = await startTestServer();
    const openApi = (await (await fetch(`${ui.url}/openapi.json`)).json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(openApi.openapi).toBe("3.1.0");
    expect(Object.keys(openApi.paths).length).toBe(14);

    // 1 & 2: /status & /api/v1/status
    expect(((await (await fetch(`${ui.url}/status`)).json()) as { code: number }).code).toBe(0);
    expect(((await (await fetch(`${ui.url}/api/v1/status`)).json()) as { code: number }).code).toBe(0);

    // 3 & 4: /api/v1/group/create & list
    const grpCreate = (await (
      await fetch(`${ui.url}/api/v1/group/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ group_name: "AlphaGroup" }),
      })
    ).json()) as { code: number; data: { group_id: string } };
    expect(grpCreate.code).toBe(0);
    const grpList = (await (await fetch(`${ui.url}/api/v1/group/list`)).json()) as {
      code: number;
      data: { list: Array<{ group_name: string }> };
    };
    expect(grpList.data.list.some((g) => g.group_name === "AlphaGroup")).toBe(true);

    // 5, 6, 7: /api/v1/user/create, list, update
    const usrCreate = (await (
      await fetch(`${ui.url}/api/v1/user/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "AdsPower User 1", group_id: "AlphaGroup" }),
      })
    ).json()) as { code: number; data: { id: string } };
    expect(usrCreate.code).toBe(0);
    const uid = usrCreate.data.id;
    expect(uid.length).toBeGreaterThan(2);

    const usrList = (await (await fetch(`${ui.url}/api/v1/user/list?group_id=AlphaGroup`)).json()) as {
      code: number;
      data: { list: Array<{ user_id: string }> };
    };
    expect(usrList.data.list.some((u) => u.user_id === uid)).toBe(true);

    const usrUpd = (await (
      await fetch(`${ui.url}/api/v1/user/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: uid, name: "AdsPower User Renamed" }),
      })
    ).json()) as { code: number };
    expect(usrUpd.code).toBe(0);

    // 8, 9, 10, 11: browser start, active, cookies, stop
    const startRes = (await (await fetch(`${ui.url}/api/v1/browser/start?user_id=${encodeURIComponent(uid)}`)).json()) as {
      code: number;
      data: { debug_port: string };
    };
    expect(startRes.code).toBe(0);
    expect(Number(startRes.data.debug_port)).toBeGreaterThan(0);

    const activeRes = (await (await fetch(`${ui.url}/api/v1/browser/active?user_id=${encodeURIComponent(uid)}`)).json()) as {
      code: number;
      data: { status: string };
    };
    expect(activeRes.data.status).toBe("Active");

    const cookiesRes = (await (await fetch(`${ui.url}/api/v1/browser/cookies?user_id=${encodeURIComponent(uid)}`)).json()) as {
      code: number;
      data: { cookies: Array<{ name: string }> };
    };
    expect(cookiesRes.code).toBe(0);

    const stopRes = (await (await fetch(`${ui.url}/api/v1/browser/stop?user_id=${encodeURIComponent(uid)}`)).json()) as {
      code: number;
    };
    expect(stopRes.code).toBe(0);

    // 12 & 13: /api/v2/browser-profile/delete-cache & new-identity
    const delCache = (await (
      await fetch(`${ui.url}/api/v2/browser-profile/delete-cache`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile_id: uid }),
      })
    ).json()) as { code: number };
    expect(delCache.code).toBe(0);

    const newId = (await (
      await fetch(`${ui.url}/api/v2/browser-profile/new-identity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile_id: uid }),
      })
    ).json()) as { code: number };
    expect(newId.code).toBe(0);

    // Enable Local API key enforcement and verify 401 -> 200
    const keyToggle = (await (
      await fetch(`${ui.url}/api/settings/local-api-key`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ required: true }),
      })
    ).json()) as { required: boolean; key: string };
    expect(keyToggle.required).toBe(true);

    const blocked = await fetch(`${ui.url}/status`);
    expect(blocked.status).toBe(401);

    // 14: /api/v1/user/delete with Bearer key
    const delRes = await fetch(`${ui.url}/api/v1/user/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${keyToggle.key}`,
      },
      body: JSON.stringify({ user_ids: [uid] }),
    });
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { code: number; data: { deleted: number } };
    expect(delJson.data.deleted).toBe(1);
  });

  test("Folders, Extensions (ZIP + assignment), Scripts, Scheduler, Proxy Tools, Import/Export/Cloakpit, Settings & Team", async () => {
    const { ui, tmpDir, authHeaders } = await startTestServer();

    // 1. Nested Folders
    const fParent = (await (
      await fetch(`${ui.url}/api/folders`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ name: "Clients" }),
      })
    ).json()) as { id: string };
    const fChild = (await (
      await fetch(`${ui.url}/api/folders`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ name: "VIP", parentId: fParent.id }),
      })
    ).json()) as { id: string };

    // Create profile inside child folder with TOTP + notes
    const profRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "VIP Profile 1",
        folderId: fChild.id,
        group: "Sales",
        totpSecret: "JBSWY3DPEHPK3PXP",
        notes: "Primary client account",
      }),
    });
    expect(profRes.status).toBe(201);
    const prof = (await profRes.json()) as { id: string };

    // Folder scope query with ui=1&limit=200
    const scoped = (await (
      await fetch(`${ui.url}/api/profiles?ui=1&limit=200&folderId=${encodeURIComponent(fParent.id)}`, {
        headers: authHeaders,
      })
    ).json()) as { total: number; limit: number; items: Array<{ id: string }> };
    expect(scoped.limit).toBe(200);
    expect(scoped.items.some((p) => p.id === prof.id)).toBe(true);

    // TOTP verification
    const totpApi = (await (
      await fetch(`${ui.url}/api/profiles/${encodeURIComponent(prof.id)}/totp`, { headers: authHeaders })
    ).json()) as { code: string };
    const directTotp = generateTotp("JBSWY3DPEHPK3PXP");
    expect(totpApi.code).toBe(directTotp?.code ?? "");

    // 2. Extensions upload & assignment by folder
    const extZip = makeMinimalZip({
      "manifest.json": JSON.stringify({ manifest_version: 3, name: "Nyxium Test Ext", version: "1.2.3" }),
      "content.js": "console.log('ext');",
    });
    const extUp = await fetch(`${ui.url}/api/extensions/upload`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        filename: "test-ext.zip",
        archiveBase64: Buffer.from(extZip).toString("base64"),
      }),
    });
    expect(extUp.status).toBe(201);
    const ext = (await extUp.json()) as { id: string; name: string };
    expect(ext.name).toBe("Nyxium Test Ext");

    const extAssign = (await (
      await fetch(`${ui.url}/api/extensions/${encodeURIComponent(ext.id)}/assign`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ folderId: fParent.id }),
      })
    ).json()) as { assigned: number };
    expect(extAssign.assigned).toBe(1);
    expect(ui.extensions.getLoadPathsForProfile(prof.id, "chromium").length).toBe(1);

    // 3. Scripts & Scheduler
    const savedScript = (await (
      await fetch(`${ui.url}/api/scripts`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Check Title Python",
          language: "python",
          source: "async def run(browser, context, page, profile, inputs, log):\n    log('ok')\n",
        }),
      })
    ).json()) as { id: string };
    const runRes = await fetch(`${ui.url}/api/scripts/run`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ scriptId: savedScript.id, profileIds: [prof.id] }),
    });
    expect(runRes.status).toBe(202);
    const runSnap = (await runRes.json()) as { id: string };
    await Bun.sleep(150);
    const runLog = (await (
      await fetch(`${ui.url}/api/scripts/runs/${encodeURIComponent(runSnap.id)}/log`, { headers: authHeaders })
    ).json()) as { log: string };
    expect(runLog.log).toContain("ran python");

    const schSaved = (await (
      await fetch(`${ui.url}/api/schedules`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          name: "Hourly Job",
          scriptId: savedScript.id,
          profileIds: [prof.id],
          everyHours: 2,
        }),
      })
    ).json()) as { id: string };
    expect(schSaved.id.length).toBeGreaterThan(2);

    // 4. Proxy Tools: Bulk proxy replace CSV (dry-run + apply)
    const csvReplace = `profile_id,proxy_type,proxy_host,proxy_port,proxy_user,proxy_password\n${prof.id},socks5,198.51.100.77,1080,u1,p1`;
    const dryRes = (await (
      await fetch(`${ui.url}/api/proxy-tools/replace`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ format: "csv", csv: csvReplace, dryRun: true }),
      })
    ).json()) as { dryRun: boolean; wouldUpdate: number };
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.wouldUpdate).toBe(1);

    const applyRes = (await (
      await fetch(`${ui.url}/api/proxy-tools/replace`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ format: "csv", csv: csvReplace, dryRun: false }),
      })
    ).json()) as { updated: number };
    expect(applyRes.updated).toBe(1);
    expect(ui.store.getProfile(prof.id)?.proxy?.host).toBe("198.51.100.77");

    // 5. Import/Export + Portable + Cloakpit migration
    const portable = await (
      await fetch(`${ui.url}/api/profiles/${encodeURIComponent(prof.id)}/portable`, { headers: authHeaders })
    ).json();
    expect((portable as { kind: string }).kind).toBe("nyxium-portable-profile");

    const cloakDir = path.join(tmpDir, "cloakpit_src");
    fs.mkdirSync(cloakDir, { recursive: true });
    const cloakDb = new Database(path.join(cloakDir, "profiles.sqlite"));
    cloakDb.exec("CREATE TABLE profiles (id TEXT, name TEXT, group_name TEXT, notes TEXT)");
    cloakDb.query("INSERT INTO profiles VALUES (?1, ?2, ?3, ?4)").run("cp_01", "Migrated Cloak", "Imported", "from cloakpit");
    cloakDb.close();
    const cpRes = (await (
      await fetch(`${ui.url}/api/import/cloakpit`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ sourceDir: cloakDir }),
      })
    ).json()) as { ok: boolean; profileCount: number };
    expect(cpRes.ok).toBe(true);
    expect(cpRes.profileCount).toBe(1);

    // 6. Settings, Cloud Login/Logout, Team & Grants
    const genUpd = (await (
      await fetch(`${ui.url}/api/settings/general`, {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({ language: "ru", minimizeToTray: true }),
      })
    ).json()) as { language: string };
    expect(genUpd.language).toBe("ru");

    const cloudIn = (await (
      await fetch(`${ui.url}/api/settings/cloud/login`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ email: "ops@nyxium.dev", token: "tok_123456", endpoint: "https://cloud.nyxium.dev" }),
      })
    ).json()) as { cloud: { signedIn: boolean; email: string } };
    expect(cloudIn.cloud.signedIn).toBe(true);
    expect(cloudIn.cloud.email).toBe("ops@nyxium.dev");

    const member = (await (
      await fetch(`${ui.url}/api/team/members`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ name: "Viewer One", email: "viewer@nyxium.dev", role: "viewer" }),
      })
    ).json()) as { id: string };
    const grantRes = await fetch(`${ui.url}/api/team/grants`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ memberId: member.id, folderId: fParent.id, permission: "edit" }),
    });
    expect(grantRes.status).toBe(201);
    const savedProf = ui.store.getProfile(prof.id)!;
    expect(ui.team.effectivePermission(member.id, savedProf, ui.folders.list())).toBe("edit");

    // 7. Runtimes catalog + Firefox user.js + Chromium 159 extra args
    const rtList = (await (await fetch(`${ui.url}/api/runtimes`, { headers: authHeaders })).json()) as {
      runtimes: Array<{ runtimeId: string; archiveSha256?: string }>;
    };
    const ids = rtList.runtimes.map((r) => r.runtimeId);
    expect(ids).toContain("nyxium");
    expect(ids).toContain("chromium-159");
    expect(ids).toContain("firefox-159");
    expect(ids).toContain("cloakbrowser");

    const c159Args = buildChromiumRuntimeExtraArgs(savedProf, "chromium-159", "win32");
    expect(c159Args.some((a) => a.startsWith("--fingerprint="))).toBe(true);

    const ffDir = path.join(tmpDir, "ff_prof");
    writeFirefoxUserPrefs(ffDir, savedProf, { proxyRelayUrl: "http://127.0.0.1:45555" });
    expect(fs.readFileSync(path.join(ffDir, "user.js"), "utf8")).toContain("network.proxy.http");

    // 8. Trash + Permanent Purge
    await fetch(`${ui.url}/api/profiles/${encodeURIComponent(prof.id)}/trash`, { method: "POST", headers: authHeaders });
    const purgeRes = await fetch(`${ui.url}/api/profiles/${encodeURIComponent(prof.id)}/purge`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(purgeRes.status).toBe(200);
    expect(ui.store.getProfile(prof.id)).toBeNull();
  });
});
