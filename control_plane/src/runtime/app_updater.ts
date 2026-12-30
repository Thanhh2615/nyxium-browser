import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  BrowserEngineService,
  cleanPath,
  computeFileSha256,
  extractZipArchive,
  isEngineAssetName,
  lookupSha256Sum,
  parseSha256Sums,
  randomSuffix,
  safeFileSegment,
  validateEngineDownloadUrl,
  type BrowserEngineDownloadProgress,
} from "./browser_engine";

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export interface ReleaseAssetSummary {
  name: string;
  sizeBytes: number | null;
  downloadUrl: string;
  checksumsUrl: string | null;
}

export interface DesktopUpdateProgress {
  inProgress: boolean;
  phase: "idle" | "resolving" | "downloading" | "verifying" | "extracting" | "ready" | "error";
  fileName: string | null;
  receivedBytes: number;
  totalBytes: number | null;
  stagedTag: string | null;
  stagedDir: string | null;
  sha256: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface GitWorkspaceStatus {
  isGitRepo: boolean;
  clean: boolean | null;
  branch: string | null;
  headShort: string | null;
  pullCommand: string;
}

export interface DesktopUpdateChannel {
  currentVersion: string;
  latestTag: string | null;
  publishedAt: string | null;
  releaseUrl: string | null;
  notes: string | null;
  updateAvailable: boolean;
  asset: ReleaseAssetSummary | null;
  hasChecksum: boolean;
  canSelfUpdate: boolean;
  managerExePath: string | null;
  gitWorkspace: GitWorkspaceStatus;
  download: DesktopUpdateProgress;
}

export interface BrowserUpdateChannel {
  currentVersion: string | null;
  installedTag: string | null;
  activeKind: "nyxium" | "chromium" | null;
  latestTag: string | null;
  publishedAt: string | null;
  releaseUrl: string | null;
  notes: string | null;
  updateAvailable: boolean;
  asset: ReleaseAssetSummary | null;
  hasChecksum: boolean;
  download: BrowserEngineDownloadProgress;
}

export interface UnifiedUpdateStatus {
  checkedAt: string;
  repo: string;
  releasesUrl: string;
  error: string | null;
  hasAnyUpdate: boolean;
  desktop: DesktopUpdateChannel;
  browser: BrowserUpdateChannel;
}

export type DesktopUpdaterSpawner = (scriptPath: string, env: Record<string, string>) => void;

export interface AppUpdateServiceOptions {
  repoRoot: string;
  stateDir: string;
  engineService: BrowserEngineService;
  env?: NodeJS.ProcessEnv | undefined;
  platform?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  getRunningProfilesCount?: (() => number) | undefined;
  spawnUpdater?: DesktopUpdaterSpawner | undefined;
}

export class UpdateConflictError extends Error {
  readonly code = "CONFLICT";
  constructor(message: string) {
    super(message);
    this.name = "UpdateConflictError";
  }
}

interface ParsedReleaseRecord {
  tag: string;
  publishedAt: string | null;
  releaseUrl: string | null;
  notes: string | null;
  checksumsUrl: string | null;
  desktopAsset: ReleaseAssetSummary | null;
  browserAsset: ReleaseAssetSummary | null;
}

const RELEASE_CACHE_TTL_MS = 120_000;
const MAX_DESKTOP_ARCHIVE_BYTES = 250 * 1024 * 1024;
const MAX_RELEASE_NOTES_CHARS = 4000;

function emptyDesktopProgress(): DesktopUpdateProgress {
  return {
    inProgress: false,
    phase: "idle",
    fileName: null,
    receivedBytes: 0,
    totalBytes: null,
    stagedTag: null,
    stagedDir: null,
    sha256: null,
    error: null,
    startedAt: null,
    finishedAt: null,
  };
}

function parseSemver(raw: string | null | undefined): SemverParts | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(cleaned);
  if (!match || !match[1] || !match[2] || !match[3]) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    const na = a.trim().replace(/^v/i, "");
    const nb = b.trim().replace(/^v/i, "");
    return na === nb ? 0 : na > nb ? 1 : -1;
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const maxLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < maxLen; i += 1) {
    const sa = pa.prerelease[i];
    const sb = pb.prerelease[i];
    if (sa === undefined) return -1;
    if (sb === undefined) return 1;
    if (sa === sb) continue;
    const na = /^\d+$/.test(sa) ? Number(sa) : null;
    const nb = /^\d+$/.test(sb) ? Number(sb) : null;
    if (na !== null && nb !== null) return na > nb ? 1 : -1;
    if (na !== null) return -1;
    if (nb !== null) return 1;
    return sa > sb ? 1 : -1;
  }
  return 0;
}

export function isDesktopManagerAssetName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".zip")) return false;
  if (!lower.includes("nyxiummanager")) return false;
  if (/(engine|core|cpp|ios|macos|linux|android)/.test(lower)) return false;
  return true;
}

function parseReleaseRecords(payload: unknown): ParsedReleaseRecord[] {
  const list = Array.isArray(payload) ? payload : typeof payload === "object" && payload !== null ? [payload] : [];
  const records: ParsedReleaseRecord[] = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    if (obj.draft === true || obj.prerelease === true) continue;
    const tag = typeof obj.tag_name === "string" ? obj.tag_name.trim() : "";
    if (!tag) continue;
    const publishedAt = typeof obj.published_at === "string" ? obj.published_at : null;
    const releaseUrl = typeof obj.html_url === "string" && obj.html_url.trim().length > 0 ? obj.html_url.trim() : null;
    const rawBody = typeof obj.body === "string" ? obj.body.trim() : "";
    const notes = rawBody.length > 0 ? rawBody.slice(0, MAX_RELEASE_NOTES_CHARS) : null;
    const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];

    let checksumsUrl: string | null = null;
    const parsedAssets: Array<{ name: string; sizeBytes: number | null; downloadUrl: string }> = [];
    for (const rawAsset of rawAssets) {
      if (typeof rawAsset !== "object" || rawAsset === null) continue;
      const aObj = rawAsset as Record<string, unknown>;
      if (typeof aObj.name !== "string" || typeof aObj.browser_download_url !== "string") continue;
      if (aObj.name.toLowerCase() === "sha256sums.txt") {
        checksumsUrl = aObj.browser_download_url;
      }
      parsedAssets.push({
        name: aObj.name,
        sizeBytes: typeof aObj.size === "number" && Number.isFinite(aObj.size) ? aObj.size : null,
        downloadUrl: aObj.browser_download_url,
      });
    }

    const desktopRaw = parsedAssets.find((a) => isDesktopManagerAssetName(a.name)) ?? null;
    const browserRaw = parsedAssets.find((a) => isEngineAssetName(a.name)) ?? null;
    records.push({
      tag,
      publishedAt,
      releaseUrl,
      notes,
      checksumsUrl,
      desktopAsset: desktopRaw ? { ...desktopRaw, checksumsUrl } : null,
      browserAsset: browserRaw ? { ...browserRaw, checksumsUrl } : null,
    });
  }
  records.sort((a, b) => compareSemver(b.tag, a.tag));
  return records;
}

function findFileInDir(dir: string, targetNameLower: string, maxDepth = 3): string | null {
  let found: string | null = null;
  const walk = (cur: string, depth: number): void => {
    if (found || depth > maxDepth) return;
    let entries: Array<{ name: string; isFile(): boolean; isDirectory(): boolean }> = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found) return;
      const full = path.join(cur, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === targetNameLower) {
        found = full;
        return;
      }
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  };
  walk(dir, 0);
  return found;
}

function defaultSpawnUpdater(scriptPath: string, env: Record<string, string>): void {
  const child = childProcess.spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...(process.env as Record<string, string>), ...env },
    }
  );
  child.unref();
}

const APPLY_DESKTOP_UPDATE_PS1 = `$ErrorActionPreference = "Stop"
$targetPid = 0
[void][int]::TryParse($env:NYXIUM_UPD_PID, [ref]$targetPid)
$srcDir = $env:NYXIUM_UPD_SRC
$dstDir = $env:NYXIUM_UPD_DST
$exePath = $env:NYXIUM_UPD_EXE

if ([string]::IsNullOrWhiteSpace($srcDir) -or [string]::IsNullOrWhiteSpace($dstDir) -or [string]::IsNullOrWhiteSpace($exePath)) {
  exit 1
}

if ($targetPid -gt 0) {
  for ($i = 0; $i -lt 60; $i++) {
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if (-not $proc) { break }
    Start-Sleep -Milliseconds 250
  }
  if (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) {
    exit 4
  }
} else {
  $fullExe = [System.IO.Path]::GetFullPath($exePath)
  for ($i = 0; $i -lt 60; $i++) {
    $running = @(Get-Process -Name "NyxiumManager" -ErrorAction SilentlyContinue | Where-Object {
      $_.Path -and ([System.IO.Path]::GetFullPath($_.Path) -eq $fullExe)
    })
    if ($running.Count -eq 0) { break }
    Start-Sleep -Milliseconds 250
  }
  $stillRunning = @(Get-Process -Name "NyxiumManager" -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -and ([System.IO.Path]::GetFullPath($_.Path) -eq $fullExe)
  })
  if ($stillRunning.Count -gt 0) {
    exit 4
  }
}

$files = @(Get-ChildItem -LiteralPath $srcDir -File | Where-Object {
  $_.Name -match '^(NyxiumManager\\.exe|Microsoft\\.Web\\.WebView2\\..*\\.dll|WebView2Loader\\.dll|nyxium\\.ico|LICENSE)$'
})
if ($files.Count -eq 0) {
  exit 2
}

$backedUp = @()
try {
  foreach ($f in $files) {
    $dstFile = Join-Path $dstDir $f.Name
    $bakFile = $dstFile + ".bak"
    if (Test-Path -LiteralPath $dstFile) {
      Copy-Item -LiteralPath $dstFile -Destination $bakFile -Force
      $backedUp += @{ Dst = $dstFile; Bak = $bakFile }
    }
    Copy-Item -LiteralPath $f.FullName -Destination $dstFile -Force
  }
  foreach ($item in $backedUp) {
    if (Test-Path -LiteralPath $item.Bak) {
      Remove-Item -LiteralPath $item.Bak -Force -ErrorAction SilentlyContinue
    }
  }
} catch {
  foreach ($item in $backedUp) {
    if (Test-Path -LiteralPath $item.Bak) {
      Copy-Item -LiteralPath $item.Bak -Destination $item.Dst -Force -ErrorAction SilentlyContinue
      Remove-Item -LiteralPath $item.Bak -Force -ErrorAction SilentlyContinue
    }
  }
  exit 3
}

if (Test-Path -LiteralPath $exePath) {
  Start-Process -FilePath $exePath -WorkingDirectory $dstDir
}
`;

export class AppUpdateService {
  private readonly repoRoot: string;
  private readonly stateDir: string;
  private readonly engineService: BrowserEngineService;
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: string;
  private readonly fetchImpl: typeof fetch;
  private readonly getRunningProfilesCount: () => number;
  private readonly spawnUpdater: DesktopUpdaterSpawner;
  private readonly repo: string;
  private readonly releasesListUrl: string;
  private cachedAppVersion: { mtimeMs: number; size: number; version: string } | null = null;

  private recordsCache: { records: ParsedReleaseRecord[]; fetchedAtMs: number; error: string | null } | null = null;
  private gitCache: { status: GitWorkspaceStatus; fetchedAtMs: number } | null = null;
  private desktopProgress: DesktopUpdateProgress = emptyDesktopProgress();
  private downloadInFlight = false;
  private activeDownloadPromise: Promise<void> | null = null;

  constructor(opts: AppUpdateServiceOptions) {
    this.repoRoot = opts.repoRoot;
    this.stateDir = opts.stateDir;
    this.engineService = opts.engineService;
    this.env = opts.env ?? process.env;
    this.platform = opts.platform ?? process.platform ?? "win32";
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.getRunningProfilesCount = opts.getRunningProfilesCount ?? (() => 0);
    this.spawnUpdater = opts.spawnUpdater ?? defaultSpawnUpdater;
    this.repo = this.engineService.getReleaseRepo();
    this.releasesListUrl = `https://api.github.com/repos/${this.repo}/releases?per_page=20`;
  }

  getCurrentAppVersion(): string {
    try {
      const pkgPath = path.join(this.repoRoot, "package.json");
      const stat = fs.statSync(pkgPath);
      if (
        this.cachedAppVersion !== null &&
        this.cachedAppVersion.mtimeMs === stat.mtimeMs &&
        this.cachedAppVersion.size === stat.size
      ) {
        return this.cachedAppVersion.version;
      }
      const raw = fs.readFileSync(pkgPath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        const version = (parsed as Record<string, unknown>).version;
        if (typeof version === "string" && version.trim().length > 0) {
          const trimmed = version.trim();
          this.cachedAppVersion = { mtimeMs: stat.mtimeMs, size: stat.size, version: trimmed };
          return trimmed;
        }
      }
    } catch {
      // Fallback when package.json cannot be read.
    }
    return "0.0.0";
  }

  getDesktopDownloadProgress(): DesktopUpdateProgress {
    return { ...this.desktopProgress };
  }

  resolveManagerExePath(): string | null {
    const envExe = cleanPath(this.env.NYXIUM_MANAGER_EXE);
    if (envExe && fs.existsSync(envExe)) {
      return path.resolve(envExe);
    }
    const sibling = path.resolve(this.repoRoot, "..", "nyxium-desktop", "NyxiumManager.exe");
    if (fs.existsSync(sibling)) {
      return sibling;
    }
    return null;
  }

  inspectGitWorkspace(forceRefresh = false): GitWorkspaceStatus {
    if (!forceRefresh && this.gitCache && Date.now() - this.gitCache.fetchedAtMs < 15_000) {
      return this.gitCache.status;
    }
    const gitDir = path.join(this.repoRoot, ".git");
    if (!fs.existsSync(gitDir)) {
      const notGit: GitWorkspaceStatus = {
        isGitRepo: false,
        clean: null,
        branch: null,
        headShort: null,
        pullCommand: "git pull --ff-only",
      };
      this.gitCache = { status: notGit, fetchedAtMs: Date.now() };
      return notGit;
    }
    let clean: boolean | null = null;
    let branch: string | null = null;
    let headShort: string | null = null;
    try {
      const statusOut = String(
        childProcess.execFileSync("git", ["status", "--porcelain"], {
          cwd: this.repoRoot,
          timeout: 4000,
          windowsHide: true,
          encoding: "utf8",
        })
      ).trim();
      clean = statusOut.length === 0;
    } catch {
      clean = null;
    }
    try {
      branch =
        String(
          childProcess.execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
            cwd: this.repoRoot,
            timeout: 4000,
            windowsHide: true,
            encoding: "utf8",
          })
        ).trim() || null;
    } catch {
      branch = null;
    }
    try {
      headShort =
        String(
          childProcess.execFileSync("git", ["rev-parse", "--short", "HEAD"], {
            cwd: this.repoRoot,
            timeout: 4000,
            windowsHide: true,
            encoding: "utf8",
          })
        ).trim() || null;
    } catch {
      headShort = null;
    }
    const status: GitWorkspaceStatus = {
      isGitRepo: true,
      clean,
      branch,
      headShort,
      pullCommand: "git pull --ff-only",
    };
    this.gitCache = { status, fetchedAtMs: Date.now() };
    return status;
  }

  async syncGitWorkspace(): Promise<{ updated: boolean; output: string; gitWorkspace: GitWorkspaceStatus }> {
    const ws = this.inspectGitWorkspace(true);
    if (!ws.isGitRepo) {
      throw new Error("Thư mục hiện tại không phải kho git cục bộ");
    }
    if (ws.clean !== true) {
      throw new UpdateConflictError(
        "Kho git đang có thay đổi chưa commit. Hãy commit hoặc stash trước khi chạy git pull --ff-only."
      );
    }
    const output = await new Promise<string>((resolve, reject) => {
      childProcess.execFile(
        "git",
        ["pull", "--ff-only"],
        { cwd: this.repoRoot, timeout: 30_000, windowsHide: true },
        (err, stdout, stderr) => {
          if (err) {
            const detail = (stderr || stdout || err.message).trim();
            reject(new Error(`git pull --ff-only thất bại: ${detail}`));
            return;
          }
          resolve((stdout || stderr || "Already up to date.").trim());
        }
      );
    });
    return {
      updated: !/already up to date/i.test(output),
      output,
      gitWorkspace: this.inspectGitWorkspace(true),
    };
  }

  private githubHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": `NyxiumManager/${this.getCurrentAppVersion()}`,
    };
    const token = cleanPath(this.env.GITHUB_TOKEN) ?? cleanPath(this.env.GH_TOKEN);
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  private async fetchReleaseRecords(refresh: boolean): Promise<{ records: ParsedReleaseRecord[]; error: string | null }> {
    if (!refresh && this.recordsCache && Date.now() - this.recordsCache.fetchedAtMs < RELEASE_CACHE_TTL_MS) {
      return { records: this.recordsCache.records, error: this.recordsCache.error };
    }
    try {
      const res = await this.fetchImpl(this.releasesListUrl, { headers: this.githubHeaders() });
      if (res.status === 404) {
        const result = { records: [], error: "Repository chưa có bản phát hành nào trên GitHub Releases." };
        this.recordsCache = { ...result, fetchedAtMs: Date.now() };
        return result;
      }
      if (!res.ok) {
        return {
          records: this.recordsCache?.records ?? [],
          error: `GitHub Releases trả về HTTP ${res.status}`,
        };
      }
      const payload: unknown = await res.json();
      const records = parseReleaseRecords(payload);
      this.recordsCache = { records, fetchedAtMs: Date.now(), error: null };
      return { records, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Không kết nối được GitHub Releases";
      return { records: this.recordsCache?.records ?? [], error: message };
    }
  }

  async getStatus(options: { refresh?: boolean } = {}): Promise<UnifiedUpdateStatus> {
    const { records, error } = await this.fetchReleaseRecords(Boolean(options.refresh));
    const currentAppVersion = this.getCurrentAppVersion();
    const engineStatus = this.engineService.getStatus();
    const managerExePath = this.resolveManagerExePath();
    const gitWorkspace = this.inspectGitWorkspace(Boolean(options.refresh));

    const latestDesktopRec = records.find((r) => r.desktopAsset !== null) ?? null;
    const latestBrowserRec = records.find((r) => r.browserAsset !== null) ?? null;

    const desktopUpdateAvailable =
      latestDesktopRec !== null &&
      latestDesktopRec.desktopAsset !== null &&
      compareSemver(latestDesktopRec.tag, currentAppVersion) > 0;

    let browserUpdateAvailable = false;
    if (latestBrowserRec !== null && latestBrowserRec.browserAsset !== null) {
      if (engineStatus.installedTag) {
        browserUpdateAvailable = compareSemver(latestBrowserRec.tag, engineStatus.installedTag) > 0;
      } else if (!engineStatus.found || engineStatus.activeKind !== "nyxium") {
        browserUpdateAvailable = true;
      } else if (engineStatus.activeSource === "bundled") {
        browserUpdateAvailable = compareSemver(latestBrowserRec.tag, currentAppVersion) > 0;
      }
    }

    const desktop: DesktopUpdateChannel = {
      currentVersion: currentAppVersion,
      latestTag: latestDesktopRec?.tag ?? null,
      publishedAt: latestDesktopRec?.publishedAt ?? null,
      releaseUrl: latestDesktopRec?.releaseUrl ?? null,
      notes: latestDesktopRec?.notes ?? null,
      updateAvailable: desktopUpdateAvailable,
      asset: latestDesktopRec?.desktopAsset ?? null,
      hasChecksum: Boolean(latestDesktopRec?.checksumsUrl),
      canSelfUpdate: this.platform === "win32" && managerExePath !== null,
      managerExePath,
      gitWorkspace,
      download: this.getDesktopDownloadProgress(),
    };

    const browser: BrowserUpdateChannel = {
      currentVersion: engineStatus.version,
      installedTag: engineStatus.installedTag,
      activeKind: engineStatus.activeKind,
      latestTag: latestBrowserRec?.tag ?? null,
      publishedAt: latestBrowserRec?.publishedAt ?? null,
      releaseUrl: latestBrowserRec?.releaseUrl ?? null,
      notes: latestBrowserRec?.notes ?? null,
      updateAvailable: browserUpdateAvailable,
      asset: latestBrowserRec?.browserAsset ?? null,
      hasChecksum: Boolean(latestBrowserRec?.checksumsUrl),
      download: engineStatus.download,
    };

    return {
      checkedAt: new Date().toISOString(),
      repo: this.repo,
      releasesUrl: `https://github.com/${this.repo}/releases`,
      error,
      hasAnyUpdate: desktopUpdateAvailable || browserUpdateAvailable,
      desktop,
      browser,
    };
  }

  async startDesktopDownload(): Promise<DesktopUpdateProgress> {
    if (this.downloadInFlight) {
      throw new UpdateConflictError("Đang tải bản cập nhật Nyxium Desktop, vui lòng chờ hoàn tất");
    }
    this.downloadInFlight = true;
    try {
      const status = await this.getStatus({ refresh: true });
      const asset = status.desktop.asset;
      const tag = status.desktop.latestTag;
      if (!asset || !tag) {
        throw new Error(status.error ?? "Chưa có gói NyxiumManager-win-x64.zip trên GitHub Releases");
      }
      const downloadUrl = validateEngineDownloadUrl(asset.downloadUrl);
      this.desktopProgress = {
        inProgress: true,
        phase: "resolving",
        fileName: asset.name,
        receivedBytes: 0,
        totalBytes: asset.sizeBytes,
        stagedTag: null,
        stagedDir: null,
        sha256: null,
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      };
      this.activeDownloadPromise = this.runDesktopDownload({
        url: downloadUrl,
        fileName: asset.name,
        tag,
        checksumsUrl: asset.checksumsUrl,
      });
      void this.activeDownloadPromise;
      return this.getDesktopDownloadProgress();
    } catch (err) {
      this.downloadInFlight = false;
      throw err;
    }
  }

  async waitForDesktopDownload(): Promise<DesktopUpdateProgress> {
    if (this.activeDownloadPromise) await this.activeDownloadPromise;
    return this.getDesktopDownloadProgress();
  }

  private async runDesktopDownload(source: {
    url: string;
    fileName: string;
    tag: string;
    checksumsUrl: string | null;
  }): Promise<void> {
    let tempZip: string | null = null;
    let stagingDir: string | null = null;
    try {
      this.desktopProgress.phase = "downloading";
      const response = await this.fetchImpl(source.url, {
        headers: {
          "User-Agent": `NyxiumManager/${this.getCurrentAppVersion()}`,
          Accept: "application/zip, application/octet-stream, */*",
        },
        redirect: "follow",
      });
      if (!response.ok) {
        throw new Error(`Máy chủ tải bản cập nhật Desktop trả về HTTP ${response.status}`);
      }
      const contentLength = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(contentLength) && contentLength > 0) {
        this.desktopProgress.totalBytes = contentLength;
      }

      const updatesRoot = path.join(this.stateDir, "Updates");
      const downloadsDir = path.join(updatesRoot, ".downloads");
      fs.mkdirSync(downloadsDir, { recursive: true });
      tempZip = path.join(downloadsDir, `desktop-${Date.now()}-${randomSuffix()}.zip`);

      const body = response.body;
      if (!body) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > MAX_DESKTOP_ARCHIVE_BYTES) {
          throw new Error("Gói cập nhật Desktop vượt quá dung lượng cho phép (250 MB)");
        }
        fs.writeFileSync(tempZip, bytes);
        this.desktopProgress.receivedBytes = bytes.byteLength;
      } else {
        const reader = body.getReader();
        const fd = fs.openSync(tempZip, "w");
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (!chunk.value || chunk.value.byteLength === 0) continue;
            const nextTotal = this.desktopProgress.receivedBytes + chunk.value.byteLength;
            if (nextTotal > MAX_DESKTOP_ARCHIVE_BYTES) {
              try {
                await reader.cancel();
              } catch {
                // Ignore reader cancellation errors.
              }
              throw new Error("Gói cập nhật Desktop vượt quá dung lượng cho phép (250 MB)");
            }
            fs.writeSync(fd, chunk.value);
            this.desktopProgress.receivedBytes = nextTotal;
          }
        } finally {
          fs.closeSync(fd);
        }
      }
      if (this.desktopProgress.receivedBytes === 0) {
        throw new Error("Tệp cập nhật Desktop tải về rỗng");
      }

      this.desktopProgress.phase = "verifying";
      const actualSha256 = computeFileSha256(tempZip);
      if (source.checksumsUrl) {
        const sumUrl = validateEngineDownloadUrl(source.checksumsUrl);
        const sumHost = new URL(sumUrl).hostname.toLowerCase();
        const isGithubHost = sumHost === "github.com" || sumHost === "api.github.com";
        const sumRes = await this.fetchImpl(sumUrl, {
          headers: isGithubHost ? this.githubHeaders() : { "User-Agent": "Nyxium-Control-Plane" },
          redirect: "follow",
        });
        if (!sumRes.ok) {
          throw new Error(`Không tải được SHA256SUMS.txt để xác thực bản cập nhật Desktop (HTTP ${sumRes.status})`);
        }
        const sumMap = parseSha256Sums(await sumRes.text());
        const expected = lookupSha256Sum(sumMap, source.fileName);
        if (!expected) {
          throw new Error(
            `Xác thực SHA-256 thất bại: SHA256SUMS.txt không chứa mã băm cho ${source.fileName}`
          );
        }
        if (expected !== actualSha256) {
          throw new Error(
            `Xác thực SHA-256 thất bại cho ${source.fileName} (tệp có thể bị hỏng hoặc không khớp bản phát hành)`
          );
        }
      }

      this.desktopProgress.phase = "extracting";
      stagingDir = path.join(updatesRoot, `.staging-${randomSuffix()}`);
      fs.mkdirSync(stagingDir, { recursive: true });
      await extractZipArchive(tempZip, stagingDir, this.platform);
      const extractedExe = findFileInDir(stagingDir, "nyxiummanager.exe");
      if (!extractedExe) {
        throw new Error("Gói cập nhật Desktop không chứa tệp NyxiumManager.exe");
      }

      const finalDir = path.join(updatesRoot, `desktop-${safeFileSegment(source.tag, "desktop")}`);
      if (fs.existsSync(finalDir)) {
        fs.rmSync(finalDir, { recursive: true, force: true });
      }
      fs.renameSync(stagingDir, finalDir);
      stagingDir = null;

      this.desktopProgress = {
        ...this.desktopProgress,
        inProgress: false,
        phase: "ready",
        stagedTag: source.tag,
        stagedDir: path.dirname(findFileInDir(finalDir, "nyxiummanager.exe") ?? finalDir),
        sha256: actualSha256,
        error: null,
        finishedAt: new Date().toISOString(),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Tải bản cập nhật Desktop thất bại";
      this.desktopProgress = {
        ...this.desktopProgress,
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
          // Best-effort staging cleanup.
        }
      }
      if (tempZip) {
        try {
          fs.rmSync(tempZip, { force: true });
        } catch {
          // Best-effort archive cleanup.
        }
      }
      this.downloadInFlight = false;
    }
  }

  async applyStagedDesktopUpdate(options: { force?: boolean } = {}): Promise<{
    scheduled: boolean;
    targetExe: string;
    stagedTag: string;
    scriptPath: string;
  }> {
    if (this.platform !== "win32") {
      throw new Error("Tự động cập nhật NyxiumManager.exe chỉ hỗ trợ trên Windows");
    }
    if (this.desktopProgress.phase !== "ready" || !this.desktopProgress.stagedDir || !this.desktopProgress.stagedTag) {
      throw new Error("Bản cập nhật Nyxium Desktop chưa tải xong hoặc chưa sẵn sàng để áp dụng");
    }
    const stagedExe = path.join(this.desktopProgress.stagedDir, "NyxiumManager.exe");
    if (!fs.existsSync(stagedExe)) {
      throw new Error("Không tìm thấy tệp NyxiumManager.exe trong thư mục bản cập nhật đã tải");
    }
    const targetExe = this.resolveManagerExePath();
    if (!targetExe) {
      throw new Error(
        "Không xác định được tệp NyxiumManager.exe đang chạy. Hãy mở Nyxium bằng ứng dụng Desktop hoặc tải thủ công từ GitHub Releases."
      );
    }
    const runningCount = this.getRunningProfilesCount();
    if (runningCount > 0 && !options.force) {
      throw new UpdateConflictError(
        `Đang có ${runningCount} hồ sơ trình duyệt đang chạy. Hãy dừng các hồ sơ hoặc xác nhận ép áp dụng cập nhật.`
      );
    }

    const updatesRoot = path.join(this.stateDir, "Updates");
    fs.mkdirSync(updatesRoot, { recursive: true });
    const scriptPath = path.join(updatesRoot, "apply_desktop_update.ps1");
    fs.writeFileSync(scriptPath, APPLY_DESKTOP_UPDATE_PS1, "utf8");

    const managerPid = cleanPath(this.env.NYXIUM_MANAGER_PID) ?? "";
    const updaterEnv: Record<string, string> = {
      NYXIUM_UPD_PID: managerPid,
      NYXIUM_UPD_SRC: this.desktopProgress.stagedDir,
      NYXIUM_UPD_DST: path.dirname(targetExe),
      NYXIUM_UPD_EXE: targetExe,
    };
    this.spawnUpdater(scriptPath, updaterEnv);

    return {
      scheduled: true,
      targetExe,
      stagedTag: this.desktopProgress.stagedTag,
      scriptPath,
    };
  }
}
