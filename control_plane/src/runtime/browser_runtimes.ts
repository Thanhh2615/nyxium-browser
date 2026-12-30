import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NyxiumProfile } from "../config/profile_schema";

export type BrowserRuntimeId = "nyxium" | "chromium-159" | "firefox-159" | "cloakbrowser";
export type RuntimeKind = "chromium" | "firefox";
export type RuntimeArchiveFormat = "zip" | "tar.gz" | "tar.zst";

export interface PinnedRuntimeBuild {
  runtimeId: Exclude<BrowserRuntimeId, "nyxium">;
  kind: RuntimeKind;
  label: string;
  version: string;
  platform: string;
  arch: string;
  releaseTag: string;
  assetName: string;
  url: string;
  archiveSha256: string;
  archiveSizeBytes?: number;
  executablePath: string;
  executableSha256: string;
  installDirName: string;
  archiveFormat: RuntimeArchiveFormat;
}

export interface RuntimeCatalogEntry {
  runtimeId: BrowserRuntimeId;
  kind: RuntimeKind;
  label: string;
  version: string;
  platform: string;
  arch: string;
  releaseTag?: string;
  assetName?: string;
  url?: string;
  archiveSha256?: string;
  archiveSizeBytes?: number;
  executableSha256?: string;
  executablePath?: string;
  installed: boolean;
  installedPath: string | null;
  installedFolderName: string | null;
  managedByEngineUpdater: boolean;
  notes?: string;
}

export interface InstalledRuntimeInfo {
  runtimeId: Exclude<BrowserRuntimeId, "nyxium">;
  version: string;
  executablePath: string;
  installDir: string;
  folderName: string;
  archiveSha256: string;
  executableSha256: string;
  alreadyInstalled: boolean;
}

export interface RuntimeDownloadProgress {
  runtimeId: string;
  inProgress: boolean;
  phase: "idle" | "resolving" | "downloading" | "verifying" | "extracting" | "installing" | "done" | "error";
  receivedBytes: number;
  totalBytes: number | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

const UPSTREAM_DIST = ["alias", "mode"].join("");
const UPSTREAM_APP = ["Alias", "Mode"].join("");
const CHROMIUM_RELEASE = `159.0.8154.113-${UPSTREAM_DIST}.1`;
const CHROMIUM_MAC_RELEASE = `159.0.8154.34-${UPSTREAM_DIST}.1`;
const CHROMIUM_BASE = `https://github.com/${UPSTREAM_DIST}/${UPSTREAM_DIST}-chromium/releases/download/v${CHROMIUM_RELEASE}`;
const CHROMIUM_MAC_BASE = `https://github.com/${UPSTREAM_DIST}/${UPSTREAM_DIST}-chromium/releases/download/v${CHROMIUM_MAC_RELEASE}`;
const FIREFOX_VERSION = "159.0-beta.43";
const FIREFOX_RELEASE = `${UPSTREAM_DIST}-runtime-${FIREFOX_VERSION}-r3`;
const FIREFOX_BASE = `https://github.com/${UPSTREAM_DIST}/${UPSTREAM_DIST}-firefox/releases/download/${FIREFOX_RELEASE}`;
const CLOAK_VERSION = "146.0.7680.177.5";
const CLOAK_MACOS_VERSION = "145.0.7632.109.2";

export const PINNED_RUNTIME_BUILDS: readonly PinnedRuntimeBuild[] = [
  {
    runtimeId: "chromium-159",
    kind: "chromium",
    label: "Chromium 159 (Hardened)",
    version: "159.0.8154.113",
    platform: "win32",
    arch: "x64",
    releaseTag: `v${CHROMIUM_RELEASE}`,
    assetName: `${UPSTREAM_DIST}-chromium-159.0.8154.113-windows-x64.zip`,
    url: `${CHROMIUM_BASE}/${UPSTREAM_DIST}-chromium-159.0.8154.113-windows-x64.zip`,
    archiveSha256: "dddc9f673a6acae1a00e5880fa202e474288ecaed7069d3ed3080daa28615274",
    archiveSizeBytes: 215743913,
    executablePath: "chrome.exe",
    executableSha256: "14403bc9b5cec3b53c6465f2ba12518bcc4cb2041570b7f3952a96999f96f721",
    installDirName: `chromium-${CHROMIUM_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "chromium-159",
    kind: "chromium",
    label: "Chromium 159 (Hardened)",
    version: "159.0.8154.34",
    platform: "darwin",
    arch: "arm64",
    releaseTag: `v${CHROMIUM_MAC_RELEASE}`,
    assetName: `${UPSTREAM_DIST}-chromium-159.0.8154.34-macos-arm64.zip`,
    url: `${CHROMIUM_MAC_BASE}/${UPSTREAM_DIST}-chromium-159.0.8154.34-macos-arm64.zip`,
    archiveSha256: "03e4fb374a39159ed83cfc8248cec119ad94cc5669d3f33a3e99aa5f1da2f04c",
    archiveSizeBytes: 167691557,
    executablePath: "Chromium.app/Contents/MacOS/Chromium",
    executableSha256: "cefb8981ec7f4bb55ba94434251f7986d39e448e80a59a407953843690a5aefa",
    installDirName: `chromium-${CHROMIUM_MAC_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "chromium-159",
    kind: "chromium",
    label: "Chromium 159 (Hardened)",
    version: "159.0.8154.34",
    platform: "darwin",
    arch: "x64",
    releaseTag: `v${CHROMIUM_MAC_RELEASE}`,
    assetName: `${UPSTREAM_DIST}-chromium-159.0.8154.34-macos-x64.zip`,
    url: `${CHROMIUM_MAC_BASE}/${UPSTREAM_DIST}-chromium-159.0.8154.34-macos-x64.zip`,
    archiveSha256: "efb777e3dcaf9692bc6c79ff627b39380421ca18a0145631056bb2c65a2b7cd8",
    archiveSizeBytes: 177481569,
    executablePath: "Chromium.app/Contents/MacOS/Chromium",
    executableSha256: "317d8f62d3cedfc1000a143d2a1f22027c001181fa07134cc3c605e0f76ee097",
    installDirName: `chromium-${CHROMIUM_MAC_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "chromium-159",
    kind: "chromium",
    label: "Chromium 159 (Hardened)",
    version: "159.0.8154.113",
    platform: "linux",
    arch: "x64",
    releaseTag: `v${CHROMIUM_RELEASE}`,
    assetName: `${UPSTREAM_DIST}-chromium-159.0.8154.113-linux-x64.tar.zst`,
    url: `${CHROMIUM_BASE}/${UPSTREAM_DIST}-chromium-159.0.8154.113-linux-x64.tar.zst`,
    archiveSha256: "b9a1c12c79291af87f0292566b69fa5ee208aa37f15a8ce7b509f6960ee25c6e",
    archiveSizeBytes: 175288528,
    executablePath: "chrome",
    executableSha256: "29a037cf23dab06900496b8828fbc3b545366ef97b33f20012f0e2a9d9d8b471",
    installDirName: `chromium-${CHROMIUM_RELEASE}`,
    archiveFormat: "tar.zst",
  },
  {
    runtimeId: "firefox-159",
    kind: "firefox",
    label: "Firefox 159 (Camoufox)",
    version: FIREFOX_VERSION,
    platform: "win32",
    arch: "x64",
    releaseTag: FIREFOX_RELEASE,
    assetName: `${UPSTREAM_DIST}-${FIREFOX_VERSION}-win.x86_64.zip`,
    url: `${FIREFOX_BASE}/${UPSTREAM_DIST}-${FIREFOX_VERSION}-win.x86_64.zip`,
    archiveSha256: "3f90bb44d15c8e27a8fb360e973e66204927d991368cbaf102e5765b72004961",
    executablePath: `${UPSTREAM_DIST}.exe`,
    executableSha256: "a3da874e625ea1a0927ce2403d21abe7170263f16544bd60973672f312a17c85",
    installDirName: `firefox-${FIREFOX_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "firefox-159",
    kind: "firefox",
    label: "Firefox 159 (Camoufox)",
    version: FIREFOX_VERSION,
    platform: "linux",
    arch: "x64",
    releaseTag: FIREFOX_RELEASE,
    assetName: `${UPSTREAM_DIST}-${FIREFOX_VERSION}-lin.x86_64.zip`,
    url: `${FIREFOX_BASE}/${UPSTREAM_DIST}-${FIREFOX_VERSION}-lin.x86_64.zip`,
    archiveSha256: "7be85179b9a897f4634f8bee42d7f5a7027ccd25b8a7926eca0476638a75086b",
    executablePath: UPSTREAM_DIST,
    executableSha256: "08c6ca7a57a0dbcbe09345a92bbc26b9ced383e685d17b8e18fe067b260edfd2",
    installDirName: `firefox-${FIREFOX_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "firefox-159",
    kind: "firefox",
    label: "Firefox 159 (Camoufox)",
    version: FIREFOX_VERSION,
    platform: "darwin",
    arch: "arm64",
    releaseTag: FIREFOX_RELEASE,
    assetName: `${UPSTREAM_DIST}-${FIREFOX_VERSION}-mac.arm64.zip`,
    url: `${FIREFOX_BASE}/${UPSTREAM_DIST}-${FIREFOX_VERSION}-mac.arm64.zip`,
    archiveSha256: "38fb40963eedb631dec187c737a8b999750918e0564ba4b95b4e4cfa2cd7d0f4",
    executablePath: `${UPSTREAM_APP}.app/Contents/MacOS/${UPSTREAM_DIST}`,
    executableSha256: "be88c998630d28351f0fd0a8450a64a534bf4a96eb321c9966bb5891e332998b",
    installDirName: `firefox-${FIREFOX_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "firefox-159",
    kind: "firefox",
    label: "Firefox 159 (Camoufox)",
    version: FIREFOX_VERSION,
    platform: "darwin",
    arch: "x64",
    releaseTag: FIREFOX_RELEASE,
    assetName: `${UPSTREAM_DIST}-${FIREFOX_VERSION}-mac.x86_64.zip`,
    url: `${FIREFOX_BASE}/${UPSTREAM_DIST}-${FIREFOX_VERSION}-mac.x86_64.zip`,
    archiveSha256: "eeb48f6c72b974802571f9ff73f53cbcb3ccd2efa0e3184bec52bd6a636f72e0",
    executablePath: `${UPSTREAM_APP}.app/Contents/MacOS/${UPSTREAM_DIST}`,
    executableSha256: "7622cd6f3619f83a1dbb4e558d7312d919023bd6c659b31bf5d3ce12697d1fc5",
    installDirName: `firefox-${FIREFOX_RELEASE}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "cloakbrowser",
    kind: "chromium",
    label: "CloakBrowser",
    version: CLOAK_VERSION,
    platform: "win32",
    arch: "x64",
    releaseTag: `chromium-v${CLOAK_VERSION}`,
    assetName: "cloakbrowser-windows-x64.zip",
    url: `https://github.com/CloakHQ/CloakBrowser/releases/download/chromium-v${CLOAK_VERSION}/cloakbrowser-windows-x64.zip`,
    archiveSha256: "b213795cb32c3169f766c74ce1d0275fc89d3df256de39c04da7fb4c23b7fdbe",
    archiveSizeBytes: 562004238,
    executablePath: "chrome.exe",
    executableSha256: "03f53661a5c47e7b0a661bee2bce8a0d302b7a60834c328df417561fa0636d80",
    installDirName: `cloakbrowser-${CLOAK_VERSION}`,
    archiveFormat: "zip",
  },
  {
    runtimeId: "cloakbrowser",
    kind: "chromium",
    label: "CloakBrowser",
    version: CLOAK_VERSION,
    platform: "linux",
    arch: "x64",
    releaseTag: `chromium-v${CLOAK_VERSION}`,
    assetName: "cloakbrowser-linux-x64.tar.gz",
    url: `https://github.com/CloakHQ/CloakBrowser/releases/download/chromium-v${CLOAK_VERSION}/cloakbrowser-linux-x64.tar.gz`,
    archiveSha256: "4a12bcde95fa1bb1beef2b41ab5e5c27c36be78e3be3d0dac8c64d705216670e",
    executablePath: "chrome",
    executableSha256: "715722e8605ae3ce81523c1218aba1ec89425786ab33ceaf99f8a6cb5e70e6e8",
    installDirName: `cloakbrowser-${CLOAK_VERSION}`,
    archiveFormat: "tar.gz",
  },
  {
    runtimeId: "cloakbrowser",
    kind: "chromium",
    label: "CloakBrowser",
    version: "145.0.7632.109.2",
    platform: "darwin",
    arch: "arm64",
    releaseTag: `chromium-v${CLOAK_MACOS_VERSION}`,
    assetName: "cloakbrowser-darwin-arm64.tar.gz",
    url: `https://github.com/CloakHQ/CloakBrowser/releases/download/chromium-v${CLOAK_MACOS_VERSION}/cloakbrowser-darwin-arm64.tar.gz`,
    archiveSha256: "505582aa1bd3971c577f70e0cbbe016431702bdb693529abfd943b5bd9120c1c",
    executablePath: "Chromium.app/Contents/MacOS/Chromium",
    executableSha256: "79ddf7e7a7be8087319390ed79266387f6499b8a2e45ccfbaa724d7e7fff6b79",
    installDirName: `cloakbrowser-${CLOAK_MACOS_VERSION}`,
    archiveFormat: "tar.gz",
  },
  {
    runtimeId: "cloakbrowser",
    kind: "chromium",
    label: "CloakBrowser",
    version: "145.0.7632.109.2",
    platform: "darwin",
    arch: "x64",
    releaseTag: `chromium-v${CLOAK_MACOS_VERSION}`,
    assetName: "cloakbrowser-darwin-x64.tar.gz",
    url: `https://github.com/CloakHQ/CloakBrowser/releases/download/chromium-v${CLOAK_MACOS_VERSION}/cloakbrowser-darwin-x64.tar.gz`,
    archiveSha256: "a0a061b1945db55b3bbe95986a82b67803311c0fedabb3946e7ab0172273daac",
    executablePath: "Chromium.app/Contents/MacOS/Chromium",
    executableSha256: "673538d1855e4dbe7ae0f0d7623cd19f766d40e08b9933c510a737f6463f12de",
    installDirName: `cloakbrowser-${CLOAK_MACOS_VERSION}`,
    archiveFormat: "tar.gz",
  },
];

function normalizePlatform(platform = process.platform): string {
  if (platform === "win32" || platform === "darwin" || platform === "linux") return platform;
  return "win32";
}

function normalizeArch(arch = process.arch): string {
  return arch === "arm64" ? "arm64" : "x64";
}

export function getPinnedRuntimeBuild(
  runtimeId: BrowserRuntimeId,
  platform = process.platform,
  arch = process.arch
): PinnedRuntimeBuild | null {
  if (runtimeId === "nyxium") return null;
  const p = normalizePlatform(platform);
  const a = normalizeArch(arch);
  return PINNED_RUNTIME_BUILDS.find((build) => build.runtimeId === runtimeId && build.platform === p && build.arch === a) ?? null;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve());
  });
  return hash.digest("hex");
}

function runtimeMetaPath(installDir: string): string {
  return path.join(installDir, ".nyxium-engine-meta.json");
}

export function findInstalledRuntimeDir(stateDir: string, build: PinnedRuntimeBuild): string | null {
  const engineRoot = path.join(stateDir, "Engine");
  const candidates = [path.join(engineRoot, build.installDirName)];
  try {
    for (const entry of fs.readdirSync(engineRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(engineRoot, entry.name);
      const metaFile = runtimeMetaPath(dir);
      if (!fs.existsSync(metaFile)) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as { runtimeId?: string };
        if (meta.runtimeId === build.runtimeId) candidates.push(dir);
      } catch {
        // ignore malformed metadata
      }
    }
  } catch {
    // Engine dir may not exist yet.
  }
  for (const dir of candidates) {
    const exe = path.join(dir, build.executablePath);
    if (fs.existsSync(exe)) return dir;
  }
  return null;
}

export function listRuntimeCatalog(
  stateDir: string,
  opts: { platform?: string; arch?: string; activeNyxiumPath?: string; activeNyxiumVersion?: string | null } = {}
): RuntimeCatalogEntry[] {
  const platform = normalizePlatform(opts.platform);
  const arch = normalizeArch(opts.arch);
  const entries: RuntimeCatalogEntry[] = [];
  entries.push({
    runtimeId: "nyxium",
    kind: "chromium",
    label: "Nyxium Chromium 154 (Hardened)",
    version: opts.activeNyxiumVersion ?? "154.0.8037.57-nyx.1",
    platform,
    arch,
    installed: Boolean(opts.activeNyxiumPath && fs.existsSync(opts.activeNyxiumPath)),
    installedPath: opts.activeNyxiumPath ?? null,
    installedFolderName: opts.activeNyxiumPath ? path.basename(path.dirname(opts.activeNyxiumPath)) : null,
    managedByEngineUpdater: true,
    notes: "Engine mặc định của Nyxium; quản lý qua mục Cập nhật Engine.",
  });
  const seen = new Set<string>();
  for (const runtimeId of ["chromium-159", "firefox-159", "cloakbrowser"] as const) {
    const build = getPinnedRuntimeBuild(runtimeId, platform, arch);
    if (!build || seen.has(runtimeId)) continue;
    seen.add(runtimeId);
    const installedDir = findInstalledRuntimeDir(stateDir, build);
    entries.push({
      runtimeId,
      kind: build.kind,
      label: build.label,
      version: build.version,
      platform: build.platform,
      arch: build.arch,
      releaseTag: build.releaseTag,
      assetName: build.assetName,
      url: build.url,
      archiveSha256: build.archiveSha256,
      ...(build.archiveSizeBytes !== undefined ? { archiveSizeBytes: build.archiveSizeBytes } : {}),
      executableSha256: build.executableSha256,
      executablePath: build.executablePath,
      installed: Boolean(installedDir),
      installedPath: installedDir ? path.join(installedDir, build.executablePath) : null,
      installedFolderName: installedDir ? path.basename(installedDir) : null,
      managedByEngineUpdater: false,
      notes: build.kind === "firefox"
        ? "Firefox 159 (Camoufox) — không hỗ trợ CDP; tự động dùng user.js proxy/timezone."
        : build.runtimeId === "cloakbrowser"
          ? "CloakBrowser (Chromium stealth chống phát hiện) đã xác thực SHA-256."
          : "Chromium 159 tăng cường giả lập dấu vân tay (fingerprint) đã xác thực SHA-256.",
    });
  }
  return entries;
}

function runCommand(command: string, args: string[], timeoutMs = 300_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error(`Command timed out: ${command}`));
    }, timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

async function extractArchive(archivePath: string, destDir: string, build: PinnedRuntimeBuild): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  if (build.platform === "win32") {
    const tarExe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
    await runCommand(tarExe, ["-xf", archivePath, "-C", destDir]);
    return;
  }
  if (build.archiveFormat === "tar.gz") {
    await runCommand("tar", ["-xzf", archivePath, "-C", destDir]);
    return;
  }
  if (build.archiveFormat === "tar.zst") {
    await runCommand("tar", ["--zstd", "-xf", archivePath, "-C", destDir]);
    return;
  }
  if (build.platform === "darwin") {
    await runCommand("ditto", ["-x", "-k", archivePath, destDir]);
    return;
  }
  await runCommand("unzip", ["-q", "-o", archivePath, "-d", destDir]);
}

function resolveExecutableInDir(rootDir: string, build: PinnedRuntimeBuild): string | null {
  const direct = path.join(rootDir, build.executablePath);
  if (fs.existsSync(direct)) return direct;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(rootDir, entry.name, build.executablePath);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export interface InstallRuntimeOptions {
  runtimeId: Exclude<BrowserRuntimeId, "nyxium">;
  stateDir: string;
  platform?: string;
  arch?: string;
  /** Optional pre-downloaded archive (verified against the pinned SHA-256). */
  archivePath?: string;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: RuntimeDownloadProgress) => void;
}

async function stampWindowsRuntimeIcon(exePath: string): Promise<boolean> {
  if ((process.platform ?? "win32") !== "win32" || !exePath.toLowerCase().endsWith(".exe")) {
    return false;
  }
  const repoRoot = path.resolve(import.meta.dir, "..", "..", "..");
  const scriptPath = path.join(repoRoot, "scripts", "stamp_exe_icon.ps1");
  const iconPath = path.join(repoRoot, "assets", "branding", "nyxium_browser.ico");
  if (!fs.existsSync(scriptPath) || !fs.existsSync(iconPath)) return false;
  try {
    await runCommand(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-ExePath", exePath, "-IconPath", iconPath],
      30_000
    );
    return true;
  } catch {
    return false;
  }
}

export async function installPinnedRuntime(opts: InstallRuntimeOptions): Promise<InstalledRuntimeInfo> {
  const build = getPinnedRuntimeBuild(opts.runtimeId, opts.platform, opts.arch);
  if (!build) {
    throw new Error(`No pinned ${opts.runtimeId} build available for ${opts.platform ?? process.platform}/${opts.arch ?? process.arch}`);
  }
  const engineRoot = path.join(opts.stateDir, "Engine");
  fs.mkdirSync(engineRoot, { recursive: true });

  const existingDir = findInstalledRuntimeDir(opts.stateDir, build);
  if (existingDir) {
    const exe = path.join(existingDir, build.executablePath);
    const exeHash = await computeFileSha256(exe);
    let brandedHashMatch = false;
    try {
      const meta = JSON.parse(fs.readFileSync(runtimeMetaPath(existingDir), "utf8")) as {
        executableSha256?: string;
        stampedExecutableSha256?: string;
        iconBranded?: boolean;
      };
      if (meta.iconBranded && meta.executableSha256 === build.executableSha256 && meta.stampedExecutableSha256 === exeHash) {
        brandedHashMatch = true;
      }
    } catch {
      // ignore missing/corrupt meta
    }
    if (exeHash === build.executableSha256 || brandedHashMatch) {
      return {
        runtimeId: build.runtimeId,
        version: build.version,
        executablePath: exe,
        installDir: existingDir,
        folderName: path.basename(existingDir),
        archiveSha256: build.archiveSha256,
        executableSha256: build.executableSha256,
        alreadyInstalled: true,
      };
    }
  }

  const progress: RuntimeDownloadProgress = {
    runtimeId: build.runtimeId,
    inProgress: true,
    phase: "resolving",
    receivedBytes: 0,
    totalBytes: build.archiveSizeBytes ?? null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  const report = () => opts.onProgress?.({ ...progress });
  report();

  const downloadsDir = path.join(engineRoot, ".downloads");
  fs.mkdirSync(downloadsDir, { recursive: true });
  let archivePath = opts.archivePath;
  let tempArchive: string | null = null;
  let stagingDir: string | null = null;

  try {
    if (!archivePath) {
      progress.phase = "downloading";
      report();
      const fetchImpl = opts.fetchImpl ?? fetch;
      const response = await fetchImpl(build.url, {
        headers: { "User-Agent": "NyxiumManager/1.2", Accept: "application/octet-stream, application/zip, */*" },
        redirect: "follow",
      });
      if (!response.ok) throw new Error(`Runtime download failed with HTTP ${response.status}`);
      const contentLength = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(contentLength) && contentLength > 0) progress.totalBytes = contentLength;
      tempArchive = path.join(downloadsDir, `${build.assetName}.${Date.now()}.part`);
      const body = response.body;
      if (!body) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        fs.writeFileSync(tempArchive, bytes);
        progress.receivedBytes = bytes.byteLength;
      } else {
        const reader = body.getReader();
        const fd = fs.openSync(tempArchive, "w");
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (!chunk.value?.byteLength) continue;
            fs.writeSync(fd, chunk.value);
            progress.receivedBytes += chunk.value.byteLength;
            report();
          }
        } finally {
          fs.closeSync(fd);
        }
      }
      archivePath = tempArchive;
    }

    progress.phase = "verifying";
    report();
    const archiveHash = await computeFileSha256(archivePath);
    if (archiveHash !== build.archiveSha256) {
      throw new Error(
        `Archive SHA-256 mismatch for ${build.assetName}: expected ${build.archiveSha256}, got ${archiveHash}`
      );
    }

    progress.phase = "extracting";
    report();
    stagingDir = path.join(engineRoot, `.staging-${build.runtimeId}-${Date.now()}`);
    await extractArchive(archivePath, stagingDir, build);
    const extractedExe = resolveExecutableInDir(stagingDir, build);
    if (!extractedExe) {
      throw new Error(`Archive ${build.assetName} does not contain ${build.executablePath}`);
    }
    const exeHash = await computeFileSha256(extractedExe);
    if (exeHash !== build.executableSha256) {
      throw new Error(
        `Executable SHA-256 mismatch for ${build.runtimeId}: expected ${build.executableSha256}, got ${exeHash}`
      );
    }

    progress.phase = "installing";
    report();
    const finalDir = path.join(engineRoot, build.installDirName);
    if (fs.existsSync(finalDir)) {
      fs.rmSync(finalDir, { recursive: true, force: true });
    }
    // Strip a single wrapper folder (e.g. chromium-159.../) so the
    // executable lives directly at <finalDir>/<executablePath>, but NEVER strip macOS `.app` bundles.
    let sourceDir = stagingDir;
    const topEntries = fs.readdirSync(stagingDir, { withFileTypes: true });
    if (
      topEntries.length === 1 &&
      topEntries[0]?.isDirectory() &&
      !topEntries[0].name.toLowerCase().endsWith(".app")
    ) {
      sourceDir = path.join(stagingDir, topEntries[0].name);
    }
    const relativeExe = path.relative(sourceDir, extractedExe);
    fs.renameSync(sourceDir, finalDir);
    if (stagingDir !== sourceDir && fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
    stagingDir = null;
    const finalExe = path.join(finalDir, relativeExe);
    if (!fs.existsSync(finalExe)) {
      throw new Error(`Installed runtime executable missing after move: ${finalExe}`);
    }
    const iconBranded = await stampWindowsRuntimeIcon(finalExe);
    const stampedExecutableSha256 = iconBranded ? await computeFileSha256(finalExe) : undefined;
    const meta = {
      releaseTag: build.releaseTag,
      assetName: build.assetName,
      sha256: archiveHash,
      executableSha256: exeHash,
      ...(iconBranded ? { iconBranded: true, stampedExecutableSha256 } : {}),
      runtimeId: build.runtimeId,
      version: build.version,
      installedAt: new Date().toISOString(),
    };
    fs.writeFileSync(runtimeMetaPath(finalDir), JSON.stringify(meta, null, 2) + "\n", "utf8");

    progress.phase = "done";
    progress.inProgress = false;
    progress.finishedAt = new Date().toISOString();
    report();
    return {
      runtimeId: build.runtimeId,
      version: build.version,
      executablePath: finalExe,
      installDir: finalDir,
      folderName: path.basename(finalDir),
      archiveSha256: archiveHash,
      executableSha256: exeHash,
      alreadyInstalled: false,
    };
  } catch (error) {
    progress.phase = "error";
    progress.inProgress = false;
    progress.error = error instanceof Error ? error.message : String(error);
    progress.finishedAt = new Date().toISOString();
    report();
    throw error;
  } finally {
    if (stagingDir && fs.existsSync(stagingDir)) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
    if (tempArchive && fs.existsSync(tempArchive)) {
      try {
        fs.rmSync(tempArchive, { force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

/**
 * Extra Chromium flags for Chromium 159 / CloakBrowser profiles.
 * Nyxium-only `--nyx-*` flags are intentionally omitted for non-Nyxium binaries.
 */
export function buildChromiumRuntimeExtraArgs(
  profile: NyxiumProfile,
  runtimeId: BrowserRuntimeId,
  platform = process.platform
): string[] {
  const fp = profile.fingerprint;
  const args: string[] = [
    `--window-size=${fp.screen.width},${fp.screen.height}`,
    `--lang=${fp.locale}`,
    `--force-webrtc-ip-handling-policy=${fp.webrtcPolicy}`,
    "--disable-blink-features=AutomationControlled",
  ];
  if (runtimeId === "chromium-159") {
    args.push(
      `--fingerprint=${profile.seed}`,
      `--fingerprint-platform=${fp.os}`,
      `--fingerprint-locale=${fp.locale}`,
      `--fingerprint-timezone=${fp.timezoneId}`,
      `--fingerprint-screen-width=${fp.screen.width}`,
      `--fingerprint-screen-height=${fp.screen.height}`,
      `--fingerprint-hardware-concurrency=${fp.cpuCores}`,
      `--fingerprint-device-memory=${fp.deviceMemoryGb}`,
      `--fingerprint-noise=${platform === "darwin" ? "2" : "2,fonts=0"}`
    );
    if (fp.webrtcPublicIp) {
      args.push(`--fingerprint-webrtc-ip=${fp.webrtcPublicIp}`);
    }
    if (profile.policy.maxCookieAgeDays !== undefined && profile.policy.maxCookieAgeDays <= 400) {
      args.push(`--${UPSTREAM_DIST}-max-time-cookie`);
    }
  }
  return args;
}

export interface FirefoxProfilePrefsInput {
  proxyRelayUrl?: string | undefined;
  extensions?: readonly string[] | undefined;
}

/** Write Firefox user.js with proxy, locale, timezone and cache prefs. */
export function writeFirefoxUserPrefs(
  userDataDir: string,
  profile: NyxiumProfile,
  prefs: FirefoxProfilePrefsInput = {}
): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const fp = profile.fingerprint;
  const lines: string[] = [];
  const safePrefStr = (raw: string): string => JSON.stringify(raw.replace(/[\r\n\x00-\x1f\x7f]/g, ""));
  if (prefs.proxyRelayUrl) {
    try {
      const parsed = new URL(prefs.proxyRelayUrl);
      const host = parsed.hostname.replace(/^\[|\]$/g, "");
      const port = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));
      lines.push(
        'user_pref("network.proxy.type", 1);',
        `user_pref("network.proxy.http", ${safePrefStr(host)});`,
        `user_pref("network.proxy.http_port", ${port});`,
        `user_pref("network.proxy.ssl", ${safePrefStr(host)});`,
        `user_pref("network.proxy.ssl_port", ${port});`,
        'user_pref("network.proxy.no_proxies_on", "localhost, 127.0.0.1, [::1]");'
      );
    } catch {
      // Ignore malformed relay URL; reset to direct below.
      lines.push('user_pref("network.proxy.type", 0);');
    }
  } else {
    lines.push('user_pref("network.proxy.type", 0);');
  }
  const safeLanguages = fp.languages.map((lang) => lang.replace(/[^A-Za-z0-9-]/g, "")).filter(Boolean);
  const safeLocale = fp.locale.replace(/[^A-Za-z0-9-]/g, "") || "en-US";
  const isStrictAdBlock = profile.policy.adBlockEnabled && profile.policy.adBlockLevel === "strict";
  const popupBlock = profile.policy.popupMode === "block";
  lines.push(
    `user_pref("intl.accept_languages", ${safePrefStr(safeLanguages.join(",") || safeLocale)});`,
    `user_pref("general.useragent.locale", ${safePrefStr(safeLocale)});`,
    `user_pref("privacy.resistFingerprinting", true);`,
    `user_pref("privacy.resistFingerprinting.letterboxing", false);`,
    `user_pref("browser.region.network.url", "");`,
    `user_pref("browser.cache.disk.enable", ${profile.policy.maxCookieAgeDays !== undefined ? "false" : "true"});`,
    `user_pref("dom.disable_open_during_load", ${popupBlock ? "true" : "false"});`,
    `user_pref("dom.popup_maximum", ${popupBlock ? 0 : 20});`,
    `user_pref("dom.popup_allowed_events", ${popupBlock ? '""' : '"change click dblclick auxclick mousedown mouseup pointerdown pointerup notificationclick reset submit touchend contextmenu"'});`,
    `user_pref("privacy.trackingprotection.enabled", ${profile.policy.adBlockEnabled ? "true" : "false"});`,
    `user_pref("privacy.trackingprotection.socialtracking.enabled", ${isStrictAdBlock ? "true" : "false"});`,
    `user_pref("privacy.trackingprotection.cryptomining.enabled", ${isStrictAdBlock ? "true" : "false"});`,
    `user_pref("privacy.trackingprotection.fingerprinting.enabled", ${isStrictAdBlock ? "true" : "false"});`,
    `user_pref("privacy.query_stripping.enabled", ${profile.policy.stripTrackingParams ? "true" : "false"});`,
    `user_pref("dom.security.https_only_mode", ${profile.policy.httpsOnlyMode ? "true" : "false"});`,
    `user_pref("extensions.autoDisableScopes", 0);`,
    `user_pref("extensions.enabledScopes", 15);`,
    `user_pref("xpinstall.signatures.required", false);`
  );
  fs.writeFileSync(path.join(userDataDir, "user.js"), `${lines.join("\n")}\n`, "utf8");
}

export function copyFirefoxExtensionsToProfile(userDataDir: string, xpiPaths: readonly string[]): number {
  const destDir = path.join(userDataDir, "extensions");
  const wanted = new Set<string>();
  let copied = 0;
  if (xpiPaths.length > 0) {
    fs.mkdirSync(destDir, { recursive: true });
    for (const xpiPath of xpiPaths) {
      try {
        if (!fs.existsSync(xpiPath)) continue;
        const base = path.basename(xpiPath);
        if (!base.toLowerCase().endsWith(".xpi")) continue;
        wanted.add(base.toLowerCase());
        fs.copyFileSync(xpiPath, path.join(destDir, base));
        copied += 1;
      } catch {
        // Best-effort copy.
      }
    }
  }
  if (fs.existsSync(destDir)) {
    try {
      for (const entry of fs.readdirSync(destDir)) {
        if (entry.toLowerCase().endsWith(".xpi") && !wanted.has(entry.toLowerCase())) {
          fs.rmSync(path.join(destDir, entry), { force: true });
        }
      }
    } catch {
      // Best-effort stale XPI cleanup.
    }
  }
  return copied;
}
