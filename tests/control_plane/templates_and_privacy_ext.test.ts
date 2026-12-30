import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { TRACKING_QUERY_PARAMS } from "../../control_plane/src/network/url_sanitizer";
import { buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import { buildProfilePrivacyExtension } from "../../control_plane/src/runtime/privacy_extension_builder";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { TemplateAndScriptStore } from "../../control_plane/src/runtime/template_and_script_store";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Task 3: Profile Templates, UserScripts, Zapper Rules & Bundled MV3 Privacy Extension", () => {
  test("TemplateAndScriptStore manages templates, profile creation from template, userscripts, and zapper rules safely", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-tpl-store-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "tpl.sqlite"));
    cleanups.push(() => store.close());
    const tplStore = new TemplateAndScriptStore(store);

    const tpl = tplStore.saveTemplate({
      id: "tpl_vn_shop",
      name: "VN E-Commerce Preset",
      description: "Clean VN profile",
      os: "windows",
      countryCode: "VN",
      noiseStrategy: "zero-pixel-noise",
      group: "Shop",
      notes: "Template default notes",
      bookmarks: [{ title: "Portal", url: "https://example.com/portal" }],
      policy: {
        adBlockEnabled: true,
        adBlockLevel: "strict",
        stripTrackingParams: true,
        cnameUncloakEnabled: true,
        blockCookieBanners: true,
        httpsOnlyMode: true,
      },
    });
    expect(tpl.id).toBe("tpl_vn_shop");

    const list = tplStore.listTemplates({ limit: 99, offset: -1 });
    expect(list.appliedLimit).toBe(50);
    expect(list.offset).toBe(0);
    expect(list.items.length).toBe(1);

    const created = tplStore.createProfileFromTemplate("tpl_vn_shop", {
      id: "prof_from_tpl",
      name: "Derived Profile",
    });
    expect(created.id).toBe("prof_from_tpl");
    expect(created.fingerprint.locale).toBe("vi-VN");
    expect(created.notes).toBe("Template default notes");
    expect(created.bookmarks).toEqual([{ title: "Portal", url: "https://example.com/portal" }]);
    expect(created.policy.httpsOnlyMode).toBe(true);
    expect(created.policy.adBlockLevel).toBe("strict");

    // Reject unsafe script IDs and > 256 KiB scripts
    expect(() =>
      tplStore.upsertUserScript(created.id, {
        id: "../evil",
        name: "Bad ID",
        matchPattern: "*://*/*",
        code: "console.log(1);",
      })
    ).toThrow();

    expect(() =>
      tplStore.upsertUserScript(created.id, {
        id: "huge_script",
        name: "Oversized",
        matchPattern: "*://*/*",
        code: "//" + "a".repeat(262_200),
      })
    ).toThrow();

    const script = tplStore.upsertUserScript(created.id, {
      id: "clean_title_js",
      name: "Clean Title",
      matchPattern: "https://example.com/*",
      code: "window.__nyxScriptRan = true;",
      enabled: true,
      runAt: "document_start",
    });
    expect(script.id).toBe("clean_title_js");
    const usDefaultList = tplStore.listUserScripts(created.id);
    expect(usDefaultList.items.length).toBe(1);
    expect(usDefaultList.appliedLimit).toBe(20);

    // Reject unsafe Zapper CSS selector containing brace/tag injection
    expect(() =>
      tplStore.addZapperRule(created.id, {
        hostPattern: "example.com",
        cssSelector: ".banner { background: red; }",
      })
    ).toThrow();

    const zap = tplStore.addZapperRule(created.id, {
      id: "zap_01",
      hostPattern: "example.com",
      cssSelector: "#sticky-promo-modal",
    });
    expect(zap.cssSelector).toBe("#sticky-promo-modal");
    const zapDefaultList = tplStore.listZapperRules(created.id);
    expect(zapDefaultList.items.length).toBe(1);
    expect(zapDefaultList.appliedLimit).toBe(20);

    expect(tplStore.deleteZapperRule(created.id, "zap_01")).toBe(true);
    expect(tplStore.deleteUserScript(created.id, "clean_title_js")).toBe(true);
    expect(tplStore.deleteTemplate("tpl_vn_shop")).toBe(true);
  });

  test("buildProfilePrivacyExtension builds valid MV3 manifest, DNR rules, and isolated content_privacy.js", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ext-build-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const userDataDir = path.join(dir, "prof_ext_01");
    fs.mkdirSync(userDataDir, { recursive: true });

    const profileOn = createNyxiumProfilePreset({
      id: "prof_ext_01",
      name: "Ext On",
      os: "windows",
      stripTrackingParams: true,
      httpsOnlyMode: true,
      blockCookieBanners: true,
    });

    const extDir = buildProfilePrivacyExtension(
      userDataDir,
      profileOn,
      [
        {
          id: "us_1",
          profileId: profileOn.id,
          name: "Match Helper",
          matchPattern: "https://*.example.com/*",
          code: "globalThis.__matchedExample = (typeof chrome === 'undefined');",
          enabled: true,
          runAt: "document_start",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      [
        {
          id: "zap_1",
          profileId: profileOn.id,
          hostPattern: "example.com",
          cssSelector: ".annoying-overlay",
          createdAt: new Date().toISOString(),
        },
      ]
    );

    expect(extDir).toBe(path.join(userDataDir, "nyxium_ext"));
    const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")) as {
      manifest_version: number;
      permissions: string[];
      declarative_net_request: { rule_resources: Array<{ path: string }> };
      content_scripts?: Array<{ js?: string[]; css?: string[] }>;
    };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain("declarativeNetRequest");
    expect(manifest.declarative_net_request.rule_resources[0]?.path).toBe("dnr_rules.json");
    expect(manifest.content_scripts?.some((cs) => cs.css?.includes("cookie_banners.css"))).toBe(true);
    expect(manifest.content_scripts?.some((cs) => cs.js?.includes("content_privacy.js"))).toBe(true);

    const dnr = JSON.parse(fs.readFileSync(path.join(extDir, "dnr_rules.json"), "utf8")) as Array<{
      id: number;
      action: { type: string; redirect?: { transform?: { queryTransform?: { removeParams?: string[] } } } };
    }>;
    expect(dnr.length).toBe(2);
    const removeParams = dnr[0]?.action.redirect?.transform?.queryTransform?.removeParams ?? [];
    for (const p of TRACKING_QUERY_PARAMS) {
      expect(removeParams).toContain(p);
    }
    expect(dnr[1]?.action.type).toBe("upgradeScheme");

    const cookieCss = fs.readFileSync(path.join(extDir, "cookie_banners.css"), "utf8");
    expect(cookieCss).toContain("#onetrust-banner-sdk");

    const contentJs = fs.readFileSync(path.join(extDir, "content_privacy.js"), "utf8");
    expect(() => new vm.Script(contentJs)).not.toThrow();
    expect(contentJs).not.toContain("data-nyxium");
    expect(contentJs).not.toContain("#onetrust-banner-sdk");
    expect(contentJs).toContain(".annoying-overlay");
    expect(contentJs).toContain("https://*.example.com/*");
    expect(contentJs).not.toContain("chrome.management");
    expect(contentJs).not.toContain("chrome.cookies");

    // When both stripTrackingParams, httpsOnlyMode, and blockCookieBanners are false, no CSS/JS content scripts are registered
    const profileOff = createNyxiumProfilePreset({
      id: "prof_ext_02",
      name: "Ext Off",
      os: "windows",
      stripTrackingParams: false,
      httpsOnlyMode: false,
      blockCookieBanners: false,
    });
    const userDataDirOff = path.join(dir, "prof_ext_02");
    fs.mkdirSync(userDataDirOff, { recursive: true });
    const extDirOff = buildProfilePrivacyExtension(userDataDirOff, profileOff, [], []);
    const dnrOff = JSON.parse(fs.readFileSync(path.join(extDirOff, "dnr_rules.json"), "utf8"));
    expect(dnrOff).toEqual([]);
    const manifestOff = JSON.parse(fs.readFileSync(path.join(extDirOff, "manifest.json"), "utf8")) as {
      content_scripts?: unknown[];
    };
    expect(manifestOff.content_scripts).toBeUndefined();
    expect(fs.existsSync(path.join(extDirOff, "cookie_banners.css"))).toBe(false);
    const contentJsOff = fs.readFileSync(path.join(extDirOff, "content_privacy.js"), "utf8");
    expect(contentJsOff).not.toContain("#onetrust-banner-sdk");
    expect(contentJsOff).not.toContain("data-nyxium");
  });

  test("launcher emits --load-extension safely, orchestrator builds extension on launch, and server enforces route-scoped body limits + CRUD routes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-t3-int-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const preset = createNyxiumProfilePreset({
      id: "ext_launch_01",
      name: "Ext Launch",
      os: "windows",
    });
    const userDataRoot = path.join(dir, "profiles");
    const safeExt = path.join(userDataRoot, preset.id, "nyxium_ext");
    const spec = buildNyxiumLaunchSpec(preset, {
      userDataRoot,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
      extensionDir: safeExt,
    });
    expect(spec.args).toContain(`--load-extension=${safeExt}`);

    // Reject escaping extensionDir
    expect(() =>
      buildNyxiumLaunchSpec(preset, {
        userDataRoot,
        ipcPort: 41234,
        ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
        extensionDir: path.join(dir, "outside_ext"),
      })
    ).toThrow();

    const spawned: Array<{ args: readonly string[] }> = [];
    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(dir, "ui.sqlite"),
      userDataRoot,
      allowPrivateProxyForTesting: true,
      spawnBrowser: async (_exe, args) => {
        spawned.push({ args: [...args] });
        return { pid: 8800, stop: async () => undefined };
      },
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    // Route-scoped body cap: > 64 KiB rejected (413) on /api/profiles, > 64 KiB <= 2 MiB allowed on /api/proxy-pool/import
    const bigProfileRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ name: "X".repeat(70_000), os: "windows" }),
    });
    expect(bigProfileRes.status).toBe(413);

    const bulkLines = Array.from(
      { length: 1600 },
      (_, i) => `socks5://pool_user_padding_001:pool_pass_padding_002@93.184.216.${(i % 200) + 1}:${20000 + i}`
    );
    const bulkBody = JSON.stringify({ lines: bulkLines });
    expect(Buffer.byteLength(bulkBody, "utf8")).toBeGreaterThan(65_536);
    const bulkImportRes = await fetch(`${ui.url}/api/proxy-pool/import`, {
      method: "POST",
      headers: authHeaders,
      body: bulkBody,
    });
    expect(bulkImportRes.status).toBe(200);

    // Templates, UserScripts, Zapper Rules HTTP routes
    const tplRes = await fetch(`${ui.url}/api/templates`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "tpl_ui_01",
        name: "UI Template",
        os: "windows",
        countryCode: "US",
        policy: { httpsOnlyMode: true },
      }),
    });
    expect(tplRes.status).toBe(201);

    const fromTplRes = await fetch(`${ui.url}/api/templates/tpl_ui_01/create-profile`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ id: "prof_ui_tpl_01", name: "From UI Tpl" }),
    });
    expect(fromTplRes.status).toBe(201);

    const usRes = await fetch(`${ui.url}/api/profiles/prof_ui_tpl_01/userscripts`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "script_ui_1",
        name: "Auto Tag",
        matchPattern: "https://example.com/*",
        code: "document.documentElement.dataset.nyx = '1';",
        enabled: true,
      }),
    });
    expect(usRes.status).toBe(201);

    const zapRes = await fetch(`${ui.url}/api/profiles/prof_ui_tpl_01/zapper-rules`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "zap_ui_1",
        hostPattern: "example.com",
        cssSelector: ".promo-banner",
      }),
    });
    expect(zapRes.status).toBe(201);

    // Default limit on userscripts & zapper-rules HTTP endpoints is 20
    const usListJson = (await (
      await fetch(`${ui.url}/api/profiles/prof_ui_tpl_01/userscripts`, { headers: authHeaders })
    ).json()) as { limit: number };
    expect(usListJson.limit).toBe(20);
    const zapListJson = (await (
      await fetch(`${ui.url}/api/profiles/prof_ui_tpl_01/zapper-rules`, { headers: authHeaders })
    ).json()) as { limit: number };
    expect(zapListJson.limit).toBe(20);

    // Launch builds extension and emits --load-extension
    const launchRes = await fetch(`${ui.url}/api/profiles/prof_ui_tpl_01/launch`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(launchRes.status).toBe(200);
    const expectedExt = path.join(userDataRoot, "prof_ui_tpl_01", "nyxium_ext");
    expect(fs.existsSync(path.join(expectedExt, "manifest.json"))).toBe(true);
    expect(spawned[0]?.args).toContain(`--load-extension=${expectedExt}`);
    expect(fs.readFileSync(path.join(expectedExt, "content_privacy.js"), "utf8")).toContain(
      ".promo-banner"
    );
  });
});
