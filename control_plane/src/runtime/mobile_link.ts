import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface MobileIosMetadata {
  version: string;
  build: string;
  minIosVersion: string;
}

export interface MobileLinkStatus {
  repoUrl: string;
  recommendedHost: string;
  lanAddresses: string[];
  ios: MobileIosMetadata;
  links: {
    repo: string;
    sideloadGuide: string;
    iosActions: string;
    latestRelease: string;
  };
  transfer: {
    shareScheme: string;
    fileExtension: string;
    encryption: string;
    ttlSeconds: number;
    singleUse: boolean;
  };
}

const DEFAULT_REPO_URL = "https://github.com/Thanhh2615/nyxium-browser";

function normalizeRepoUrl(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0) return DEFAULT_REPO_URL;
  return trimmed.replace(/\/+$/, "");
}

function readIosMetadata(repoRoot: string): MobileIosMetadata {
  const fallback: MobileIosMetadata = { version: "1.1.0", build: "2", minIosVersion: "17.0" };
  try {
    const raw = fs.readFileSync(path.join(repoRoot, "ios", "project.yml"), "utf8");
    const version = /^\s*MARKETING_VERSION:\s*"?([^"\r\n]+)"?\s*$/m.exec(raw)?.[1]?.trim() ?? fallback.version;
    const build = /^\s*CURRENT_PROJECT_VERSION:\s*"?([^"\r\n]+)"?\s*$/m.exec(raw)?.[1]?.trim() ?? fallback.build;
    const minIos = /^\s*IPHONEOS_DEPLOYMENT_TARGET:\s*"?([^"\r\n]+)"?\s*$/m.exec(raw)?.[1]?.trim() ?? fallback.minIosVersion;
    return { version, build, minIosVersion: minIos };
  } catch {
    return fallback;
  }
}

function lanPriority(address: string): number {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2;
  return 3;
}

function collectLanIpv4Addresses(): string[] {
  const found: string[] = [];
  try {
    const interfaces = os.networkInterfaces();
    for (const entries of Object.values(interfaces)) {
      if (!entries) continue;
      for (const info of entries) {
        const family = typeof info.family === "number" ? String(info.family) : info.family;
        const isIpv4 = family === "IPv4" || family === "4";
        if (!isIpv4 || info.internal) continue;
        if (!info.address || info.address.startsWith("169.254.") || info.address === "0.0.0.0") continue;
        if (!found.includes(info.address)) found.push(info.address);
      }
    }
  } catch {
    // Fall back to loopback when interface enumeration is unavailable.
  }
  found.sort((a, b) => lanPriority(a) - lanPriority(b) || a.localeCompare(b));
  return found;
}

export function buildMobileLinkStatus(opts: { repoRoot: string; repoUrl?: string | undefined; env?: NodeJS.ProcessEnv | undefined }): MobileLinkStatus {
  const env = opts.env ?? process.env;
  const repoUrl = normalizeRepoUrl(opts.repoUrl ?? env.NYXIUM_REPO_URL);
  const lanAddresses = collectLanIpv4Addresses();
  const recommendedHost = lanAddresses[0] ?? "127.0.0.1";
  return {
    repoUrl,
    recommendedHost,
    lanAddresses,
    ios: readIosMetadata(opts.repoRoot),
    links: {
      repo: repoUrl,
      sideloadGuide: `${repoUrl}/blob/main/docs/IOS_SIDELOAD_GUIDE.md`,
      iosActions: `${repoUrl}/actions/workflows/ios-build.yml`,
      latestRelease: `${repoUrl}/releases/latest`,
    },
    transfer: {
      shareScheme: "nyxium://import",
      fileExtension: ".nyxpack",
      encryption: "AES-256-GCM",
      ttlSeconds: 120,
      singleUse: true,
    },
  };
}
