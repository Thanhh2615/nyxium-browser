import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === ".git" ||
      entry.name === "build" ||
      entry.name === "dist" ||
      entry.name === ".serena" ||
      entry.name === "node_modules"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

test("Nyxium repository structure, docs, and C++ test binary contract hold", () => {
  const requiredFiles = [
    "README.md",
    "README.vi.md",
    "CHANGELOG.md",
    "CMakeLists.txt",
    "docs/USER_GUIDE_HANDBOOK.md",
    "docs/ARCHITECTURE.md",
    "docs/ANTIDETECT_PARITY.md",
    "docs/CLI_AND_CONFIG_REFERENCE.md",
    "docs/SECURITY_AND_ISOLATION.md",
    "docs/API_AND_OPERATIONS.md",
    "docs/assets/control-center-dark.png",
    "docs/assets/control-center-light.png",
    "docs/assets/profile-drawer-dark.png",
    "docs/assets/proxy-pool-dark.png",
    "docs/assets/command-palette-dark.png",
    "docs/assets/ios-browser-preview.png",
    "control_plane/src/verification/parity_gates.ts",
    "control_plane/src/runtime/profile_runtime_config.ts",
    "control_plane/src/network/isp_bypass.ts",
    "desktop_manager/NyxiumManager.cs",
    "scripts/build_desktop_manager.ps1",
    "engine/nyxium_core/base/scoped_storage.cc",
    "engine/nyxium_core/net/ssrf_guard.cc",
    "engine/nyxium_core/fingerprint/stock_cost_parity.cc",
    "engine/nyxium_core/isolation/one_shot_setter_registry.cc",
    "engine/nyxium_core/platform/policy_switches.cc",
    "ios/project.yml",
    "ios/NyxiumCoreCBridge/NyxiumCoreCBridge.h",
    ".github/workflows/ci.yml",
    ".github/workflows/ios-build.yml",
    "docs/IOS_SIDELOAD_GUIDE.md",
    "LICENSE",
    "SECURITY.md",
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(REPO_ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `Missing required deliverable: ${rel}`);
  }

  const exePath = path.join(REPO_ROOT, "build", "nyxium_cpp_tests.exe");
  assert.equal(fs.existsSync(exePath), true, "Expected compiled build/nyxium_cpp_tests.exe");
  const out = execFileSync(exePath, { encoding: "utf8" });
  assert.match(out, /All C\+\+ Core checks \(Tasks 1-4\) passed/);
});

test("Zero legacy or reference project names remain across repository sources and docs", () => {
  const forbiddenTokens = [
    ["m", "kt"].join(""),
    ["vi", "ai"].join(""),
    ["vi", "-ai"].join(""),
    ["vi", "_ai"].join(""),
    ["hide", "mium"].join(""),
    ["hm", "nz"].join(""),
    ["re", "-154"].join(""),
    ["camou", "cat"].join(""),
    ["alias", "mode"].join(""),
    ["obs", "cura"].join(""),
    ["data", "noa"].join(""),
    ["unified", "2api"].join(""),
    ["config", "\\.chrome"].join(""),
    ["network", "\\.chrome"].join(""),
  ];
  const forbiddenRe = new RegExp(`(${forbiddenTokens.join("|")})`, "i");
  const binaryExts = new Set([".png", ".ico", ".exe", ".dll", ".obj", ".lib", ".pdb", ".woff2", ".ipa", ".tipa", ".zip"]);

  const violations = [];
  for (const file of walkFiles(REPO_ROOT)) {
    const ext = path.extname(file).toLowerCase();
    if (binaryExts.has(ext)) continue;
    const raw = fs.readFileSync(file, "utf8");
    const text =
      path.basename(file) === "bun.lock"
        ? raw.replace(/"sha512-[A-Za-z0-9+/=]+"/g, '""')
        : raw;
    const m = text.match(forbiddenRe);
    if (m) {
      violations.push(`${path.relative(REPO_ROOT, file)}: ${m[0]}`);
    }
  }
  assert.deepEqual(violations, [], `Forbidden reference/legacy strings found: ${violations.join(", ")}`);
});

test("Nyxium branding assets (squircle PNG suite, ICO, manifest, Win32 RC) are valid", () => {
  const icoPath = path.join(REPO_ROOT, "assets", "branding", "nyxium.ico");
  assert.equal(fs.existsSync(icoPath), true, "Missing assets/branding/nyxium.ico");
  const icoBytes = fs.readFileSync(icoPath);
  assert.equal(icoBytes.subarray(0, 4).toString("hex"), "00000100", "Invalid ICO header magic");
  assert.ok(icoBytes.length > 1000, "ICO payload unexpectedly small");

  for (const rel of ["assets/branding/BRANDING", "assets/branding/nyxium_app.rc"]) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, rel)), true, `Missing ${rel}`);
  }

  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    const iconPath = path.join(REPO_ROOT, "assets", "branding", "icons", `nyxium_${size}.png`);
    assert.equal(fs.existsSync(iconPath), true, `Missing nyxium_${size}.png`);
    const buf = fs.readFileSync(iconPath);
    assert.equal(buf.subarray(0, 4).toString("hex"), "89504e47", `Invalid PNG magic for nyxium_${size}.png`);
  }

  const browserIcoPath = path.join(REPO_ROOT, "assets", "branding", "nyxium_browser.ico");
  assert.equal(fs.existsSync(browserIcoPath), true, "Missing assets/branding/nyxium_browser.ico");
  const browserIcoBytes = fs.readFileSync(browserIcoPath);
  assert.equal(browserIcoBytes.subarray(0, 4).toString("hex"), "00000100", "Invalid browser ICO header magic");
  assert.ok(browserIcoBytes.length > 1000, "Browser ICO payload unexpectedly small");
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    const bIconPath = path.join(REPO_ROOT, "assets", "branding", "browser_icons", `nyxium_browser_${size}.png`);
    assert.equal(fs.existsSync(bIconPath), true, `Missing nyxium_browser_${size}.png`);
    const buf = fs.readFileSync(bIconPath);
    assert.equal(buf.subarray(0, 4).toString("hex"), "89504e47", `Invalid PNG magic for nyxium_browser_${size}.png`);
  }

  const rcText = fs.readFileSync(path.join(REPO_ROOT, "assets", "branding", "nyxium_app.rc"), "utf8");
  assert.match(rcText, /IDI_NYXIUM_ICON\s+ICON\s+"nyxium_browser\.ico"/, "nyxium_app.rc must reference browser icon");

  const workspaceSwift = fs.readFileSync(
    path.join(REPO_ROOT, "ios", "NyxiumApp", "UI", "BrowserWorkspaceView.swift"),
    "utf8"
  );
  assert.equal(workspaceSwift.includes("NyxiumFoxMarkShape"), false, "iOS workspace still references legacy fox mark");
  assert.match(workspaceSwift, /Image\("NyxiumBrandMark"\)/, "iOS workspace must render NyxiumBrandMark");

  const brandMarkDir = path.join(
    REPO_ROOT,
    "ios",
    "NyxiumApp",
    "Resources",
    "Assets.xcassets",
    "NyxiumBrandMark.imageset"
  );
  assert.equal(fs.existsSync(path.join(brandMarkDir, "Contents.json")), true, "Missing NyxiumBrandMark.imageset");
  for (const fname of ["NyxiumBrandMark.png", "NyxiumBrandMark@2x.png", "NyxiumBrandMark@3x.png"]) {
    const fpath = path.join(brandMarkDir, fname);
    assert.equal(fs.existsSync(fpath), true, `Missing ${fname}`);
    assert.equal(fs.readFileSync(fpath).subarray(0, 4).toString("hex"), "89504e47", `Invalid PNG magic for ${fname}`);
  }

  const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
  assert.equal(readme.includes("cobalt-obsidian"), false, "README.md still uses outdated cobalt-obsidian icon description");
});

test("GitHub Actions workflows pin all external actions to immutable 40-char commit SHAs and declare contents:read", () => {
  const workflowDir = path.join(REPO_ROOT, ".github", "workflows");
  const workflowFiles = fs.readdirSync(workflowDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
  assert.ok(workflowFiles.length >= 2, "Expected at least ci.yml and ios-build.yml workflows");

  for (const wfName of workflowFiles) {
    const content = fs.readFileSync(path.join(workflowDir, wfName), "utf8");
    assert.match(content, /^permissions:\s*\r?\n\s+contents:\s*read\b/m, `${wfName} missing least-privilege permissions`);
    const usesMatches = [...content.matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
    assert.ok(usesMatches.length >= 1, `${wfName} should reference at least 1 pinned action`);
    for (const ref of usesMatches) {
      assert.match(
        ref,
        /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/,
        `${wfName}: unpinned mutable GitHub Action reference: ${ref}`
      );
    }
  }
});

test("Windows desktop host enforces WebView2 origin isolation, strict IPC parsing, UTF-8 Vietnamese dialogs, and NuGet SHA-256 verification", () => {
  const csPath = path.join(REPO_ROOT, "desktop_manager", "NyxiumManager.cs");
  const psPath = path.join(REPO_ROOT, "scripts", "build_desktop_manager.ps1");
  const cs = fs.readFileSync(csPath, "utf8");
  const ps = fs.readFileSync(psPath, "utf8");

  assert.match(cs, /\bIsAllowedLocalUri\s*\(/);
  assert.match(cs, /\bNavigationStarting\b/);
  assert.match(cs, /\bNewWindowRequested\b/);
  assert.match(cs, /\bExtractJsonStringField\s*\(/);
  assert.match(cs, /\be\.Source\b/);
  assert.match(cs, /Không thể khởi động máy chủ Nyxium Control Center/);
  assert.match(cs, /Lỗi khởi tạo WebView2 Desktop App:/);
  assert.equal(cs.includes("Khong the khoi dong"), false, "Expected UTF-8 Vietnamese diacritics");

  assert.match(ps, /\$ExpectedNupkgSha256\b/);
  assert.match(ps, /ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b/i);
  assert.match(ps, /Get-FileHash/);
  assert.match(ps, /\/codepage:65001\b/);
  assert.match(ps, /lib\\net462\\Microsoft\.Web\.WebView2\.Core\.dll/);
  assert.match(ps, /lib\\net462\\Microsoft\.Web\.WebView2\.WinForms\.dll/);
  assert.match(ps, /runtimes\\win-x64\\native\\WebView2Loader\.dll/);
  assert.equal(ps.includes("Get-ChildItem -Path $ExtractDir -Recurse"), false, "Must not fall back to architecture-agnostic recursive DLL search");
});

test("OSS publish hygiene: zero personal developer paths or Google API key literals remain in repository", () => {
  const personalPathRe = new RegExp(
    [
      ["C:\\\\Users\\\\", "Vi", "tech"].join(""),
      ["\\.gemini\\\\antigravity\\\\", "scratch"].join(""),
      ["AI", "za[0-9A-Za-z_-]{35}"].join(""),
    ].join("|"),
    "i"
  );
  const binaryExts = new Set([".png", ".ico", ".exe", ".dll", ".obj", ".lib", ".pdb", ".woff2", ".ipa", ".tipa", ".zip"]);
  const hits = [];
  for (const file of walkFiles(REPO_ROOT)) {
    const ext = path.extname(file).toLowerCase();
    if (binaryExts.has(ext)) continue;
    const text = fs.readFileSync(file, "utf8");
    const m = text.match(personalPathRe);
    if (m) {
      hits.push(`${path.relative(REPO_ROOT, file)}: ${m[0]}`);
    }
  }
  assert.deepEqual(hits, [], `Publish hygiene violations: ${hits.join(", ")}`);
});

test("CI declares .semgrepignore build/node_modules exclusion while retaining tests/ coverage", () => {
  const ignorePath = path.join(REPO_ROOT, ".semgrepignore");
  assert.equal(fs.existsSync(ignorePath), true, "Missing root .semgrepignore");
  const ignoreLines = fs
    .readFileSync(ignorePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  assert.equal(ignoreLines.includes("build/"), true);
  assert.equal(ignoreLines.includes("node_modules/"), true);
  assert.equal(
    ignoreLines.some((line) => /^\/?tests\/?$/.test(line)),
    false,
    ".semgrepignore must not ignore tests/"
  );
});

test("iOS Swift 6 access control, explicit framework imports, and Xcode SDK-matched Simulator selection hold", () => {
  const workspaceView = fs.readFileSync(
    path.join(REPO_ROOT, "ios", "NyxiumApp", "UI", "BrowserWorkspaceView.swift"),
    "utf8"
  );
  const keychainTests = fs.readFileSync(
    path.join(REPO_ROOT, "ios", "NyxiumTests", "ProfileSQLiteAndKeychainTests.swift"),
    "utf8"
  );
  const coordinator = fs.readFileSync(
    path.join(REPO_ROOT, "ios", "NyxiumApp", "Browser", "ProfileSessionCoordinator.swift"),
    "utf8"
  );
  const iosWorkflow = fs.readFileSync(
    path.join(REPO_ROOT, ".github", "workflows", "ios-build.yml"),
    "utf8"
  );

  assert.equal(
    /\bprivate\s+extension\s+BrowserWorkspaceView\b/.test(workspaceView),
    false,
    "convertAction returning private PendingPostSheetAction must live inside struct BrowserWorkspaceView, not a separate private extension"
  );
  assert.match(
    workspaceView,
    /^\s*private\s+func\s+convertAction\s*\(/m,
    "Expected private func convertAction inside BrowserWorkspaceView"
  );
  assert.match(
    keychainTests,
    /^import Security\b/m,
    "ProfileSQLiteAndKeychainTests uses Security constants and must import Security explicitly"
  );
  assert.match(
    coordinator,
    /^import os\b/m,
    "ProfileSessionCoordinator uses OSAllocatedUnfairLock and must import os explicitly"
  );
  assert.match(
    iosWorkflow,
    /["']xcrun["'],\s*["']--sdk["'],\s*["']iphonesimulator["'],\s*["']--show-sdk-version["']/,
    "ios-build.yml must cap Simulator version to active Xcode SDK"
  );
});
