import path from "node:path";
import { validateProfileCoherence } from "../config/coherence_validator";
import { resolveSafeProfileDir } from "../config/profile_id";
import type { NyxiumProfile } from "../config/profile_schema";
import { createMulberry32 } from "../fingerprint/real_variation";
import { resolveScreenGeometry } from "../fingerprint/screen_geometry";
import { DIRECT_RELAY_TRUSTED_BYPASS_PATTERNS, resolveDohEndpointUrl } from "../network/isp_bypass";

export const HELPER_ENV_ALLOWLIST = [
  "APPDATA",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "LOCALAPPDATA",
  "PATH",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "USERPROFILE",
  "XDG_DATA_HOME",
] as const;

const ALLOW_SET = new Set<string>(HELPER_ENV_ALLOWLIST);

export function validateSafeUserDataRoot(rawRoot: string): string {
  const trimmed = rawRoot.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes("\0") ||
    /[\r\n\t]/.test(trimmed) ||
    trimmed.startsWith("\\\\") ||
    trimmed.startsWith("//") ||
    !path.isAbsolute(trimmed)
  ) {
    throw new Error(`Unsafe or non-absolute userDataRoot: ${rawRoot}`);
  }
  return trimmed;
}

export function validateLoopbackRelayUrl(rawUrl: string): string {
  if (/[\x00-\x1f\x7f\\]/.test(rawUrl)) {
    throw new Error("Invalid control or backslash characters in proxyRelayUrl");
  }
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid proxyRelayUrl: ${rawUrl}`);
  }
  if (parsed.protocol.toLowerCase() !== "http:") {
    throw new Error(`proxyRelayUrl must use http:// loopback relay: ${parsed.protocol}`);
  }
  if (parsed.username.length > 0 || parsed.password.length > 0 || /:\/\/[^/]*@/.test(trimmed)) {
    throw new Error("proxyRelayUrl must not contain embedded credentials");
  }
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "[::1]") {
    throw new Error(`proxyRelayUrl must target loopback 127.0.0.1 or [::1]: ${parsed.hostname}`);
  }
  if (!/^\d+$/.test(parsed.port)) {
    throw new Error(`proxyRelayUrl requires explicit numeric port: ${rawUrl}`);
  }
  const port = Number(parsed.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`proxyRelayUrl port out of bounds [1, 65535]: ${parsed.port}`);
  }
  if ((parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("proxyRelayUrl must not include path, query, or fragment");
  }
  return `http://${parsed.hostname}:${port}`;
}

export function buildHelperEnvironment(
  sourceEnv: Record<string, string | undefined> = process.env
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(sourceEnv)) {
    if (typeof v !== "string") continue;
    const upper = k.toUpperCase();
    if (ALLOW_SET.has(upper)) {
      clean[upper] = v;
    }
  }
  return clean;
}

export interface LaunchSpecOptions {
  userDataRoot: string;
  ipcPort: number;
  ipcToken: string;
  proxyRelayUrl?: string | undefined;
  extensionDir?: string | undefined;
  extraExtensionDirs?: readonly string[] | undefined;
  cdpPort?: number | undefined;
  automationPort?: number | undefined;
  automationToken?: string | undefined;
  closedLoopbackPorts?: number[] | undefined;
  sourceEnv?: Record<string, string | undefined> | undefined;
}

export interface NyxiumLaunchSpec {
  userDataDir: string;
  args: string[];
  env: Record<string, string>;
}

export interface LaunchWindowBounds {
  width: number;
  height: number;
  x: number;
  y: number;
}

function roundEven(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

export function resolveLaunchWindowBounds(profile: NyxiumProfile): LaunchWindowBounds {
  const geometry = resolveScreenGeometry(profile.fingerprint.screen, profile.fingerprint.os);
  const rand = createMulberry32(
    `${profile.seed}:${profile.fingerprintSeed}:window:${profile.fingerprint.os}`
  );
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(Math.max(value, min), max);

  const widthRatio = 0.62 + rand() * 0.16;
  const heightRatio = 0.64 + rand() * 0.16;
  const maxWidth = Math.max(320, Math.floor((geometry.availWidth - 24) / 2) * 2);
  const minWidth = Math.min(820, maxWidth);
  const width = clamp(
    roundEven(geometry.availWidth * widthRatio),
    Math.floor(minWidth / 2) * 2,
    maxWidth
  );
  const maxHeight = Math.max(240, Math.floor((geometry.availHeight - 24) / 2) * 2);
  const minHeight = Math.min(540, maxHeight);
  const height = clamp(
    roundEven(geometry.availHeight * heightRatio),
    Math.floor(minHeight / 2) * 2,
    maxHeight
  );
  const freeX = Math.max(0, geometry.availWidth - width);
  const freeY = Math.max(0, geometry.availHeight - height);
  const x = Math.min(freeX, roundEven(freeX * (0.3 + rand() * 0.4)));
  const y = geometry.availTop + Math.min(freeY, roundEven(freeY * (0.25 + rand() * 0.4)));
  return { width, height, x, y };
}

export function buildNyxiumLaunchSpec(
  profile: NyxiumProfile,
  opts: LaunchSpecOptions
): NyxiumLaunchSpec {
  const coherence = validateProfileCoherence(profile);
  if (!coherence.valid) {
    throw new Error(
      `Cannot launch incoherent profile "${profile.id}": ${coherence.findings
        .filter((f) => f.severity === "error")
        .map((f) => f.code)
        .join(",")}`
    );
  }

  if (
    typeof opts.ipcToken !== "string" ||
    opts.ipcToken.trim().length < 32 ||
    /[\x00-\x1f\x7f]/.test(opts.ipcToken)
  ) {
    throw new Error("buildNyxiumLaunchSpec requires ipcToken >= 32 chars without control characters");
  }
  if (!Number.isInteger(opts.ipcPort) || opts.ipcPort < 1 || opts.ipcPort > 65535) {
    throw new Error(`Invalid ipcPort: ${String(opts.ipcPort)}`);
  }

  const hasAutoPort = opts.automationPort !== undefined;
  const hasAutoToken = opts.automationToken !== undefined;
  if (hasAutoPort !== hasAutoToken) {
    throw new Error("automationPort and automationToken must both be provided together");
  }
  if (hasAutoPort && hasAutoToken) {
    if (
      typeof opts.automationPort !== "number" ||
      !Number.isInteger(opts.automationPort) ||
      opts.automationPort < 1 ||
      opts.automationPort > 65535
    ) {
      throw new Error(`Invalid automationPort: ${String(opts.automationPort)}`);
    }
    if (
      typeof opts.automationToken !== "string" ||
      opts.automationToken.trim().length < 32 ||
      /[\x00-\x1f\x7f]/.test(opts.automationToken)
    ) {
      throw new Error(
        "buildNyxiumLaunchSpec requires automationToken >= 32 chars without control characters"
      );
    }
  }

  if (profile.proxy !== undefined && (!opts.proxyRelayUrl || opts.proxyRelayUrl.trim().length === 0)) {
    throw new Error(
      "Fail-closed: profile configures an upstream proxy, so proxyRelayUrl is required"
    );
  }

  const safeRoot = validateSafeUserDataRoot(opts.userDataRoot);
  const userDataDir = resolveSafeProfileDir(safeRoot, profile.id);
  const fp = profile.fingerprint;
  const pol = profile.policy;
  const bounds = resolveLaunchWindowBounds(profile);

  const args: string[] = [
    `--user-data-dir=${userDataDir}`,
    `--nyx-ipc-port=${opts.ipcPort}`,
    `--nyx-ipc-token=${opts.ipcToken}`,
    `--nyx-gpu-anchor=${fp.gpuAnchor}`,
    `--nyx-webrtc-policy=${fp.webrtcPolicy}`,
    `--nyx-lang=${fp.locale}`,
    `--nyx-popup-mode=${pol.popupMode}`,
    `--nyx-clipboard-mode=${pol.clipboardMode}`,
  ];

  if (fp.textVariation?.clearTypeGamma !== undefined) {
    args.push(`--nyx-text-gamma=${fp.textVariation.clearTypeGamma}`);
  }
  if (fp.textVariation?.clearTypeContrast !== undefined) {
    args.push(`--nyx-text-contrast=${fp.textVariation.clearTypeContrast}`);
  }
  if (fp.webrtcPublicIp) {
    args.push(`--nyx-webrtc-ip=${fp.webrtcPublicIp}`);
  }
  if (pol.hideInspector) args.push("--nyx-hide-inspector");
  if (pol.disableAiMode) args.push("--nyx-disable-ai-mode");
  if (pol.disableMachineId) args.push("--nyx-disable-machine-id");
  if (pol.maxCookieAgeDays !== undefined && pol.maxCookieAgeDays <= 400) {
    args.push("--nyx-max-time-cookie");
  }
  const dohTemplate = resolveDohEndpointUrl(pol.dohMode, pol.dohCustomUrl);
  if (dohTemplate !== null) {
    args.push("--dns-over-https-mode=secure");
    args.push(`--dns-over-https-templates=${dohTemplate}`);
  }
  // Never pass upstream proxy credentials on Chromium CLI; route via local authenticated relay URL.
  let proxyRelayPort: number | undefined;
  if (opts.proxyRelayUrl !== undefined) {
    const validatedRelayUrl = validateLoopbackRelayUrl(opts.proxyRelayUrl);
    proxyRelayPort = Number(new URL(validatedRelayUrl).port);
    args.push(`--proxy-server=${validatedRelayUrl}`);
    const bypassList =
      profile.proxy === undefined
        ? `127.0.0.1;localhost;[::1];${DIRECT_RELAY_TRUSTED_BYPASS_PATTERNS.join(";")}`
        : "127.0.0.1;localhost;[::1]";
    args.push(`--proxy-bypass-list=${bypassList}`);
  }
  if (opts.automationPort !== undefined && opts.automationToken !== undefined) {
    args.push(
      `--nyx-automation-port=${opts.automationPort}`,
      `--nyx-automation-token=${opts.automationToken}`
    );
  }
  const protectedPortSet = new Set<number>();
  if (opts.closedLoopbackPorts && opts.closedLoopbackPorts.length > 0) {
    const validPorts = opts.closedLoopbackPorts
      .map((p) => Math.trunc(p))
      .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535 && p !== proxyRelayPort);
    if (validPorts.length > 0) {
      args.push(`--nyx-closed-loopback-ports=${validPorts.join(",")}`);
      for (const p of validPorts) protectedPortSet.add(p);
    }
  }
  protectedPortSet.add(opts.ipcPort);
  if (opts.automationPort !== undefined) protectedPortSet.add(opts.automationPort);
  if (opts.cdpPort !== undefined) protectedPortSet.add(opts.cdpPort);
  // Defense-in-depth: never block the browser's own loopback proxy relay port in port_protect.
  if (proxyRelayPort !== undefined) protectedPortSet.delete(proxyRelayPort);
  if (opts.extensionDir !== undefined || (opts.extraExtensionDirs && opts.extraExtensionDirs.length > 0)) {
    const extensionDirs: string[] = [];
    if (opts.extensionDir !== undefined) {
      const extRaw = opts.extensionDir.trim();
      if (
        extRaw.length === 0 ||
        /[\x00-\x1f\x7f"]/.test(extRaw) ||
        !path.isAbsolute(extRaw)
      ) {
        throw new Error(`Invalid extensionDir: ${opts.extensionDir}`);
      }
      const resolvedExt = path.resolve(extRaw);
      const relExt = path.relative(userDataDir, resolvedExt);
      if (
        relExt.length === 0 ||
        relExt === "." ||
        relExt.startsWith("..") ||
        path.isAbsolute(relExt)
      ) {
        throw new Error(`extensionDir must stay strictly inside userDataDir: ${resolvedExt}`);
      }
      extensionDirs.push(resolvedExt);
    }
    for (const rawExtra of opts.extraExtensionDirs ?? []) {
      const trimmed = rawExtra.trim();
      if (trimmed.length === 0 || /[\x00-\x1f\x7f"]/.test(trimmed) || !path.isAbsolute(trimmed)) {
        throw new Error(`Invalid extra extension directory: ${rawExtra}`);
      }
      const resolved = path.resolve(trimmed);
      if (!extensionDirs.includes(resolved)) extensionDirs.push(resolved);
    }
    if (extensionDirs.length > 0) {
      args.push(`--load-extension=${extensionDirs.join(",")}`);
    }
  }
  if (opts.cdpPort !== undefined) {
    if (!Number.isInteger(opts.cdpPort) || opts.cdpPort < 1 || opts.cdpPort > 65535) {
      throw new Error(`Invalid cdpPort: ${String(opts.cdpPort)}`);
    }
    args.push(`--remote-debugging-port=${opts.cdpPort}`);
    args.push("--remote-debugging-address=127.0.0.1");
  }

  // Standard Chromium & native core CLI flags consumed directly by the shipped browser engine
  args.push(
    `--window-size=${bounds.width},${bounds.height}`,
    `--window-position=${bounds.x},${bounds.y}`,
    `--lang=${fp.locale}`,
    `--force-webrtc-ip-handling-policy=${fp.webrtcPolicy}`,
    "--disable-blink-features=AutomationControlled",
    `--chrome-lang=${fp.locale}`,
    `--chrome-popup-mode=${pol.popupMode}`,
    `--chrome-clipboard-mode=${pol.clipboardMode}`
  );
  if (protectedPortSet.size > 0) {
    const sortedProtected = Array.from(protectedPortSet).sort((a, b) => a - b);
    args.push(`--chrome-port-protect=${sortedProtected.join(",")}`);
  }
  if (pol.disableAiMode) args.push("--chrome-disable-ai-mode");
  if (pol.disableMachineId) args.push("--chrome-disable-machine-id");
  if (pol.maxCookieAgeDays !== undefined && pol.maxCookieAgeDays <= 400) {
    args.push("--chrome-max-time-cookie");
  }

  return {
    userDataDir,
    args,
    env: buildHelperEnvironment(opts.sourceEnv),
  };
}
