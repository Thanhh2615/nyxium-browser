import { afterEach, describe, expect, test } from "bun:test";
import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import {
  BrowserEngineService,
  parseSha256Sums,
  resolveBrowserEngineStatus,
  validateEngineDownloadUrl,
  type BrowserEngineStatus,
} from "../../control_plane/src/runtime/browser_engine";
import { buildMobileLinkStatus } from "../../control_plane/src/runtime/mobile_link";
import { renderDashboardHtml } from "../../control_plane/src/ui/dashboard_html";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFakeBrowser(dir: string, binaryName: string, version: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, binaryName);
  fs.writeFileSync(exe, "MZ fake browser executable");
  fs.writeFileSync(path.join(dir, version), "");
  return exe;
}

function createEngineZipBytes(workDir: string, rootName: string, version: string, binaryName: string): Uint8Array {
  const payloadDir = path.join(workDir, `${rootName}-payload`);
  const nestedDir = path.join(payloadDir, rootName);
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.writeFileSync(path.join(nestedDir, binaryName), "MZ downloaded nyxium engine");
  fs.writeFileSync(path.join(nestedDir, version), "");
  const zipPath = path.join(workDir, `${rootName}.zip`);
  childProcess.execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Compress-Archive -Path (Join-Path $env:NYX_SRC '*') -DestinationPath $env:NYX_ZIP -Force",
    ],
    {
      env: { ...process.env, NYX_SRC: payloadDir, NYX_ZIP: zipPath },
      stdio: "ignore",
    }
  );
  return new Uint8Array(fs.readFileSync(zipPath));
}

describe("Nyxium desktop engine manager & mobile links", () => {
  test("lists older engine builds from subsequent GitHub release pages", async () => {
    const repoRoot = makeTempDir("nyx-engine-pages-");
    const pages: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      expect(url.origin).toBe("https://api.github.com");
      const page = url.searchParams.get("page") ?? "1";
      pages.push(page);
      const release = (tag: string) => ({
        tag_name: tag,
        assets: [{
          name: `NyxiumEngine-win-x64-${tag}.zip`,
          browser_download_url: `https://example.test/${tag}.zip`,
        }],
      });
      if (page === "1") {
        return Response.json([release("v2.0.0")], {
          headers: { Link: '<https://example.test/untrusted-next>; rel="next"' },
        });
      }
      return Response.json([release("v1.0.0")]);
    };
    const service = new BrowserEngineService({ repoRoot, stateDir: repoRoot, env: {}, fetchImpl });

    const catalog = await service.getAvailableReleases();
    expect(catalog.releases.map((release) => release.tag)).toEqual(["v2.0.0", "v1.0.0"]);
    expect(catalog.latestTag).toBe("v2.0.0");
    expect(pages).toEqual(["1", "2"]);
  });

  test("rejects GitHub engine downloads without a checksum manifest before fetching the archive", async () => {
    const repoRoot = makeTempDir("nyx-engine-no-checksum-");
    const archiveRequests: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes("/releases?")) {
        archiveRequests.push(url);
        return new Response("not found", { status: 404 });
      }
      return Response.json([{
        tag_name: "v1.0.0",
        assets: [{
          name: "NyxiumEngine-win-x64-v1.0.0.zip",
          browser_download_url: "https://example.test/engine.zip",
        }],
      }]);
    };
    const service = new BrowserEngineService({ repoRoot, stateDir: repoRoot, fetchImpl: fakeFetch });

    await expect(service.startDownload({ tag: "v1.0.0" })).rejects.toThrow("SHA256SUMS.txt");
    await expect(service.startDownload()).rejects.toThrow("SHA256SUMS.txt");
    expect(archiveRequests).toEqual([]);
  });
  test("BrowserEngineService detects bundled browser, picks latest release with engine asset, downloads, installs and switches preference", async () => {
    const win = process.platform === "win32";
    const binaryName = win ? "nyxium.exe" : "nyxium";
    const baseDir = makeTempDir("nyx-engine-svc-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    const bundledExe = writeFakeBrowser(path.join(baseDir, "nyxium-desktop"), binaryName, "154.0.8037.57");
    const stateDir = path.join(baseDir, "state");
    const zipBytes = win ? createEngineZipBytes(baseDir, "NyxiumEngine-win-x64-v1.1.0", "155.0.8000.1", binaryName) : null;
    const archiveSha256 = zipBytes ? crypto.createHash("sha256").update(zipBytes).digest("hex") : "0".repeat(64);

    let releaseFetches = 0;
    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        releaseFetches += 1;
        return new Response(
          JSON.stringify([
            {
              tag_name: "v2.0.0",
              published_at: "2026-12-20T00:00:00Z",
              assets: [
                {
                  name: "Nyxium-iOS-v2.0.0.zip",
                  size: 100,
                  browser_download_url: "https://example.test/Nyxium-iOS-v2.0.0.zip",
                },
                {
                  name: "Nyxium-Core-CPP-Windows-x64-v2.0.0.zip",
                  size: 1500000,
                  browser_download_url: "https://example.test/Nyxium-Core-CPP-Windows-x64-v2.0.0.zip",
                },
              ],
            },
            {
              tag_name: "v1.1.0",
              published_at: "2026-12-10T00:00:00Z",
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.1.0.zip",
                  size: 50,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.1.0.zip",
                },
                {
                  name: "NyxiumEngine-win-x64-v1.1.0.zip",
                  size: 4096,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.1.0.zip",
                },
                {
                  name: "SHA256SUMS.txt",
                  browser_download_url: "https://example.test/SHA256SUMS-1.1.0.txt",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "https://example.test/SHA256SUMS-1.1.0.txt") {
        return new Response(`${archiveSha256}  NyxiumEngine-win-x64-v1.1.0.zip\n`);
      }
      if (url === "https://example.test/NyxiumEngine-win-x64-v1.1.0.zip" && zipBytes) {
        return new Response(zipBytes as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(zipBytes.byteLength) },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const changedPaths: string[] = [];
    const service = new BrowserEngineService({
      repoRoot,
      stateDir,
      env: {
        ProgramFiles: path.join(baseDir, "no-program-files"),
        "ProgramFiles(x86)": path.join(baseDir, "no-program-files-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-local-app-data"),
      } as NodeJS.ProcessEnv,
      platform: process.platform,
      fetchImpl: fakeFetch,
      onEngineChanged: (exe) => changedPaths.push(exe),
    });

    const initial = service.getStatus();
    expect(initial.found).toBe(true);
    expect(initial.activeSource).toBe("bundled");
    expect(initial.activeKind).toBe("nyxium");
    expect(initial.activePath).toBe(bundledExe);
    expect(initial.version).toBe("154.0.8037.57");
    expect(initial.candidates.some((candidate) => candidate.active && candidate.path === bundledExe)).toBe(true);
    expect(initial.download.phase).toBe("idle");

    const release = await service.getLatestRelease();
    expect(release.tag).toBe("v1.1.0");
    expect(release.asset?.name).toBe("NyxiumEngine-win-x64-v1.1.0.zip");
    expect(release.message).toBeNull();
    const cachedRelease = await service.getLatestRelease();
    expect(cachedRelease.tag).toBe("v1.1.0");
    expect(releaseFetches).toBe(1);

    if (win && zipBytes) {
      const started = await service.startDownload();
      expect(started.inProgress).toBe(true);
      const finished = await service.waitForActiveDownload();
      expect(finished.phase).toBe("done");
      expect(finished.error).toBeNull();
      expect(finished.receivedBytes).toBe(zipBytes.byteLength);
      expect(changedPaths.length).toBe(1);
      const installedExe = changedPaths[0] ?? "";
      expect(installedExe.length).toBeGreaterThan(0);
      expect(fs.existsSync(installedExe)).toBe(true);

      const afterInstall = service.getStatus();
      expect(afterInstall.activeSource).toBe("preferred");
      expect(afterInstall.activePath).toBe(installedExe);
      expect(afterInstall.activeKind).toBe("nyxium");
      expect(afterInstall.version).toBe("155.0.8000.1");
      expect(afterInstall.preferredPath).toBe(installedExe);

      const cleared = service.clearPreference();
      expect(cleared.activeSource).toBe("bundled");
      expect(cleared.preferredPath).toBeNull();

      const bundledCandidate = cleared.candidates.find((candidate) => candidate.source === "bundled");
      expect(bundledCandidate).toBeDefined();
      const selected = service.selectCandidate((bundledCandidate as { id: string }).id);
      expect(selected.activeSource).toBe("preferred");
      expect(selected.activePath).toBe(bundledExe);
    }

    expect(() => validateEngineDownloadUrl("http://example.com/engine.zip")).toThrow();
    expect(() => validateEngineDownloadUrl("not-a-url")).toThrow();
    expect(validateEngineDownloadUrl("https://example.com/NyxiumEngine.zip")).toBe(
      "https://example.com/NyxiumEngine.zip"
    );
    expect(validateEngineDownloadUrl("http://127.0.0.1:8080/engine.zip")).toBe("http://127.0.0.1:8080/engine.zip");

    // Missing bundled executable must not emit a ghost "bundled" card when a downloaded engine exists,
    // and non-existent candidates must never be marked recommended: true.
    const ghostBase = makeTempDir("nyx-ghost-bundled-");
    const ghostRepo = path.join(ghostBase, "repo");
    const ghostState = path.join(ghostBase, "state");
    fs.mkdirSync(ghostRepo, { recursive: true });
    const installedDir = path.join(ghostState, "Engine", "v1.1.7");
    fs.mkdirSync(installedDir, { recursive: true });
    const installedBin = path.join(installedDir, binaryName);
    fs.writeFileSync(installedBin, "fake-nyxium", "utf8");
    const ghostStatus = resolveBrowserEngineStatus({ repoRoot: ghostRepo, stateDir: ghostState });
    expect(ghostStatus.activeSource).toBe("installed");
    expect(ghostStatus.candidates.some((c) => c.source === "bundled")).toBe(false);
    expect(ghostStatus.candidates.every((c) => c.exists || !c.recommended)).toBe(true);

    const emptyBase = makeTempDir("nyx-empty-engine-");
    const emptyRepo = path.join(emptyBase, "repo");
    const emptyState = path.join(emptyBase, "state");
    fs.mkdirSync(emptyRepo, { recursive: true });
    const emptyStatus = resolveBrowserEngineStatus({ repoRoot: emptyRepo, stateDir: emptyState });
    for (const cand of emptyStatus.candidates) {
      if (!cand.exists) expect(cand.recommended).toBe(false);
    }
  });

  test("UI server exposes engine/mobile endpoints, passes selected engine path to orchestrator, and reports download errors", async () => {
    const win = process.platform === "win32";
    const binaryName = win ? "nyxium.exe" : "nyxium";
    const baseDir = makeTempDir("nyx-engine-ui-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(path.join(repoRoot, "ios"), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "ios", "project.yml"),
      [
        "settings:",
        '  MARKETING_VERSION: "2.3.4"',
        '  CURRENT_PROJECT_VERSION: "42"',
        '  IPHONEOS_DEPLOYMENT_TARGET: "17.0"',
      ].join("\n")
    );
    const bundledExe = writeFakeBrowser(path.join(baseDir, "nyxium-desktop"), binaryName, "154.0.8037.57");
    const stateDir = path.join(baseDir, "state");
    const installedExe = writeFakeBrowser(path.join(stateDir, "Engine", "custom-build"), binaryName, "155.0.7000.1");

    let releaseMode: "noEngine" | "withEngine" = "withEngine";
    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        if (releaseMode === "noEngine") {
          return new Response(
            JSON.stringify([
              {
                tag_name: "v1.0.0",
                published_at: "2026-12-17T00:00:00Z",
                assets: [
                  {
                    name: "NyxiumManager-win-x64-v1.0.0.zip",
                    size: 400000,
                    browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.0.0.zip",
                  },
                ],
              },
            ]),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.2.0",
              published_at: "2026-12-18T00:00:00Z",
              assets: [
                {
                  name: "NyxiumEngine-win-x64-v1.2.0.zip",
                  size: 2048,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.2.0.zip",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const spawnedExes: string[] = [];
    const ui = await startNyxiumUiServer({
      port: 0,
      repoRoot,
      engineStateDir: stateDir,
      engineFetchImpl: fakeFetch,
      mobileRepoUrl: "https://github.com/Thanhh2615/nyxium-browser/",
      dbPath: path.join(baseDir, "ui.sqlite"),
      userDataRoot: path.join(baseDir, "profiles"),
      allowPrivateProxyForTesting: true,
      engineEnv: {
        ProgramFiles: path.join(baseDir, "no-pf"),
        "ProgramFiles(x86)": path.join(baseDir, "no-pf-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-lad"),
      },
      spawnBrowser: async (exe) => {
        spawnedExes.push(exe);
        return { pid: 8100 + spawnedExes.length, stop: async () => undefined };
      },
    });

    try {
      const authHeaders = {
        "X-Nyxium-Token": ui.sessionToken,
        Origin: ui.url,
        "Content-Type": "application/json",
      };
      const api = async (
        pathName: string,
        init?: { method?: string; body?: unknown; auth?: boolean }
      ): Promise<{ status: number; data: Record<string, unknown> }> => {
        const useAuth = init?.auth !== false;
        const res = await fetch(`${ui.url}${pathName}`, {
          method: init?.method ?? "GET",
          headers: useAuth ? authHeaders : {},
          ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        });
        const data = (await res.json()) as Record<string, unknown>;
        return { status: res.status, data };
      };

      const unauth = await api("/api/browser-engine/status", { auth: false });
      expect(unauth.status).toBe(401);

      const statusRes = await api("/api/browser-engine/status");
      expect(statusRes.status).toBe(200);
      const status = statusRes.data as unknown as BrowserEngineStatus;
      expect(status.found).toBe(true);
      expect(status.activeSource).toBe("bundled");
      expect(status.activePath).toBe(bundledExe);
      expect(status.activeKind).toBe("nyxium");
      expect(status.version).toBe("154.0.8037.57");
      expect(status.stateDir).toBe(stateDir);
      expect(status.release.repo).toBe("Thanhh2615/nyxium-browser");
      const installedCandidate = status.candidates.find((candidate) => candidate.path === installedExe);
      expect(installedCandidate?.exists).toBe(true);
      expect(installedCandidate?.version).toBe("155.0.7000.1");
      expect(installedCandidate?.recommended).toBe(true);

      const releaseRes = await api("/api/browser-engine/release?refresh=1");
      expect(releaseRes.status).toBe(200);
      expect(releaseRes.data.tag).toBe("v1.2.0");
      expect((releaseRes.data.asset as { name: string }).name).toBe("NyxiumEngine-win-x64-v1.2.0.zip");

      const mobileRes = await api("/api/mobile/links");
      expect(mobileRes.status).toBe(200);
      const mobileStatus = mobileRes.data as unknown as ReturnType<typeof buildMobileLinkStatus>;
      expect(mobileStatus.repoUrl).toBe("https://github.com/Thanhh2615/nyxium-browser");
      expect(mobileStatus.ios).toEqual({ version: "2.3.4", build: "42", minIosVersion: "17.0" });
      expect(mobileStatus.links.sideloadGuide).toBe(
        "https://github.com/Thanhh2615/nyxium-browser/blob/main/docs/IOS_SIDELOAD_GUIDE.md"
      );
      expect(mobileStatus.links.iosActions).toBe(
        "https://github.com/Thanhh2615/nyxium-browser/actions/workflows/ios-build.yml"
      );
      expect(mobileStatus.transfer.fileExtension).toBe(".nyxpack");
      expect(Array.isArray(mobileStatus.lanAddresses)).toBe(true);

      const invalidSelect = await api("/api/browser-engine/select", {
        method: "POST",
        body: { candidateId: "missing:candidate" },
      });
      expect(invalidSelect.status).toBe(400);

      const selectRes = await api("/api/browser-engine/select", {
        method: "POST",
        body: { candidateId: installedCandidate?.id },
      });
      expect(selectRes.status).toBe(200);
      expect(selectRes.data.activeSource).toBe("preferred");
      expect(selectRes.data.activePath).toBe(installedExe);

      const createRes = await api("/api/profiles", {
        method: "POST",
        body: { id: "eng_prof", name: "Engine Profile", os: "windows", countryCode: "US" },
      });
      expect(createRes.status).toBe(201);
      const launchRes = await api("/api/profiles/eng_prof/launch", { method: "POST", body: {} });
      expect(launchRes.status).toBe(200);
      expect(spawnedExes).toEqual([installedExe]);
      await api("/api/profiles/eng_prof/stop", { method: "POST", body: {} });

      const clearRes = await api("/api/browser-engine/clear", { method: "POST", body: {} });
      expect(clearRes.status).toBe(200);
      expect(clearRes.data.activeSource).toBe("bundled");
      expect(clearRes.data.preferredPath).toBeNull();

      releaseMode = "noEngine";
      const noEngineRelease = await api("/api/browser-engine/release?refresh=1");
      expect(noEngineRelease.status).toBe(200);
      expect(noEngineRelease.data.asset).toBeNull();
      expect(String(noEngineRelease.data.message)).toContain("chưa có gói engine");

      const latestDownload = await api("/api/browser-engine/download", { method: "POST", body: {} });
      expect(latestDownload.status).toBe(400);
      expect(String((latestDownload.data.error as { message: string }).message)).toContain("chưa có gói engine");

      const badUrlDownload = await api("/api/browser-engine/download", {
        method: "POST",
        body: { url: "http://example.com/engine.zip" },
      });
      expect(badUrlDownload.status).toBe(400);

      const html = await (await fetch(ui.url)).text();
      expect(html).toContain('data-nav="engine"');
      expect(html).toContain("view-engine");
      expect(html).toContain("btn-engine-download-latest");
      expect(html).toContain("btn-mobile-share-lan");
    } finally {
      await ui.stop();
    }
  });

  test("mobile link builder normalizes repo URL and parses iOS metadata from project.yml", () => {
    const repoRoot = makeTempDir("nyx-mobile-links-");
    fs.mkdirSync(path.join(repoRoot, "ios"), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "ios", "project.yml"),
      'MARKETING_VERSION: "3.1.0"\nCURRENT_PROJECT_VERSION: "77"\nIPHONEOS_DEPLOYMENT_TARGET: "17.2"\n'
    );
    const status = buildMobileLinkStatus({
      repoRoot,
      repoUrl: "https://github.com/example/nyxium/",
      env: {} as NodeJS.ProcessEnv,
    });
    expect(status.repoUrl).toBe("https://github.com/example/nyxium");
    expect(status.ios).toEqual({ version: "3.1.0", build: "77", minIosVersion: "17.2" });
    expect(status.links).toEqual({
      repo: "https://github.com/example/nyxium",
      sideloadGuide: "https://github.com/example/nyxium/blob/main/docs/IOS_SIDELOAD_GUIDE.md",
      iosActions: "https://github.com/example/nyxium/actions/workflows/ios-build.yml",
      latestRelease: "https://github.com/example/nyxium/releases/latest",
    });
    expect(status.transfer).toEqual({
      shareScheme: "nyxium://import",
      fileExtension: ".nyxpack",
      encryption: "AES-256-GCM",
      ttlSeconds: 120,
      singleUse: true,
    });
  });

  test("dashboard markup renders engine/mobile view with valid inline scripts and zero emoji", () => {
    const html = renderDashboardHtml("tok_ui_test_0123456789abcdef0123456789");
    for (const marker of [
      'data-nav="engine"',
      "view-engine",
      "engine-status-banner",
      "engine-candidates",
      "btn-engine-clear",
      "btn-engine-check",
      "engine-custom-url",
      "engine-release-select",
      "btn-engine-download-selected",
      "engine-release-list",
      "btn-engine-download-latest",
      "btn-engine-download-url",
      "btn-upd-browser-builds",
      "engine-download-progress",
      "mobile-links",
      "mobile-profile-select",
      "btn-mobile-share-lan",
      "btn-mobile-copy-lan",
      "nyxium-open-external",
      'data-nav="mobile"',
      'data-nav="updates"',
      "view-mobile",
      "view-updates",
      "roster-toolbar",
      "proxy-subtabs",
      "engine-subtabs",
      "btn-updates-check",
      "btn-upd-desktop-download",
      "btn-upd-desktop-apply",
      "btn-upd-desktop-git-pull",
      "btn-upd-browser-download",
      "upd-release-notes",
      "cnt-updates",
      "app-version-label",
      "st-desktop-ver",
      "st-engine-ver",
    ]) {
      expect(html).toContain(marker);
    }
    expect(/\p{Extended_Pictographic}/u.test(html)).toBe(false);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    expect(scripts.length).toBeGreaterThan(1);
    for (const script of scripts) {
      expect(() => new vm.Script(script)).not.toThrow();
    }
  });

  test("BrowserEngineService verifies SHA256SUMS.txt, records installedTag metadata, deduplicates candidate labels, and safely removes unused engines", async () => {
    const sums = parseSha256Sums([
      "# comment line",
      `${"A".repeat(64)}  NyxiumEngine-win-x64-v1.3.0.zip`,
      `${"b".repeat(64)} *NyxiumManager-win-x64-v1.3.0.zip`,
      "invalid-line-without-hash",
    ].join("\n"));
    expect(sums.get("NyxiumEngine-win-x64-v1.3.0.zip")).toBe("a".repeat(64));
    expect(sums.get("NyxiumManager-win-x64-v1.3.0.zip")).toBe("b".repeat(64));
    expect(sums.size).toBe(2);

    const win = process.platform === "win32";
    const binaryName = win ? "nyxium.exe" : "nyxium";
    const baseDir = makeTempDir("nyx-engine-sha-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    writeFakeBrowser(path.join(baseDir, "nyxium-desktop"), binaryName, "154.0.8037.57");
    const stateDir = path.join(baseDir, "state");
    const oldDir = path.join(stateDir, "Engine", "v1.0.0");
    writeFakeBrowser(oldDir, binaryName, "154.0.7000.1");

    const zipBytes = win
      ? createEngineZipBytes(baseDir, "NyxiumEngine-win-x64-v1.3.0", "156.0.8100.2", binaryName)
      : null;
    const goodSha = zipBytes
      ? crypto.createHash("sha256").update(zipBytes).digest("hex")
      : "a".repeat(64);
    let servedSha = goodSha;

    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.3.0",
              published_at: "2026-12-28T00:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.3.0",
              body: "Release notes v1.3.0",
              assets: [
                {
                  name: "NyxiumEngine-win-x64-v1.3.0.zip",
                  size: zipBytes?.byteLength ?? 1024,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.3.0.zip",
                },
                {
                  name: "SHA256SUMS.txt",
                  size: 128,
                  browser_download_url: "https://example.test/SHA256SUMS.txt",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "https://example.test/SHA256SUMS.txt") {
        const body = servedSha === "OMIT_ENTRY"
          ? `${"c".repeat(64)}  SomeOtherFile.zip\n`
          : `${servedSha}  NyxiumEngine-win-x64-v1.3.0.zip\n`;
        return new Response(body, { status: 200 });
      }
      if (url === "https://example.test/NyxiumEngine-win-x64-v1.3.0.zip" && zipBytes) {
        return new Response(zipBytes as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(zipBytes.byteLength) },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const service = new BrowserEngineService({
      repoRoot,
      stateDir,
      env: {
        ProgramFiles: path.join(baseDir, "no-pf"),
        "ProgramFiles(x86)": path.join(baseDir, "no-pf-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-lad"),
      } as NodeJS.ProcessEnv,
      platform: process.platform,
      fetchImpl: fakeFetch,
    });

    const release = await service.getLatestRelease({ refresh: true });
    expect(release.checksumsUrl).toBe("https://example.test/SHA256SUMS.txt");
    expect(release.releaseUrl).toBe("https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.3.0");
    expect(release.notes).toBe("Release notes v1.3.0");

    if (win && zipBytes) {
      // 1. Mismatched SHA-256 fails closed before extraction
      servedSha = "0".repeat(64);
      await service.startDownload();
      const failed = await service.waitForActiveDownload();
      expect(failed.phase).toBe("error");
      expect(failed.error ?? "").toContain("SHA-256");
      expect(fs.existsSync(path.join(stateDir, "Engine", "v1.3.0"))).toBe(false);

      // 1b. SHA256SUMS.txt omitting the engine filename also fails closed
      servedSha = "OMIT_ENTRY";
      await service.startDownload();
      const omittedFail = await service.waitForActiveDownload();
      expect(omittedFail.phase).toBe("error");
      expect(omittedFail.error ?? "").toContain("SHA-256");
      expect(fs.existsSync(path.join(stateDir, "Engine", "v1.3.0"))).toBe(false);

      // 2. Valid SHA-256 installs cleanly and persists metadata
      servedSha = goodSha;
      await service.startDownload();
      const done = await service.waitForActiveDownload();
      expect(done.phase).toBe("done");
      expect(done.error).toBeNull();

      const metaPath = path.join(stateDir, "Engine", "v1.3.0", ".nyxium-engine-meta.json");
      expect(fs.existsSync(metaPath)).toBe(true);
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { releaseTag: string; sha256: string };
      expect(meta.releaseTag).toBe("v1.3.0");
      expect(meta.sha256).toBe(goodSha);

      const afterInstall = service.getStatus();
      expect(afterInstall.installedTag).toBe("v1.3.0");
      const activeCand = afterInstall.candidates.find((c) => c.active);
      expect(activeCand?.folderName).toBe("v1.3.0");
      expect(activeCand?.installedTag).toBe("v1.3.0");
      expect(activeCand?.label).toContain("v1.3.0");
      expect(activeCand?.removable).toBe(false);

      const oldCand = afterInstall.candidates.find((c) => c.folderName === "v1.0.0");
      expect(oldCand?.removable).toBe(true);
      expect(oldCand?.installedTag).toBe("v1.0.0");

      // 3. Guard path traversal and active engine deletion
      expect(() => service.removeInstalledEngine("../Profiles")).toThrow(/không hợp lệ/i);
      expect(() => service.removeInstalledEngine(".downloads")).toThrow(/không hợp lệ/i);
      expect(() => service.removeInstalledEngine("v1.3.0")).toThrow(/đang được sử dụng/i);

      // 4. Remove unused installed engine cleanly
      const afterRemove = service.removeInstalledEngine("v1.0.0");
      expect(fs.existsSync(oldDir)).toBe(false);
      expect(afterRemove.candidates.some((c) => c.folderName === "v1.0.0")).toBe(false);
    }
  });

  test("BrowserEngineService & UI server list all selectable engine build releases and download any chosen version with per-release SHA-256 verification", async () => {
    const win = process.platform === "win32";
    const binaryName = win ? "nyxium.exe" : "nyxium";
    const baseDir = makeTempDir("nyx-engine-picker-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    writeFakeBrowser(path.join(baseDir, "nyxium-desktop"), binaryName, "154.0.8037.57");
    const stateDir = path.join(baseDir, "state");

    const zip110 = win
      ? createEngineZipBytes(baseDir, "NyxiumEngine-win-x64-v1.1.0", "154.0.8037.57", binaryName)
      : null;
    const zip120 = win
      ? createEngineZipBytes(baseDir, "NyxiumEngine-win-x64-v1.2.0-chromium159", "159.0.8154.113", binaryName)
      : null;
    const sha110 = zip110 ? crypto.createHash("sha256").update(zip110).digest("hex") : "1".repeat(64);
    const sha120 = zip120 ? crypto.createHash("sha256").update(zip120).digest("hex") : "2".repeat(64);

    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.2.1",
              name: "Nyxium v1.2.1 (Manager only)",
              published_at: "2026-12-29T12:00:00Z",
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.2.1.zip",
                  size: 400000,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.2.1.zip",
                },
              ],
            },
            {
              tag_name: "v1.2.0",
              name: "Nyxium v1.2.0 (Chromium 159.0.8154.113)",
              published_at: "2026-12-25T00:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.2.0",
              body: "Includes Chromium 159.0.8154.113 build",
              assets: [
                {
                  name: "NyxiumEngine-win-x64-v1.2.0-chromium159.zip",
                  size: zip120?.byteLength ?? 4096,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.2.0-chromium159.zip",
                },
                {
                  name: "SHA256SUMS.txt",
                  size: 120,
                  browser_download_url: "https://example.test/SHA256SUMS-1.2.0.txt",
                },
              ],
            },
            {
              tag_name: "v1.1.0",
              name: "Nyxium v1.1.0 (Chromium 154.0.8037.57)",
              published_at: "2026-12-10T00:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.0",
              body: "Chromium 154.0.8037.57 engine",
              assets: [
                {
                  name: "NyxiumEngine-win-x64-v1.1.0.zip",
                  size: zip110?.byteLength ?? 2048,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.1.0.zip",
                },
                {
                  name: "SHA256SUMS.txt",
                  size: 120,
                  browser_download_url: "https://example.test/SHA256SUMS-1.1.0.txt",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "https://example.test/SHA256SUMS-1.1.0.txt") {
        return new Response(`${sha110}  NyxiumEngine-win-x64-v1.1.0.zip\n`, { status: 200 });
      }
      if (url === "https://example.test/SHA256SUMS-1.2.0.txt") {
        return new Response(`${sha120}  NyxiumEngine-win-x64-v1.2.0-chromium159.zip\n`, { status: 200 });
      }
      if (url === "https://example.test/NyxiumEngine-win-x64-v1.1.0.zip" && zip110) {
        return new Response(zip110 as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(zip110.byteLength) },
        });
      }
      if (url === "https://example.test/NyxiumEngine-win-x64-v1.2.0-chromium159.zip" && zip120) {
        return new Response(zip120 as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(zip120.byteLength) },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const ui = await startNyxiumUiServer({
      port: 0,
      repoRoot,
      engineStateDir: stateDir,
      engineFetchImpl: fakeFetch,
      dbPath: path.join(baseDir, "ui.sqlite"),
      userDataRoot: path.join(baseDir, "profiles"),
      allowPrivateProxyForTesting: true,
      engineEnv: {
        ProgramFiles: path.join(baseDir, "no-pf"),
        "ProgramFiles(x86)": path.join(baseDir, "no-pf-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-lad"),
      },
    });

    try {
      const authHeaders = {
        "X-Nyxium-Token": ui.sessionToken,
        Origin: ui.url,
        "Content-Type": "application/json",
      };

      const catalogRes = await fetch(`${ui.url}/api/browser-engine/releases?refresh=1`, {
        headers: authHeaders,
      });
      expect(catalogRes.status).toBe(200);
      const catalog = (await catalogRes.json()) as {
        latestTag: string;
        releases: Array<{
          tag: string;
          isLatest: boolean;
          chromiumVersion: string | null;
          installed: boolean;
          asset: { name: string };
        }>;
      };
      expect(catalog.latestTag).toBe("v1.2.0");
      expect(catalog.releases.length).toBe(2);
      expect(catalog.releases[0]?.tag).toBe("v1.2.0");
      expect(catalog.releases[0]?.isLatest).toBe(true);
      expect(catalog.releases[0]?.chromiumVersion).toBe("159.0.8154.113");
      expect(catalog.releases[1]?.tag).toBe("v1.1.0");
      expect(catalog.releases[1]?.isLatest).toBe(false);
      expect(catalog.releases[1]?.chromiumVersion).toBe("154.0.8037.57");

      // Invalid build tag fails closed with 400
      const badTagRes = await fetch(`${ui.url}/api/browser-engine/download`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ tag: "v9.9.9-missing" }),
      });
      expect(badTagRes.status).toBe(400);

      if (win && zip110) {
        // Explicitly choose and download the older v1.1.0 build (not latest v1.2.0)
        const dlRes = await fetch(`${ui.url}/api/browser-engine/download`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ tag: "v1.1.0", assetName: "NyxiumEngine-win-x64-v1.1.0.zip" }),
        });
        expect(dlRes.status).toBe(202);
        const done = await ui.engineService.waitForActiveDownload();
        expect(done.phase).toBe("done");
        expect(done.error).toBeNull();

        const statusAfter = ui.engineService.getStatus();
        expect(statusAfter.installedTag).toBe("v1.1.0");
        expect(statusAfter.version).toBe("154.0.8037.57");

        // Catalog now reflects v1.1.0 as installed and v1.2.0 as not installed
        const catalogAfter = await ui.engineService.getAvailableReleases({ refresh: false });
        const item110 = catalogAfter.releases.find((r) => r.tag === "v1.1.0");
        const item120 = catalogAfter.releases.find((r) => r.tag === "v1.2.0");
        expect(item110?.installed).toBe(true);
        expect(item120?.installed).toBe(false);
      }
    } finally {
      await ui.stop();
    }
  }, 15000);
});
