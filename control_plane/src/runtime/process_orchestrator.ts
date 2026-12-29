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
import {
  LoopbackCdpTransport,
  allocateLoopbackPort,
  type CdpSessionDriver,
} from "./cdp_transport";
import { replayStagedCookies } from "./cookie_transfer";
import { buildNyxiumLaunchSpec } from "./launcher";
import { LifecycleAdmissionController } from "./lifecycle_admission";
import { buildProfilePrivacyExtension } from "./privacy_extension_builder";
import type { ProfileStore } from "./profile_store";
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
  private readonly sessions = new Map<string, InternalSession>();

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
    };
  }

  async getCdpDriver(profileId: string): Promise<CdpSessionDriver> {
    const session = this.sessions.get(profileId);
    if (!session) {
      throw new Error(`Profile "${profileId}" is not running`);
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
        const userScripts = this.templateStore.listUserScripts(profileId, { limit: 50 }).items;
        const zapperRules = this.templateStore.listZapperRules(profileId, { limit: 50 }).items;
        const extensionDir = buildProfilePrivacyExtension(
          userDataDir,
          profile,
          userScripts,
          zapperRules
        );

        const cdpPort = await allocateLoopbackPort();
        const spec = buildNyxiumLaunchSpec(profile, {
          userDataRoot: this.userDataRoot,
          ipcPort: this.ipcPort,
          ipcToken: this.ipcToken,
          ...(relay ? { proxyRelayUrl: relay.localProxyUrl } : {}),
          extensionDir,
          cdpPort,
        });

        writeProfileRuntimeConfig(spec.userDataDir, profile);

        const executablePath =
          this.configuredBrowserExecutablePath ?? resolveDefaultBrowserExecutablePath();
        const effectiveStartUrl =
          trimmedStart.length > 0
            ? safeStartUrl
            : (buildWelcomeStartUrl(executablePath, profile, spec.args) ?? "chrome://newtab");

        const launchArgs = [
          ...spec.args,
          "--new-window",
          "--no-first-run",
          "--no-default-browser-check",
          effectiveStartUrl,
        ];

        const child = await this.spawnBrowser(executablePath, launchArgs, spec.env);
        let windowFit: WindowFitWatcher | undefined;
        try {
          windowFit = this.windowFitWatcherFactory?.(profile, cdpPort) ?? undefined;
        } catch {
          windowFit = undefined;
        }
        const session: InternalSession = {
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
        };
        this.sessions.set(profileId, session);

        if (this.cdpDriverFactory) {
          const driver = await this.cdpDriverFactory(profileId, cdpPort, this.ipcToken);
          session.cdpDriver = driver;
          await replayStagedCookies(this.store, profileId, driver).catch(() => undefined);
        }

        if (child.onExit) {
          child.onExit(() => {
            const cur = this.sessions.get(profileId);
            if (cur === session) {
              this.sessions.delete(profileId);
              session.windowFit?.stop();
              void session.cdpDriver?.close().catch(() => undefined);
              if (relay) void relay.stop().catch(() => undefined);
            }
          });
        }

        return this.toSnapshot(session);
      } catch (err) {
        if (relay) await relay.stop().catch(() => undefined);
        throw err;
      }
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
  ): { adBlock: AdBlockSnapshot; hotApplied: boolean } {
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
        return { adBlock: live.adBlock.getSnapshot(), hotApplied: true };
      }
      return { adBlock: live.adBlock.getSnapshot(), hotApplied: false };
    }

    const previewFilter = new AdBlockFilterState({
      enabled: updated.policy.adBlockEnabled,
      level: updated.policy.adBlockLevel,
      customDomains: updated.policy.adBlockCustomDomains,
      cnameUncloakEnabled: updated.policy.cnameUncloakEnabled,
    });
    return { adBlock: previewFilter.getSnapshot(), hotApplied: false };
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
