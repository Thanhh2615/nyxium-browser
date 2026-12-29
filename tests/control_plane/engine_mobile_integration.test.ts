import { afterEach, describe, expect, test } from "bun:test";
import childProcess from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import {
  BrowserEngineService,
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
  test("BrowserEngineService detects bundled browser, picks latest release with engine asset, downloads, installs and switches preference", async () => {
    const win = process.platform === "win32";
    const binaryName = win ? "nyxium.exe" : "nyxium";
    const baseDir = makeTempDir("nyx-engine-svc-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    const bundledExe = writeFakeBrowser(path.join(baseDir, "nyxium-desktop"), binaryName, "154.0.8037.57");
    const stateDir = path.join(baseDir, "state");
    const zipBytes = win ? createEngineZipBytes(baseDir, "NyxiumEngine-win-x64-v1.1.0", "155.0.8000.1", binaryName) : null;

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
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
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
      "btn-engine-download-latest",
      "btn-engine-download-url",
      "engine-download-progress",
      "mobile-links",
      "mobile-profile-select",
      "btn-mobile-share-lan",
      "btn-mobile-copy-lan",
      "nyxium-open-external",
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
});
