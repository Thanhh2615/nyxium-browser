import { afterEach, describe, expect, test } from "bun:test";
import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  AppUpdateService,
  compareSemver,
  isDesktopManagerAssetName,
  UpdateConflictError,
  type DesktopUpdaterSpawner,
} from "../../control_plane/src/runtime/app_updater";
import { BrowserEngineService } from "../../control_plane/src/runtime/browser_engine";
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

function createDesktopZipBytes(workDir: string, rootName: string): Uint8Array {
  const payloadDir = path.join(workDir, `${rootName}-payload`);
  fs.mkdirSync(payloadDir, { recursive: true });
  fs.writeFileSync(path.join(payloadDir, "NyxiumManager.exe"), "MZ new nyxium manager v1.2.0");
  fs.writeFileSync(path.join(payloadDir, "WebView2Loader.dll"), "MZ loader dll");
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

describe("Nyxium Unified AppUpdateService (Desktop & Browser)", () => {
  test("compareSemver and isDesktopManagerAssetName classify versions and manager archives accurately", () => {
    expect(compareSemver("v1.1.2", "1.1.1")).toBeGreaterThan(0);
    expect(compareSemver("1.2.0", "v1.1.9")).toBeGreaterThan(0);
    expect(compareSemver("1.2.0-beta.1", "1.2.0")).toBeLessThan(0);
    expect(compareSemver("v1.1.2", "1.1.2")).toBe(0);
    expect(compareSemver("1.3.0", "v1.2.0")).toBeGreaterThan(0);

    expect(isDesktopManagerAssetName("NyxiumManager-win-x64-v1.2.0.zip")).toBe(true);
    expect(isDesktopManagerAssetName("NyxiumEngine-win-x64-v1.2.0.zip")).toBe(false);
    expect(isDesktopManagerAssetName("Nyxium-Core-CPP-Windows-x64-v1.2.0.zip")).toBe(false);
    expect(isDesktopManagerAssetName("Nyxium-iOS-v1.2.0.zip")).toBe(false);
  });

  test("AppUpdateService fetches GitHub releases once for both Desktop and Browser, handles dev-ahead, SHA-256 verification, and safe apply guards", async () => {
    const win = process.platform === "win32";
    const baseDir = makeTempDir("nyx-updater-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "package.json"),
      JSON.stringify({ name: "nyxium-antidetect-browser", version: "1.1.2" })
    );

    const desktopDir = path.join(baseDir, "nyxium-desktop");
    fs.mkdirSync(desktopDir, { recursive: true });
    const managerExePath = path.join(desktopDir, "NyxiumManager.exe");
    fs.writeFileSync(managerExePath, "MZ old manager");
    fs.writeFileSync(path.join(desktopDir, win ? "nyxium.exe" : "nyxium"), "MZ bundled engine");
    fs.writeFileSync(path.join(desktopDir, "154.0.8037.57"), "");

    const stateDir = path.join(baseDir, "state");
    const installedDir = path.join(stateDir, "Engine", "v1.1.0");
    fs.mkdirSync(installedDir, { recursive: true });
    const installedExe = path.join(installedDir, win ? "nyxium.exe" : "nyxium");
    fs.writeFileSync(installedExe, "MZ installed engine");
    fs.writeFileSync(path.join(installedDir, "154.0.8037.57"), "");
    fs.writeFileSync(
      path.join(installedDir, ".nyxium-engine-meta.json"),
      JSON.stringify({ releaseTag: "v1.1.0", assetName: "NyxiumEngine-win-x64-v1.1.0.zip", sha256: null, installedAt: "2026-12-29T00:00:00Z" })
    );

    const managerZip = win ? createDesktopZipBytes(baseDir, "NyxiumManager-win-x64-v1.2.0") : null;
    const goodSha = managerZip ? crypto.createHash("sha256").update(managerZip).digest("hex") : "a".repeat(64);
    let servedSha = goodSha;
    let releaseCalls = 0;

    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        releaseCalls += 1;
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.2.0",
              published_at: "2026-12-29T10:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.2.0",
              body: "## v1.2.0\n- Redesign desktop UI\n- Unified updater",
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.2.0.zip",
                  size: managerZip?.byteLength ?? 2048,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.2.0.zip",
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
              published_at: "2026-12-20T10:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.1.0",
              body: "Browser engine release v1.1.0",
              assets: [
                {
                  name: "NyxiumEngine-win-x64-v1.1.0.zip",
                  size: 227000000,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.1.0.zip",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "https://example.test/SHA256SUMS-1.2.0.txt") {
        return new Response(`${servedSha}  NyxiumManager-win-x64-v1.2.0.zip\n`, { status: 200 });
      }
      if (url === "https://example.test/NyxiumManager-win-x64-v1.2.0.zip" && managerZip) {
        return new Response(managerZip as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(managerZip.byteLength) },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const engineService = new BrowserEngineService({
      repoRoot,
      stateDir,
      env: {
        ProgramFiles: path.join(baseDir, "no-pf"),
        "ProgramFiles(x86)": path.join(baseDir, "no-pf-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-lad"),
      } as NodeJS.ProcessEnv,
      fetchImpl: fakeFetch,
    });
    const installedCand = engineService.getStatus().candidates.find((c) => c.folderName === "v1.1.0");
    if (installedCand) engineService.selectCandidate(installedCand.id);

    let runningProfiles = 1;
    const spawnedCalls: Array<{ scriptPath: string; env: Record<string, string> }> = [];
    const spawnUpdater: DesktopUpdaterSpawner = (scriptPath, env) => {
      spawnedCalls.push({ scriptPath, env: { ...env } });
    };

    const updater = new AppUpdateService({
      repoRoot,
      stateDir,
      engineService,
      fetchImpl: fakeFetch,
      env: {
        NYXIUM_MANAGER_EXE: managerExePath,
        NYXIUM_MANAGER_PID: "4242",
      } as NodeJS.ProcessEnv,
      getRunningProfilesCount: () => runningProfiles,
      spawnUpdater,
    });

    const status = await updater.getStatus({ refresh: true });
    expect(releaseCalls).toBe(1);
    expect(status.error).toBeNull();
    expect(status.hasAnyUpdate).toBe(true);
    expect(status.desktop.currentVersion).toBe("1.1.2");
    expect(status.desktop.latestTag).toBe("v1.2.0");
    expect(status.desktop.updateAvailable).toBe(true);
    expect(status.desktop.asset?.name).toBe("NyxiumManager-win-x64-v1.2.0.zip");
    expect(status.desktop.canSelfUpdate).toBe(true);
    expect(status.browser.installedTag).toBe("v1.1.0");
    expect(status.browser.latestTag).toBe("v1.1.0");
    expect(status.browser.updateAvailable).toBe(false);

    // Cached call does not re-hit GitHub
    await updater.getStatus({ refresh: false });
    expect(releaseCalls).toBe(1);

    if (win && managerZip) {
      // Mismatched SHA-256 fails closed
      servedSha = "f".repeat(64);
      await updater.startDesktopDownload();
      const failed = await updater.waitForDesktopDownload();
      expect(failed.phase).toBe("error");
      expect(failed.error ?? "").toContain("SHA-256");

      // Matching SHA-256 stages ready payload
      servedSha = goodSha;
      await updater.startDesktopDownload();
      const ready = await updater.waitForDesktopDownload();
      expect(ready.phase).toBe("ready");
      expect(ready.stagedTag).toBe("v1.2.0");

      // Rejects apply while profiles are running unless force=true
      await expect(updater.applyStagedDesktopUpdate()).rejects.toThrow(/đang chạy/i);
      try {
        await updater.applyStagedDesktopUpdate();
      } catch (err) {
        expect(err instanceof UpdateConflictError).toBe(true);
      }

      // Succeeds when runningCount === 0
      runningProfiles = 0;
      const applied = await updater.applyStagedDesktopUpdate();
      expect(applied.scheduled).toBe(true);
      expect(applied.stagedTag).toBe("v1.2.0");
      expect(fs.existsSync(applied.scriptPath)).toBe(true);
      const scriptText = fs.readFileSync(applied.scriptPath, "utf8");
      expect(scriptText).toContain("NYXIUM_UPD_PID");
      expect(scriptText).toContain(".bak");
      expect(spawnedCalls.length).toBe(1);
      expect(spawnedCalls[0]?.env.NYXIUM_UPD_PID).toBe("4242");
      expect(spawnedCalls[0]?.env.NYXIUM_UPD_EXE).toBe(managerExePath);
    }

    // Dev-ahead local package.json does not report false Desktop update
    fs.writeFileSync(
      path.join(repoRoot, "package.json"),
      JSON.stringify({ name: "nyxium-antidetect-browser", version: "1.3.0" })
    );
    const devAhead = await updater.getStatus({ refresh: true });
    expect(devAhead.desktop.currentVersion).toBe("1.3.0");
    expect(devAhead.desktop.updateAvailable).toBe(false);
    expect(devAhead.hasAnyUpdate).toBe(false);
  });

  test("AppUpdateService degrades gracefully on GitHub 403 rate-limit and rejects apply when manager host exe is absent", async () => {
    const baseDir = makeTempDir("nyx-updater-offline-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "package.json"),
      JSON.stringify({ name: "nyxium-antidetect-browser", version: "1.1.2" })
    );
    const stateDir = path.join(baseDir, "state");

    const rateLimitFetch = (async (): Promise<Response> => {
      return new Response("API rate limit exceeded", { status: 403 });
    }) as unknown as typeof fetch;

    const engineService = new BrowserEngineService({
      repoRoot,
      stateDir,
      env: {} as NodeJS.ProcessEnv,
      fetchImpl: rateLimitFetch,
    });

    const updater = new AppUpdateService({
      repoRoot,
      stateDir,
      engineService,
      fetchImpl: rateLimitFetch,
      env: {} as NodeJS.ProcessEnv,
      getRunningProfilesCount: () => 0,
    });

    const status = await updater.getStatus({ refresh: true });
    expect(status.error).toContain("403");
    expect(status.hasAnyUpdate).toBe(false);
    expect(status.desktop.currentVersion).toBe("1.1.2");
    expect(status.desktop.canSelfUpdate).toBe(false);
    await expect(updater.applyStagedDesktopUpdate()).rejects.toThrow(/chưa tải|chưa sẵn sàng/i);
  });

  test("AppUpdateService fails closed on omitted SHA256SUMS entry, skips prereleases & asset-less releases, detects bundled engine updates, preserves cache on 403, and enforces missing-exe guard after staging", async () => {
    const win = process.platform === "win32";
    const baseDir = makeTempDir("nyx-updater-review-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "package.json"),
      JSON.stringify({ name: "nyxium-antidetect-browser", version: "1.1.2" })
    );
    // Bundled engine present, NO NyxiumManager.exe present
    const desktopDir = path.join(baseDir, "nyxium-desktop");
    fs.mkdirSync(desktopDir, { recursive: true });
    fs.writeFileSync(path.join(desktopDir, win ? "nyxium.exe" : "nyxium"), "MZ bundled engine");
    fs.writeFileSync(path.join(desktopDir, "154.0.8037.57"), "");
    const stateDir = path.join(baseDir, "state");

    const managerZip = win ? createDesktopZipBytes(baseDir, "NyxiumManager-win-x64-v1.2.0") : null;
    const goodSha = managerZip ? crypto.createHash("sha256").update(managerZip).digest("hex") : "a".repeat(64);
    let mode: "assetless" | "valid" | "rate_limit" = "assetless";
    let omitChecksumEntry = true;

    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        if (mode === "rate_limit") {
          return new Response("Rate limit exceeded", { status: 403 });
        }
        if (mode === "assetless") {
          return new Response(
            JSON.stringify([
              {
                tag_name: "v2.0.0-alpha.1",
                prerelease: true,
                assets: [
                  {
                    name: "NyxiumManager-win-x64-v2.0.0-alpha.1.zip",
                    size: 1000,
                    browser_download_url: "https://example.test/alpha.zip",
                  },
                ],
              },
              {
                tag_name: "v1.9.0",
                prerelease: false,
                assets: [
                  {
                    name: "Nyxium-iOS-v1.9.0.zip",
                    size: 1000,
                    browser_download_url: "https://example.test/ios.zip",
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
              tag_name: "v1.1.5",
              prerelease: false,
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.1.5.zip",
                  size: 1000,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.1.5.zip",
                },
              ],
            },
            {
              tag_name: "v1.2.0",
              prerelease: false,
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.2.0.zip",
                  size: managerZip?.byteLength ?? 1024,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.2.0.zip",
                },
                {
                  name: "NyxiumEngine-win-x64-v1.2.0.zip",
                  size: 4096,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.2.0.zip",
                },
                {
                  name: "SHA256SUMS.txt",
                  size: 120,
                  browser_download_url: "https://example.test/SHA256SUMS-1.2.0.txt",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "https://example.test/SHA256SUMS-1.2.0.txt") {
        const body = omitChecksumEntry
          ? `${"d".repeat(64)}  UnrelatedFile.zip\n`
          : `${goodSha}  nyxiummanager-win-x64-v1.2.0.zip\n`;
        return new Response(body, { status: 200 });
      }
      if (url === "https://example.test/NyxiumManager-win-x64-v1.2.0.zip" && managerZip) {
        return new Response(managerZip as unknown as BodyInit, {
          status: 200,
          headers: { "content-length": String(managerZip.byteLength) },
        });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;

    const engineService = new BrowserEngineService({
      repoRoot,
      stateDir,
      env: {
        ProgramFiles: path.join(baseDir, "no-pf"),
        "ProgramFiles(x86)": path.join(baseDir, "no-pf-x86"),
        LOCALAPPDATA: path.join(baseDir, "no-lad"),
      } as NodeJS.ProcessEnv,
      fetchImpl: fakeFetch,
    });
    const updater = new AppUpdateService({
      repoRoot,
      stateDir,
      engineService,
      fetchImpl: fakeFetch,
      env: {} as NodeJS.ProcessEnv,
      getRunningProfilesCount: () => 0,
    });

    // 1. Prerelease & iOS-only release must NOT trigger false Desktop update
    const assetless = await updater.getStatus({ refresh: true });
    expect(assetless.desktop.asset).toBeNull();
    expect(assetless.desktop.updateAvailable).toBe(false);
    expect(assetless.hasAnyUpdate).toBe(false);

    // 2. Unsorted releases pick highest SemVer (v1.2.0 over v1.1.5) & bundled Nyxium engine sees browser update
    mode = "valid";
    const valid = await updater.getStatus({ refresh: true });
    expect(valid.desktop.latestTag).toBe("v1.2.0");
    expect(valid.desktop.updateAvailable).toBe(true);
    expect(valid.browser.latestTag).toBe("v1.2.0");
    expect(valid.browser.updateAvailable).toBe(true);

    // 3. Subsequent HTTP 403 preserves last-known cached release records instead of wiping to null
    mode = "rate_limit";
    const after403 = await updater.getStatus({ refresh: true });
    expect(after403.error).toContain("403");
    expect(after403.desktop.latestTag).toBe("v1.2.0");

    if (win && managerZip) {
      mode = "valid";
      // 4. Omitted filename in SHA256SUMS.txt fails closed
      omitChecksumEntry = true;
      await updater.startDesktopDownload();
      const omittedRes = await updater.waitForDesktopDownload();
      expect(omittedRes.phase).toBe("error");
      expect(omittedRes.error ?? "").toContain("SHA-256");

      // 5. Case-insensitive filename match succeeds & missing managerExePath fails on apply (not "chưa tải")
      omitChecksumEntry = false;
      await updater.startDesktopDownload();
      const readyRes = await updater.waitForDesktopDownload();
      expect(readyRes.phase).toBe("ready");
      await expect(updater.applyStagedDesktopUpdate()).rejects.toThrow(/NyxiumManager\.exe đang chạy/i);
    }
  });

  test("UI server exposes unified /api/updates/* routes, appVersion on /health & /api/status, and DELETE /api/browser-engine/installed/:folder", async () => {
    const win = process.platform === "win32";
    const baseDir = makeTempDir("nyx-updater-http-");
    const repoRoot = path.join(baseDir, "repo");
    fs.mkdirSync(repoRoot, { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, "package.json"),
      JSON.stringify({ name: "nyxium-antidetect-browser", version: "1.1.2" })
    );
    const desktopDir = path.join(baseDir, "nyxium-desktop");
    fs.mkdirSync(desktopDir, { recursive: true });
    fs.writeFileSync(path.join(desktopDir, "NyxiumManager.exe"), "MZ manager");
    fs.writeFileSync(path.join(desktopDir, win ? "nyxium.exe" : "nyxium"), "MZ bundled");
    fs.writeFileSync(path.join(desktopDir, "154.0.8037.57"), "");

    const stateDir = path.join(baseDir, "state");
    const oldEngineDir = path.join(stateDir, "Engine", "v1.0.0");
    fs.mkdirSync(oldEngineDir, { recursive: true });
    fs.writeFileSync(path.join(oldEngineDir, win ? "nyxium.exe" : "nyxium"), "MZ old engine");
    fs.writeFileSync(path.join(oldEngineDir, "154.0.7000.1"), "");

    const fakeFetch = (async (input: string | URL | Request): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/releases?")) {
        return new Response(
          JSON.stringify([
            {
              tag_name: "v1.2.5",
              published_at: "2026-12-29T12:00:00Z",
              html_url: "https://github.com/Thanhh2615/nyxium-browser/releases/tag/v1.2.5",
              body: "Release v1.2.5",
              assets: [
                {
                  name: "NyxiumManager-win-x64-v1.2.5.zip",
                  size: 1024,
                  browser_download_url: "https://example.test/NyxiumManager-win-x64-v1.2.5.zip",
                },
                {
                  name: "NyxiumEngine-win-x64-v1.2.5.zip",
                  size: 4096,
                  browser_download_url: "https://example.test/NyxiumEngine-win-x64-v1.2.5.zip",
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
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
      const health = (await (await fetch(`${ui.url}/health`)).json()) as {
        ok: boolean;
        appVersion: string;
        activeEngineVersion: string | null;
      };
      expect(health.ok).toBe(true);
      expect(health.appVersion).toBe("1.1.2");
      expect(health.activeEngineVersion).toBe("154.0.8037.57");

      const unauthUpdates = await fetch(`${ui.url}/api/updates/status`);
      expect(unauthUpdates.status).toBe(401);

      const authHeaders = {
        "X-Nyxium-Token": ui.sessionToken,
        Origin: ui.url,
        "Content-Type": "application/json",
      };

      const statusRes = await fetch(`${ui.url}/api/status`, { headers: authHeaders });
      const statusJson = (await statusRes.json()) as { appVersion: string; activeEngineVersion: string | null };
      expect(statusJson.appVersion).toBe("1.1.2");
      expect(statusJson.activeEngineVersion).toBe("154.0.8037.57");

      const updRes = await fetch(`${ui.url}/api/updates/status?refresh=1`, { headers: authHeaders });
      expect(updRes.status).toBe(200);
      const updJson = (await updRes.json()) as {
        hasAnyUpdate: boolean;
        desktop: { currentVersion: string; latestTag: string; updateAvailable: boolean };
        browser: { latestTag: string };
      };
      expect(updJson.hasAnyUpdate).toBe(true);
      expect(updJson.desktop.currentVersion).toBe("1.1.2");
      expect(updJson.desktop.latestTag).toBe("v1.2.5");
      expect(updJson.desktop.updateAvailable).toBe(true);
      expect(updJson.browser.latestTag).toBe("v1.2.5");

      // Apply before download returns 400
      const applyEmpty = await fetch(`${ui.url}/api/updates/desktop/apply`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({}),
      });
      expect(applyEmpty.status).toBe(400);

      // Delete unused installed engine works; bad path returns 400
      const badDel = await fetch(`${ui.url}/api/browser-engine/installed/${encodeURIComponent("..Profiles")}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      expect(badDel.status).toBe(400);

      const okDel = await fetch(`${ui.url}/api/browser-engine/installed/v1.0.0`, {
        method: "DELETE",
        headers: authHeaders,
      });
      expect(okDel.status).toBe(200);
      expect(fs.existsSync(oldEngineDir)).toBe(false);

      // Deleting the currently active installed engine returns 409 Conflict
      const activeEngineDir = path.join(stateDir, "Engine", "v1.1.0");
      fs.mkdirSync(activeEngineDir, { recursive: true });
      fs.writeFileSync(path.join(activeEngineDir, win ? "nyxium.exe" : "nyxium"), "MZ active engine");
      fs.writeFileSync(path.join(activeEngineDir, "154.0.8037.57"), "");
      const statusAfterSeed = ui.engineService.getStatus();
      const v110Cand = statusAfterSeed.candidates.find((c) => c.folderName === "v1.1.0");
      if (v110Cand) ui.engineService.selectCandidate(v110Cand.id);
      const conflictDel = await fetch(`${ui.url}/api/browser-engine/installed/v1.1.0`, {
        method: "DELETE",
        headers: authHeaders,
      });
      expect(conflictDel.status).toBe(409);
      expect(fs.existsSync(activeEngineDir)).toBe(true);
    } finally {
      await ui.stop();
    }
  });
});
