import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  FILTERED_PLAYWRIGHT_TOOLS,
  PLAYWRIGHT_CAPABILITIES,
} from "../../agent/nyxium-tools.mjs";
import { isEngineAssetName } from "../../control_plane/src/runtime/browser_engine";
import { writeFirefoxUserPrefs, copyFirefoxExtensionsToProfile } from "../../control_plane/src/runtime/browser_runtimes";
import { removeExtensionFiles } from "../../control_plane/src/runtime/extensions";
import {
  applyImportedProfiles,
  parseCookiesPayload,
  saveCookiesForProfile,
} from "../../control_plane/src/runtime/import_export";
import { redactProfileForMcp } from "../../control_plane/src/runtime/mcp_gateway";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { writeStorageConfig } from "../../control_plane/src/runtime/settings_store";
import { parseNoiseStrategy } from "../../control_plane/src/runtime/template_and_script_store";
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
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

async function createUi(opts: Partial<Parameters<typeof startNyxiumUiServer>[0]> = {}): Promise<{
  ui: UiServerHandle;
  tmpDir: string;
  headers: Record<string, string>;
}> {
  const tmpDir = createTempDir("nyx-audit-fix-");
  const fakeChrome = path.join(tmpDir, "fake-chrome.exe");
  fs.writeFileSync(fakeChrome, "stub", "utf8");
  const ui = await startNyxiumUiServer({
    port: 0,
    dbPath: path.join(tmpDir, "profiles.sqlite"),
    userDataRoot: path.join(tmpDir, "Profiles"),
    engineStateDir: path.join(tmpDir, "EngineState"),
    browserExecutablePath: fakeChrome,
    disableSchedulerAutoStart: true,
    spawnBrowser: async () => ({ pid: 77777, stop: async () => undefined, onExit: () => undefined }),
    cdpDriverFactory: async () =>
      ({
        sendCommand: async () => ({ cookies: [] }),
        close: async () => undefined,
      }) as never,
    scriptRunnerSpawner: async (req, cb) => {
      cb.onLog(`ok:${req.language}:${String(req.inputs.tag ?? "")}`);
      return { ok: true, logs: ["ok"] };
    },
    ...opts,
  });
  cleanups.push(() => ui.stop());
  return {
    ui,
    tmpDir,
    headers: { "X-Nyxium-Token": ui.sessionToken, "Content-Type": "application/json" },
  };
}

describe("Audit bugfix regression suite", () => {
  test("A1: Dashboard HTML initializes parity state BEFORE initial refresh() (no TDZ ReferenceError)", () => {
    const html = renderDashboardHtml("a".repeat(48));
    const letPos = html.indexOf("let rosterPageSize");
    const bootRefreshPos = html.lastIndexOf("\n      refresh();");
    expect(letPos).toBeGreaterThan(0);
    expect(bootRefreshPos).toBeGreaterThan(letPos);
    // Also verify Scripts runs UI reads runsData.runs (not runsData.active)
    expect(html).not.toContain("runsData.active");
    expect(html).toContain("runsData.runs");
  });

  test("B1: Proxy Tools change-ip URL enforces SSRF guard (blocks loopback/RFC1918/metadata)", async () => {
    const { ui, headers } = await createUi({ allowPrivateProxyForTesting: false });
    const imp = ui.proxyPool.bulkImport("http://93.184.216.34:8080");
    expect(imp.imported.length).toBe(1);
    const id = ui.proxyPool.list({ limit: 10 }).items[0]!.id;
    const res = await fetch(`${ui.url}/api/proxy-tools/change-ip-url`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id, url: "http://127.0.0.1:43180/health" }),
    });
    expect(res.status).toBe(400);
    const resMeta = await fetch(`${ui.url}/api/proxy-tools/change-ip-url`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id, url: "http://169.254.169.254/latest/meta-data/" }),
    });
    expect(resMeta.status).toBe(400);
  });

  test("B2: AdsPower Local API blocks cross-origin CSRF and text/plain POST mutations", async () => {
    const { ui } = await createUi();
    const evilOrigin = await fetch(`${ui.url}/api/v1/user/list`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(evilOrigin.status).toBe(403);

    const textPlainCreate = await fetch(`${ui.url}/api/v1/user/create`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ name: "CSRF Profile" }),
    });
    const textPlainJson = (await textPlainCreate.json()) as { code: number };
    expect(textPlainJson.code).toBe(-1);
  });

  test("B3: API key scopes are enforced separately for MCP vs Local API, and developer toggles work", async () => {
    const { ui, headers } = await createUi();
    const mcpOnly = ui.apiKeys.create("MCP Only", ["mcp"]);
    const localOnly = ui.apiKeys.create("Local Only", ["local-api"]);

    // Local-only key must NOT access /mcp
    const mcpDenied = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localOnly.key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(mcpDenied.status).toBe(401);

    // MCP-only key must NOT access AdsPower Local API when local-api key is active
    const adsDenied = await fetch(`${ui.url}/status`, {
      headers: { Authorization: `Bearer ${mcpOnly.key}` },
    });
    expect(adsDenied.status).toBe(401);

    // Local-only key CAN access AdsPower Local API
    const adsAllowed = await fetch(`${ui.url}/status`, {
      headers: { Authorization: `Bearer ${localOnly.key}` },
    });
    expect(adsAllowed.status).toBe(200);

    // Disabling developer.mcpEnabled blocks /mcp
    await fetch(`${ui.url}/api/settings/developer`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ mcpEnabled: false }),
    });
    const mcpDisabled = await fetch(`${ui.url}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ui.sessionToken}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "initialize" }),
    });
    expect(mcpDisabled.status).toBe(403);
  });

  test("B4: TeamStore prevents upward folder escalation, handles cycles, and properly downgrades grants", async () => {
    const { ui } = await createUi();
    const parent = ui.folders.create({ name: "Parent" });
    const child = ui.folders.create({ name: "Child", parentId: parent.id });
    const member = ui.team.addMember({ name: "SubOnly", role: "viewer" });

    // Grant edit ONLY on child folder
    ui.team.setGrant({ memberId: member.id, folderId: child.id, permission: "edit" });
    // Profile in PARENT folder must NOT get edit (no upward privilege escalation!)
    expect(ui.team.effectivePermission(member.id, { id: "p_parent", folderId: parent.id }, ui.folders.list())).toBe("");
    // Profile in CHILD folder gets edit
    expect(ui.team.effectivePermission(member.id, { id: "p_child", folderId: child.id }, ui.folders.list())).toBe("edit");

    // Downgrade child grant from edit -> view must replace old row (not duplicate!)
    ui.team.setGrant({ memberId: member.id, folderId: child.id, permission: "view" });
    expect(ui.team.listGrants(member.id).length).toBe(1);
    expect(ui.team.effectivePermission(member.id, { id: "p_child", folderId: child.id }, ui.folders.list())).toBe("view");

    // Cyclic folders must not infinite-loop
    const cyclicFolders = [
      { id: "a", name: "A", parentId: "b", createdAt: "", updatedAt: "" },
      { id: "b", name: "B", parentId: "a", createdAt: "", updatedAt: "" },
    ];
    expect(ui.team.effectivePermission(member.id, { id: "p_cyc", folderId: "a" }, cyclicFolders)).toBe("");
  });

  test("A3+C3: MCP tools honor documented schema fields (code/id/params/rows/browserRuntime/extensions) & stopRun/clearCache await properly", async () => {
    // nyxium_create_profile honors browserRuntime
    const { ui, tmpDir, headers } = await createUi({ allowPrivateProxyForTesting: true });
    const mcpHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${ui.sessionToken}` };
    const callTool = async (name: string, args: Record<string, unknown>) => {
      const r = await fetch(`${ui.url}/mcp`, {
        method: "POST",
        headers: mcpHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name, arguments: args } }),
      });
      const j = (await r.json()) as { result: { isError?: boolean; content: Array<{ text: string }> } };
      return j.result;
    };

    // nyxium_create_profile honors browserRuntime
    const cProf = await callTool("nyxium_create_profile", { input: { name: "C159 MCP", browserRuntime: "chromium-159" } });
    expect(cProf.isError).toBeUndefined();
    const profObj = JSON.parse(cProf.content[0]!.text) as { id: string; browserRuntime: string };
    expect(profObj.browserRuntime).toBe("chromium-159");

    // nyxium_replace_proxies accepts rows[]
    const rep = await callTool("nyxium_replace_proxies", {
      dryRun: true,
      rows: [{ profileId: profObj.id, proxy: { url: "socks5://198.51.100.9:1080" } }],
    });
    expect(rep.isError).toBeUndefined();
    expect(JSON.parse(rep.content[0]!.text).wouldUpdate).toBe(1);

    // nyxium_save_script accepts code + id
    const s1 = await callTool("nyxium_save_script", { name: "Via Code", language: "javascript", code: "export default async () => 1;" });
    expect(s1.isError).toBeUndefined();
    const scriptId = JSON.parse(s1.content[0]!.text).id as string;
    const s2 = await callTool("nyxium_save_script", { id: scriptId, name: "Via Code V2", language: "javascript", code: "export default async () => 2;" });
    expect(JSON.parse(s2.content[0]!.text).id).toBe(scriptId);

    // nyxium_run_script accepts inline code + params (run on a nyxium profile backed by fakeChrome)
    const runProfRes = await callTool("nyxium_create_profile", { input: { name: "Runner Profile", browserRuntime: "nyxium" } });
    const runProfId = JSON.parse(runProfRes.content[0]!.text).id as string;
    const runInline = await callTool("nyxium_run_script", {
      code: "export default async () => 3;",
      language: "javascript",
      profileIds: [runProfId],
      params: { tag: "from_params" },
    });
    expect(runInline.isError).toBeUndefined();
    const runId = JSON.parse(runInline.content[0]!.text).id as string;
    await Bun.sleep(100);
    const logRes = (await (await fetch(`${ui.url}/api/scripts/runs/${runId}/log`, { headers })).json()) as { log: string };
    expect(logRes.log).toContain("ok:javascript:from_params");

    // POST /api/scripts/runs/all/stop awaits cleanly and returns { stopped }
    const stopAll = await fetch(`${ui.url}/api/scripts/runs/all/stop`, { method: "POST", headers, body: "{}" });
    expect(stopAll.status).toBe(200);
    const stopJson = (await stopAll.json()) as { stopped?: number };
    expect(typeof stopJson.stopped).toBe("number");

    // POST /api/profiles/:id/delete-cache awaits and removes Default/Cache too
    const defaultCacheDir = path.join(tmpDir, "Profiles", profObj.id, "Default", "Cache");
    fs.mkdirSync(defaultCacheDir, { recursive: true });
    fs.writeFileSync(path.join(defaultCacheDir, "data_0"), "cached", "utf8");
    const clrRes = await fetch(`${ui.url}/api/profiles/${encodeURIComponent(profObj.id)}/delete-cache`, {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(clrRes.status).toBe(200);
    const clrJson = (await clrRes.json()) as { removed?: string[] };
    expect(Array.isArray(clrJson.removed)).toBe(true);
    expect(fs.existsSync(defaultCacheDir)).toBe(false);
  });

  test("D2+D5: Folder delete cleans json_payload.folderId, missing folderId returns empty, and Firefox resets proxy + syncs XPIs", async () => {
    const { ui, tmpDir, headers } = await createUi();
    const f = ui.folders.create({ name: "TempFolder" });
    const pRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "In Folder", folderId: f.id }),
    });
    const prof = (await pRes.json()) as { id: string };

    // Unknown folderId returns empty list, NOT all profiles
    const missingRes = (await (
      await fetch(`${ui.url}/api/profiles?ui=1&folderId=fl_does_not_exist`, { headers })
    ).json()) as { total: number; items: unknown[] };
    expect(missingRes.total).toBe(0);
    expect(missingRes.items.length).toBe(0);

    // Deleting folder clears BOTH folder_id column AND json_payload.folderId
    await fetch(`${ui.url}/api/folders/${encodeURIComponent(f.id)}`, { method: "DELETE", headers });
    expect(ui.store.getProfile(prof.id)?.folderId).toBeUndefined();

    // Firefox user.js explicitly resets network.proxy.type to 0 when direct
    const ffDir = path.join(tmpDir, "ff_reset");
    const loaded = ui.store.getProfile(prof.id)!;
    writeFirefoxUserPrefs(ffDir, loaded, {});
    expect(fs.readFileSync(path.join(ffDir, "user.js"), "utf8")).toContain('user_pref("network.proxy.type", 0);');

    // Firefox extension sync removes stale .xpi when unassigned
    const xpi1 = path.join(tmpDir, "ext1.xpi");
    fs.writeFileSync(xpi1, "stub1", "utf8");
    copyFirefoxExtensionsToProfile(ffDir, [xpi1]);
    expect(fs.existsSync(path.join(ffDir, "extensions", "ext1.xpi"))).toBe(true);
    copyFirefoxExtensionsToProfile(ffDir, []);
    expect(fs.existsSync(path.join(ffDir, "extensions", "ext1.xpi"))).toBe(false);
  });

  test("E6: NyxiumManager.cs exits on fatal startup errors and parses boolean minimizeToTray", () => {
    const cs = fs.readFileSync(path.resolve(import.meta.dir, "..", "..", "desktop_manager", "NyxiumManager.cs"), "utf8");
    // Must set explicitQuit = true before fatal Close() calls in OnFormLoad
    expect(cs).toMatch(/explicitQuit\s*=\s*true;\s*\r?\n\s*Close\(\);/);
    // Must handle JSON boolean minimizeToTray (not only quoted strings)
    expect(cs).toMatch(/ExtractJsonBoolField|\"minimizeToTray\"\\s\*:\\s\*\(true\|false\)/);
    // Must avoid 64-bit ToInt32 overflow on WM_NCHITTEST
    expect(cs).toContain("unchecked((int)m.LParam.ToInt64())");
  });

  test("Review fixes: MCP redaction strips secrets, purge requires trash, UNC/nesting & Firefox user.js injection blocked, builtin scripts protected", async () => {
    const { ui, tmpDir, headers } = await createUi();
    const createRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Secret Guard Profile",
        password: "super-secret-password",
        emailPassword: "email-secret-password",
        totpSecret: "JBSWY3DPEHPK3PXP",
      }),
    });
    const prof = (await createRes.json()) as { id: string };
    const stored = ui.store.getProfile(prof.id)!;

    // 1. redactProfileForMcp must strip password, emailPassword, and totpSecret
    const redacted = redactProfileForMcp(stored) as unknown as Record<string, unknown>;
    expect(redacted.password).toBeUndefined();
    expect(redacted.emailPassword).toBeUndefined();
    expect(redacted.totpSecret).toBeUndefined();
    expect(redacted.hasPassword).toBe(true);
    expect(redacted.hasEmailPassword).toBe(true);
    expect(redacted.hasTotp).toBe(true);

    // 2. Active (non-trashed) profile cannot be purged directly and its UserDataDir stays intact
    const dataDir = path.join(tmpDir, "Profiles", prof.id);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "marker.txt"), "keep", "utf8");
    const purgeActiveRes = await fetch(`${ui.url}/api/profiles/${encodeURIComponent(prof.id)}/purge`, {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(purgeActiveRes.status).toBe(404);
    expect(fs.existsSync(path.join(dataDir, "marker.txt"))).toBe(true);

    // 3. migrateStorage blocks UNC paths and case-mismatched nested dirs
    expect(() => ui.settings.migrateStorage("\\\\attacker.example\\share\\out")).toThrow(/UNC/i);
    const nestedCase = path.join(tmpDir, "profiles", "nested_out");
    if (process.platform === "win32") {
      expect(() => ui.settings.migrateStorage(nestedCase)).toThrow(/nested/i);
    }

    // 4. applyImportedProfiles rejects private proxy when allowPrivateProxyForTesting is omitted
    const privCand = {
      ...stored,
      id: "import_priv_01",
      proxy: { protocol: "http" as const, host: "127.0.0.1", port: 8080 },
    };
    const impRes = applyImportedProfiles(ui.store, [privCand]);
    expect(impRes.imported.length).toBe(0);
    expect(impRes.skipped).toContain("import_priv_01");

    // 5. writeFirefoxUserPrefs sanitizes malicious languages to prevent user_pref injection
    const ffInjectDir = path.join(tmpDir, "ff_inject");
    const hostile = {
      ...stored,
      fingerprint: {
        ...stored.fingerprint,
        languages: ['en"); user_pref("network.proxy.type", 0); //'],
      },
    };
    writeFirefoxUserPrefs(ffInjectDir, hostile, { proxyRelayUrl: "http://127.0.0.1:43210" });
    const userJs = fs.readFileSync(path.join(ffInjectDir, "user.js"), "utf8");
    expect(userJs).not.toContain('user_pref("network.proxy.type", 0);');

    // 6. Built-in public library scripts cannot be overwritten in place
    const builtin = ui.scripts.listScripts({ scope: "public" })[0];
    expect(Boolean(builtin)).toBe(true);
    expect(() =>
      ui.scripts.saveScript({ scriptId: builtin!.id, name: "Hijacked", source: "console.log(1)" })
    ).toThrow(/Built-in/i);

    // 7. ApiKeyStore.hasActiveKeyForScope stays accurate even with active local-api key
    expect(ui.apiKeys.hasActiveKeyForScope("local-api")).toBe(false);
    ui.apiKeys.create("Review Key", ["local-api"]);
    expect(ui.apiKeys.hasActiveKeyForScope("local-api")).toBe(true);
  });

  test("Refactor review fixes: Firefox .xpi controlsProxy persists across reads and tolerant cookie import skips malformed entries", async () => {
    const { ui } = await createUi();

    // Helper: minimal valid uncompressed ZIP builder for a signed Firefox .xpi
    const buildStoredZip = (files: Array<{ name: string; content: string }>): Uint8Array => {
      const chunks: Buffer[] = [];
      const central: Buffer[] = [];
      let offset = 0;
      for (const f of files) {
        const nameBuf = Buffer.from(f.name, "utf8");
        const dataBuf = Buffer.from(f.content, "utf8");
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0, 8);
        local.writeUInt32LE(dataBuf.length, 18);
        local.writeUInt32LE(dataBuf.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        chunks.push(local, nameBuf, dataBuf);

        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(0, 10);
        cd.writeUInt32LE(dataBuf.length, 20);
        cd.writeUInt32LE(dataBuf.length, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt32LE(offset, 42);
        central.push(cd, nameBuf);
        offset += local.length + nameBuf.length + dataBuf.length;
      }
      const cdBuf = Buffer.concat(central);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(files.length, 8);
      eocd.writeUInt16LE(files.length, 10);
      eocd.writeUInt32LE(cdBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);
      return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]));
    };

    // Finding 1: Firefox .xpi with "proxy" permission must report controlsProxy: true on get() & list()
    const xpiBytes = buildStoredZip([
      {
        name: "manifest.json",
        content: JSON.stringify({
          manifest_version: 2,
          name: "Proxy Switcher FF",
          version: "1.2.3",
          permissions: ["proxy"],
          browser_specific_settings: { gecko: { id: "proxy-switcher@nyxium.dev" } },
        }),
      },
      { name: "META-INF/mozilla.rsa", content: "signed-stub" },
    ]);
    const installed = await ui.extensions.installArchive(xpiBytes, { fallbackName: "Proxy Switcher FF" });
    expect(installed.kind).toBe("firefox");
    expect(installed.version).toBe("1.2.3");
    expect(installed.controlsProxy).toBe(true);
    expect(ui.extensions.get(installed.id)?.controlsProxy).toBe(true);
    expect(ui.extensions.list().find((e) => e.id === installed.id)?.controlsProxy).toBe(true);

    // Finding 2: parseCookiesPayload skips whitespace-only/control-char entries so saveCookiesForProfile never aborts batch
    const profRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: { "X-Nyxium-Token": ui.sessionToken, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Cookie Tolerant Profile" }),
    });
    const prof = (await profRes.json()) as { id: string };
    const mixedJson = JSON.stringify([
      { name: "   ", value: "bad", domain: ".example.com" },
      { name: "evil\r\nname", value: "bad", domain: ".example.com" },
      { name: "good_ck", value: "ok", domain: ".example.com", expires: 0.5 },
    ]);
    const parsed = parseCookiesPayload(mixedJson, "json");
    expect(parsed.length).toBe(1);
    expect(parsed[0]!.name).toBe("good_ck");
    expect(parsed[0]!.expires).toBeNull();
    expect(saveCookiesForProfile(ui.store, prof.id, parsed)).toBe(1);
  });

  test("Minor hardening fixes: Firefox single-pass/version trim, dot-dot ID cleanup, noiseStrategy errors, v5 proxy_pool index, frozen MCP exports, ControlPlane asset filter", async () => {
    const { ui, tmpDir } = await createUi();

    const buildStoredZip = (files: Array<{ name: string; content: string }>): Uint8Array => {
      const chunks: Buffer[] = [];
      const central: Buffer[] = [];
      let offset = 0;
      for (const f of files) {
        const nameBuf = Buffer.from(f.name, "utf8");
        const dataBuf = Buffer.from(f.content, "utf8");
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0, 8);
        local.writeUInt32LE(dataBuf.length, 18);
        local.writeUInt32LE(dataBuf.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        chunks.push(local, nameBuf, dataBuf);

        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(0, 10);
        cd.writeUInt32LE(dataBuf.length, 20);
        cd.writeUInt32LE(dataBuf.length, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt32LE(offset, 42);
        central.push(cd, nameBuf);
        offset += local.length + nameBuf.length + dataBuf.length;
      }
      const cdBuf = Buffer.concat(central);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(files.length, 8);
      eocd.writeUInt16LE(files.length, 10);
      eocd.writeUInt32LE(cdBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);
      return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]));
    };

    // 1. Firefox addon ID containing ".." + padded/overlong version trims to 32 chars and cleans up safely
    const longVersion = `   ${"1".repeat(40)}   `;
    const dotDotId = "a..b@nyxium.dev";
    const xpiBytes = buildStoredZip([
      {
        name: "manifest.json",
        content: JSON.stringify({
          manifest_version: 2,
          name: "DotDot Addon",
          version: longVersion,
          browser_specific_settings: { gecko: { id: dotDotId } },
        }),
      },
      { name: "META-INF/mozilla.rsa", content: "signed-stub" },
    ]);
    const installed = await ui.extensions.installArchive(xpiBytes, { fallbackName: "DotDot" });
    expect(installed.id).toBe(dotDotId);
    expect(installed.version).toBe("1".repeat(32));
    expect(fs.existsSync(installed.loadPath)).toBe(true);
    expect(ui.extensions.remove(dotDotId)).toBe(true);
    expect(fs.existsSync(path.dirname(installed.loadPath))).toBe(false);

    // removeExtensionFiles must still refuse traversal outside root
    const extRoot = path.join(tmpDir, "ext_guard");
    const outsideDir = path.join(tmpDir, "outside_keep");
    fs.mkdirSync(extRoot, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    removeExtensionFiles("../outside_keep", extRoot);
    expect(fs.existsSync(outsideDir)).toBe(true);

    // 2. Whitespace-only Firefox version is omitted (never stored as blank spaces)
    const blankVerBytes = buildStoredZip([
      {
        name: "manifest.json",
        content: JSON.stringify({
          manifest_version: 2,
          name: "Blank Version",
          version: "   ",
          browser_specific_settings: { gecko: { id: "blank-ver@nyxium.dev" } },
        }),
      },
      { name: "META-INF/mozilla.rsa", content: "signed-stub" },
    ]);
    const blankRec = await ui.extensions.installArchive(blankVerBytes, { fallbackName: "Blank Version" });
    expect(blankRec.version).toBeUndefined();

    // 3. parseNoiseStrategy preserves exact legacy error wording
    expect(() => parseNoiseStrategy(123)).toThrow("Invalid noiseStrategy: expected string");
    expect(() => parseNoiseStrategy("   ")).toThrow("Unsupported noiseStrategy:    ");
    expect(parseNoiseStrategy(" Noise-Pro ")).toBe("noise-pro");

    // 4. Legacy v2 DB missing proxy_pool gets idx_proxy_pool_updated during v5 fallback
    const legacyDbPath = path.join(tmpDir, "legacy_idx.sqlite");
    const legacyDb = new Database(legacyDbPath);
    try {
      legacyDb.exec(
        "CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, engine_version TEXT NOT NULL, json_payload TEXT NOT NULL, updated_at TEXT NOT NULL); PRAGMA user_version = 2;"
      );
    } finally {
      legacyDb.close();
    }
    const migrated = new ProfileStore(legacyDbPath);
    try {
      const idx = migrated
        .dbHandle()
        .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_proxy_pool_updated'")
        .get() as { name: string } | null;
      expect(idx?.name).toBe("idx_proxy_pool_updated");
    } finally {
      migrated.close();
    }

    // 5. MCP tool manifest exports are frozen at runtime
    expect(Object.isFrozen(PLAYWRIGHT_CAPABILITIES)).toBe(true);
    expect(Object.isFrozen(FILTERED_PLAYWRIGHT_TOOLS)).toBe(true);
    let setError: unknown;
    try {
      (FILTERED_PLAYWRIGHT_TOOLS as Set<string>).add("should_fail");
    } catch (err) {
      setError = err;
    }
    expect(setError instanceof TypeError).toBe(true);
    expect(FILTERED_PLAYWRIGHT_TOOLS.has("should_fail")).toBe(false);

    // 6. BrowserEngineService rejects ControlPlane archive from engine matching
    expect(isEngineAssetName("Nyxium-ControlPlane-v1.1.3.zip")).toBe(false);
    expect(isEngineAssetName("NyxiumEngine-win-x64-v1.1.3.zip")).toBe(true);
  });
});
