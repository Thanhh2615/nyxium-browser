import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { resolveSafeProfileDir } from "../config/profile_id";
import {
  coerceFiniteNumber,
  type AdBlockLevel,
  type DohMode,
  type NyxiumProfile,
} from "../config/profile_schema";
import { generateUniqueFingerprintSeed } from "../fingerprint/presets";
import { deriveHardwareVariation } from "../fingerprint/real_variation";
import { AdBlockFilterState, type AdBlockSnapshot } from "../network/adblock_filter";
import { IspBypassState, type IspBypassSnapshot } from "../network/isp_bypass";
import { startProxyRelay, type ProxyRelayHandle } from "../network/proxy_relay";
import type { SsrfValidationOptions } from "../network/ssrf_policy";
import { validateSafeStartUrl } from "../network/url_sanitizer";
import { detectEngineVersion } from "./browser_engine";
import {
  buildChromiumRuntimeExtraArgs,
  copyFirefoxExtensionsToProfile,
  findInstalledRuntimeDir,
  getPinnedRuntimeBuild,
  writeFirefoxUserPrefs,
  type BrowserRuntimeId,
} from "./browser_runtimes";
import type { ExtensionStore } from "./extension_store";
import {
  LoopbackCdpTransport,
  allocateLoopbackPort,
  type CdpSessionDriver,
} from "./cdp_transport";
import { replayStagedCookies } from "./cookie_transfer";
import { patchNyxiumEngineRuntimeLeak } from "./engine_binary_patcher";
import { buildHelperEnvironment, buildNyxiumLaunchSpec } from "./launcher";
import { LifecycleAdmissionController } from "./lifecycle_admission";
import {
  buildProfilePrivacyExtension,
  profileNeedsPrivacyExtension,
} from "./privacy_extension_builder";
import type { ProfileStore, ProfileTrashMutation } from "./profile_store";
import { writeProfileRuntimeConfig } from "./profile_runtime_config";
import { TemplateAndScriptStore } from "./template_and_script_store";
import {
  resolveWindowFitTarget,
  startWindowFitWatcher,
  type WindowFitWatcher,
} from "./window_fit";

export interface SpawnedBrowserHandle {
  pid: number;
  stop: () => Promise<void>;
  onExit?: (cb: () => void) => void;
}

export type BrowserSpawnerFn = (
  executablePath: string,
  args: readonly string[],
  env: Record<string, string>
) => Promise<SpawnedBrowserHandle>;

export type CdpDriverFactory = (
  profileId: string,
  cdpPort: number,
  cdpToken: string
) => Promise<CdpSessionDriver> | CdpSessionDriver;

export type WindowFitWatcherFactory = (
  profile: NyxiumProfile,
  cdpPort: number
) => WindowFitWatcher | null | undefined;

export interface ProcessOrchestratorOptions {
  store: ProfileStore;
  templateStore?: TemplateAndScriptStore | undefined;
  admission?: LifecycleAdmissionController | undefined;
  userDataRoot: string;
  browserExecutablePath?: string | undefined;
  ipcPort?: number | undefined;
  ipcToken?: string | undefined;
  allowPrivateProxyForTesting?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  dohFetchImpl?: typeof fetch | undefined;
  spawnBrowser?: BrowserSpawnerFn | undefined;
  cdpDriverFactory?: CdpDriverFactory | undefined;
  windowFitWatcherFactory?: WindowFitWatcherFactory | false | undefined;
  extensionStore?: ExtensionStore | undefined;
  runtimeStateDir?: string | undefined;
}

export interface ManagedSessionSnapshot {
  profileId: string;
  running: boolean;
  pid: number;
  relayPort: number;
  cdpPort: number;
  localProxyUrl: string;
  startedAt: string;
  userDataDir: string;
  adBlock: AdBlockSnapshot;
  ispBypass: IspBypassSnapshot;
  engine?: BrowserRuntimeId | undefined;
  wsUrl?: string | null | undefined;
}

interface InternalSession {
  profileId: string;
  pid: number;
  relayPort: number;
  cdpPort: number;
  localProxyUrl: string;
  startedAt: string;
  userDataDir: string;
  adBlock: AdBlockFilterState;
  ispBypass: IspBypassState;
  relay: ProxyRelayHandle | undefined;
  cdpDriver?: CdpSessionDriver | undefined;
  windowFit?: WindowFitWatcher | undefined;
  stopBrowser: () => Promise<void>;
  engine: BrowserRuntimeId;
  wsUrl: string | null;
}

export interface BrowserExecutableResolverOptions {
  env?: Record<string, string | undefined> | undefined;
  platform?: string | undefined;
  bundledExecutablePath?: string | undefined;
  isExecutableFile?: ((candidatePath: string) => boolean) | undefined;
}

const POSIX_X_OK = 1;

function isSafeAbsolutePath(rawPath: string, platform: string): boolean {
  const trimmed = rawPath.trim();
  if (
    trimmed.length === 0 ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("//")
  ) {
    return false;
  }
  if (platform === "win32") {
    return /^[A-Za-z]:[\\/]/.test(trimmed);
  }
  return trimmed.startsWith("/");
}

function validateSafeBrowserExecutablePath(rawPath: string, platform: string): string {
  const trimmed = rawPath.trim();
  if (!isSafeAbsolutePath(trimmed, platform)) {
    throw new Error(`Unsafe or non-absolute browser executable path: ${rawPath}`);
  }
  return trimmed;
}

function isExistingExecutableFile(candidatePath: string, platform: string): boolean {
  if (!isSafeAbsolutePath(candidatePath, platform)) {
    return false;
  }
  try {
    if (!fs.statSync(candidatePath).isFile()) {
      return false;
    }
    if (platform !== "win32") {
      fs.accessSync(candidatePath, POSIX_X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function readEnvValue(
  env: Record<string, string | undefined>,
  targetKey: string,
  platform: string
): string | undefined {
  if (Object.prototype.hasOwnProperty.call(env, targetKey)) {
    const direct = env[targetKey];
    return typeof direct === "string" && direct.trim().length > 0 ? direct.trim() : undefined;
  }
  if (platform !== "win32") {
    return undefined;
  }
  const upper = targetKey.toUpperCase();
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper) {
      return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
    }
  }
  return undefined;
}

function readSafeWindowsEnvDir(
  env: Record<string, string | undefined>,
  key: string,
  fallback?: string
): string | undefined {
  const raw = readEnvValue(env, key, "win32");
  if (raw && isSafeAbsolutePath(raw, "win32")) {
    return raw;
  }
  return fallback;
}

function getSystemBrowserCandidates(
  platform: string,
  env: Record<string, string | undefined>
): string[] {
  if (platform === "win32") {
    const programFiles = readSafeWindowsEnvDir(env, "ProgramFiles", "C:\\Program Files");
    const programFilesX86 = readSafeWindowsEnvDir(
      env,
      "ProgramFiles(x86)",
      "C:\\Program Files (x86)"
    );
    const localAppData = readSafeWindowsEnvDir(env, "LOCALAPPDATA");
    const candidates: string[] = [];
    if (programFiles) {
      candidates.push(path.win32.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"));
    }
    if (programFilesX86) {
      candidates.push(
        path.win32.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe")
      );
    }
    if (localAppData) {
      candidates.push(
        path.win32.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        path.win32.join(localAppData, "Chromium", "Application", "chrome.exe")
      );
    }
    if (programFiles) {
      candidates.push(
        path.win32.join(programFiles, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
      );
    }
    if (programFilesX86) {
      candidates.push(
        path.win32.join(
          programFilesX86,
          "BraveSoftware",
          "Brave-Browser",
          "Application",
          "brave.exe"
        )
      );
    }
    if (localAppData) {
      candidates.push(
        path.win32.join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
      );
    }
    if (programFilesX86) {
      candidates.push(
        path.win32.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe")
      );
    }
    if (programFiles) {
      candidates.push(
        path.win32.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe")
      );
    }
    return Array.from(new Set(candidates));
  }

  if (platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
  }

  return [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/local/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "/usr/local/bin/chromium",
    "/usr/bin/brave-browser",
    "/usr/bin/microsoft-edge",
  ];
}

export function resolveDefaultBrowserExecutablePath(
  opts: BrowserExecutableResolverOptions = {}
): string {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform ?? "win32";
  const checkFile =
    opts.isExecutableFile ??
    ((candidatePath: string) => isExistingExecutableFile(candidatePath, platform));

  const fromEnv = readEnvValue(env, "NYXIUM_BROWSER_EXE", platform);
  if (fromEnv) {
    return fromEnv;
  }

  const binaryName = platform === "win32" ? "nyxium.exe" : "nyxium";
  const bundledPath =
    opts.bundledExecutablePath ??
    path.resolve(import.meta.dirname, "..", "..", "..", "..", "nyxium-desktop", binaryName);

  if (checkFile(bundledPath)) {
    return bundledPath;
  }

  for (const candidate of getSystemBrowserCandidates(platform, env)) {
    if (checkFile(candidate)) {
      return candidate;
    }
  }

  return bundledPath;
}

function buildWelcomeStartUrl(
  executablePath: string,
  profile: NyxiumProfile,
  specArgs: readonly string[]
): string | null {
  const welcomePath = path.join(path.dirname(executablePath), "welcome.html");
  if (!isSafeAbsolutePath(welcomePath, process.platform ?? "win32")) {
    return null;
  }
  try {
    if (!fs.existsSync(welcomePath) || !fs.statSync(welcomePath).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  const normalized = welcomePath.replace(/\\/g, "/");
  const encodedPath = normalized
    .split("/")
    .map((segment, idx) =>
      idx === 0 && /^[A-Za-z]:$/.test(segment) ? segment : encodeURIComponent(segment)
    )
    .join("/")
    .replace(/^\/+/, "");
  const switchCount = specArgs.filter((arg) => arg.startsWith("--nyx-")).length;
  const query = [
    `profile=${encodeURIComponent(profile.id)}`,
    `os=${encodeURIComponent(profile.fingerprint.os)}`,
    `gpu=${encodeURIComponent(profile.fingerprint.gpuAnchor)}`,
    `noise=${encodeURIComponent(profile.fingerprint.noiseStrategy)}`,
    `webrtc=${encodeURIComponent(profile.fingerprint.webrtcPolicy)}`,
    `switches=${encodeURIComponent(String(switchCount))}`,
  ].join("&");
  return `file:///${encodedPath}?${query}`;
}

async function defaultSpawnBrowser(
  executablePath: string,
  args: readonly string[],
  env: Record<string, string>
): Promise<SpawnedBrowserHandle> {
  const hostPlatform = process.platform ?? "win32";
  const safeExecutablePath = validateSafeBrowserExecutablePath(executablePath, hostPlatform);
  if (!isExistingExecutableFile(safeExecutablePath, hostPlatform)) {
    throw new Error(
      `Browser executable not found at: ${safeExecutablePath}. Set NYXIUM_BROWSER_EXE or install Google Chrome / Chromium / Edge.`
    );
  }
  const proc = childProcess.spawn(safeExecutablePath, args, {
    env,
    cwd: path.dirname(safeExecutablePath),
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  proc.unref();
  const pid = proc.pid ?? 0;

  return {
    pid,
    onExit: (cb) => {
      proc.on("exit", () => cb());
      proc.on("error", () => cb());
    },
    stop: async () => {
      if (pid <= 0) return;
      try {
        if (process.platform === "win32") {
          const killer = childProcess.spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
          await new Promise<void>((resolve) => killer.on("exit", () => resolve()));
        } else {
          process.kill(pid, "SIGTERM");
        }
      } catch {
        // Process already exited
      }
    },
  };
}

export class NyxiumProcessOrchestrator {
  private readonly store: ProfileStore;
  private readonly templateStore: TemplateAndScriptStore;
  private readonly admission: LifecycleAdmissionController;
  private readonly userDataRoot: string;
  private configuredBrowserExecutablePath: string | undefined;
  private readonly ipcPort: number;
  private readonly ipcToken: string;
  private readonly allowPrivateProxyForTesting: boolean;
  private readonly dnsLookup: SsrfValidationOptions["dnsLookup"] | undefined;
  private readonly dohFetchImpl: typeof fetch | undefined;
  private readonly spawnBrowser: BrowserSpawnerFn;
  private readonly cdpDriverFactory: CdpDriverFactory | undefined;
  private readonly windowFitWatcherFactory: WindowFitWatcherFactory | undefined;
  private readonly extensionStore: ExtensionStore | undefined;
  private readonly runtimeStateDir: string | undefined;
  private readonly sessions = new Map<string, InternalSession>();
  private readonly verifiedEngineBinaries = new Set<string>();

  constructor(opts: ProcessOrchestratorOptions) {
    this.store = opts.store;
    this.templateStore = opts.templateStore ?? new TemplateAndScriptStore(this.store);
    this.admission = opts.admission ?? new LifecycleAdmissionController(8);
    this.userDataRoot = opts.userDataRoot;
    if (opts.browserExecutablePath !== undefined) {
      this.configuredBrowserExecutablePath = validateSafeBrowserExecutablePath(
        opts.browserExecutablePath,
        process.platform ?? "win32"
      );
    } else {
      this.configuredBrowserExecutablePath = undefined;
    }
    this.ipcPort = opts.ipcPort ?? 41234;
    this.ipcToken = opts.ipcToken ?? crypto.randomBytes(24).toString("hex");
    if (this.ipcToken.length < 32) {
      throw new Error("NyxiumProcessOrchestrator requires ipcToken >= 32 chars");
    }
    this.allowPrivateProxyForTesting = Boolean(opts.allowPrivateProxyForTesting);
    this.dnsLookup = opts.dnsLookup;
    this.dohFetchImpl = opts.dohFetchImpl;
    this.spawnBrowser = opts.spawnBrowser ?? defaultSpawnBrowser;
    this.cdpDriverFactory = opts.cdpDriverFactory;
    this.extensionStore = opts.extensionStore;
    this.runtimeStateDir = opts.runtimeStateDir;
    const defaultWindowFitEnabled = opts.spawnBrowser === undefined;
    this.windowFitWatcherFactory =
      opts.windowFitWatcherFactory === false
        ? undefined
        : opts.windowFitWatcherFactory ??
          (defaultWindowFitEnabled
            ? (profile, cdpPort) => {
                try {
                  return startWindowFitWatcher(cdpPort, resolveWindowFitTarget(profile));
                } catch {
                  return undefined;
                }
              }
            : undefined);
  }

  setBrowserExecutablePath(executablePath: string): void {
    this.configuredBrowserExecutablePath = validateSafeBrowserExecutablePath(
      executablePath,
      process.platform ?? "win32"
    );
  }

  private syncPrivacyExtensionDir(
    profile: NyxiumProfile,
    userDataDir: string,
    mode: "if_needed" | "always_if_dir_exists"
  ): string | undefined {
    if (mode === "always_if_dir_exists" && !fs.existsSync(userDataDir)) {
      return undefined;
    }
    const userScripts = this.templateStore.listUserScripts(profile.id, { limit: 50 }).items;
    const zapperRules = this.templateStore.listZapperRules(profile.id, { limit: 50 }).items;
    if (mode === "if_needed" && !profileNeedsPrivacyExtension(profile, userScripts, zapperRules)) {
      return undefined;
    }
    return buildProfilePrivacyExtension(userDataDir, profile, userScripts, zapperRules);
  }

  private toSnapshot(s: InternalSession): ManagedSessionSnapshot {
    return {
      profileId: s.profileId,
      running: true,
      pid: s.pid,
      relayPort: s.relayPort,
      cdpPort: s.cdpPort,
      localProxyUrl: s.localProxyUrl,
      startedAt: s.startedAt,
      userDataDir: s.userDataDir,
      adBlock: s.adBlock.getSnapshot(),
      ispBypass: s.ispBypass.getSnapshot(),
      engine: s.engine,
      wsUrl: s.wsUrl,
    };
  }

  private resolveRuntimeExecutable(
    profile: NyxiumProfile,
    runtimeId: BrowserRuntimeId
  ): { executablePath: string; kind: "chromium" | "firefox"; version: string | null } {
    if (runtimeId === "nyxium") {
      return {
        executablePath: this.configuredBrowserExecutablePath ?? resolveDefaultBrowserExecutablePath(),
        kind: "chromium",
        version: null,
      };
    }
    const build = getPinnedRuntimeBuild(runtimeId);
    if (!build) {
      throw new Error(`Browser runtime "${runtimeId}" is not available on ${process.platform}/${process.arch}`);
    }
    const stateDir =
      this.runtimeStateDir ??
      (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nyxium") : path.resolve(this.userDataRoot, ".."));
    const installedDir = findInstalledRuntimeDir(stateDir, build);
    if (!installedDir) {
      throw new Error(`Browser runtime "${build.label}" is not installed. Open Services to download it first.`);
    }
    const executablePath = path.join(installedDir, build.executablePath);
    if (!isExistingExecutableFile(executablePath, process.platform ?? "win32")) {
      throw new Error(`Browser runtime executable is missing: ${executablePath}`);
    }
    return { executablePath, kind: build.kind, version: build.version };
  }

  getCdpEndpoint(profileId: string): string | null {
    const session = this.sessions.get(profileId);
    if (!session || session.cdpPort < 1) return null;
    return session.wsUrl ?? `http://127.0.0.1:${session.cdpPort}`;
  }

  async bringToFront(profileId: string): Promise<{ profileId: string; broughtToFront: boolean }> {
    const session = this.sessions.get(profileId);
    if (!session) throw new Error(`Profile "${profileId}" is not running`);
    if (session.cdpPort < 1) return { profileId, broughtToFront: false };
    try {
      const driver = await this.getCdpDriver(profileId);
      await driver.sendCommand("Page.bringToFront", {}, "browser_privileged");
      return { profileId, broughtToFront: true };
    } catch {
      return { profileId, broughtToFront: false };
    }
  }

  async clearCache(profileId: string): Promise<{ profileId: string; cleared: boolean; bytesFreed: number; removed: string[] }> {
    const session = this.sessions.get(profileId);
    if (session && session.cdpPort > 0) {
      try {
        const driver = await this.getCdpDriver(profileId);
        await driver.sendCommand("Network.clearBrowserCache", {}, "isolated_utility");
      } catch {
        // Best-effort live cache clear; disk cache is still handled when stopped.
      }
    }
    const dir = resolveSafeProfileDir(this.userDataRoot, profileId);
    const cacheNames = [
      "Cache",
      "Code Cache",
      "GPUCache",
      "DawnCache",
      "DawnGraphiteCache",
      "DawnWebGPUCache",
      "GrShaderCache",
      "ShaderCache",
      "GraphiteDawnCache",
      "Media Cache",
      path.join("Service Worker", "CacheStorage"),
    ];
    let bytesFreed = 0;
    const removed: string[] = [];
    const measure = (target: string): number => {
      try {
        const stat = fs.statSync(target);
        if (!stat.isDirectory()) return stat.size;
        return fs.readdirSync(target).reduce((sum, entry) => sum + measure(path.join(target, entry)), 0);
      } catch {
        return 0;
      }
    };
    for (const base of [dir, path.join(dir, "Default")]) {
      for (const name of cacheNames) {
        const target = path.join(base, name);
        if (!fs.existsSync(target)) continue;
        if (!session) {
          bytesFreed += measure(target);
          try {
            fs.rmSync(target, { recursive: true, force: true });
            removed.push(path.relative(dir, target));
          } catch {
            // Best-effort cache cleanup.
          }
        }
      }
    }
    return { profileId, cleared: true, bytesFreed, removed };
  }

  removeUserDataDir(profileId: string): boolean {
    if (this.sessions.has(profileId)) {
      throw new Error(`Cannot remove data directory while profile "${profileId}" is running`);
    }
    const dir = resolveSafeProfileDir(this.userDataRoot, profileId);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  async getCdpDriver(profileId: string): Promise<CdpSessionDriver> {
    const session = this.sessions.get(profileId);
    if (!session) {
      throw new Error(`Profile "${profileId}" is not running`);
    }
    if (session.cdpPort < 1) {
      throw new Error(`Profile "${profileId}" uses ${session.engine} without a CDP endpoint`);
    }
    if (session.cdpDriver) {
      return session.cdpDriver;
    }
    const driver = this.cdpDriverFactory
      ? await this.cdpDriverFactory(profileId, session.cdpPort, this.ipcToken)
      : await LoopbackCdpTransport.connect({
          cdpPort: session.cdpPort,
          expectedToken: this.ipcToken,
          ssrfOpts: { dnsLookup: this.dnsLookup },
        });
    session.cdpDriver = driver;
    await replayStagedCookies(this.store, profileId, driver).catch(() => undefined);
    return driver;
  }

  getSession(profileId: string): ManagedSessionSnapshot | null {
    const found = this.sessions.get(profileId);
    return found ? this.toSnapshot(found) : null;
  }

  listSessions(): ManagedSessionSnapshot[] {
    return Array.from(this.sessions.values()).map((s) => this.toSnapshot(s));
  }

  async launchProfile(profileId: string, startUrl?: string): Promise<ManagedSessionSnapshot> {
    return this.admission.run(profileId, "start", async () => {
      const existing = this.sessions.get(profileId);
      if (existing) {
        return this.toSnapshot(existing);
      }

      const profile = this.store.getProfile(profileId);
      if (!profile) {
        throw new Error(`Profile "${profileId}" not found`);
      }

      const trimmedStart = typeof startUrl === "string" ? startUrl.trim() : "";
      let safeStartUrl = "chrome://newtab";
      if (trimmedStart.length > 0) {
        if (trimmedStart === "chrome://newtab" || trimmedStart === "about:blank") {
          safeStartUrl = trimmedStart;
        } else {
          safeStartUrl = await validateSafeStartUrl(trimmedStart, {
            dnsLookup: this.dnsLookup,
          });
        }
      }

      const adBlock = new AdBlockFilterState({
        enabled: profile.policy.adBlockEnabled,
        level: profile.policy.adBlockLevel,
        customDomains: profile.policy.adBlockCustomDomains,
        cnameUncloakEnabled: profile.policy.cnameUncloakEnabled,
      });

      const ispBypass = new IspBypassState({
        dohMode: profile.policy.dohMode,
        dohCustomUrl: profile.policy.dohCustomUrl,
        tlsFragmentEnabled: profile.policy.tlsFragmentEnabled,
        tlsFragmentSize: profile.policy.tlsFragmentSize,
        fetchImpl: this.dohFetchImpl,
      });

      const requiresLoopbackRelay =
        profile.proxy !== undefined || profile.policy.tlsFragmentEnabled;
      const relay = requiresLoopbackRelay
        ? await startProxyRelay({
            upstream: profile.proxy ?? "direct",
            allowPrivateTargetForTesting: this.allowPrivateProxyForTesting,
            dnsLookup: this.dnsLookup,
            adBlock,
            ispBypass,
            cnameUncloakEnabled: profile.policy.cnameUncloakEnabled,
            stripTrackingParams: profile.policy.stripTrackingParams,
          })
        : undefined;

      try {
        const userDataDir = resolveSafeProfileDir(this.userDataRoot, profile.id);
        const runtimeId: BrowserRuntimeId = profile.browserRuntime ?? "nyxium";
        const runtime = this.resolveRuntimeExecutable(profile, runtimeId);
        const executablePath = runtime.executablePath;
        const isFirefox = runtime.kind === "firefox";
        const activeEngineVersion =
          runtimeId === "nyxium"
            ? detectEngineVersion(executablePath)
            : (runtime.version ?? detectEngineVersion(executablePath));
        // Exclude relay.port from port_protect so Chromium can reach its own loopback proxy relay.
        const protectedPorts = [this.ipcPort];
        let cdpPort = 0;
        let spec: { userDataDir: string; args: string[]; env: Record<string, string> };
        let launchArgs: string[];
        let effectiveStartUrl = safeStartUrl;

        if (runtimeId === "nyxium") {
          const extensionDir = this.syncPrivacyExtensionDir(profile, userDataDir, "if_needed");
          const extraExtensionDirs = this.extensionStore?.getLoadPathsForProfile(profileId, "chromium") ?? [];
          cdpPort = await allocateLoopbackPort();
          protectedPorts.unshift(cdpPort);
          spec = buildNyxiumLaunchSpec(profile, {
            userDataRoot: this.userDataRoot,
            ipcPort: this.ipcPort,
            ipcToken: this.ipcToken,
            ...(relay ? { proxyRelayUrl: relay.localProxyUrl } : {}),
            ...(extensionDir ? { extensionDir } : {}),
            ...(extraExtensionDirs.length > 0 ? { extraExtensionDirs } : {}),
            cdpPort,
            closedLoopbackPorts: protectedPorts,
          });

          if (
            this.spawnBrowser === defaultSpawnBrowser &&
            !this.verifiedEngineBinaries.has(executablePath)
          ) {
            this.verifiedEngineBinaries.add(executablePath);
            try {
              patchNyxiumEngineRuntimeLeak(executablePath);
            } catch {
              // Non-fatal: e.g. read-only install directory or already running binary.
            }
          }

          writeProfileRuntimeConfig(spec.userDataDir, profile, {
            activeEngineVersion,
            protectedPorts,
          });

          effectiveStartUrl =
            trimmedStart.length > 0
              ? safeStartUrl
              : (buildWelcomeStartUrl(executablePath, profile, spec.args) ?? "chrome://newtab");
          launchArgs = [
            ...spec.args,
            "--new-window",
            "--no-first-run",
            "--no-default-browser-check",
            effectiveStartUrl,
          ];
        } else if (isFirefox) {
          fs.mkdirSync(userDataDir, { recursive: true });
          const xpiPaths = this.extensionStore?.getLoadPathsForProfile(profileId, "firefox") ?? [];
          writeFirefoxUserPrefs(userDataDir, profile, { proxyRelayUrl: relay?.localProxyUrl });
          copyFirefoxExtensionsToProfile(userDataDir, xpiPaths);
          const ffEnv = buildHelperEnvironment(process.env);
          if (profile.fingerprint.timezoneId) {
            ffEnv.TZ = profile.fingerprint.timezoneId;
          }
          spec = { userDataDir, args: [], env: ffEnv };
          effectiveStartUrl = safeStartUrl === "chrome://newtab" ? "about:blank" : safeStartUrl;
          launchArgs = [
            "-profile",
            userDataDir,
            "-no-remote",
            "-width",
            String(profile.fingerprint.screen.width),
            "-height",
            String(profile.fingerprint.screen.height),
            effectiveStartUrl,
          ];
        } else {
          cdpPort = await allocateLoopbackPort();
          protectedPorts.unshift(cdpPort);
          fs.mkdirSync(userDataDir, { recursive: true });
          const privacyExtDir = this.syncPrivacyExtensionDir(profile, userDataDir, "if_needed");
          const extraExtDirs = this.extensionStore?.getLoadPathsForProfile(profileId, "chromium") ?? [];
          const extDirs = Array.from(
            new Set([...(privacyExtDir ? [privacyExtDir] : []), ...extraExtDirs])
          );
          const args = [
            `--user-data-dir=${userDataDir}`,
            `--remote-debugging-port=${cdpPort}`,
            "--remote-debugging-address=127.0.0.1",
            ...(relay
              ? [`--proxy-server=${relay.localProxyUrl}`, "--proxy-bypass-list=127.0.0.1;localhost;[::1]"]
              : []),
            ...buildChromiumRuntimeExtraArgs(profile, runtimeId),
            ...(extDirs.length > 0 ? [`--load-extension=${extDirs.join(",")}`] : []),
          ];
          spec = { userDataDir, args, env: buildHelperEnvironment(process.env) };
          launchArgs = [
            ...args,
            "--new-window",
            "--no-first-run",
            "--no-default-browser-check",
            effectiveStartUrl,
          ];
        }

        const child = await this.spawnBrowser(executablePath, launchArgs, spec.env);
        let windowFit: WindowFitWatcher | undefined;
        let session: InternalSession | undefined;
        try {
          if (!isFirefox && cdpPort > 0) {
            try {
              windowFit = this.windowFitWatcherFactory?.(profile, cdpPort) ?? undefined;
            } catch {
              windowFit = undefined;
            }
          }
          session = {
            profileId,
            pid: child.pid,
            relayPort: relay?.port ?? 0,
            cdpPort,
            localProxyUrl: relay?.localProxyUrl ?? "",
            startedAt: new Date().toISOString(),
            userDataDir: spec.userDataDir,
            adBlock,
            ispBypass,
            relay,
            windowFit,
            stopBrowser: child.stop,
            engine: runtimeId,
            wsUrl: !isFirefox && cdpPort > 0 ? `http://127.0.0.1:${cdpPort}` : null,
          };
          this.sessions.set(profileId, session);

          if (this.cdpDriverFactory && cdpPort > 0) {
            const driver = await this.cdpDriverFactory(profileId, cdpPort, this.ipcToken);
            session.cdpDriver = driver;
            await replayStagedCookies(this.store, profileId, driver).catch(() => undefined);
          }
        } catch (postSpawnErr) {
          if (session && this.sessions.get(profileId) === session) {
            this.sessions.delete(profileId);
          }
          windowFit?.stop();
          await session?.cdpDriver?.close().catch(() => undefined);
          await child.stop().catch(() => undefined);
          throw postSpawnErr;
        }

        const liveSession = session;
        if (child.onExit) {
          child.onExit(() => {
            const cur = this.sessions.get(profileId);
            if (cur === liveSession) {
              this.sessions.delete(profileId);
              liveSession.windowFit?.stop();
              void liveSession.cdpDriver?.close().catch(() => undefined);
              if (relay) void relay.stop().catch(() => undefined);
            }
          });
        }

        return this.toSnapshot(liveSession);
      } catch (err) {
        if (relay) await relay.stop().catch(() => undefined);
        throw err;
      }
    });
  }

  withActiveProfile<T>(profileId: string, work: () => Promise<T>): Promise<T | null> {
    return this.admission.run(profileId, "update", async () => {
      if (!this.store.getProfile(profileId)) return null;
      return work();
    });
  }

  async trashProfile(profileId: string, hasActiveWarmup: () => boolean): Promise<ProfileTrashMutation | "running"> {
    return this.admission.run<ProfileTrashMutation | "running">(profileId, "delete", async () => {
      if (this.sessions.has(profileId) || hasActiveWarmup()) return "running";
      return this.store.trashProfile(profileId);
    });
  }

  async stopProfile(profileId: string): Promise<boolean> {
    return this.admission.run(profileId, "stop", async () => {
      const session = this.sessions.get(profileId);
      if (!session) return false;
      this.sessions.delete(profileId);
      session.windowFit?.stop();
      await session.cdpDriver?.close().catch(() => undefined);
      await session.stopBrowser().catch(() => undefined);
      if (session.relay) await session.relay.stop().catch(() => undefined);
      return true;
    });
  }

  updateAdBlock(
    profileId: string,
    cfg: {
      enabled: boolean;
      level?: AdBlockLevel | undefined;
      customDomains?: readonly string[] | undefined;
      cnameUncloakEnabled?: boolean | undefined;
      stripTrackingParams?: boolean | undefined;
    }
  ): {
    adBlock: AdBlockSnapshot;
    hotApplied: boolean;
    hotScope: "relay_only" | "none";
    extensionReloadRequired: boolean;
  } {
    const profile = this.store.getProfile(profileId);
    if (!profile) {
      throw new Error(`Profile "${profileId}" not found`);
    }
    const updated = this.store.upsertProfile(
      {
        ...profile,
        policy: {
          ...profile.policy,
          adBlockEnabled: cfg.enabled,
          adBlockLevel: cfg.level ?? profile.policy.adBlockLevel,
          ...(cfg.cnameUncloakEnabled !== undefined
            ? { cnameUncloakEnabled: cfg.cnameUncloakEnabled }
            : {}),
          ...(cfg.stripTrackingParams !== undefined
            ? { stripTrackingParams: cfg.stripTrackingParams }
            : {}),
          ...(cfg.customDomains !== undefined
            ? { adBlockCustomDomains: [...cfg.customDomains] }
            : profile.policy.adBlockCustomDomains !== undefined
              ? { adBlockCustomDomains: [...profile.policy.adBlockCustomDomains] }
              : {}),
        },
      },
      "adblock_update"
    );

    const isChromiumRuntime = (updated.browserRuntime ?? "nyxium") !== "firefox-159";
    if (isChromiumRuntime) {
      try {
        const userDataDir = resolveSafeProfileDir(this.userDataRoot, updated.id);
        this.syncPrivacyExtensionDir(updated, userDataDir, "always_if_dir_exists");
      } catch {
        // Best-effort extension sync on disk; relaunch rebuilds unconditionally.
      }
    }

    const live = this.sessions.get(profileId);
    if (live) {
      live.adBlock.configure({
        enabled: updated.policy.adBlockEnabled,
        level: updated.policy.adBlockLevel,
        customDomains: updated.policy.adBlockCustomDomains,
        cnameUncloakEnabled: updated.policy.cnameUncloakEnabled,
      });
      if (live.relay) {
        live.relay.updatePrivacyPolicy?.({
          cnameUncloakEnabled: updated.policy.cnameUncloakEnabled,
          stripTrackingParams: updated.policy.stripTrackingParams,
        });
        return {
          adBlock: live.adBlock.getSnapshot(),
          hotApplied: true,
          hotScope: "relay_only",
          extensionReloadRequired: isChromiumRuntime,
        };
      }
      return {
        adBlock: live.adBlock.getSnapshot(),
        hotApplied: false,
        hotScope: "none",
        extensionReloadRequired: isChromiumRuntime,
      };
    }

    const previewFilter = new AdBlockFilterState({
      enabled: updated.policy.adBlockEnabled,
      level: updated.policy.adBlockLevel,
      customDomains: updated.policy.adBlockCustomDomains,
      cnameUncloakEnabled: updated.policy.cnameUncloakEnabled,
    });
    return {
      adBlock: previewFilter.getSnapshot(),
      hotApplied: false,
      hotScope: "none",
      extensionReloadRequired: false,
    };
  }

  updateIspBypass(
    profileId: string,
    cfg: {
      dohMode: DohMode;
      dohCustomUrl?: string | undefined;
      tlsFragmentEnabled: boolean;
      tlsFragmentSize?: number | undefined;
    }
  ): { ispBypass: IspBypassSnapshot; hotApplied: boolean } {
    const profile = this.store.getProfile(profileId);
    if (!profile) {
      throw new Error(`Profile "${profileId}" not found`);
    }
    const nextSize =
      cfg.tlsFragmentSize !== undefined
        ? Math.trunc(coerceFiniteNumber(cfg.tlsFragmentSize, "tlsFragmentSize", 1, 64))
        : profile.policy.tlsFragmentSize;

    const customUrlCandidate =
      cfg.dohCustomUrl !== undefined
        ? cfg.dohCustomUrl.trim().length > 0
          ? cfg.dohCustomUrl.trim()
          : undefined
        : profile.policy.dohCustomUrl;

    const updated = this.store.upsertProfile(
      {
        ...profile,
        policy: {
          ...profile.policy,
          dohMode: cfg.dohMode,
          ...(customUrlCandidate !== undefined ? { dohCustomUrl: customUrlCandidate } : {}),
          tlsFragmentEnabled: Boolean(cfg.tlsFragmentEnabled),
          tlsFragmentSize: nextSize,
        },
      },
      "isp_bypass_update"
    );

    const live = this.sessions.get(profileId);
    if (live) {
      live.ispBypass.configure({
        dohMode: updated.policy.dohMode,
        dohCustomUrl: updated.policy.dohCustomUrl,
        tlsFragmentEnabled: updated.policy.tlsFragmentEnabled,
        tlsFragmentSize: updated.policy.tlsFragmentSize,
      });
      return { ispBypass: live.ispBypass.getSnapshot(), hotApplied: live.relay !== undefined };
    }

    const preview = new IspBypassState({
      dohMode: updated.policy.dohMode,
      dohCustomUrl: updated.policy.dohCustomUrl,
      tlsFragmentEnabled: updated.policy.tlsFragmentEnabled,
      tlsFragmentSize: updated.policy.tlsFragmentSize,
    });
    return { ispBypass: preview.getSnapshot(), hotApplied: false };
  }

  /**
   * Synchronize an already-persisted profile's live relay filters and on-disk MV3 extension
   * without writing duplicate SQLite revisions (used by `PUT /api/profiles/:id`).
   */
  syncLiveSessionPolicy(profile: NyxiumProfile): void {
    const isChromiumRuntime = (profile.browserRuntime ?? "nyxium") !== "firefox-159";
    if (isChromiumRuntime) {
      try {
        const userDataDir = resolveSafeProfileDir(this.userDataRoot, profile.id);
        this.syncPrivacyExtensionDir(profile, userDataDir, "always_if_dir_exists");
      } catch {
        // Best-effort extension sync on disk; relaunch rebuilds unconditionally.
      }
    }

    const live = this.sessions.get(profile.id);
    if (!live) return;
    live.adBlock.configure({
      enabled: profile.policy.adBlockEnabled,
      level: profile.policy.adBlockLevel,
      customDomains: profile.policy.adBlockCustomDomains,
      cnameUncloakEnabled: profile.policy.cnameUncloakEnabled,
    });
    if (live.relay) {
      live.relay.updatePrivacyPolicy?.({
        cnameUncloakEnabled: profile.policy.cnameUncloakEnabled,
        stripTrackingParams: profile.policy.stripTrackingParams,
      });
    }
    live.ispBypass.configure({
      dohMode: profile.policy.dohMode,
      dohCustomUrl: profile.policy.dohCustomUrl,
      tlsFragmentEnabled: profile.policy.tlsFragmentEnabled,
      tlsFragmentSize: profile.policy.tlsFragmentSize,
    });
  }

  private async wipeDirectorySafely(targetDir: string): Promise<void> {
    if (!fs.existsSync(targetDir)) return;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        fs.rmSync(targetDir, { recursive: true, force: true });
      } catch {
        // Retry on transient Windows file lock
      }
      if (!fs.existsSync(targetDir)) return;
      await Bun.sleep(120);
    }
    if (fs.existsSync(targetDir)) {
      throw new Error(`Failed to wipe profile data directory cleanly before regenerating identity: ${targetDir}`);
    }
  }

  async newIdentity(profileId: string): Promise<{
    profile: NyxiumProfile;
    reopened: boolean;
    session: ManagedSessionSnapshot | null;
    wipedUserDataDir: boolean;
  }> {
    const wasRunning = this.sessions.has(profileId);
    if (wasRunning) {
      await this.stopProfile(profileId);
    }

    const updatedProfile = await this.admission.run(profileId, "cleanup", async () => {
      if (this.sessions.has(profileId)) {
        throw new Error(`Cannot regenerate identity while profile "${profileId}" is active`);
      }
      const existing = this.store.getProfile(profileId);
      if (!existing) {
        throw new Error(`Profile "${profileId}" not found`);
      }

      // Wipe profile storage FIRST so existing cookies/tokens can never link to the new fingerprint.
      const userDataDir = resolveSafeProfileDir(this.userDataRoot, existing.id);
      await this.wipeDirectorySafely(userDataDir);

      const taken = this.store.getAllFingerprintSeeds();
      taken.add(existing.fingerprintSeed);
      const nextSeed = generateUniqueFingerprintSeed(taken);
      const nextHw = deriveHardwareVariation(String(nextSeed), existing.fingerprint.os, {
        cpuArch: existing.fingerprint.cpuArch,
      });

      const nextFingerprint = {
        ...existing.fingerprint,
        cpuCores: nextHw.cpuCores,
        deviceMemoryGb: nextHw.deviceMemoryGb,
        gpuAnchor: nextHw.gpuAnchor,
        webglVendor: nextHw.webglVendor,
        webglRenderer: nextHw.webglRenderer,
        screen: nextHw.screen,
        ...(nextHw.textVariation !== undefined ? { textVariation: nextHw.textVariation } : {}),
      };
      if (nextHw.textVariation === undefined) {
        delete nextFingerprint.textVariation;
      }

      return this.store.upsertProfile(
        {
          ...existing,
          seed: String(nextSeed),
          fingerprintSeed: nextSeed,
          fingerprint: nextFingerprint,
        },
        "new_identity"
      );
    });

    if (wasRunning) {
      const session = await this.launchProfile(profileId);
      return {
        profile: updatedProfile,
        reopened: true,
        session,
        wipedUserDataDir: true,
      };
    }

    return {
      profile: updatedProfile,
      reopened: false,
      session: null,
      wipedUserDataDir: true,
    };
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.stopProfile(id)));
  }
}
