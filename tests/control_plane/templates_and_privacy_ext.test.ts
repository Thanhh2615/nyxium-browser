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

    // When all privacy/ad/popup controls are false, no CSS/JS content scripts are registered
    const profileOff = createNyxiumProfilePreset({
      id: "prof_ext_02",
      name: "Ext Off",
      os: "windows",
      stripTrackingParams: false,
      httpsOnlyMode: false,
      blockCookieBanners: false,
    });
    profileOff.policy.popupMode = "native";
    const userDataDirOff = path.join(dir, "prof_ext_02");
    fs.mkdirSync(userDataDirOff, { recursive: true });
    const extDirOff = buildProfilePrivacyExtension(userDataDirOff, profileOff, [], []);
    const dnrOff = JSON.parse(fs.readFileSync(path.join(extDirOff, "dnr_rules.json"), "utf8"));
    expect(dnrOff).toEqual([]);
    const manifestOff = JSON.parse(fs.readFileSync(path.join(extDirOff, "manifest.json"), "utf8")) as {
      content_scripts?: unknown[];
      web_accessible_resources?: unknown[];
    };
    expect(manifestOff.content_scripts).toBeUndefined();
    expect(manifestOff.web_accessible_resources).toBeUndefined();
    expect(fs.existsSync(path.join(extDirOff, "surrogates"))).toBe(false);
    expect(fs.existsSync(path.join(extDirOff, "cookie_banners.css"))).toBe(false);
    expect(fs.existsSync(path.join(extDirOff, "ad_cosmetics.css"))).toBe(false);
    expect(fs.existsSync(path.join(extDirOff, "anti_popup_main.js"))).toBe(false);
    const contentJsOff = fs.readFileSync(path.join(extDirOff, "content_privacy.js"), "utf8");
    expect(contentJsOff).not.toContain("#onetrust-banner-sdk");
    expect(contentJsOff).not.toContain("data-nyxium");
  });

  test("buildProfilePrivacyExtension enforces main_frame ad/popunder blocking, Blink cosmetic CSS, and world:MAIN anti-popup script", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ext-shield-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const userDataDir = path.join(dir, "prof_shield_01");
    fs.mkdirSync(userDataDir, { recursive: true });

    const profile = createNyxiumProfilePreset({
      id: "prof_shield_01",
      name: "Shield Full",
      os: "windows",
      adBlockEnabled: true,
      adBlockLevel: "strict",
      adBlockCustomDomains: ["custom-pop.example"],
      stripTrackingParams: true,
      blockCookieBanners: true,
    });
    profile.policy.popupMode = "block";

    const extDir = buildProfilePrivacyExtension(userDataDir, profile, [], []);
    const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")) as {
      content_scripts?: Array<{
        js?: string[];
        css?: string[];
        exclude_matches?: string[];
        world?: string;
        run_at?: string;
        all_frames?: boolean;
      }>;
      web_accessible_resources?: Array<{
        resources: string[];
        matches: string[];
        use_dynamic_url?: boolean;
      }>;
    };
    const adCssEntry = manifest.content_scripts?.find((cs) => cs.css?.includes("ad_cosmetics.css") && cs.run_at === "document_start");
    const antiPopupEntry = manifest.content_scripts?.find(
      (cs) => cs.js?.includes("anti_popup_main.js") && cs.world === "MAIN" && cs.run_at === "document_start" && cs.all_frames === true
    );
    expect(adCssEntry).toBeDefined();
    expect(antiPopupEntry).toBeDefined();
    expect(adCssEntry?.exclude_matches).toContain("*://*.google.com/*");
    expect(antiPopupEntry?.exclude_matches).toContain("*://*.google.com/*");
    expect(antiPopupEntry?.exclude_matches).toContain("*://challenges.cloudflare.com/*");
    expect(manifest.web_accessible_resources?.[0]?.resources).toContain("surrogates/*");
    expect(manifest.web_accessible_resources?.[0]?.use_dynamic_url).toBe(true);

    const noopMp4 = fs.readFileSync(path.join(extDir, "surrogates", "noop.mp4"));
    expect(noopMp4.length).toBeGreaterThan(100);
    expect(noopMp4.subarray(4, 8).toString("ascii")).toBe("ftyp");
    expect(fs.readFileSync(path.join(extDir, "surrogates", "noop.xml"), "utf8")).toContain("<VAST");
    expect(fs.readFileSync(path.join(extDir, "surrogates", "noop.js"), "utf8")).toContain("use strict");

    const dnr = JSON.parse(fs.readFileSync(path.join(extDir, "dnr_rules.json"), "utf8")) as Array<{
      id: number;
      priority: number;
      action: { type: string; redirect?: { extensionPath?: string } };
      condition: {
        urlFilter?: string;
        domainType?: string;
        requestDomains?: string[];
        excludedRequestDomains?: string[];
        resourceTypes?: string[];
      };
    }>;
    const mediaSurrogateRule = dnr.find((r) => r.action.redirect?.extensionPath === "/surrogates/noop.mp4");
    const vastSurrogateRule = dnr.find((r) => r.action.redirect?.extensionPath === "/surrogates/noop.xml");
    const scriptSurrogateRule = dnr.find((r) => r.action.redirect?.extensionPath === "/surrogates/noop.js");
    expect(mediaSurrogateRule?.priority).toBeGreaterThan(9);
    expect(mediaSurrogateRule?.condition.resourceTypes).toEqual(["media"]);
    expect(vastSurrogateRule?.priority).toBeGreaterThan(9);
    expect(scriptSurrogateRule?.priority).toBeGreaterThan(9);
    const subRule = dnr.find((r) => r.id === 3);
    const mainRule = dnr.find((r) => r.id === 4);
    const pathRules = dnr.filter((r) => r.id >= 5);
    expect(subRule?.condition.resourceTypes).toContain("script");
    expect(subRule?.condition.resourceTypes).not.toContain("main_frame");
    expect(subRule?.condition.excludedRequestDomains).toEqual(["127.0.0.1", "localhost", "::1"]);
    expect(mainRule?.condition.resourceTypes).toEqual(["main_frame"]);
    expect(mainRule?.condition.requestDomains).toContain("doubleclick.net");
    expect(mainRule?.condition.requestDomains).toContain("popads.net");
    expect(mainRule?.condition.requestDomains).toContain("custom-pop.example");
    expect(mainRule?.condition.excludedRequestDomains).toEqual(["127.0.0.1", "localhost", "::1"]);
    expect(pathRules.length).toBeGreaterThan(4);
    for (const pr of pathRules) {
      expect(pr.condition.domainType).toBe("thirdParty");
      expect(pr.condition.resourceTypes).not.toContain("main_frame");
    }

    const adCss = fs.readFileSync(path.join(extDir, "ad_cosmetics.css"), "utf8");
    expect(adCss).toContain(".adsbygoogle");
    expect(adCss).toContain('[id^="div-gpt-ad"]');
    expect(adCss).toContain(".mgbox");

    const antiJs = fs.readFileSync(path.join(extDir, "anti_popup_main.js"), "utf8");
    expect(() => new vm.Script(antiJs)).not.toThrow();
    expect(antiJs).not.toContain("data-nyxium");
    expect(antiJs).not.toContain("chrome.");
    expect(antiJs).not.toContain("console.log");

    // Execute anti_popup_main.js in a fake DOM sandbox (strict mode + standard mode)
    const runSandbox = (scriptSrc: string, openDialogPresent = false) => {
      const openedUrls: string[] = [];
      let origAnchorClickCalls = 0;
      const listeners = new Map<string, Array<(ev: unknown) => void>>();
      const makeEl = (tag: string, attrs: Record<string, string> = {}) => ({
        tagName: tag.toUpperCase(),
        href: attrs.href ?? "",
        target: attrs.target ?? "",
        textContent: attrs.text ?? "",
        style: {
          pointerEvents: attrs.pe ?? "",
          position: attrs.position ?? "static",
          opacity: attrs.opacity ?? "1",
          zIndex: attrs.zIndex ?? "0",
          backgroundColor: attrs.bg ?? "",
          cursor: attrs.cursor ?? "",
        },
        children: attrs.child === "1" ? [{}] : ([] as unknown[]),
        parentElement: null as unknown,
        isConnected: attrs.connected !== "false",
        getAttribute: (k: string) => attrs[k] ?? null,
        getBoundingClientRect: () => ({
          width: Number(attrs.w ?? 100),
          height: Number(attrs.h ?? 40),
          right: Number(attrs.right ?? 120),
          bottom: Number(attrs.bottom ?? 60),
        }),
        closest(this: Record<string, unknown>, sel: string): unknown {
          if (sel.includes("dialog") && attrs.role === "dialog") return this;
          if (sel.includes("a[href]") && tag === "a" && attrs.href) return this;
          if (sel.includes("button") && (tag === "button" || attrs.role === "button")) return this;
          const par = this.parentElement as { closest?: (s: string) => unknown } | null;
          return par && typeof par.closest === "function" ? par.closest(sel) : null;
        },
        remove: () => undefined,
      });
      function FakeAnchor(this: Record<string, unknown>) {
        this.tagName = "A";
      }
      FakeAnchor.prototype.click = function () { origAnchorClickCalls += 1; };
      const nativeOpen = function open(u: string) { openedUrls.push(u); return { closed: false }; };
      const nativeOpenStr = Function.prototype.toString.call(nativeOpen);

      const win: Record<string, unknown> = {
        innerWidth: 1000,
        innerHeight: 800,
        location: { href: "https://site.example/watch", hostname: "site.example", origin: "https://site.example" },
        open: nativeOpen,
        getComputedStyle: (el: { style: Record<string, string> }) => ({
          position: el.style.position,
          opacity: el.style.opacity,
          zIndex: el.style.zIndex,
          backgroundColor: el.style.backgroundColor,
          pointerEvents: el.style.pointerEvents,
          cursor: el.style.cursor,
        }),
        addEventListener: (t: string, fn: (ev: unknown) => void) => {
          const arr = listeners.get(t) ?? [];
          arr.push(fn);
          listeners.set(t, arr);
        },
        URL,
        HTMLAnchorElement: FakeAnchor,
      };
      const doc = {
        readyState: "loading",
        body: makeEl("body"),
        contains: (node: { isConnected?: boolean }) => node.isConnected !== false,
        querySelector: (sel: string) => (openDialogPresent && sel.includes("dialog") ? {} : null),
        querySelectorAll: () => [],
        addEventListener: (t: string, fn: (ev: unknown) => void) => {
          const arr = listeners.get(t) ?? [];
          arr.push(fn);
          listeners.set(t, arr);
        },
      };
      win.document = doc;
      const sandbox = vm.createContext({
        window: win,
        document: doc,
        location: win.location,
        URL,
        HTMLAnchorElement: FakeAnchor,
        getComputedStyle: win.getComputedStyle,
        Function,
        WeakMap,
        Date,
        Math,
        Set,
        RegExp,
        String,
        Number,
        Boolean,
      });
      vm.runInContext(scriptSrc, sandbox);
      const fireClick = (target: unknown) => {
        let prevented = false;
        const ev = { target, isTrusted: true, preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => undefined };
        for (const fn of listeners.get("click") ?? []) fn(ev);
        return prevented;
      };
      return {
        open: win.open as (u?: string, t?: string) => unknown,
        nativeOpenStr,
        openedUrls,
        getAnchorClicks: () => origAnchorClickCalls,
        makeEl,
        FakeAnchor,
        fireClick,
        toStringOf: (fn: unknown) => Function.prototype.toString.call(fn),
      };
    };

    const strictEnv = runSandbox(antiJs, false);
    // Function.prototype.toString masked to native source and wrappers remain non-constructible with exact length
    expect(strictEnv.toStringOf(strictEnv.open)).toBe(strictEnv.nativeOpenStr);
    expect("prototype" in strictEnv.open).toBe(false);
    expect(strictEnv.open.length).toBe(0);
    expect("prototype" in strictEnv.FakeAnchor.prototype.click).toBe(false);
    expect(strictEnv.FakeAnchor.prototype.click.length).toBe(0);
    expect("prototype" in Function.prototype.toString).toBe(false);
    // Blocked ad/popunder domain, about:blank, empty URL, non-login github.com path
    expect(strictEnv.open("https://popads.net/pop", "_blank")).toBeNull();
    expect(strictEnv.open("about:blank", "_blank")).toBeNull();
    expect(strictEnv.open("", "_blank")).toBeNull();
    expect(strictEnv.open("https://github.com/random/repo", "_blank")).toBeNull();
    // Allowed OAuth (including github.com/login), loopback, same-origin
    expect(strictEnv.open("https://accounts.google.com/o/oauth2/auth", "_blank")).not.toBeNull();
    expect(strictEnv.open("https://github.com/login/oauth/authorize", "_blank")).not.toBeNull();
    expect(strictEnv.open("http://127.0.0.1:3000/preview", "_blank")).not.toBeNull();
    expect(strictEnv.open("https://site.example/dashboard", "_blank")).not.toBeNull();
    // Strict mode blocks arbitrary cross-origin window.open without explicit link click
    expect(strictEnv.open("https://random-promo.example/offer", "_blank")).toBeNull();
    // Direct visible <a target="_blank"> click to benign site works in strict mode
    const visibleLink = strictEnv.makeEl("a", { href: "https://docs.example/guide", target: "_blank", text: "Docs" });
    expect(strictEnv.fireClick(visibleLink)).toBe(false);
    expect(strictEnv.open("https://docs.example/guide", "_blank")).not.toBeNull();
    // Named target to ad/popunder domain blocked
    const namedTrap = strictEnv.makeEl("a", { href: "https://popads.net/ad", target: "pop1" });
    expect(strictEnv.fireClick(namedTrap)).toBe(true);
    expect(strictEnv.openedUrls).toEqual([
      "https://accounts.google.com/o/oauth2/auth",
      "https://github.com/login/oauth/authorize",
      "http://127.0.0.1:3000/preview",
      "https://site.example/dashboard",
      "https://docs.example/guide",
    ]);

    // Detached synthetic anchor .click() blocked
    const detached = Object.assign(Object.create(strictEnv.FakeAnchor.prototype), strictEnv.makeEl("a", { href: "https://random-promo.example/", target: "_blank", connected: "false" }));
    detached.click();
    expect(strictEnv.getAnchorClicks()).toBe(0);

    // Invisible overlay <a><span></span></a> neutralized even when clicking child span
    const trap = strictEnv.makeEl("a", { href: "https://random-promo.example/", target: "_blank", position: "fixed", opacity: "0.01", zIndex: "9999", w: "1000", h: "800", bg: "rgba(0, 0, 0, 0)", child: "1" });
    const trapSpan = strictEnv.makeEl("span");
    trapSpan.parentElement = trap;
    expect(strictEnv.fireClick(trapSpan)).toBe(true);
    expect(trap.style.pointerEvents).toBe("none");

    // Sibling modal backdrop when [role="dialog"] is open in document is left untouched
    const modalEnv = runSandbox(antiJs, true);
    const scrim = modalEnv.makeEl("div", { position: "fixed", opacity: "0.01", zIndex: "9999", w: "1000", h: "800", bg: "rgba(0, 0, 0, 0)" });
    expect(modalEnv.fireClick(scrim)).toBe(false);
    expect(scrim.style.pointerEvents).toBe("");

    // Standard mode: 1st explicit-button cross-origin popup allowed, 2nd in same click blocked, next click resets
    const stdProfile = { ...profile, policy: { ...profile.policy, adBlockLevel: "standard" as const } };
    const stdExtDir = buildProfilePrivacyExtension(path.join(dir, "prof_std_01"), stdProfile, [], []);
    const stdAntiJs = fs.readFileSync(path.join(stdExtDir, "anti_popup_main.js"), "utf8");
    const stdEnv = runSandbox(stdAntiJs, false);
    const btn = stdEnv.makeEl("button", { text: "Open" });
    stdEnv.fireClick(btn);
    expect(stdEnv.open("https://partner.example/one", "_blank")).not.toBeNull();
    expect(stdEnv.open("https://partner.example/two", "_blank")).toBeNull();
    stdEnv.fireClick(btn);
    expect(stdEnv.open("https://partner.example/three", "_blank")).not.toBeNull();
  });

  test("anti_popup_main.js blocks generic same-origin redirect trampolines and media-player popunders without hardcoded domains or player classes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ext-trampoline-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const userDataDir = path.join(dir, "prof_std_trampoline");
    fs.mkdirSync(userDataDir, { recursive: true });

    const profile = createNyxiumProfilePreset({
      id: "prof_std_trampoline",
      name: "Shield Standard",
      os: "windows",
      adBlockEnabled: true,
      adBlockLevel: "standard",
      stripTrackingParams: true,
      blockCookieBanners: true,
    });
    profile.policy.popupMode = "block";

    const extDir = buildProfilePrivacyExtension(userDataDir, profile, [], []);
    const antiJs = fs.readFileSync(path.join(extDir, "anti_popup_main.js"), "utf8");
    const dnr = JSON.parse(fs.readFileSync(path.join(extDir, "dnr_rules.json"), "utf8")) as Array<{
      id: number;
      condition: { urlFilter?: string };
    }>;
    expect(dnr.filter((r) => r.id >= 5).map((r) => r.condition.urlFilter)).toContain("*/smartpop/*");

    const openedUrls: string[] = [];
    let anchorClicks = 0;
    const listeners = new Map<string, Array<(ev: unknown) => void>>();
    interface FakeEl {
      tagName: string;
      href: string;
      target: string;
      textContent: string;
      style: Record<string, string>;
      children: FakeEl[];
      parentElement: FakeEl | null;
      isConnected: boolean;
      getAttribute: (k: string) => string | null;
      getBoundingClientRect: () => { width: number; height: number; right: number; bottom: number };
      append: (child: FakeEl) => FakeEl;
      querySelector: (sel: string) => FakeEl | null;
      closest: (sel: string) => FakeEl | null;
    }
    const makeEl = (tag: string, attrs: Record<string, string> = {}): FakeEl => {
      const children: FakeEl[] = [];
      const el: FakeEl = {
        tagName: tag.toUpperCase(),
        href: attrs.href ?? "",
        target: attrs.target ?? "",
        textContent: attrs.text ?? "",
        style: { pointerEvents: "", position: "static", opacity: "1", zIndex: "0", backgroundColor: "" },
        children,
        parentElement: null,
        isConnected: attrs.connected !== "false",
        getAttribute: (k: string) => attrs[k] ?? null,
        getBoundingClientRect: () => ({ width: 200, height: 40, right: 200, bottom: 40 }),
        append(child: FakeEl) {
          child.parentElement = el;
          children.push(child);
          return child;
        },
        querySelector(sel: string): FakeEl | null {
          const wantTags = sel.split(",").map((s) => s.trim().toUpperCase());
          const walk = (nodes: FakeEl[]): FakeEl | null => {
            for (const n of nodes) {
              if (wantTags.includes(n.tagName)) return n;
              const hit = walk(n.children);
              if (hit) return hit;
            }
            return null;
          };
          return walk(children);
        },
        closest(sel: string): FakeEl | null {
          const parts = sel.split(",").map((s) => s.trim());
          for (const p of parts) {
            if (p === "a[href]" && tag === "a" && attrs.href) return el;
            if (p === "button" && tag === "button") return el;
            if (p === '[role="button"]' && attrs.role === "button") return el;
          }
          return el.parentElement ? el.parentElement.closest(sel) : null;
        },
      };
      return el;
    };
    function FakeAnchor(this: Record<string, unknown>) {
      this.tagName = "A";
    }
    FakeAnchor.prototype.click = function () { anchorClicks += 1; };
    const win: Record<string, unknown> = {
      innerWidth: 1280,
      innerHeight: 800,
      location: { href: "https://watch.example/vi/ep-01", hostname: "watch.example", origin: "https://watch.example" },
      open: (u: string) => { openedUrls.push(u); return { closed: false }; },
      getComputedStyle: (el: { style: Record<string, string> }) => el.style,
      addEventListener: () => undefined,
      URL,
      HTMLAnchorElement: FakeAnchor,
    };
    const doc = {
      readyState: "complete",
      contains: (n: { isConnected?: boolean }) => n.isConnected !== false,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (t: string, fn: (ev: unknown) => void) => {
        const arr = listeners.get(t) ?? [];
        arr.push(fn);
        listeners.set(t, arr);
      },
    };
    win.document = doc;
    vm.runInContext(
      antiJs,
      vm.createContext({
        window: win,
        document: doc,
        location: win.location,
        URL,
        HTMLAnchorElement: FakeAnchor,
        getComputedStyle: win.getComputedStyle,
        Function,
        WeakMap,
        Date,
        Math,
        Set,
        RegExp,
        String,
        Number,
        Boolean,
        decodeURIComponent,
      })
    );
    const fireClick = (target: unknown) => {
      let prevented = false;
      const ev = { target, isTrusted: true, preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => undefined };
      for (const fn of listeners.get("click") ?? []) fn(ev);
      return prevented;
    };
    const open = win.open as (u?: string, t?: string) => unknown;

    // 1. Arbitrary same-origin route + arbitrary param name carrying an external URL is blocked without user link click
    expect(open("/pop?url=https%3A%2F%2Funknown-burner-domain.xyz%2F1919723%2F", "_blank")).toBeNull();
    expect(open("/v2/any-route?x=https%3A%2F%2Fanother-burner.test%2Foffer", "_blank")).toBeNull();
    expect(open("/x?p=https%253A%252F%252Fdouble-encoded.test%2Fad", "_blank")).toBeNull();

    // 2. Clicking a button inside ANY custom HTML5 video container (no library-specific class) blocks both trampoline and direct popunders
    const playerBox = makeEl("div");
    playerBox.append(makeEl("video"));
    const controls = makeEl("div");
    const playBtn = makeEl("button", { text: "Play" });
    controls.append(playBtn);
    playerBox.append(controls);
    expect(fireClick(playBtn)).toBe(false);
    expect(open("/pop?url=https%3A%2F%2Funknown-burner-domain.xyz%2F1919723%2F", "_blank")).toBeNull();
    expect(open("https://unknown-burner-domain.xyz/1919723/", "_blank")).toBeNull();

    // 3. Clicking a <a href="/any?d=<blocked>" target="_blank"> or detached synthetic trampoline a.click() is blocked
    const trampAnchor = makeEl("a", {
      href: "/any?d=https%3A%2F%2Ftsyndicate.com%2Fapi%2Fv1%2Fdirect%2Fabc",
      target: "_blank",
    });
    expect(fireClick(trampAnchor)).toBe(true);
    const detachedTramp = Object.assign(
      Object.create(FakeAnchor.prototype),
      makeEl("a", {
        href: "/any?x=https%3A%2F%2Funknown-burner-domain.xyz%2F",
        target: "_blank",
        connected: "false",
      })
    );
    detachedTramp.click();
    expect(anchorClicks).toBe(0);

    // 4. Benign same-origin pages (even with same-origin next=), OAuth trampolines, explicit user link to benign external trampoline, and normal non-player button popups STILL work
    expect(open("https://watch.example/account?next=https%3A%2F%2Fwatch.example%2Fhome", "_blank")).not.toBeNull();
    expect(open("/auth?continue=https%3A%2F%2Faccounts.google.com%2Fo%2Foauth2%2Fauth", "_blank")).not.toBeNull();
    const benignLink = makeEl("a", { href: "/out?to=https%3A%2F%2Fdocs.example%2Fguide", target: "_blank", text: "Docs" });
    expect(fireClick(benignLink)).toBe(false);
    expect(open("/out?to=https%3A%2F%2Fdocs.example%2Fguide", "_blank")).not.toBeNull();
    const pageCard = makeEl("div");
    const normalBtn = makeEl("button", { text: "Share" });
    pageCard.append(normalBtn);
    fireClick(normalBtn);
    expect(open("https://partner.example/share", "_blank")).not.toBeNull();
    expect(openedUrls).toEqual([
      "https://watch.example/account?next=https%3A%2F%2Fwatch.example%2Fhome",
      "/auth?continue=https%3A%2F%2Faccounts.google.com%2Fo%2Foauth2%2Fauth",
      "/out?to=https%3A%2F%2Fdocs.example%2Fguide",
      "https://partner.example/share",
    ]);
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
