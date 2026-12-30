import { chromium } from "playwright-core";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

function emit(type, payload = {}) {
  process.stdout.write(`${JSON.stringify({ type, ...payload })}\n`);
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function connectWithRetry(endpoint, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await chromium.connectOverCDP(endpoint, {
        timeout: Math.max(1000, Math.min(8000, deadline - Date.now())),
      });
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw lastError ?? new Error("Could not connect to browser CDP endpoint");
}

async function main() {
  const raw = await readStdin();
  let request;
  try {
    request = JSON.parse(raw);
  } catch {
    emit("error", { message: "Invalid runner request JSON" });
    process.exit(1);
  }
  const log = (...args) => {
    const message = args
      .map((value) => (typeof value === "string" ? value : JSON.stringify(value)))
      .join(" ");
    emit("log", { message });
  };
  let browser;
  let tempDir;
  try {
    if (!request.endpoint) throw new Error("No CDP endpoint available for this profile runtime");
    browser = await connectWithRetry(request.endpoint, request.connectTimeoutMs ?? 20000);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());
    tempDir = mkdtempSync(join(tmpdir(), "nyxium-script-"));
    const scriptPath = join(tempDir, "script.mjs");
    writeFileSync(scriptPath, String(request.source ?? ""), "utf8");
    const mod = await import(`${pathToFileURL(scriptPath).href}?t=${Date.now()}`);
    const fn = mod.default ?? mod.run ?? mod.main;
    if (typeof fn !== "function") {
      throw new Error("JavaScript script must export a default async function");
    }
    const data = await fn({
      browser,
      context,
      page,
      profile: request.profile ?? {},
      inputs: request.inputs ?? {},
      credentials: request.credentials ?? {},
      secrets: request.secrets ?? {},
      log,
    });
    if (data !== undefined) emit("result", { data });
    emit("done", { ok: true });
    process.exitCode = 0;
  } catch (error) {
    emit("error", { message: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  } finally {
    if (tempDir) {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of temporary script file.
      }
    }
    // Do not call browser.close(): disconnecting the CDP socket is enough and
    // keeps a user-opened browser alive when the run finishes.
    if (browser && browser.isConnected && browser.isConnected()) {
      try {
        browser.close().catch(() => {});
      } catch {
        // ignore
      }
    }
  }
}

main();
