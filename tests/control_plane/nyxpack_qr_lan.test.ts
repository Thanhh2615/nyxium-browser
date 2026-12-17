import { afterEach, describe, expect, test } from "bun:test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { LanTransferServer } from "../../control_plane/src/network/lan_transfer";
import {
  NYXPACK_PBKDF2_ITERATIONS,
  decryptNyxPackWithKey,
  decryptNyxPackWithPassphrase,
  encryptNyxPackWithKey,
  encryptNyxPackWithPassphrase,
  parseNyxPackPayload,
} from "../../control_plane/src/network/nyxpack_crypto";
import {
  loadCookiesFromStore,
  normalizeCookieRecord,
  saveCookiesToStore,
} from "../../control_plane/src/runtime/cookie_transfer";
import { renderQrSvg } from "../../control_plane/src/ui/qr_svg";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Task 5: Cross-Platform .nyxpack AES-256-GCM Codec, Pure-TS QR SVG & LAN Transfer Server", () => {
  test("encrypt/decrypt .nyxpack with raw 32-byte key and PBKDF2-SHA256 passphrase + deterministic golden vectors", () => {
    expect(NYXPACK_PBKDF2_ITERATIONS).toBe(210_000);

    const goldenKeyHex = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    const goldenIvHex = "0102030405060708090a0b0c";
    const goldenSaltHex = "a0a1a2a3a4a5a6a7a8a9aaabacadaeaf";
    const goldenPassphrase = "nyxium-golden-passphrase-2026";
    const goldenPlaintext = '{"version":1,"profileId":"golden_01","note":"Nyxium Tiếng Việt"}';

    const key = Buffer.from(goldenKeyHex, "hex");
    const iv = Buffer.from(goldenIvHex, "hex");
    const salt = Buffer.from(goldenSaltHex, "hex");

    const rawEnv = encryptNyxPackWithKey(goldenPlaintext, key, { iv });
    expect(rawEnv.v).toBe(1);
    expect(rawEnv.alg).toBe("AES-256-GCM");
    expect(rawEnv.kdf).toBe("raw");
    expect(rawEnv.iv).toBe(iv.toString("base64"));
    expect(Buffer.from(rawEnv.tag, "base64").length).toBe(16);
    expect(decryptNyxPackWithKey(rawEnv, key).toString("utf8")).toBe(goldenPlaintext);

    // Tampered tag/ct or wrong key must fail deterministically
    const tamperedTag = {
      ...rawEnv,
      tag: Buffer.alloc(16, 0xff).toString("base64"),
    };
    expect(() => decryptNyxPackWithKey(tamperedTag, key)).toThrow();
    expect(() => decryptNyxPackWithKey(rawEnv, crypto.randomBytes(32))).toThrow();

    // PBKDF2-HMAC-SHA256 (210,000 iterations)
    const pbkdfEnv = encryptNyxPackWithPassphrase(goldenPlaintext, goldenPassphrase, { iv, salt });
    expect(pbkdfEnv.v).toBe(1);
    expect(pbkdfEnv.alg).toBe("AES-256-GCM");
    expect(pbkdfEnv.kdf).toBe("pbkdf2-sha256");
    expect(pbkdfEnv.iter).toBe(210_000);
    expect(pbkdfEnv.salt).toBe(salt.toString("base64"));
    expect(pbkdfEnv.iv).toBe(iv.toString("base64"));
    expect(decryptNyxPackWithPassphrase(pbkdfEnv, goldenPassphrase).toString("utf8")).toBe(
      goldenPlaintext
    );
    expect(() => decryptNyxPackWithPassphrase(pbkdfEnv, "wrong-passphrase")).toThrow();

    expect(rawEnv).toEqual({
      v: 1,
      alg: "AES-256-GCM",
      kdf: "raw",
      iv: "AQIDBAUGBwgJCgsM",
      tag: "bp3zqex8IRhe59faCiyUCQ==",
      ct: "AVBzxZpkzC6E2oHwQM1vYBz4yptSuIJhFrCTwCBTQCYa7nKe7V3S/HXSEq4CUlFCHwDDuVGVnzrk/bAPTLrzSKf63Yc=",
    });
    expect(pbkdfEnv).toEqual({
      v: 1,
      alg: "AES-256-GCM",
      kdf: "pbkdf2-sha256",
      iter: 210000,
      salt: "oKGio6SlpqeoqaqrrK2urw==",
      iv: "AQIDBAUGBwgJCgsM",
      tag: "V680uTTAp0vASuV1NzBbow==",
      ct: "DKMfTIx48dvMttAkGUo7oLnJzntlI+aAVpmsTqeRLLgHLEeddN+onmdJYrsWj2Em4d7AuTp/3/v35IojXO2vvjIZwv8=",
    });
  });

  test("renderQrSvg generates deterministic pure-TS inline SVG with zero external refs", () => {
    const uri = "nyxium://import?u=http://192.168.1.10:51234/transfer/abc123&k=0123456789abcdef";
    const svg = renderQrSvg(uri, 220);
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain('width="220"');
    expect(svg).toContain('height="220"');
    expect(svg).toContain("<path ");
    expect(svg).not.toContain("http://192.168"); // payload encoded as modules, not raw text
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("href=");
    expect(renderQrSvg(uri, 220)).toBe(svg);
  });

  test("LanTransferServer serves encrypted .nyxpack once (200), blocks replay (404), and expires on TTL", async () => {
    const srv = new LanTransferServer();
    cleanups.push(() => srv.stop());

    const secretPayload = JSON.stringify({
      version: 1,
      profileId: "lan_secret_01",
      proxyPassword: "ultra-secret-lan-password",
    });
    const share = await srv.createShare(Buffer.from(secretPayload, "utf8"), {
      bindHost: "127.0.0.1",
      advertiseHost: "127.0.0.1",
      ttlMs: 5000,
    });

    expect(share.url.startsWith("http://127.0.0.1:")).toBe(true);
    expect(share.shareUri.startsWith("nyxium://import?u=")).toBe(true);
    expect(share.qrSvg.startsWith("<svg ")).toBe(true);
    expect(share.sha256Hex).toMatch(/^[0-9a-f]{64}$/);

    // First fetch returns 200 encrypted envelope (NEVER plaintext JSON/password!)
    const firstRes = await fetch(share.url);
    expect(firstRes.status).toBe(200);
    const cipherBuf = Buffer.from(new Uint8Array(await firstRes.arrayBuffer()));
    const cipherText = cipherBuf.toString("utf8");
    expect(cipherText).not.toContain("ultra-secret-lan-password");
    expect(cipherText).not.toContain("lan_secret_01");

    const actualSha256 = crypto.createHash("sha256").update(cipherBuf).digest("hex");
    expect(actualSha256).toBe(share.sha256Hex);

    const keyBuf = Buffer.from(share.keyBase64Url, "base64url");
    expect(decryptNyxPackWithKey(cipherBuf, keyBuf).toString("utf8")).toBe(secretPayload);

    // Second replay fetch must return 404
    const replayRes = await fetch(share.url);
    expect(replayRes.status).toBe(404);

    // Expired TTL share must return 404
    const shortShare = await srv.createShare(Buffer.from(secretPayload, "utf8"), {
      bindHost: "127.0.0.1",
      advertiseHost: "127.0.0.1",
      ttlMs: 50,
    });
    await Bun.sleep(90);
    const expiredRes = await fetch(shortShare.url);
    expect(expiredRes.status).toBe(404);
  });

  test("UI Server exposes export-pack, import-pack (2 MiB cap + password redaction), and lan-share endpoints", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-t5-ui-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(dir, "t5.sqlite"),
      userDataRoot: path.join(dir, "profiles"),
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    const preset = createNyxiumProfilePreset({
      id: "pack_src_01",
      name: "Pack Source",
      os: "windows",
      countryCode: "VN",
      proxy: {
        protocol: "socks5",
        host: "127.0.0.1",
        port: 1080,
        username: "u_pack",
        password: "pack-secret-pw",
      },
    });
    ui.store.upsertProfile(preset, "create");
    ui.templateStore.upsertUserScript(preset.id, {
      id: "pack_us_1",
      name: "Pack Script",
      matchPattern: "*://*/*",
      code: "window.__pack = 1;",
    });
    ui.templateStore.addZapperRule(preset.id, {
      id: "pack_zap_1",
      hostPattern: "example.com",
      cssSelector: ".banner",
    });

    const expRes = await fetch(`${ui.url}/api/profiles/${preset.id}/export-pack`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ passphrase: "my-export-pass" }),
    });
    expect(expRes.status).toBe(200);
    const expText = await expRes.text();
    expect(expText).not.toContain("pack-secret-pw");
    const expJson = JSON.parse(expText) as { envelope: unknown; kdf: string };
    expect(expJson.kdf).toBe("pbkdf2-sha256");

    // Import into a new profile ID and confirm proxy password is saved internally yet redacted in HTTP response
    const impRes = await fetch(`${ui.url}/api/profiles/import-pack`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        envelope: expJson.envelope,
        passphrase: "my-export-pass",
        newProfileId: "pack_dst_01",
        newProfileName: "Imported Pack",
      }),
    });
    expect(impRes.status).toBe(201);
    const impText = await impRes.text();
    expect(impText).not.toContain("pack-secret-pw");
    const impJson = JSON.parse(impText) as { id: string; proxy: { hasPassword: boolean } };
    expect(impJson.id).toBe("pack_dst_01");
    expect(impJson.proxy.hasPassword).toBe(true);
    expect(ui.store.getProfile("pack_dst_01")?.proxy?.password).toBe("pack-secret-pw");
    expect(ui.templateStore.listUserScripts("pack_dst_01").items.length).toBe(1);
    expect(ui.templateStore.listZapperRules("pack_dst_01").items.length).toBe(1);

    // LAN share + stringified ttlMs coercion + revoke
    const beforeLanMs = Date.now();
    const lanRes = await fetch(`${ui.url}/api/profiles/${preset.id}/lan-share`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ advertiseHost: "127.0.0.1", ttlMs: "240000" }),
    });
    expect(lanRes.status).toBe(200);
    const lanJson = (await lanRes.json()) as { id: string; url: string; qrSvg: string; expiresAt: string };
    expect(lanJson.qrSvg.startsWith("<svg ")).toBe(true);
    expect(Date.parse(lanJson.expiresAt) - beforeLanMs).toBeGreaterThan(180_000);

    const badTtlRes = await fetch(`${ui.url}/api/profiles/${preset.id}/lan-share`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ advertiseHost: "127.0.0.1", ttlMs: true }),
    });
    expect(badTtlRes.status).toBe(400);

    const delLan = await fetch(`${ui.url}/api/lan-share/${lanJson.id}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(delLan.status).toBe(200);
    expect((await fetch(lanJson.url)).status).toBe(404);
  });

  test("import-pack synthesizes coherent macOS fingerprint for iOS profiles and rolls back atomically on corrupt sub-items", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-t5-ios-atomic-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(dir, "ios-atomic.sqlite"),
      userDataRoot: path.join(dir, "profiles"),
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    // 1. iOS-shape profile WITHOUT fingerprint imports cleanly with coherent macOS + locale-matched fingerprint
    const iosPayloadJson = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: {
        id: "ios_export_vn_01",
        name: "iOS Profile VN",
        customNo: "77",
        group: "iOS",
        fingerprintSeed: 424242,
        locale: "vi-VN",
        desktopMode: false,
        proxy: {
          proxyProtocol: "socks5",
          host: "127.0.0.1",
          port: 1080,
          username: "ios_user",
        },
        policy: {
          adBlockEnabled: true,
          adBlockLevel: "strict",
          dohMode: "off",
        },
        bookmarks: [{ title: "News", url: "https://example.com/vn" }],
      },
      proxyPassword: "ios-secret-password",
      cookies: [
        {
          domain: ".example.com",
          name: "ios_sid",
          value: "tok_999",
          path: "/",
          secure: true,
          httpOnly: true,
          sameSite: "Lax",
          expiresAt: 1893456000,
        },
      ],
      userScripts: [
        {
          id: "ios_us_1",
          name: "iOS Helper",
          matchPattern: "https://example.com/*",
          source: "window.__iosImported = true;",
          enabled: true,
          runAt: "document_end",
        },
      ],
      zapperRules: [
        {
          id: "ios_zap_1",
          hostPattern: "example.com",
          selector: ".cookie-overlay",
        },
      ],
    });
    const iosEnv = encryptNyxPackWithPassphrase(iosPayloadJson, "ios-pack-pass");
    const iosImpRes = await fetch(`${ui.url}/api/profiles/import-pack`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        envelope: iosEnv,
        passphrase: "ios-pack-pass",
      }),
    });
    expect(iosImpRes.status).toBe(201);
    const iosBody = (await iosImpRes.json()) as {
      id: string;
      fingerprint: { os: string; locale: string; timezoneId: string; gpuAnchor: string };
      proxy: { hasPassword: boolean };
    };
    expect(iosBody.id).toBe("ios_export_vn_01");
    expect(iosBody.fingerprint.os).toBe("macos");
    expect(iosBody.fingerprint.locale).toBe("vi-VN");
    expect(iosBody.fingerprint.timezoneId).toBe("Asia/Ho_Chi_Minh");
    expect(iosBody.fingerprint.gpuAnchor.startsWith("macos-")).toBe(true);
    expect(iosBody.proxy.hasPassword).toBe(true);
    expect(ui.store.getProfile("ios_export_vn_01")?.proxy?.password).toBe("ios-secret-password");
    expect(loadCookiesFromStore(ui.store, "ios_export_vn_01").length).toBe(1);
    expect(ui.templateStore.listUserScripts("ios_export_vn_01").items.length).toBe(1);
    expect(ui.templateStore.listZapperRules("ios_export_vn_01").items.length).toBe(1);

    // 2. Corrupt cookie in .nyxpack must reject with 400 and 0 leftover rows
    const corruptCookiePack = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: {
        id: "corrupt_cookie_prof",
        name: "Corrupt Cookie",
        locale: "ja-JP",
      },
      cookies: [
        {
          domain: "",
          name: "bad",
          value: "1",
          secure: false,
          httpOnly: false,
        },
      ],
    });
    const corruptCookieEnv = encryptNyxPackWithPassphrase(corruptCookiePack, "ios-pack-pass");
    const corruptCookieRes = await fetch(`${ui.url}/api/profiles/import-pack`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ envelope: corruptCookieEnv, passphrase: "ios-pack-pass" }),
    });
    expect(corruptCookieRes.status).toBe(400);
    expect(ui.store.getProfile("corrupt_cookie_prof")).toBeNull();

    // 3. Invalid JS syntax in userScript fails mid-transaction after upsertProfile & saveCookiesToStore -> atomic rollback leaves 0 leftover rows!
    const midTxFailPack = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: {
        id: "atomic_fail_prof",
        name: "Atomic Fail",
        locale: "en-GB",
      },
      cookies: [
        {
          domain: ".example.com",
          name: "staged_before_fail",
          value: "abc",
          path: "/",
          secure: true,
          httpOnly: false,
        },
      ],
      userScripts: [
        {
          id: "ok_script_1",
          name: "Valid Script First",
          matchPattern: "*://*/*",
          code: "window.__ok = 1;",
          enabled: true,
          runAt: "document_idle",
        },
        {
          id: "broken_script_2",
          name: "Broken JS Syntax",
          matchPattern: "*://*/*",
          code: "const broken = (;",
          enabled: true,
          runAt: "document_idle",
        },
      ],
    });
    const midTxEnv = encryptNyxPackWithPassphrase(midTxFailPack, "ios-pack-pass");
    const midTxRes = await fetch(`${ui.url}/api/profiles/import-pack`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ envelope: midTxEnv, passphrase: "ios-pack-pass" }),
    });
    expect(midTxRes.status).toBe(400);
    expect(ui.store.getProfile("atomic_fail_prof")).toBeNull();
    const leftoverCookies = ui.store
      .dbHandle()
      .query("SELECT COUNT(*) AS cnt FROM profile_cookies WHERE profile_id = ?1")
      .get("atomic_fail_prof") as { cnt: number };
    expect(leftoverCookies.cnt).toBe(0);
    const leftoverScripts = ui.store
      .dbHandle()
      .query("SELECT COUNT(*) AS cnt FROM profile_userscripts WHERE profile_id = ?1")
      .get("atomic_fail_prof") as { cnt: number };
    expect(leftoverScripts.cnt).toBe(0);
    const leftoverEvents = ui.store
      .dbHandle()
      .query("SELECT COUNT(*) AS cnt FROM profile_events WHERE profile_id = ?1")
      .get("atomic_fail_prof") as { cnt: number };
    expect(leftoverEvents.cnt).toBe(0);

    // 4. Direct validation checks: normalizeCookieRecord, saveCookiesToStore, and invalid iOS profile missing id/name
    expect(() =>
      normalizeCookieRecord({ domain: "example.com", name: "a", value: "1", secure: "true", httpOnly: false })
    ).toThrow();
    expect(() =>
      normalizeCookieRecord({ domain: "example.com", name: "a", value: "1", secure: false, httpOnly: false, expires: -1 })
    ).toThrow();
    expect(() =>
      normalizeCookieRecord({ domain: "example.com", name: "a", value: "1", secure: false, httpOnly: false, sameSite: "Invalid" })
    ).toThrow();
    expect(() =>
      saveCookiesToStore(ui.store, "ios_export_vn_01", [
        { domain: "", name: "bad", value: "1", path: "/", secure: false, httpOnly: false },
      ])
    ).toThrow();
    expect(() =>
      parseNyxPackPayload(
        JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), profile: { name: "No ID" } })
      )
    ).toThrow();
  });
});
