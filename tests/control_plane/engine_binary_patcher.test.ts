import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  NYXIUM_154_RUNTIME_PATCH_SIGNATURES,
  patchNyxiumChromeDllFile,
  patchNyxiumEngineRuntimeLeak,
  patchRuntimeLeakInBuffer,
} from "../../control_plane/src/runtime/engine_binary_patcher";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function buildSyntheticChromeDll(includeSecondary = true, duplicate = false): Buffer {
  const entry = Buffer.from(NYXIUM_154_RUNTIME_PATCH_SIGNATURES.unpatchedEntryHex, "hex");
  const secondary = Buffer.from(NYXIUM_154_RUNTIME_PATCH_SIGNATURES.secondaryAnchorHex, "hex");
  const delta = NYXIUM_154_RUNTIME_PATCH_SIGNATURES.secondaryAnchorDelta;
  const blockSize = delta + secondary.length;
  const totalSize = duplicate ? blockSize * 3 + 512 : blockSize + 512;
  const buf = Buffer.alloc(totalSize, 0xcc);

  buf.set(entry, 128);
  if (includeSecondary) {
    buf.set(secondary, 128 + delta);
  }
  if (duplicate) {
    const secondOffset = 128 + blockSize + 64;
    buf.set(entry, secondOffset);
    if (includeSecondary) {
      buf.set(secondary, secondOffset + delta);
    }
  }
  return buf;
}

describe("Nyxium 154 chrome.runtime / dynamicId binary patcher", () => {
  test("patches exact upstream 154 runtime bypass idempotently and rejects ambiguous or non-matching binaries", () => {
    const buf = buildSyntheticChromeDll(true, false);
    const dry = patchRuntimeLeakInBuffer(buf, { dryRun: true });
    expect(dry.status).toBe("patched");
    expect(dry.offset).toBe(128);
    // Dry run must leave bytes untouched
    expect(buf.subarray(128, 128 + NYXIUM_154_RUNTIME_PATCH_SIGNATURES.entryLength).toString("hex")).toBe(
      NYXIUM_154_RUNTIME_PATCH_SIGNATURES.unpatchedEntryHex
    );

    const applied = patchRuntimeLeakInBuffer(buf);
    expect(applied.status).toBe("patched");
    expect(applied.offset).toBe(128);
    expect(buf.subarray(128, 128 + NYXIUM_154_RUNTIME_PATCH_SIGNATURES.entryLength).toString("hex")).toBe(
      NYXIUM_154_RUNTIME_PATCH_SIGNATURES.patchedEntryHex
    );

    // Re-running is idempotent
    const second = patchRuntimeLeakInBuffer(buf);
    expect(second.status).toBe("already_patched");
    expect(second.offset).toBe(128);

    // Missing secondary anchor is rejected
    const noSecondary = buildSyntheticChromeDll(false, false);
    expect(patchRuntimeLeakInBuffer(noSecondary).status).toBe("not_applicable");

    // Duplicate matches are rejected fail-closed
    const duplicated = buildSyntheticChromeDll(true, true);
    expect(patchRuntimeLeakInBuffer(duplicated).status).toBe("not_applicable");
  });

  test("patches chrome.dll inside versioned Nyxium directory while strictly skipping system chrome.exe", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-binpatch-"));
    tempDirs.push(root);

    const nyxExe = path.join(root, "nyxium.exe");
    const verDir = path.join(root, "154.0.8037.57");
    fs.mkdirSync(verDir, { recursive: true });
    fs.writeFileSync(nyxExe, "MZ");
    const dllPath = path.join(verDir, "chrome.dll");
    fs.writeFileSync(dllPath, buildSyntheticChromeDll(true, false));

    // Must refuse to touch system chrome.exe by default
    const sysChrome = path.join(root, "chrome.exe");
    fs.writeFileSync(sysChrome, "MZ");
    const skipped = patchNyxiumEngineRuntimeLeak(sysChrome);
    expect(skipped.status).toBe("skipped_non_nyxium");

    // Patches Nyxium's chrome.dll on disk and is idempotent
    const res1 = patchNyxiumEngineRuntimeLeak(nyxExe);
    expect(res1.status).toBe("patched");
    expect(res1.dllPath).toBe(dllPath);
    expect(res1.offset).toBe(128);

    const res2 = patchNyxiumChromeDllFile(dllPath);
    expect(res2.status).toBe("already_patched");
    expect(res2.offset).toBe(128);

    // Missing file returns not_found
    const missing = patchNyxiumChromeDllFile(path.join(root, "missing.dll"));
    expect(missing.status).toBe("not_found");
  });
});
