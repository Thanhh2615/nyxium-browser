import fs from "node:fs";
import path from "node:path";

export type EnginePatchStatus =
  | "patched"
  | "already_patched"
  | "not_applicable"
  | "not_found"
  | "skipped_non_nyxium";

export interface EnginePatchResult {
  status: EnginePatchStatus;
  dllPath: string | null;
  offset: number | null;
  reason: string;
}

/**
 * Exact 68-byte entry sequence of the upstream 154.0.8037.57 runtime patch inside
 * `NativeExtensionBindingsSystem::UpdateBindingsForContext` (RVA 0x86ad9f6..0x86ada3a).
 *
 * Prefix (23 bytes): zero-initializes local `std::string product_name` at [rsp+0xc0..0xd7].
 * Tail (45 bytes): fetches `product_name` and bypasses `CanWebpageContextConnectExternally`
 * for every browser other than "Microsoft Edge", unconditionally leaking
 * `window.chrome.runtime` (and Chromium 154's `dynamicId`) onto every webpage & iframe.
 */
const ZERO_INIT_PREFIX_HEX = "0f57c00f298424c000000048c78424d000000000000000";
const UNPATCHED_TAIL_HEX =
  "488db424c00000004889f1e8c3023c000fb68424d700000084c00f88780100003c0e0f8483010000e9a8010000";
// `jmp rel32 +0x1c0` (0x86ada0d -> 0x86adbd2: `mov rcx, r13; call CanWebpageContextConnectExternally`) + 40 NOPs.
const PATCHED_TAIL_HEX = "e9c0010000" + "90".repeat(40);

/**
 * Secondary verification anchor at exact delta +0x1af from the entry sequence
 * (RVA 0x86adba5..0x86adbe2): "Microsoft Edge" compare + stock
 * `CanWebpageContextConnectExternally(r13)` call + `je skip_runtime`.
 */
const SECONDARY_ANCHOR_DELTA = 0x1af;
const SECONDARY_ANCHOR_HEX =
  "4883bc24c80000000e7532488bb424c0000000488b064833051630740a488b4e0648330d1130740a4809c175104c89e9e82611000084c00f844a010000";

const ZERO_INIT_PREFIX = Buffer.from(ZERO_INIT_PREFIX_HEX, "hex");
const UNPATCHED_ENTRY = Buffer.from(ZERO_INIT_PREFIX_HEX + UNPATCHED_TAIL_HEX, "hex");
const PATCHED_ENTRY = Buffer.from(ZERO_INIT_PREFIX_HEX + PATCHED_TAIL_HEX, "hex");
const PATCHED_TAIL = Buffer.from(PATCHED_TAIL_HEX, "hex");
const SECONDARY_ANCHOR = Buffer.from(SECONDARY_ANCHOR_HEX, "hex");

export const NYXIUM_154_RUNTIME_PATCH_SIGNATURES = {
  entryLength: UNPATCHED_ENTRY.length,
  prefixLength: ZERO_INIT_PREFIX.length,
  secondaryAnchorDelta: SECONDARY_ANCHOR_DELTA,
  unpatchedEntryHex: ZERO_INIT_PREFIX_HEX + UNPATCHED_TAIL_HEX,
  patchedEntryHex: ZERO_INIT_PREFIX_HEX + PATCHED_TAIL_HEX,
  secondaryAnchorHex: SECONDARY_ANCHOR_HEX,
} as const;

export function findChromeDllForExecutable(executablePath: string): string | null {
  const dir = path.dirname(path.resolve(executablePath));
  const direct = path.join(dir, "chrome.dll");
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    return direct;
  }
  let entries: Array<{ name: string; isDirectory(): boolean }> = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const versionDirs = entries
    .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+\.\d+$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const verDir of versionDirs) {
    const candidate = path.join(dir, verDir, "chrome.dll");
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function isNyxiumExecutable(executablePath: string): boolean {
  const base = path.basename(executablePath).toLowerCase();
  return base.includes("nyxium");
}

function findAllOccurrences(haystack: Buffer, needle: Buffer): number[] {
  const offsets: number[] = [];
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    offsets.push(idx);
    from = idx + 1;
  }
  return offsets;
}

function matchesAt(buf: Buffer, offset: number, expected: Buffer): boolean {
  if (offset < 0 || offset + expected.length > buf.length) return false;
  return buf.subarray(offset, offset + expected.length).equals(expected);
}

/**
 * Inspects or patches a `chrome.dll` buffer in-place to remove the upstream 154
 * `window.chrome.runtime` unconditional bypass while keeping `CanWebpageContextConnectExternally`
 * intact for real externally-connectable extensions.
 */
export function patchRuntimeLeakInBuffer(
  buf: Buffer,
  options: { dryRun?: boolean | undefined } = {}
): { status: "patched" | "already_patched" | "not_applicable"; offset: number | null; reason: string } {
  const unpatchedHits = findAllOccurrences(buf, UNPATCHED_ENTRY).filter((off) =>
    matchesAt(buf, off + SECONDARY_ANCHOR_DELTA, SECONDARY_ANCHOR)
  );
  const singleUnpatched = unpatchedHits.length === 1 ? unpatchedHits[0] : undefined;
  if (singleUnpatched !== undefined) {
    if (!options.dryRun) {
      buf.set(PATCHED_TAIL, singleUnpatched + ZERO_INIT_PREFIX.length);
    }
    return {
      status: "patched",
      offset: singleUnpatched,
      reason: "Restored stock CanWebpageContextConnectExternally gate before creating window.chrome.runtime",
    };
  }
  if (unpatchedHits.length > 1) {
    return {
      status: "not_applicable",
      offset: null,
      reason: `Refused to patch ambiguous binary with ${unpatchedHits.length} signature matches`,
    };
  }

  const patchedHits = findAllOccurrences(buf, PATCHED_ENTRY).filter((off) =>
    matchesAt(buf, off + SECONDARY_ANCHOR_DELTA, SECONDARY_ANCHOR)
  );
  const singlePatched = patchedHits.length === 1 ? patchedHits[0] : undefined;
  if (singlePatched !== undefined) {
    return {
      status: "already_patched",
      offset: singlePatched,
      reason: "Binary already routes window.chrome.runtime through CanWebpageContextConnectExternally",
    };
  }

  return {
    status: "not_applicable",
    offset: null,
    reason: "Binary does not carry the 154.0.8037.57 upstream chrome.runtime bypass signature",
  };
}

/**
 * Safely scans and patches a Nyxium `chrome.dll` file on disk using streaming chunk scan
 * and targeted in-place write (avoiding doubling 350+ MB memory on large Chromium binaries).
 */
export function patchNyxiumChromeDllFile(
  dllPath: string,
  options: { dryRun?: boolean | undefined } = {}
): EnginePatchResult {
  const resolved = path.resolve(dllPath);
  if (!fs.existsSync(resolved)) {
    return {
      status: "not_found",
      dllPath: resolved,
      offset: null,
      reason: `chrome.dll not found at ${resolved}`,
    };
  }

  const stat = fs.statSync(resolved);
  const windowSize = SECONDARY_ANCHOR_DELTA + SECONDARY_ANCHOR.length;
  const chunkSize = 16 * 1024 * 1024;
  const overlap = windowSize;

  const unpatchedOffsets: number[] = [];
  const patchedOffsets: number[] = [];

  const fd = fs.openSync(resolved, "r");
  try {
    const readBuf = Buffer.alloc(chunkSize + overlap);
    let filePos = 0;
    let carryLen = 0;

    while (filePos < stat.size) {
      const toRead = Math.min(chunkSize, stat.size - filePos);
      const bytesRead = fs.readSync(fd, readBuf, carryLen, toRead, filePos);
      if (bytesRead <= 0) break;

      const totalLen = carryLen + bytesRead;
      const slice = readBuf.subarray(0, totalLen);
      const baseFileOffset = filePos - carryLen;

      for (const localOff of findAllOccurrences(slice, UNPATCHED_ENTRY)) {
        if (matchesAt(slice, localOff + SECONDARY_ANCHOR_DELTA, SECONDARY_ANCHOR)) {
          const absOff = baseFileOffset + localOff;
          if (!unpatchedOffsets.includes(absOff)) unpatchedOffsets.push(absOff);
        }
      }
      for (const localOff of findAllOccurrences(slice, PATCHED_ENTRY)) {
        if (matchesAt(slice, localOff + SECONDARY_ANCHOR_DELTA, SECONDARY_ANCHOR)) {
          const absOff = baseFileOffset + localOff;
          if (!patchedOffsets.includes(absOff)) patchedOffsets.push(absOff);
        }
      }

      filePos += bytesRead;
      if (filePos < stat.size) {
        const nextCarry = Math.min(overlap, totalLen);
        readBuf.copyWithin(0, totalLen - nextCarry, totalLen);
        carryLen = nextCarry;
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  const singleUnpatchedOffset = unpatchedOffsets.length === 1 ? unpatchedOffsets[0] : undefined;
  if (singleUnpatchedOffset !== undefined) {
    if (!options.dryRun) {
      const writeFd = fs.openSync(resolved, "r+");
      try {
        const verifyBuf = Buffer.alloc(windowSize);
        fs.readSync(writeFd, verifyBuf, 0, windowSize, singleUnpatchedOffset);
        if (
          !matchesAt(verifyBuf, 0, UNPATCHED_ENTRY) ||
          !matchesAt(verifyBuf, SECONDARY_ANCHOR_DELTA, SECONDARY_ANCHOR)
        ) {
          throw new Error("Pre-write verification failed on chrome.dll runtime patch site");
        }
        fs.writeSync(
          writeFd,
          PATCHED_TAIL,
          0,
          PATCHED_TAIL.length,
          singleUnpatchedOffset + ZERO_INIT_PREFIX.length
        );
        fs.fsyncSync(writeFd);
      } finally {
        fs.closeSync(writeFd);
      }
    }
    return {
      status: "patched",
      dllPath: resolved,
      offset: singleUnpatchedOffset,
      reason: "Restored stock CanWebpageContextConnectExternally gate before creating window.chrome.runtime",
    };
  }

  if (unpatchedOffsets.length > 1) {
    return {
      status: "not_applicable",
      dllPath: resolved,
      offset: null,
      reason: `Refused to patch ambiguous binary with ${unpatchedOffsets.length} signature matches`,
    };
  }

  const singlePatchedOffset = patchedOffsets.length === 1 ? patchedOffsets[0] : undefined;
  if (singlePatchedOffset !== undefined) {
    return {
      status: "already_patched",
      dllPath: resolved,
      offset: singlePatchedOffset,
      reason: "Binary already routes window.chrome.runtime through CanWebpageContextConnectExternally",
    };
  }

  return {
    status: "not_applicable",
    dllPath: resolved,
    offset: null,
    reason: "Binary does not carry the 154.0.8037.57 upstream chrome.runtime bypass signature",
  };
}

/**
 * Patches a Nyxium engine installation given its executable path (`nyxium.exe`).
 * Strictly skips non-Nyxium binaries (e.g. system Google Chrome / Edge / Brave).
 */
export function patchNyxiumEngineRuntimeLeak(
  executablePath: string,
  options: { dryRun?: boolean | undefined; forceAllowExecutableName?: boolean | undefined } = {}
): EnginePatchResult {
  if (!options.forceAllowExecutableName && !isNyxiumExecutable(executablePath)) {
    return {
      status: "skipped_non_nyxium",
      dllPath: null,
      offset: null,
      reason: "Skipped binary patching for non-Nyxium system browser executable",
    };
  }
  const dllPath = findChromeDllForExecutable(executablePath);
  if (!dllPath) {
    return {
      status: "not_found",
      dllPath: null,
      offset: null,
      reason: `No chrome.dll found alongside ${executablePath}`,
    };
  }
  return patchNyxiumChromeDllFile(dllPath, { dryRun: options.dryRun });
}
