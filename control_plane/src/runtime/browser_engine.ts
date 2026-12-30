import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { patchNyxiumEngineRuntimeLeak } from "./engine_binary_patcher";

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
  folderName: string | null;
  installedTag: string | null;
  selectable: boolean;
  active: boolean;
  recommended: boolean;
  removable: boolean;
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
  sha256: string | null;
}

export interface BrowserEngineReleaseItem {
  tag: string;
  name: string;
  publishedAt: string | null;
  releaseUrl: string | null;
  notes: string | null;
  prerelease: boolean;
  checksumsUrl: string | null;
  asset: BrowserEngineReleaseAsset;
  engineAssets: BrowserEngineReleaseAsset[];
  chromiumVersion: string | null;
  isLatest: boolean;
  installed: boolean;
  installedFolderName: string | null;
}

export interface BrowserEngineReleasesCatalog {
  source: "github" | "direct";
  repo: string;
  releasesUrl: string;
  latestTag: string | null;
  releases: BrowserEngineReleaseItem[];
  message: string | null;
  checkedAt: string;
}

export interface BrowserEngineReleaseInfo {
  source: "github" | "direct";
  repo: string;
  releasesUrl: string;
  releaseUrl: string | null;
  tag: string | null;
  publishedAt: string | null;
  notes: string | null;
  checksumsUrl: string | null;
  asset: BrowserEngineReleaseAsset | null;
  assets: BrowserEngineReleaseAsset[];
  releases?: BrowserEngineReleaseItem[];
  message: string | null;
  checkedAt: string;
}

export interface BrowserEngineCoreStatus {
  found: boolean;
  activePath: string | null;
  activeSource: BrowserEngineSource | null;
  activeKind: BrowserEngineKind | null;
  version: string | null;
  installedTag: string | null;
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
  folderPath: string;
  executablePath: string;
  installedTag: string | null;
  mtimeMs: number;
}

interface InstalledEngineMeta {
  releaseTag: string | null;
  assetName: string | null;
  sha256: string | null;
  installedAt: string;
}

interface EngineDownloadSource {
  url: string;
  fileName: string;
  installLabel: string;
  releaseTag: string | null;
  checksumsUrl: string | null;
}

export class EngineConflictError extends Error {
  readonly code = "CONFLICT";
  constructor(message: string) {
    super(message);
    this.name = "EngineConflictError";
  }
}

export const DEFAULT_ENGINE_RELEASE_REPO = "Thanhh2615/nyxium-browser";
const MAX_ENGINE_ARCHIVE_BYTES = 1500 * 1024 * 1024;
const RELEASE_CACHE_TTL_MS = 120_000;
const MAX_RELEASE_PAGES = 10;
const PREFERENCE_FILE_NAME = "engine_preference.json";
const ENGINE_META_FILE_NAME = ".nyxium-engine-meta.json";
const MAX_RELEASE_NOTES_CHARS = 4000;

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match || !match[1] || !match[2]) continue;
    const rawName = match[2].trim().replace(/^\.\/+/, "");
    const fileName = basenameOf(rawName);
    if (fileName) {
      map.set(fileName, match[1].toLowerCase());
    }
  }
  return map;
}

export function lookupSha256Sum(checksumMap: ReadonlyMap<string, string>, fileName: string): string | null {
  const direct = checksumMap.get(fileName);
  if (direct) return direct;
  const targetLower = fileName.toLowerCase();
  for (const [key, hash] of checksumMap.entries()) {
    if (key.toLowerCase() === targetLower) return hash;
  }
  return null;
}

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function inferReleaseTagFromFolder(folderName: string): string | null {
  const match = /^(v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)(?:-\d{10,})?$/i.exec(folderName.trim());
  if (!match || !match[1]) return null;
  return match[1].startsWith("v") || match[1].startsWith("V") ? `v${match[1].slice(1)}` : `v${match[1]}`;
}

function readInstalledEngineMeta(dir: string): InstalledEngineMeta | null {
  try {
    const raw = fs.readFileSync(path.join(dir, ENGINE_META_FILE_NAME), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    return {
      releaseTag: typeof obj.releaseTag === "string" && obj.releaseTag.trim().length > 0 ? obj.releaseTag.trim() : null,
      assetName: typeof obj.assetName === "string" && obj.assetName.trim().length > 0 ? obj.assetName.trim() : null,
      sha256: typeof obj.sha256 === "string" && obj.sha256.trim().length > 0 ? obj.sha256.trim().toLowerCase() : null,
      installedAt: typeof obj.installedAt === "string" ? obj.installedAt : "",
    };
  } catch {
    return null;
  }
}

function writeInstalledEngineMeta(dir: string, meta: InstalledEngineMeta): void {
  const target = path.join(dir, ENGINE_META_FILE_NAME);
  const staging = `${target}.tmp-${randomSuffix()}`;
  fs.writeFileSync(staging, JSON.stringify(meta, null, 2), "utf8");
  fs.renameSync(staging, target);
}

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

export function cleanPath(value: string | undefined | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function randomSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(16).slice(2, 10)}`;
}

export function safeFileSegment(raw: string, fallbackPrefix = "engine"): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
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
    const meta = readInstalledEngineMeta(dir);
    const installedTag = meta?.releaseTag ?? inferReleaseTagFromFolder(entry.name);
    results.push({ folderName: entry.name, folderPath: dir, executablePath, installedTag, mtimeMs });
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
    folderName: string | null;
    installedTag: string | null;
  }

  const installedByKey = new Map<string, InstalledEngineEntry>();
  for (const installed of installedEntries) {
    installedByKey.set(pathKey(installed.executablePath, platform), installed);
  }
  const bundledKey = pathKey(bundledPath, platform);

  const seeds: Seed[] = [];
  const seenKeys = new Set<string>();
  const addSeed = (seed: Seed): void => {
    const key = pathKey(seed.launchPath, platform);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    seeds.push({ ...seed, launchPath: path.resolve(seed.launchPath) });
  };

  if (explicitPath) {
    const matchedInstalled = installedByKey.get(pathKey(explicitPath, platform));
    addSeed({
      label: "Engine chỉ định",
      launchPath: explicitPath,
      source: "option",
      kind: kindFromExecutablePath(explicitPath),
      folderName: matchedInstalled?.folderName ?? null,
      installedTag: matchedInstalled?.installedTag ?? null,
    });
  }
  if (preferredExisting) {
    const prefKey = pathKey(preferredExisting, platform);
    const matchedInstalled = installedByKey.get(prefKey);
    const prefLabel = matchedInstalled
      ? `Nyxium Engine đã tải (${matchedInstalled.installedTag ?? matchedInstalled.folderName})`
      : prefKey === bundledKey
        ? "Nyxium Engine (bundled)"
        : "Engine đã chọn";
    addSeed({
      label: prefLabel,
      launchPath: preferredExisting,
      source: "preferred",
      kind: kindFromExecutablePath(preferredExisting),
      folderName: matchedInstalled?.folderName ?? null,
      installedTag: matchedInstalled?.installedTag ?? null,
    });
  }
  if (envPath) {
    const matchedInstalled = installedByKey.get(pathKey(envPath, platform));
    addSeed({
      label: "Engine từ NYXIUM_BROWSER_EXE",
      launchPath: envPath,
      source: "env",
      kind: kindFromExecutablePath(envPath),
      folderName: matchedInstalled?.folderName ?? null,
      installedTag: matchedInstalled?.installedTag ?? null,
    });
  }
  const bundledExists = fs.existsSync(bundledPath);
  const hasAnyOtherNyxiumEngine =
    installedEntries.length > 0 ||
    preferredExisting !== null ||
    explicitPath !== null ||
    envPath !== null;
  if (bundledExists || !hasAnyOtherNyxiumEngine) {
    addSeed({
      label: "Nyxium Engine (bundled)",
      launchPath: bundledPath,
      source: "bundled",
      kind: "nyxium",
      folderName: null,
      installedTag: null,
    });
  }
  for (const installed of installedEntries) {
    addSeed({
      label: `Nyxium Engine đã tải (${installed.installedTag ?? installed.folderName})`,
      launchPath: installed.executablePath,
      source: "installed",
      kind: kindFromExecutablePath(installed.executablePath),
      folderName: installed.folderName,
      installedTag: installed.installedTag,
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
      folderName: null,
      installedTag: null,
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
    const active = pathKey(seed.launchPath, platform) === activeKey;
    return {
      id: `${seed.source}:${seed.launchPath}`,
      label: seed.label,
      path: seed.launchPath,
      source: seed.source,
      kind: seed.kind,
      exists,
      version: exists ? detectEngineVersion(seed.launchPath) : null,
      folderName: seed.folderName,
      installedTag: seed.installedTag,
      selectable: exists,
      active,
      recommended:
        exists &&
        seed.kind === "nyxium" &&
        (seed.source === "bundled" || seed.source === "installed" || seed.source === "preferred"),
      removable: seed.folderName !== null && !active,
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
    installedTag: activeCandidate?.installedTag ?? null,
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
  if (/(manager|core|cpp|sdk|headers|source|symbols|controlplane|control-plane)/.test(lower)) return false;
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
    releaseUrl: null,
    tag: null,
    publishedAt: null,
    notes: null,
    checksumsUrl: null,
    asset: null,
    assets: [],
    releases: [],
    message,
    checkedAt: new Date().toISOString(),
  };
}

export function inferChromiumVersionFromRelease(
  assetName: string,
  releaseName?: string | null,
  notes?: string | null
): string | null {
  for (const text of [assetName, releaseName ?? "", notes ?? ""]) {
    if (!text) continue;
    const full = text.match(/\b(1\d{2}\.\d+\.\d+\.\d+)\b/);
    if (full?.[1]) return full[1];
  }
  for (const text of [assetName, releaseName ?? ""]) {
    if (!text) continue;
    const major = text.match(/\b(?:chromium|chrome)[-_ /]?(1\d{2})\b/i);
    if (major?.[1]) return major[1];
  }
  return null;
}

function normalizeTagKey(tag: string): string {
  return tag.trim().toLowerCase().replace(/^v/, "");
}

export function parseGithubReleasePayload(payload: unknown, repo: string): BrowserEngineReleaseInfo {
  const obj = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  const tag = typeof obj.tag_name === "string" && obj.tag_name.trim().length > 0 ? obj.tag_name.trim() : null;
  const publishedAt = typeof obj.published_at === "string" ? obj.published_at : null;
  const releaseUrl = typeof obj.html_url === "string" && obj.html_url.trim().length > 0 ? obj.html_url.trim() : null;
  const rawBody = typeof obj.body === "string" ? obj.body.trim() : "";
  const notes = rawBody.length > 0 ? rawBody.slice(0, MAX_RELEASE_NOTES_CHARS) : null;
  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const assets: BrowserEngineReleaseAsset[] = [];
  let checksumsUrl: string | null = null;
  for (const item of rawAssets) {
    if (typeof item !== "object" || item === null) continue;
    const assetObj = item as Record<string, unknown>;
    if (typeof assetObj.name !== "string" || typeof assetObj.browser_download_url !== "string") continue;
    if (assetObj.name.toLowerCase() === "sha256sums.txt") {
      checksumsUrl = assetObj.browser_download_url;
    }
    assets.push({
      name: assetObj.name,
      sizeBytes: typeof assetObj.size === "number" && Number.isFinite(assetObj.size) ? assetObj.size : null,
      downloadUrl: assetObj.browser_download_url,
      sha256: null,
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
    releaseUrl,
    tag,
    publishedAt,
    notes,
    checksumsUrl,
    asset,
    assets,
    releases: [],
    message,
    checkedAt: new Date().toISOString(),
  };
}

export function parseGithubEngineReleasesPayload(payload: unknown, repo: string): BrowserEngineReleaseItem[] {
  const list = Array.isArray(payload) ? payload : typeof payload === "object" && payload !== null ? [payload] : [];
  const items: BrowserEngineReleaseItem[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const obj = raw as Record<string, unknown>;
    if (obj.draft === true) continue;
    const parsed = parseGithubReleasePayload(raw, repo);
    if (!parsed.tag) continue;
    const engineAssets = parsed.assets.filter((entry) => isEngineAssetName(entry.name));
    if (engineAssets.length === 0) continue;
    const primaryAsset = engineAssets[0] as BrowserEngineReleaseAsset;
    const releaseName =
      typeof obj.name === "string" && obj.name.trim().length > 0 ? obj.name.trim() : parsed.tag;
    items.push({
      tag: parsed.tag,
      name: releaseName,
      publishedAt: parsed.publishedAt,
      releaseUrl: parsed.releaseUrl,
      notes: parsed.notes,
      prerelease: obj.prerelease === true,
      checksumsUrl: parsed.checksumsUrl,
      asset: primaryAsset,
      engineAssets,
      chromiumVersion: inferChromiumVersionFromRelease(primaryAsset.name, releaseName, parsed.notes),
      isLatest: false,
      installed: false,
      installedFolderName: null,
    });
  }
  const latestStable = items.find((entry) => !entry.prerelease) ?? items[0];
  if (latestStable) latestStable.isLatest = true;
  return items;
}

function parseGithubReleaseListPayload(payload: unknown, repo: string): BrowserEngineReleaseInfo {
  const list = Array.isArray(payload) ? payload : typeof payload === "object" && payload !== null ? [payload] : [];
  if (list.length === 0) {
    return emptyReleaseInfo(repo, "Repository chưa có bản phát hành nào trên GitHub Releases.");
  }
  const available = parseGithubEngineReleasesPayload(list, repo);
  let first: BrowserEngineReleaseInfo | null = null;
  let picked: BrowserEngineReleaseInfo | null = null;
  for (const item of list) {
    const obj = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
    if (obj.draft === true) continue;
    const parsed = parseGithubReleasePayload(item, repo);
    if (!first) first = parsed;
    if (parsed.asset && obj.prerelease !== true) {
      picked = parsed;
      break;
    }
    if (!picked && parsed.asset) {
      picked = parsed;
    }
  }
  const chosen = picked ?? first ?? emptyReleaseInfo(repo, "Repository chưa có bản phát hành nào trên GitHub Releases.");
  return { ...chosen, releases: available };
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

export async function extractZipArchive(zipPath: string, destDir: string, platform: string): Promise<void> {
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
    const listed = await new Promise<string>((resolve, reject) => {
      childProcess.execFile(
        "unzip",
        ["-Z1", zipPath],
        { env: process.env, timeout: 30_000, windowsHide: true },
        (error, stdout, stderr) => {
          if (error) {
            reject(new Error((stderr ?? "").trim() || error.message));
            return;
          }
          resolve(stdout);
        }
      );
    });
    for (const rawLine of listed.split(/\r?\n/)) {
      const entry = rawLine.trim();
      if (!entry) continue;
      if (
        entry.startsWith("/") ||
        entry.startsWith("\\") ||
        /^[A-Za-z]:/.test(entry) ||
        entry.split(/[\\/]+/).includes("..")
      ) {
        throw new Error(`Unsafe zip entry: ${entry}`);
      }
    }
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
    this.releasesListUrl = `https://api.github.com/repos/${this.repo}/releases?per_page=100`;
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

  removeInstalledEngine(folderName: string): BrowserEngineStatus {
    const trimmed = typeof folderName === "string" ? folderName.trim() : "";
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(trimmed) || trimmed.includes("..")) {
      throw new Error("Tên thư mục engine không hợp lệ");
    }
    const engineRoot = path.resolve(this.stateDir, "Engine");
    const targetDir = path.resolve(engineRoot, trimmed);
    const normalizedRoot = `${pathKey(engineRoot, this.platform)}${this.platform === "win32" ? "\\" : path.sep}`;
    const normalizedTarget = pathKey(targetDir, this.platform);
    if (!normalizedTarget.startsWith(normalizedRoot)) {
      throw new Error("Tên thư mục engine không hợp lệ");
    }
    if (!fs.existsSync(targetDir)) {
      throw new Error("Không tìm thấy phiên bản trình duyệt đã tải cần xóa");
    }
    const current = this.getStatus();
    const targetPrefix = `${normalizedTarget}${this.platform === "win32" ? "\\" : path.sep}`;
    const activeKey = current.activePath ? pathKey(current.activePath, this.platform) : "";
    if (activeKey === normalizedTarget || activeKey.startsWith(targetPrefix)) {
      throw new EngineConflictError(
        "Không thể xóa trình duyệt đang được sử dụng. Hãy chuyển sang bản khác trước."
      );
    }
    const preferredKey = current.preferredPath ? pathKey(current.preferredPath, this.platform) : "";
    if (preferredKey === normalizedTarget || preferredKey.startsWith(targetPrefix)) {
      clearPreferredEnginePath(this.stateDir);
    }
    fs.rmSync(targetDir, { recursive: true, force: true });
    return this.getStatus();
  }

  getReleaseRepo(): string {
    return this.repo;
  }

  getStateDir(): string {
    return this.stateDir;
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

  private annotateInstalledReleases(
    releases: readonly BrowserEngineReleaseItem[]
  ): BrowserEngineReleaseItem[] {
    const installed = scanInstalledEngineEntries(this.stateDir, this.platform);
    const byTag = new Map<string, InstalledEngineEntry>();
    for (const entry of installed) {
      if (entry.installedTag) {
        const key = normalizeTagKey(entry.installedTag);
        if (!byTag.has(key)) byTag.set(key, entry);
      }
      const folderKey = normalizeTagKey(entry.folderName);
      if (!byTag.has(folderKey)) byTag.set(folderKey, entry);
    }
    return releases.map((item) => {
      const match = byTag.get(normalizeTagKey(item.tag));
      return {
        ...item,
        installed: Boolean(match),
        installedFolderName: match?.folderName ?? null,
      };
    });
  }

  private async fetchGithubReleaseList(): Promise<unknown[]> {
    const releases: unknown[] = [];
    const headers = this.githubHeaders();
    const signal = AbortSignal.timeout(15_000);
    for (let page = 1; page <= MAX_RELEASE_PAGES; page += 1) {
      const url = page === 1 ? this.releasesListUrl : `${this.releasesListUrl}&page=${page}`;
      const response = await this.fetchImpl(url, { headers, signal });
      if (page === 1 && response.status === 404) return [];
      if (!response.ok) throw new Error(`GitHub Releases trả về HTTP ${response.status}`);
      const payload: unknown = await response.json();
      if (page === 1 && typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
        return [payload];
      }
      if (!Array.isArray(payload)) throw new Error("GitHub Releases trả về danh sách không hợp lệ.");
      releases.push(...payload);
      if (!/;\s*rel="next"(?:\s*,|\s*$)/i.test(response.headers.get("link") ?? "")) return releases;
    }
    throw new Error("Danh sách GitHub Releases vượt quá giới hạn tải tự động.");
  }

  async getLatestRelease(options: { refresh?: boolean } = {}): Promise<BrowserEngineReleaseInfo> {
    if (!options.refresh && this.releaseCache && Date.now() - this.releaseCache.fetchedAtMs < RELEASE_CACHE_TTL_MS) {
      const cached = this.releaseCache.info;
      return {
        ...cached,
        releases: this.annotateInstalledReleases(cached.releases ?? []),
      };
    }
    let info: BrowserEngineReleaseInfo;
    if (this.directDownloadUrl) {
      const validatedUrl = validateEngineDownloadUrl(this.directDownloadUrl);
      const fileName = deriveFileName(validatedUrl);
      const directAsset: BrowserEngineReleaseAsset = {
        name: fileName,
        sizeBytes: null,
        downloadUrl: validatedUrl,
        sha256: null,
      };
      const directItem: BrowserEngineReleaseItem = {
        tag: "direct",
        name: fileName,
        publishedAt: null,
        releaseUrl: null,
        notes: null,
        prerelease: false,
        checksumsUrl: null,
        asset: directAsset,
        engineAssets: [directAsset],
        chromiumVersion: inferChromiumVersionFromRelease(fileName),
        isLatest: true,
        installed: false,
        installedFolderName: null,
      };
      info = {
        source: "direct",
        repo: this.repo,
        releasesUrl: `https://github.com/${this.repo}/releases`,
        releaseUrl: null,
        tag: null,
        publishedAt: null,
        notes: null,
        checksumsUrl: null,
        asset: directAsset,
        assets: [directAsset],
        releases: [directItem],
        message: "Đang dùng URL tải engine cấu hình sẵn (NYXIUM_ENGINE_DOWNLOAD_URL).",
        checkedAt: new Date().toISOString(),
      };
    } else {
      info = parseGithubReleaseListPayload(await this.fetchGithubReleaseList(), this.repo);
    }
    this.releaseCache = { info, fetchedAtMs: Date.now() };
    return {
      ...info,
      releases: this.annotateInstalledReleases(info.releases ?? []),
    };
  }

  async getAvailableReleases(options: { refresh?: boolean } = {}): Promise<BrowserEngineReleasesCatalog> {
    const info = await this.getLatestRelease(options);
    const releases = info.releases ?? [];
    const latest = releases.find((item) => item.isLatest) ?? releases[0] ?? null;
    return {
      source: info.source,
      repo: info.repo,
      releasesUrl: info.releasesUrl,
      latestTag: latest?.tag ?? info.tag,
      releases,
      message: releases.length > 0 ? null : info.message,
      checkedAt: info.checkedAt,
    };
  }

  private async resolveDownloadSource(request: {
    url?: string;
    tag?: string;
    assetName?: string;
  } = {}): Promise<EngineDownloadSource> {
    const explicit = cleanPath(request.url);
    if (explicit) {
      const url = validateEngineDownloadUrl(explicit);
      const fileName = deriveFileName(url);
      const baseLabel = fileName.replace(/\.zip$/i, "");
      return {
        url,
        fileName,
        installLabel: `${safeFileSegment(baseLabel)}-${Date.now()}`,
        releaseTag: null,
        checksumsUrl: null,
      };
    }

    const requestedTag = cleanPath(request.tag);
    const requestedAsset = cleanPath(request.assetName);
    if (requestedTag) {
      const catalog = await this.getAvailableReleases({ refresh: true });
      const targetKey = normalizeTagKey(requestedTag);
      const matchedRelease = catalog.releases.find(
        (item) => normalizeTagKey(item.tag) === targetKey
      );
      if (!matchedRelease) {
        throw new Error(`Không tìm thấy bản build engine "${requestedTag}" trên GitHub Releases.`);
      }
      const chosenAsset = requestedAsset
        ? matchedRelease.engineAssets.find(
            (entry) => entry.name.toLowerCase() === requestedAsset.toLowerCase()
          )
        : matchedRelease.asset;
      if (!chosenAsset) {
        throw new Error(
          `Bản phát hành ${matchedRelease.tag} không chứa gói engine "${requestedAsset ?? ""}".`
        );
      }
      if (catalog.source === "github" && !matchedRelease.checksumsUrl) {
        throw new Error(`Bản phát hành ${matchedRelease.tag} thiếu SHA256SUMS.txt để xác thực gói trình duyệt.`);
      }
      const url = validateEngineDownloadUrl(chosenAsset.downloadUrl);
      const multiAsset = matchedRelease.engineAssets.length > 1;
      const assetBase = chosenAsset.name.replace(/\.zip$/i, "");
      const installLabel = multiAsset
        ? safeFileSegment(`${matchedRelease.tag}-${assetBase}`)
        : safeFileSegment(matchedRelease.tag);
      return {
        url,
        fileName: chosenAsset.name,
        installLabel,
        releaseTag: matchedRelease.tag,
        checksumsUrl: matchedRelease.checksumsUrl,
      };
    }

    const latest = await this.getLatestRelease({ refresh: true });
    if (!latest.asset) {
      throw new Error(latest.message ?? "Chưa có gói engine để tải.");
    }
    if (latest.source === "github" && !latest.checksumsUrl) {
      throw new Error(`Bản phát hành ${latest.tag ?? "hiện tại"} thiếu SHA256SUMS.txt để xác thực gói trình duyệt.`);
    }
    const url = validateEngineDownloadUrl(latest.asset.downloadUrl);
    const labelSource = latest.tag && latest.tag.trim().length > 0
      ? latest.tag
      : latest.asset.name.replace(/\.zip$/i, "");
    return {
      url,
      fileName: latest.asset.name,
      installLabel: safeFileSegment(labelSource),
      releaseTag: latest.tag,
      checksumsUrl: latest.checksumsUrl,
    };
  }

  async startDownload(
    request: { url?: string; tag?: string; assetName?: string } = {}
  ): Promise<BrowserEngineDownloadProgress> {
    if (this.downloadInFlight) {
      throw new Error("Đang có tiến trình tải trình duyệt khác, vui lòng chờ hoàn tất");
    }
    this.downloadInFlight = true;
    try {
      const source = await this.resolveDownloadSource(request);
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

      const actualSha256 = computeFileSha256(tempZip);
      if (source.checksumsUrl) {
        const checksumUrl = validateEngineDownloadUrl(source.checksumsUrl);
        const sumRes = await this.fetchImpl(checksumUrl, {
          headers: { "User-Agent": "NyxiumManager/1.1" },
          redirect: "follow",
        });
        if (!sumRes.ok) {
          throw new Error(`Không tải được SHA256SUMS.txt để xác thực gói trình duyệt (HTTP ${sumRes.status})`);
        }
        const sumText = await sumRes.text();
        const checksumMap = parseSha256Sums(sumText);
        const expectedSha256 = lookupSha256Sum(checksumMap, source.fileName);
        if (!expectedSha256) {
          throw new Error(
            `Xác thực SHA-256 thất bại: SHA256SUMS.txt không chứa mã băm cho ${source.fileName}`
          );
        }
        if (expectedSha256 !== actualSha256) {
          throw new Error(
            `Xác thực SHA-256 thất bại cho ${source.fileName} (tệp có thể bị hỏng hoặc không khớp bản phát hành)`
          );
        }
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

      if (kindFromExecutablePath(extractedExe) === "nyxium") {
        try {
          patchNyxiumEngineRuntimeLeak(extractedExe);
        } catch {
          // Best-effort post-install hardening; never blocks installation of newer builds.
        }
      }

      this.progress.phase = "installing";
      const relativeExe = path.relative(stagingDir, extractedExe);
      let finalDir = path.join(engineRoot, source.installLabel);
      if (fs.existsSync(finalDir)) finalDir = `${finalDir}-${Date.now()}`;
      fs.renameSync(stagingDir, finalDir);
      installedDir = finalDir;
      stagingDir = null;
      writeInstalledEngineMeta(finalDir, {
        releaseTag: source.releaseTag,
        assetName: source.fileName,
        sha256: actualSha256,
        installedAt: new Date().toISOString(),
      });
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
