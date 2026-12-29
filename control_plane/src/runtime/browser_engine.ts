import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type BrowserEngineSource =
  | "option"
  | "preferred"
  | "env"
  | "bundled"
  | "installed"
  | "system";

export type BrowserEngineKind = "nyxium" | "chromium";

export interface BrowserEngineCandidate {
  id: string;
  label: string;
  path: string;
  source: BrowserEngineSource;
  kind: BrowserEngineKind;
  exists: boolean;
  version: string | null;
  selectable: boolean;
  active: boolean;
  recommended: boolean;
}

export interface BrowserEngineDownloadProgress {
  inProgress: boolean;
  fileName: string | null;
  receivedBytes: number;
  totalBytes: number | null;
  phase: "idle" | "resolving" | "downloading" | "extracting" | "installing" | "done" | "error";
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface BrowserEngineReleaseAsset {
  name: string;
  sizeBytes: number | null;
  downloadUrl: string;
}

export interface BrowserEngineReleaseInfo {
  source: "github" | "direct";
  repo: string;
  releasesUrl: string;
  tag: string | null;
  publishedAt: string | null;
  asset: BrowserEngineReleaseAsset | null;
  assets: BrowserEngineReleaseAsset[];
  message: string | null;
  checkedAt: string;
}

export interface BrowserEngineCoreStatus {
  found: boolean;
  activePath: string | null;
  activeSource: BrowserEngineSource | null;
  activeKind: BrowserEngineKind | null;
  version: string | null;
  candidates: BrowserEngineCandidate[];
  searchedPaths: string[];
  preferredPath: string | null;
  stateDir: string;
}

export interface BrowserEngineStatus extends BrowserEngineCoreStatus {
  download: BrowserEngineDownloadProgress;
  release: {
    repo: string;
    releasesUrl: string;
  };
}

export interface BrowserEngineLookupOptions {
  repoRoot: string;
  stateDir?: string | undefined;
  explicitExecutablePath?: string | undefined;
  envExecutablePath?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  platform?: string | undefined;
}

export interface BrowserEngineServiceOptions {
  repoRoot: string;
  stateDir: string;
  explicitExecutablePath?: string | undefined;
  envExecutablePath?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  platform?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  releaseRepo?: string | undefined;
  defaultDownloadUrl?: string | undefined;
  onEngineChanged?: ((executablePath: string) => void) | undefined;
}

interface SystemBrowserSeed {
  label: string;
  launchPath: string;
  kind: BrowserEngineKind;
}

interface InstalledEngineEntry {
  folderName: string;
  executablePath: string;
  mtimeMs: number;
}

interface EngineDownloadSource {
  url: string;
  fileName: string;
  installLabel: string;
}

export const DEFAULT_ENGINE_RELEASE_REPO = "Thanhh2615/nyxium-browser";
const MAX_ENGINE_ARCHIVE_BYTES = 1500 * 1024 * 1024;
const RELEASE_CACHE_TTL_MS = 120_000;
const PREFERENCE_FILE_NAME = "engine_preference.json";

function emptyProgress(): BrowserEngineDownloadProgress {
  return {
    inProgress: false,
    fileName: null,
    receivedBytes: 0,
    totalBytes: null,
    phase: "idle",
    error: null,
    startedAt: null,
    finishedAt: null,
  };
}

function cleanPath(value: string | undefined | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function randomSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(16).slice(2, 10)}`;
}

function safeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : `engine-${Date.now()}`;
}

function basenameOf(filePath: string): string {
  const parts = filePath.split(/[\\/]+/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? filePath;
}

function pathKey(filePath: string, platform: string): string {
  const absolute = path.resolve(filePath);
  return platform === "win32" ? absolute.replace(/\//g, "\\").toLowerCase() : absolute;
}

function binaryNameForPlatform(platform: string): string {
  return platform === "win32" ? "nyxium.exe" : "nyxium";
}

function kindFromExecutablePath(filePath: string): BrowserEngineKind {
  const base = basenameOf(filePath).toLowerCase();
  return base.includes("nyxium") ? "nyxium" : "chromium";
}

export function defaultEngineStateDir(repoRoot: string): string {
  const localAppData = process.env.LOCALAPPDATA?.trim();
  if (localAppData) return path.join(localAppData, "Nyxium");
  return path.join(repoRoot, "build", "nyxium_ui_data");
}

export function resolveBundledExecutablePath(repoRoot: string, platform: string = process.platform ?? "win32"): string {
  return path.resolve(repoRoot, "..", "nyxium-desktop", binaryNameForPlatform(platform));
}

export function getSystemBrowserSeeds(
  platform: string = process.platform ?? "win32",
  env: NodeJS.ProcessEnv = process.env
): SystemBrowserSeed[] {
  const seeds: Array<{ label: string; launchPath: string }> = [];
  if (platform === "win32") {
    const programFiles = cleanPath(env.ProgramFiles) ?? "C:\\Program Files";
    const programFilesX86 = cleanPath(env["ProgramFiles(x86)"]) ?? "C:\\Program Files (x86)";
    const localAppData = cleanPath(env.LOCALAPPDATA);
    seeds.push(
      { label: "Google Chrome (hệ thống)", launchPath: path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe") },
      { label: "Google Chrome (x86)", launchPath: path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe") },
      { label: "Microsoft Edge (hệ thống)", launchPath: path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe") },
      { label: "Microsoft Edge (x64)", launchPath: path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe") }
    );
    if (localAppData) {
      seeds.push(
        { label: "Google Chrome (người dùng)", launchPath: path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe") },
        { label: "Brave Browser", launchPath: path.join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe") },
        { label: "Chromium", launchPath: path.join(localAppData, "Chromium", "Application", "chrome.exe") }
      );
    }
  } else if (platform === "darwin") {
    seeds.push(
      { label: "Google Chrome (hệ thống)", launchPath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
      { label: "Microsoft Edge (hệ thống)", launchPath: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" },
      { label: "Chromium (hệ thống)", launchPath: "/Applications/Chromium.app/Contents/MacOS/Chromium" }
    );
  } else {
    seeds.push(
      { label: "Google Chrome (hệ thống)", launchPath: "/usr/bin/google-chrome" },
      { label: "Chromium (hệ thống)", launchPath: "/usr/bin/chromium" },
      { label: "Chromium (hệ thống)", launchPath: "/usr/bin/chromium-browser" },
      { label: "Microsoft Edge (hệ thống)", launchPath: "/usr/bin/microsoft-edge" }
    );
  }
  return seeds.map((seed) => ({
    label: seed.label,
    launchPath: seed.launchPath,
    kind: "chromium",
  }));
}

export function detectEngineVersion(executablePath: string): string | null {
  try {
    const dir = path.dirname(executablePath);
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      names = [];
    }
    for (const name of names) {
      const match = /^(\d+\.\d+\.\d+\.\d+)(?:\.manifest)?$/.exec(name);
      if (match && match[1]) return match[1];
    }
    const segments = dir.split(/[\\/]+/);
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const segment = segments[i] ?? "";
      const match = /^(\d+\.\d+\.\d+\.\d+)$/.exec(segment);
      if (match && match[1]) return match[1];
    }
  } catch {
    // Version detection is best-effort; the engine still launches without it.
  }
  return null;
}

export function findBrowserExecutableInDir(
  dir: string,
  platform: string = process.platform ?? "win32",
  maxDepth = 4
): string | null {
  const preferredNames = platform === "win32"
    ? ["nyxium.exe", "chrome.exe"]
    : ["nyxium", "chrome", "chromium", "chrome.exe"];
  const found: Array<{ filePath: string; rank: number; depth: number }> = [];

  const walk = (currentDir: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries: Array<{ name: string; isFile(): boolean; isDirectory(): boolean }> = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const rank = preferredNames.indexOf(entry.name.toLowerCase());
      if (rank >= 0) found.push({ filePath: fullPath, rank, depth });
    }
  };

  walk(dir, 0);
  found.sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.filePath.length - b.filePath.length);
  return found[0]?.filePath ?? null;
}

function scanInstalledEngineEntries(stateDir: string, platform: string): InstalledEngineEntry[] {
  const engineRoot = path.join(stateDir, "Engine");
  if (!fs.existsSync(engineRoot)) return [];
  let entries: Array<{ name: string; isFile(): boolean; isDirectory(): boolean }> = [];
  try {
    entries = fs.readdirSync(engineRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const results: InstalledEngineEntry[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = path.join(engineRoot, entry.name);
    const executablePath = findBrowserExecutableInDir(dir, platform, 2);
    if (!executablePath) continue;
    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(dir).mtimeMs;
    } catch {
      mtimeMs = 0;
    }
    results.push({ folderName: entry.name, executablePath, mtimeMs });
  }
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results;
}

export function loadPreferredEnginePath(stateDir: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(stateDir, PREFERENCE_FILE_NAME), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const value = (parsed as Record<string, unknown>).preferredExecutablePath;
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

export function savePreferredEnginePath(stateDir: string, executablePath: string): void {
  fs.mkdirSync(stateDir, { recursive: true });
  const target = path.join(stateDir, PREFERENCE_FILE_NAME);
  const staging = `${target}.tmp-${randomSuffix()}`;
  const payload = JSON.stringify(
    {
      preferredExecutablePath: path.resolve(executablePath),
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
  fs.writeFileSync(staging, payload, "utf8");
  fs.renameSync(staging, target);
}

export function clearPreferredEnginePath(stateDir: string): void {
  try {
    fs.rmSync(path.join(stateDir, PREFERENCE_FILE_NAME), { force: true });
  } catch {
    // Missing preference file is already the desired state.
  }
}

export function resolveBrowserEngineStatus(opts: BrowserEngineLookupOptions): BrowserEngineCoreStatus {
  const platform = opts.platform ?? process.platform ?? "win32";
  const env = opts.env ?? process.env;
  const stateDir = opts.stateDir ?? defaultEngineStateDir(opts.repoRoot);
  const explicitPath = cleanPath(opts.explicitExecutablePath);
  const preferredRaw = loadPreferredEnginePath(stateDir);
  const preferredExisting = preferredRaw && fs.existsSync(preferredRaw) ? preferredRaw : null;
  const envPath = cleanPath(opts.envExecutablePath) ?? cleanPath(env.NYXIUM_BROWSER_EXE);
  const bundledPath = resolveBundledExecutablePath(opts.repoRoot, platform);
  const installedEntries = scanInstalledEngineEntries(stateDir, platform);
  const systemSeeds = getSystemBrowserSeeds(platform, env);

  interface Seed {
    label: string;
    launchPath: string;
    source: BrowserEngineSource;
    kind: BrowserEngineKind;
  }

  const seeds: Seed[] = [];
  const seenKeys = new Set<string>();
  const addSeed = (seed: Seed): void => {
    const key = pathKey(seed.launchPath, platform);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    seeds.push({ ...seed, launchPath: path.resolve(seed.launchPath) });
  };

  if (explicitPath) {
    addSeed({
      label: "Engine chỉ định",
      launchPath: explicitPath,
      source: "option",
      kind: kindFromExecutablePath(explicitPath),
    });
  }
  if (preferredExisting) {
    addSeed({
      label: "Engine đã chọn",
      launchPath: preferredExisting,
      source: "preferred",
      kind: kindFromExecutablePath(preferredExisting),
    });
  }
  if (envPath) {
    addSeed({
      label: "Engine từ NYXIUM_BROWSER_EXE",
      launchPath: envPath,
      source: "env",
      kind: kindFromExecutablePath(envPath),
    });
  }
  addSeed({
    label: "Nyxium Engine (bundled)",
    launchPath: bundledPath,
    source: "bundled",
    kind: "nyxium",
  });
  for (const installed of installedEntries) {
    addSeed({
      label: `Engine đã tải (${installed.folderName})`,
      launchPath: installed.executablePath,
      source: "installed",
      kind: kindFromExecutablePath(installed.executablePath),
    });
  }
  let firstSystemPath: string | null = null;
  for (const system of systemSeeds) {
    if (!fs.existsSync(system.launchPath)) continue;
    if (!firstSystemPath) firstSystemPath = path.resolve(system.launchPath);
    addSeed({
      label: system.label,
      launchPath: system.launchPath,
      source: "system",
      kind: system.kind,
    });
  }

  let activePath: string;
  let activeSource: BrowserEngineSource;
  if (explicitPath) {
    activePath = path.resolve(explicitPath);
    activeSource = "option";
  } else if (preferredExisting) {
    activePath = path.resolve(preferredExisting);
    activeSource = "preferred";
  } else if (envPath) {
    activePath = path.resolve(envPath);
    activeSource = "env";
  } else if (fs.existsSync(bundledPath)) {
    activePath = path.resolve(bundledPath);
    activeSource = "bundled";
  } else if (installedEntries[0]) {
    activePath = path.resolve(installedEntries[0].executablePath);
    activeSource = "installed";
  } else if (firstSystemPath) {
    activePath = firstSystemPath;
    activeSource = "system";
  } else {
    activePath = path.resolve(bundledPath);
    activeSource = "bundled";
  }

  const activeKey = pathKey(activePath, platform);
  const candidates: BrowserEngineCandidate[] = seeds.map((seed) => {
    const exists = fs.existsSync(seed.launchPath);
    return {
      id: `${seed.source}:${seed.launchPath}`,
      label: seed.label,
      path: seed.launchPath,
      source: seed.source,
      kind: seed.kind,
      exists,
      version: exists ? detectEngineVersion(seed.launchPath) : null,
      selectable: exists,
      active: pathKey(seed.launchPath, platform) === activeKey,
      recommended: seed.kind === "nyxium" && (seed.source === "bundled" || seed.source === "installed" || seed.source === "preferred"),
    };
  });

  const searchedPaths: string[] = [];
  const noteSearched = (value: string | null | undefined): void => {
    if (!value) return;
    if (!searchedPaths.includes(value)) searchedPaths.push(value);
  };
  noteSearched(explicitPath);
  noteSearched(preferredRaw);
  noteSearched(envPath);
  noteSearched(bundledPath);
  for (const installed of installedEntries) noteSearched(installed.executablePath);
  for (const system of systemSeeds) noteSearched(system.launchPath);

  const activeCandidate = candidates.find((candidate) => candidate.active);
  return {
    found: fs.existsSync(activePath),
    activePath,
    activeSource,
    activeKind: activeCandidate?.kind ?? kindFromExecutablePath(activePath),
    version: fs.existsSync(activePath) ? detectEngineVersion(activePath) : null,
    candidates,
    searchedPaths,
    preferredPath: preferredRaw,
    stateDir,
  };
}

export function resolveActiveBrowserExecutable(opts: BrowserEngineLookupOptions): string {
  const status = resolveBrowserEngineStatus(opts);
  if (status.activePath) return status.activePath;
  const platform = opts.platform ?? process.platform ?? "win32";
  return resolveBundledExecutablePath(opts.repoRoot, platform);
}

export function validateEngineDownloadUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Thiếu URL tải trình duyệt");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL tải trình duyệt không hợp lệ");
  }
  if (parsed.protocol === "https:") return parsed.toString();
  const isLoopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1" || parsed.hostname === "[::1]";
  if (parsed.protocol === "http:" && isLoopback) return parsed.toString();
  throw new Error("URL tải trình duyệt phải dùng https (chỉ cho phép http loopback để kiểm thử)");
}

export function isEngineAssetName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".zip")) return false;
  if (!lower.includes("nyxium")) return false;
  if (/(manager|core|cpp|sdk|headers|source|symbols)/.test(lower)) return false;
  if (/(ios|iphone|ipad|ipa|trollstore|macos|osx|darwin|linux|android)/.test(lower)) return false;
  return true;
}

function normalizeReleaseRepo(raw: string | undefined): string {
  const candidate = cleanPath(raw) ?? DEFAULT_ENGINE_RELEASE_REPO;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate) ? candidate : DEFAULT_ENGINE_RELEASE_REPO;
}

function deriveFileName(url: string): string {
  let raw = "nyxium-engine.zip";
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split("/").filter((part) => part.length > 0).pop();
    if (segment) raw = decodeURIComponent(segment);
  } catch {
    // Fall back to a generic archive name.
  }
  const safe = safeFileSegment(raw);
  return safe.toLowerCase().endsWith(".zip") ? safe : `${safe}.zip`;
}

function emptyReleaseInfo(repo: string, message: string): BrowserEngineReleaseInfo {
  return {
    source: "github",
    repo,
    releasesUrl: `https://github.com/${repo}/releases`,
    tag: null,
    publishedAt: null,
    asset: null,
    assets: [],
    message,
    checkedAt: new Date().toISOString(),
  };
}

export function parseGithubReleasePayload(payload: unknown, repo: string): BrowserEngineReleaseInfo {
  const obj = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  const tag = typeof obj.tag_name === "string" && obj.tag_name.trim().length > 0 ? obj.tag_name.trim() : null;
  const publishedAt = typeof obj.published_at === "string" ? obj.published_at : null;
  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const assets: BrowserEngineReleaseAsset[] = [];
  for (const item of rawAssets) {
    if (typeof item !== "object" || item === null) continue;
    const assetObj = item as Record<string, unknown>;
    if (typeof assetObj.name !== "string" || typeof assetObj.browser_download_url !== "string") continue;
    assets.push({
      name: assetObj.name,
      sizeBytes: typeof assetObj.size === "number" && Number.isFinite(assetObj.size) ? assetObj.size : null,
      downloadUrl: assetObj.browser_download_url,
    });
  }
  const asset = assets.find((entry) => isEngineAssetName(entry.name)) ?? null;
  let message: string | null = null;
  if (!asset) {
    message = tag
      ? `Bản phát hành ${tag} chưa có gói engine Windows (.zip). Bạn có thể dán URL gói zip bên dưới.`
      : "Bản phát hành hiện tại chưa có gói engine Windows (.zip). Bạn có thể dán URL gói zip bên dưới.";
  }
  return {
    source: "github",
    repo,
    releasesUrl: `https://github.com/${repo}/releases`,
    tag,
    publishedAt,
    asset,
    assets,
    message,
    checkedAt: new Date().toISOString(),
  };
}

function parseGithubReleaseListPayload(payload: unknown, repo: string): BrowserEngineReleaseInfo {
  const list = Array.isArray(payload) ? payload : typeof payload === "object" && payload !== null ? [payload] : [];
  if (list.length === 0) {
    return emptyReleaseInfo(repo, "Repository chưa có bản phát hành nào trên GitHub Releases.");
  }
  let first: BrowserEngineReleaseInfo | null = null;
  for (const item of list) {
    const parsed = parseGithubReleasePayload(item, repo);
    if (!first) first = parsed;
    if (parsed.asset) return parsed;
  }
  return first ?? emptyReleaseInfo(repo, "Repository chưa có bản phát hành nào trên GitHub Releases.");
}

function buildChildEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...extra };
}

function runExecFile(
  command: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; timeoutMs: number; windowsHide: boolean }
): Promise<void> {
  return new Promise((resolve, reject) => {
    childProcess.execFile(
      command,
      args,
      { env: options.env, timeout: options.timeoutMs, windowsHide: options.windowsHide },
      (error, _stdout, stderr) => {
        if (error) {
          const detail = (stderr ?? "").trim() || error.message;
          reject(new Error(detail));
          return;
        }
        resolve();
      }
    );
  });
}

async function extractZipArchive(zipPath: string, destDir: string, platform: string): Promise<void> {
  if (platform === "win32") {
    const script = [
      "$ErrorActionPreference='Stop'",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      "$src=$env:NYXIUM_ZIP_SRC",
      "$dst=$env:NYXIUM_ZIP_DST",
      "$zip=[System.IO.Compression.ZipFile]::OpenRead($src)",
      "try {",
      "  $root=[System.IO.Path]::GetFullPath($dst)",
      "  if (-not $root.EndsWith([System.IO.Path]::DirectorySeparatorChar)) { $root += [System.IO.Path]::DirectorySeparatorChar }",
      "  foreach ($entry in $zip.Entries) {",
      "    $target=[System.IO.Path]::GetFullPath((Join-Path $root $entry.FullName))",
      "    if (-not $target.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) { throw ('Unsafe zip entry: ' + $entry.FullName) }",
      "  }",
      "} finally { $zip.Dispose() }",
      "[System.IO.Compression.ZipFile]::ExtractToDirectory($src, $dst)",
    ].join("; ");
    try {
      await runExecFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        {
          env: buildChildEnv({ NYXIUM_ZIP_SRC: zipPath, NYXIUM_ZIP_DST: destDir }),
          timeoutMs: 300_000,
          windowsHide: true,
        }
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Giải nén gói engine thất bại: ${detail}`);
    }
    return;
  }
  try {
    await runExecFile("unzip", ["-q", "-o", zipPath, "-d", destDir], {
      env: process.env,
      timeoutMs: 300_000,
      windowsHide: true,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Giải nén gói engine thất bại: ${detail}`);
  }
}

export class BrowserEngineService {
  private readonly repoRoot: string;
  private readonly stateDir: string;
  private readonly explicitExecutablePath: string | undefined;
  private readonly envExecutablePath: string | undefined;
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: string;
  private readonly fetchImpl: typeof fetch;
  private readonly repo: string;
  private readonly directDownloadUrl: string | null;
  private readonly onEngineChanged: ((executablePath: string) => void) | undefined;
  private readonly releasesListUrl: string;

  private progress: BrowserEngineDownloadProgress = emptyProgress();
  private downloadInFlight = false;
  private activeDownloadPromise: Promise<void> | null = null;
  private releaseCache: { info: BrowserEngineReleaseInfo; fetchedAtMs: number } | null = null;

  constructor(opts: BrowserEngineServiceOptions) {
    this.repoRoot = opts.repoRoot;
    this.stateDir = opts.stateDir;
    this.explicitExecutablePath = opts.explicitExecutablePath;
    this.envExecutablePath = opts.envExecutablePath;
    this.env = opts.env ?? process.env;
    this.platform = opts.platform ?? process.platform ?? "win32";
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.repo = normalizeReleaseRepo(opts.releaseRepo ?? this.env.NYXIUM_RELEASE_REPO);
    this.directDownloadUrl = cleanPath(opts.defaultDownloadUrl ?? this.env.NYXIUM_ENGINE_DOWNLOAD_URL);
    this.onEngineChanged = opts.onEngineChanged;
    this.releasesListUrl = `https://api.github.com/repos/${this.repo}/releases?per_page=20`;
  }

  private lookupOptions(): BrowserEngineLookupOptions {
    return {
      repoRoot: this.repoRoot,
      stateDir: this.stateDir,
      explicitExecutablePath: this.explicitExecutablePath,
      envExecutablePath: this.envExecutablePath,
      env: this.env,
      platform: this.platform,
    };
  }

  getActiveExecutablePath(): string {
    return resolveActiveBrowserExecutable(this.lookupOptions());
  }

  getDownloadProgress(): BrowserEngineDownloadProgress {
    return { ...this.progress };
  }

  getStatus(): BrowserEngineStatus {
    const base = resolveBrowserEngineStatus(this.lookupOptions());
    return {
      ...base,
      download: this.getDownloadProgress(),
      release: {
        repo: this.repo,
        releasesUrl: `https://github.com/${this.repo}/releases`,
      },
    };
  }

  selectCandidate(candidateId: string): BrowserEngineStatus {
    const current = this.getStatus();
    const candidate = current.candidates.find((entry) => entry.id === candidateId);
    if (!candidate) throw new Error("Không tìm thấy ứng viên trình duyệt hợp lệ");
    if (!candidate.exists) throw new Error("Tệp thực thi trình duyệt không tồn tại trên máy");
    savePreferredEnginePath(this.stateDir, candidate.path);
    const next = this.getStatus();
    if (next.activePath) this.onEngineChanged?.(next.activePath);
    return next;
  }

  clearPreference(): BrowserEngineStatus {
    clearPreferredEnginePath(this.stateDir);
    const next = this.getStatus();
    if (next.activePath) this.onEngineChanged?.(next.activePath);
    return next;
  }

  private githubHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "NyxiumManager/1.1",
    };
    const token = cleanPath(this.env.GITHUB_TOKEN) ?? cleanPath(this.env.GH_TOKEN);
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  async getLatestRelease(options: { refresh?: boolean } = {}): Promise<BrowserEngineReleaseInfo> {
    if (!options.refresh && this.releaseCache && Date.now() - this.releaseCache.fetchedAtMs < RELEASE_CACHE_TTL_MS) {
      return this.releaseCache.info;
    }
    let info: BrowserEngineReleaseInfo;
    if (this.directDownloadUrl) {
      const validatedUrl = validateEngineDownloadUrl(this.directDownloadUrl);
      const fileName = deriveFileName(validatedUrl);
      info = {
        source: "direct",
        repo: this.repo,
        releasesUrl: `https://github.com/${this.repo}/releases`,
        tag: null,
        publishedAt: null,
        asset: { name: fileName, sizeBytes: null, downloadUrl: validatedUrl },
        assets: [{ name: fileName, sizeBytes: null, downloadUrl: validatedUrl }],
        message: "Đang dùng URL tải engine cấu hình sẵn (NYXIUM_ENGINE_DOWNLOAD_URL).",
        checkedAt: new Date().toISOString(),
      };
    } else {
      const response = await this.fetchImpl(this.releasesListUrl, { headers: this.githubHeaders() });
      if (response.status === 404) {
        info = emptyReleaseInfo(this.repo, "Repository chưa có bản phát hành nào trên GitHub Releases.");
      } else if (!response.ok) {
        throw new Error(`GitHub Releases trả về HTTP ${response.status}`);
      } else {
        const payload: unknown = await response.json();
        info = parseGithubReleaseListPayload(payload, this.repo);
      }
    }
    this.releaseCache = { info, fetchedAtMs: Date.now() };
    return info;
  }

  private async resolveDownloadSource(rawUrl?: string): Promise<EngineDownloadSource> {
    const explicit = cleanPath(rawUrl);
    if (explicit) {
      const url = validateEngineDownloadUrl(explicit);
      const fileName = deriveFileName(url);
      const baseLabel = fileName.replace(/\.zip$/i, "");
      return { url, fileName, installLabel: `${safeFileSegment(baseLabel)}-${Date.now()}` };
    }
    const latest = await this.getLatestRelease({ refresh: true });
    if (!latest.asset) {
      throw new Error(latest.message ?? "Chưa có gói engine để tải.");
    }
    const url = validateEngineDownloadUrl(latest.asset.downloadUrl);
    const labelSource = latest.tag && latest.tag.trim().length > 0
      ? latest.tag
      : latest.asset.name.replace(/\.zip$/i, "");
    return { url, fileName: latest.asset.name, installLabel: safeFileSegment(labelSource) };
  }

  async startDownload(request: { url?: string } = {}): Promise<BrowserEngineDownloadProgress> {
    if (this.downloadInFlight) {
      throw new Error("Đang có tiến trình tải trình duyệt khác, vui lòng chờ hoàn tất");
    }
    this.downloadInFlight = true;
    try {
      const source = await this.resolveDownloadSource(request.url);
      this.progress = {
        inProgress: true,
        fileName: source.fileName,
        receivedBytes: 0,
        totalBytes: null,
        phase: "resolving",
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      };
      this.activeDownloadPromise = this.runDownload(source);
      void this.activeDownloadPromise;
      return this.getDownloadProgress();
    } catch (err) {
      this.downloadInFlight = false;
      throw err;
    }
  }

  async waitForActiveDownload(): Promise<BrowserEngineDownloadProgress> {
    if (this.activeDownloadPromise) await this.activeDownloadPromise;
    return this.getDownloadProgress();
  }

  private async runDownload(source: EngineDownloadSource): Promise<void> {
    let tempZip: string | null = null;
    let stagingDir: string | null = null;
    let installedDir: string | null = null;
    try {
      this.progress.phase = "downloading";
      const response = await this.fetchImpl(source.url, {
        headers: {
          "User-Agent": "NyxiumManager/1.1",
          Accept: "application/zip, application/octet-stream, */*",
        },
        redirect: "follow",
      });
      if (!response.ok) {
        throw new Error(`Máy chủ tải trả về HTTP ${response.status}`);
      }
      const contentLength = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(contentLength) && contentLength > 0) {
        this.progress.totalBytes = contentLength;
      }
      const downloadsDir = path.join(this.stateDir, "Engine", ".downloads");
      fs.mkdirSync(downloadsDir, { recursive: true });
      tempZip = path.join(downloadsDir, `engine-${Date.now()}-${randomSuffix()}.zip`);
      const body = response.body;
      if (!body) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > MAX_ENGINE_ARCHIVE_BYTES) {
          throw new Error("Gói engine vượt quá dung lượng cho phép (1500 MB)");
        }
        fs.writeFileSync(tempZip, bytes);
        this.progress.receivedBytes = bytes.byteLength;
      } else {
        const reader = body.getReader();
        const fd = fs.openSync(tempZip, "w");
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (!chunk.value || chunk.value.byteLength === 0) continue;
            const nextTotal = this.progress.receivedBytes + chunk.value.byteLength;
            if (nextTotal > MAX_ENGINE_ARCHIVE_BYTES) {
              try {
                await reader.cancel();
              } catch {
                // Reader may already be closed.
              }
              throw new Error("Gói engine vượt quá dung lượng cho phép (1500 MB)");
            }
            fs.writeSync(fd, chunk.value);
            this.progress.receivedBytes = nextTotal;
          }
        } finally {
          fs.closeSync(fd);
        }
      }
      if (this.progress.receivedBytes === 0) {
        throw new Error("Tệp tải về rỗng");
      }

      this.progress.phase = "extracting";
      const engineRoot = path.join(this.stateDir, "Engine");
      fs.mkdirSync(engineRoot, { recursive: true });
      stagingDir = path.join(engineRoot, `.staging-${randomSuffix()}`);
      fs.mkdirSync(stagingDir, { recursive: true });
      await extractZipArchive(tempZip, stagingDir, this.platform);
      const extractedExe = findBrowserExecutableInDir(stagingDir, this.platform);
      if (!extractedExe) {
        throw new Error("Gói tải về không chứa tệp thực thi nyxium.exe / chrome.exe");
      }

      this.progress.phase = "installing";
      const relativeExe = path.relative(stagingDir, extractedExe);
      let finalDir = path.join(engineRoot, source.installLabel);
      if (fs.existsSync(finalDir)) finalDir = `${finalDir}-${Date.now()}`;
      fs.renameSync(stagingDir, finalDir);
      installedDir = finalDir;
      stagingDir = null;
      const installedExe = path.join(finalDir, relativeExe);
      savePreferredEnginePath(this.stateDir, installedExe);
      this.onEngineChanged?.(installedExe);
      installedDir = null;
      this.progress = {
        ...this.progress,
        inProgress: false,
        phase: "done",
        error: null,
        finishedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (installedDir) {
        try {
          fs.rmSync(installedDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup of partial install.
        }
      }
      const message = err instanceof Error ? err.message : "Tải trình duyệt thất bại";
      this.progress = {
        ...this.progress,
        inProgress: false,
        phase: "error",
        error: message,
        finishedAt: new Date().toISOString(),
      };
    } finally {
      if (stagingDir) {
        try {
          fs.rmSync(stagingDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup of extraction staging.
        }
      }
      if (tempZip) {
        try {
          fs.rmSync(tempZip, { force: true });
        } catch {
          // Best-effort cleanup of archive download.
        }
      }
      this.downloadInFlight = false;
    }
  }
}
