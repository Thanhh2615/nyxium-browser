import Foundation
import os
import XCTest
@testable import Nyxium

final class NyxPackAndLanTransferTests: XCTestCase {
    // Exact Task 5 Desktop Golden Test Vectors (zero AAD, AES-256-GCM 12B IV + 16B tag, PBKDF2-HMAC-SHA256 210_000 iter)
    private static let task5RawKeyHex = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
    private static let task5IvHex = "0102030405060708090a0b0c"
    private static let task5SaltHex = "a0a1a2a3a4a5a6a7a8a9aaabacadaeaf"
    private static let task5Passphrase = "nyxium-golden-passphrase-2026"
    private static let task5PlaintextUtf8 = #"{"version":1,"profileId":"golden_01","note":"Nyxium Tiếng Việt"}"#
    private static let task5RawEnvelopeJSON = #"{"v":1,"alg":"AES-256-GCM","kdf":"raw","iv":"AQIDBAUGBwgJCgsM","tag":"bp3zqex8IRhe59faCiyUCQ==","ct":"AVBzxZpkzC6E2oHwQM1vYBz4yptSuIJhFrCTwCBTQCYa7nKe7V3S/HXSEq4CUlFCHwDDuVGVnzrk/bAPTLrzSKf63Yc="}"#
    private static let task5Pbkdf2EnvelopeJSON = #"{"v":1,"alg":"AES-256-GCM","kdf":"pbkdf2-sha256","iter":210000,"salt":"oKGio6SlpqeoqaqrrK2urw==","iv":"AQIDBAUGBwgJCgsM","tag":"V680uTTAp0vASuV1NzBbow==","ct":"DKMfTIx48dvMttAkGUo7oLnJzntlI+aAVpmsTqeRLLgHLEeddN+onmdJYrsWj2Em4d7AuTp/3/v35IojXO2vvjIZwv8="}"#

    // Full Desktop NyxPackPayload AES-256-GCM & PBKDF2-HMAC-SHA256 Golden Vectors
    private static let goldenKeyHex = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
    private static let goldenKeyBase64Url = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
    private static let goldenPassphrase = "nyxium-test-passphrase-viet-nam"

    private static let goldenRawEnvelopeJSON = #"""
    {"v":1,"alg":"AES-256-GCM","kdf":"raw","iv":"oaKjpKWmp6ipqqus","tag":"wtxgfwiDivl/TcYrF/VCxA==","ct":"Xc3xCoYmVwDgXIhBeOCpCxL4WFsSIRXzwKUVYlQqUfsjtYvL0iV43+hDx83vVw7TmBLy3QcNg4RSvH8PwF8db8kHFitryVI0kPT6QMOwZNm/cwPtBp4g8HjIm6GyqmM+WvU5HsxOFAuyg3Nrab6XBv4CagNUAl/uFPtepH+Rtz4r/4a/HgplbWBOIV4XDr+nct3GOdsfn2KKV47PfmRugrh+uoNZ7mXUbI+DlHVo1swOg0Pl1G3G0Oz1ZHQWkah0Vpwu2gE1X9BznOz9bVHLYQy4LERsohfsHew9qe9lQQ/VGsGRR76+4LPBdcxYi2DLzQ5QwRlAV4zWx6VqfgNfn5PnVKK6nEi7xfykSBGfy0hDNmc/W7cIr4uuA7t0EfoZkkeAIyuihoNeU8zu6LsOPd0iWkT0V96GHGHWrZxQpnrD68U3pbT13z00ynZTjuVUdxBlmUr9ME5gmqc+ltMBE0vli8Z3kj0eQ8lc7sw2Hyyq4FN0uzvJFoCEuaVDlV7Nads1IjPa4dzPmP4kU9H83+YPH6PJ0SsC2EYi1YjP7KGDI3ZljLAz5iPKjZv6WkUtSUnAkVnCqPw93BhoEwYF4WvSjVwXMX4XG+GcULnuT81cgWwNGtHnk0SSxcvm+gzFkRc9ImuJUDQZpSlGIE5o9sJujDCSL0RtTMYAjh04uaZa8MHclNb4YG3wZdulTQvThyg/NQs2MBbnMhxIoUeyqrkzOSgLb6ZbfFZW2iDj+muhZOs7K5FmpfXyy3Y+UzINAaKOsAa0oXQRFQ1PzIMvi0P8N2vveYbFryy0j9K0SEIyaFI8dZwgHuY3LHgQUU1sJz9+7ihAks4oywjKXBxz69bM2S8fQav/Chas3kaxJUcVnlZnItNAu/nchF7frVMjvS2xxeZc1Ss3RNY1BK67+NAMV7cgJQNvrF+e/dD3A13yu5VHTl+gOV8HNH3mhcZ4XXA+XDLFS+PD3DJ987BtL1sziFCpt7ElAPmnIEk3OBmyenVf03HZ+HGTptTS6ApYuGIaFFGaT0yVNs3xw1HOuLzZPG1xXpWFYg//qOXucIpruFe1Pbb1rxA0KX4+Hq6xEuYsC4Pg06MWbDME/7AysOQqPPXCAJwy9hBCtkxkc6xrcL3idnSRFTQ/uzHbCrqSTdgl7UYDP8shfQ=="}
    """#
    private static let goldenRawEnvelopeSha256 = "cd7dbb8db825b11c8b01f589000b2dfaf5d87f5f03c187706ad36b66cb591c01"

    private static let goldenPbkdfEnvelopeJSON = #"""
    {"v":1,"alg":"AES-256-GCM","kdf":"pbkdf2-sha256","iter":210000,"salt":"EBESExQVFhcYGRobHB0eHw==","iv":"oaKjpKWmp6ipqqus","tag":"i/EAlNBtsDtDCDWEakcIJg==","ct":"WOKV66KhZnQZYsEKL6Ru7+KJSXZ2pIZ9Jqw044/MAcF0OnutwcGh+Lrw6nSb22+l2S2K28Lc/1rVGMi5UJZW8MO4z3w1xSswrnn2hrhZSPH9qp8BnZiPEX1Pf8goubH/bvV2KQpwRdTXoRf2mi1MlIddBtng+2JKvU8TP9EMLM8QPcLgsehB1zpCmUFQEO4m/3uV+7n9+/IgtpTqjy1bo4JlzYsKrGPAaybAryy51S52uqbtnQeSc7UAeO/m+srzK2KrflS+EF+d2nyRQYZ65rnUYBVAsAewf3Ayoi2zoNSG7DLkKrBFQyPTZSdv+4Zrvg3ujq4Lb+1vt+it894mUj1BrY7aghUsdCcwQSwIb+ovPWUNgM1sPbiEks7NQOndkk5JDj5mdeOW8S7uzU1aQ0He/5f/NgPU9OJH536vFySFOUaiFR2ZXZD+1wt4EYJHMgC7yGyklIMPmCYFw9b0Y/tf0yT5iw2H/HKRzmxmGFI9edHaLs64S9BYwqmk/ZuEai5j3WEDTNy+bLKb98W4nfzkc3S2GfiM9jQHgYQsMimvrrIzEZGqbLhLuj89Df5AEg5gN362WqddZXqZlVZGw4Cl2G0QTzkOJ4enguHeWULXu+7w2/0kd1Zb4mmGFLu7fS8QsrufZSRMcNmMSdqLat7ROwtzHpLJqpa7/czGTl0qCi8KQcwwU1TOSJSY5vuYqvPdCa2jAlJTRpmc0iTWzG0Gul6OIxtYK0dJbMSvgDv9bY8loXc7WjeX5OISQJ7XsQn3Z6Qh2khZe/E8BCKj4RnNLTowOp4482COhOTPuaFo41YeDzLD+Yh0M556XHKmLGjZ0AIfPhpX0q186TAVqLjFpCZjPOCkGmiFlg24sWwPJUZsAlEN8mDtw8f4R0vOm8cppJtEFENCLy92mNWNzOUbkWHM2gypdY778gW/dYkgzs+XhiDo3uM+nmJolc3hfPXe4NoY5wSPCKKqTt2YstyVWVh5uiXGycSAnFKxvN6ySlAcRu8qG2tsw13rW9q8Ebq3Y7+vvs10qdRSedCPt1V+BZlzoroF3FRbHkIylzv5stkMExymVk1WnaVJT1oq4ovynGSnGtoT7eJ8Nkr3AzGOocNPhHowRwwsLm57yIEzUUNUWOe+bBcBWACkM+cWqExyibndalPNyQ=="}
    """#

    func testTask5ExactGoldenByteInteropMatchesDesktopByteForByte() throws {
        let task5Key = try XCTUnwrap(Self.dataFromHex(Self.task5RawKeyHex))
        let task5Iv = try XCTUnwrap(Self.dataFromHex(Self.task5IvHex))
        let task5Salt = try XCTUnwrap(Self.dataFromHex(Self.task5SaltHex))
        let expectedPlaintext = Data(Self.task5PlaintextUtf8.utf8)

        let decryptedRaw = try NyxPackCrypto.decryptRawWithKey(
            Data(Self.task5RawEnvelopeJSON.utf8),
            keyData: task5Key
        )
        XCTAssertEqual(decryptedRaw, expectedPlaintext)
        XCTAssertEqual(String(data: decryptedRaw, encoding: .utf8), Self.task5PlaintextUtf8)

        let decryptedPbkdf = try NyxPackCrypto.decryptRawWithPassphrase(
            Data(Self.task5Pbkdf2EnvelopeJSON.utf8),
            passphrase: Self.task5Passphrase
        )
        XCTAssertEqual(decryptedPbkdf, expectedPlaintext)

        // Deterministic re-encryption with fixed IV & salt produces exact matching ciphertext & tag.
        let reEncodedRaw = try NyxPackCrypto.encryptRawWithKey(expectedPlaintext, keyData: task5Key, ivData: task5Iv)
        let reEnvRaw = try JSONDecoder().decode(NyxPackEnvelope.self, from: reEncodedRaw)
        let origEnvRaw = try JSONDecoder().decode(NyxPackEnvelope.self, from: Data(Self.task5RawEnvelopeJSON.utf8))
        XCTAssertEqual(reEnvRaw, origEnvRaw)

        let reEncodedPbkdf = try NyxPackCrypto.encryptRawWithPassphrase(
            expectedPlaintext,
            passphrase: Self.task5Passphrase,
            saltData: task5Salt,
            ivData: task5Iv
        )
        let reEnvPbkdf = try JSONDecoder().decode(NyxPackEnvelope.self, from: reEncodedPbkdf)
        let origEnvPbkdf = try JSONDecoder().decode(NyxPackEnvelope.self, from: Data(Self.task5Pbkdf2EnvelopeJSON.utf8))
        XCTAssertEqual(reEnvPbkdf, origEnvPbkdf)

        // Verify Desktop `cssSelector` + `code` + fractional ISO-8601 `.123Z` timestamps + >128-char scoped IDs decode & persist cleanly.
        let longScriptId = String(repeating: "s", count: 120)
        let longRuleId = String(repeating: "z", count: 120)
        let desktopItemsJson = """
        {
          "version": 1,
          "exportedAt": "2026-12-16T22:57:15.123Z",
          "profile": {
            "id": "desk_01",
            "name": "Desktop Pack",
            "createdAt": "2026-12-16T22:57:15.123Z",
            "updatedAt": "2026-12-16T22:57:15.456Z"
          },
          "bookmarks": [{ "title": "Home", "url": "https://example.com", "createdAt": "2026-12-16T22:57:15.789Z" }],
          "userScripts": [{ "id": "\(longScriptId)", "name": "Hide", "matchPattern": "*://*/*", "code": "console.log(1);", "enabled": true, "runAt": "document_idle", "updatedAt": "2026-12-16T22:57:15.123Z" }],
          "zapperRules": [{ "id": "\(longRuleId)", "hostPattern": "example.com", "cssSelector": ".sticky-ad", "createdAt": "2026-12-16T22:57:15.999Z" }]
        }
        """
        let decodedDesktop = try NyxPackCrypto.decodePayload(Data(desktopItemsJson.utf8))
        XCTAssertEqual(decodedDesktop.bookmarks.count, 1)
        XCTAssertEqual(decodedDesktop.userScripts.first?.source, "console.log(1);")
        XCTAssertEqual(decodedDesktop.userScripts.first?.runAt, .documentIdle)
        XCTAssertEqual(decodedDesktop.zapperRules.first?.selector, ".sticky-ad")
    }

    func testGoldenDesktopVectorsDecryptByteForByteAndRejectTampering() throws {
        let keyData = try XCTUnwrap(Self.dataFromHex(Self.goldenKeyHex))
        XCTAssertEqual(keyData.count, 32)
        XCTAssertEqual(NyxPackCrypto.decodeBase64Flexible(Self.goldenKeyBase64Url), keyData)

        // 1. Raw AES-256-GCM vector from Node/Bun crypto
        let rawEnvelopeData = Data(Self.goldenRawEnvelopeJSON.utf8)
        XCTAssertEqual(LanTransferReceiver.sha256Hex(rawEnvelopeData), Self.goldenRawEnvelopeSha256)

        let rawPayload = try NyxPackCrypto.decryptWithKey(rawEnvelopeData, keyData: keyData)
        XCTAssertEqual(rawPayload.profile.id, "golden_01")
        XCTAssertEqual(rawPayload.profile.name, "Golden Vector")
        XCTAssertEqual(rawPayload.profile.locale, "en-US")
        XCTAssertEqual(rawPayload.profile.proxy?.proxyProtocol, .socks5)
        XCTAssertEqual(rawPayload.profile.proxy?.host, "45.33.32.156")
        XCTAssertEqual(rawPayload.profile.proxy?.port, 1080)
        XCTAssertEqual(rawPayload.profile.proxy?.username, "nyx")
        XCTAssertEqual(rawPayload.profile.policy.dohMode, .cloudflare)
        XCTAssertEqual(rawPayload.profile.policy.dohCustomURL, "https://1.1.1.1/dns-query")
        XCTAssertEqual(rawPayload.profile.policy.popupMode, .block)
        XCTAssertEqual(rawPayload.proxyPassword, "golden-secret-pw")
        XCTAssertEqual(rawPayload.cookies.first?.domain, ".example.com")
        XCTAssertEqual(rawPayload.cookies.first?.httpOnly, true)
        XCTAssertEqual(rawPayload.bookmarks.first?.url, "https://example.com/docs")
        XCTAssertEqual(rawPayload.userScripts.first?.id, "us1")
        XCTAssertEqual(rawPayload.zapperRules.first?.selector, ".banner")

        // 2. PBKDF2-HMAC-SHA256 (210_000 iterations) vector from Node/Bun crypto
        let pbkdfPayload = try NyxPackCrypto.decryptWithPassphrase(
            Data(Self.goldenPbkdfEnvelopeJSON.utf8),
            passphrase: Self.goldenPassphrase
        )
        XCTAssertEqual(pbkdfPayload.profile.id, rawPayload.profile.id)
        XCTAssertEqual(pbkdfPayload.proxyPassword, "golden-secret-pw")
        XCTAssertEqual(pbkdfPayload.cookies, rawPayload.cookies)

        // 3. Wrong passphrase and tampered GCM tag must fail cleanly
        XCTAssertThrowsError(
            try NyxPackCrypto.decryptWithPassphrase(Data(Self.goldenPbkdfEnvelopeJSON.utf8), passphrase: "wrong-password")
        ) { err in
            XCTAssertEqual(err as? NyxPackCryptoError, .authenticationFailed)
        }

        let tamperedJson = Self.goldenRawEnvelopeJSON.replacingOccurrences(
            of: "wtxgfwiDivl/TcYrF/VCxA==",
            with: "AAAAAAAAAAAAAAAAAAAAAA=="
        )
        XCTAssertThrowsError(
            try NyxPackCrypto.decryptWithKey(Data(tamperedJson.utf8), keyData: keyData)
        ) { err in
            XCTAssertEqual(err as? NyxPackCryptoError, .authenticationFailed)
        }

        // 4. Local iOS encrypt -> decrypt round-trip
        let reEncrypted = try NyxPackCrypto.encryptWithPassphrase(rawPayload, passphrase: "roundtrip-passphrase")
        let reDecrypted = try NyxPackCrypto.decryptWithPassphrase(reEncrypted, passphrase: "roundtrip-passphrase")
        XCTAssertEqual(reDecrypted.profile.id, rawPayload.profile.id)
        XCTAssertEqual(reDecrypted.proxyPassword, rawPayload.proxyPassword)
    }

    func testCookieStoreBridgeJsonAndNetscapeHttpOnlyRoundTrip() throws {
        let sample = [
            NyxPackCookie(
                domain: ".example.com",
                path: "/",
                name: "session_id",
                value: "tok_999",
                secure: true,
                httpOnly: true,
                expiresAt: 1_893_456_000,
                sameSite: "lax"
            ),
            NyxPackCookie(
                domain: "sub.example.com",
                path: "/app",
                name: "theme",
                value: "obsidian",
                secure: false,
                httpOnly: false,
                expiresAt: nil
            ),
        ]

        let netscape = try CookieStoreBridge.serializeCookies(sample, format: .netscape)
        XCTAssertTrue(netscape.contains("#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1893456000\tsession_id\ttok_999"))
        XCTAssertTrue(netscape.contains("sub.example.com\tFALSE\t/app\tFALSE\t0\ttheme\tobsidian"))

        let parsedNetscape = try CookieStoreBridge.parseCookies(netscape, format: .netscape)
        XCTAssertEqual(parsedNetscape.count, 2)
        XCTAssertEqual(parsedNetscape[0].domain, ".example.com")
        XCTAssertEqual(parsedNetscape[0].httpOnly, true)
        XCTAssertEqual(parsedNetscape[0].secure, true)
        XCTAssertEqual(parsedNetscape[0].value, "tok_999")
        XCTAssertEqual(parsedNetscape[1].httpOnly, false)

        let json = try CookieStoreBridge.serializeCookies(sample, format: .json)
        let parsedJson = try CookieStoreBridge.parseCookies(json, format: .json)
        XCTAssertEqual(parsedJson, sample)

        let httpCookies = CookieStoreBridge.toHTTPCookies(parsedNetscape)
        XCTAssertEqual(httpCookies.count, 2)
        XCTAssertEqual(httpCookies.first?.isHTTPOnly, true)
    }

    @MainActor
    func testLanTransferReceiverBlocksMetadataEnforcesSha256AndPersistsImportedProfile() async throws {
        // 1. Metadata 169.254.169.254 and public IPs must be blocked BEFORE network fetch
        let blockedUris = [
            "nyxium://import?u=http://169.254.169.254:8080/transfer/abc&k=\(Self.goldenKeyBase64Url)",
            "nyxium://import?u=http://8.8.8.8:51234/transfer/abc&k=\(Self.goldenKeyBase64Url)",
            "nyxium://import?u=http://evil.example:51234/transfer/abc&k=\(Self.goldenKeyBase64Url)",
        ]
        for uri in blockedUris {
            do {
                _ = try await LanTransferReceiver.importFromShareURI(uri) { _ in
                    XCTFail("Network fetcher must never be invoked for forbidden LAN host: \(uri)")
                    throw LanTransferError.invalidResponse
                }
                XCTFail("Expected forbiddenTransferHost for \(uri)")
            } catch let err as LanTransferError {
                guard case .forbiddenTransferHost = err else {
                    XCTFail("Expected forbiddenTransferHost, got \(err)")
                    return
                }
            }
        }

        // 2. SHA-256 mismatch rejects cleanly before decrypting
        let rfc1918UriBadSha = "nyxium://import?u=http://192.168.1.10:51234/transfer/abc&k=\(Self.goldenKeyBase64Url)&sha256=\(String(repeating: "0", count: 64))"
        do {
            _ = try await LanTransferReceiver.importFromShareURI(rfc1918UriBadSha) { req in
                let url = try XCTUnwrap(req.url)
                let resp = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil))
                return (Data(Self.goldenRawEnvelopeJSON.utf8), resp)
            }
            XCTFail("Expected sha256Mismatch")
        } catch let err as LanTransferError {
            XCTAssertEqual(err, .sha256Mismatch)
        }

        // 3. Valid RFC1918 fetch + SHA-256 verification (`h=` + `X-Nyxium-Sha256`) succeeds, and replay 404 fails cleanly
        let validUri = "nyxium://import?u=http%3A%2F%2F192.168.1.10%3A51234%2Ftransfer%2Fabcdef0123456789abcdef01&k=\(Self.goldenKeyBase64Url)&h=\(Self.goldenRawEnvelopeSha256)"
        let fetchCount = OSAllocatedUnfairLock(initialState: 0)
        let fetcher: LanTransferReceiver.DataFetcher = { req in
            let attempt = fetchCount.withLock { count -> Int in
                count += 1
                return count
            }
            let url = try XCTUnwrap(req.url)
            if attempt == 1 {
                let resp = try XCTUnwrap(HTTPURLResponse(
                    url: url,
                    statusCode: 200,
                    httpVersion: "HTTP/1.1",
                    headerFields: ["X-Nyxium-Sha256": Self.goldenRawEnvelopeSha256]
                ))
                return (Data(Self.goldenRawEnvelopeJSON.utf8), resp)
            }
            let resp404 = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil))
            return (Data(), resp404)
        }

        let importedPayload = try await LanTransferReceiver.importFromShareURI(validUri, fetcher: fetcher)
        XCTAssertEqual(importedPayload.profile.id, "golden_01")

        do {
            _ = try await LanTransferReceiver.importFromShareURI(validUri, fetcher: fetcher)
            XCTFail("Expected HTTP 404 on replay fetch")
        } catch let err as LanTransferError {
            XCTAssertEqual(err, .httpError(404))
        }

        // 4. Full coordinator persistence (SQLite v2 + Keychain password + bookmarks + scripts + zapper)
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-pack-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = try ProfileSQLiteStore(databaseURL: tempDir.appendingPathComponent("profiles.sqlite"))
        defer { store.close() }
        let secrets = PackTestSecretStore()
        let suiteName = "com.nyxium.pack.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let coordinator = ProfileSessionCoordinator(
            store: store,
            secrets: secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: tempDir.appendingPathComponent(".install_marker"),
            userDefaults: defaults
        )
        await coordinator.bootstrap()

        let persisted = try await coordinator.importNyxPackPayload(importedPayload)
        XCTAssertEqual(persisted.id, "golden_01")
        XCTAssertEqual(try secrets.loadProxyPassword(forProfileId: persisted.id), "golden-secret-pw")
        XCTAssertEqual(coordinator.listBookmarks(for: persisted.id).first?.url, "https://example.com/docs")
        XCTAssertEqual(coordinator.listUserScripts(for: persisted.id).count, 1)
        XCTAssertEqual(coordinator.listZapperRules(for: persisted.id).count, 1)

        // 5. Importing Desktop fractional-ISO payload with long script/rule IDs persists cleanly without truncation errors
        let longId = String(repeating: "x", count: 125)
        let fractionalDesktopJson = """
        {
          "version": 1,
          "exportedAt": "2026-12-16T22:57:15.123Z",
          "profile": { "id": "desk_iso_01", "name": "Desktop ISO", "createdAt": "2026-12-16T22:57:15.123Z" },
          "bookmarks": [{ "title": "BM", "url": "https://example.org", "createdAt": "2026-12-16T22:57:15.456Z" }],
          "userScripts": [{ "id": "\(longId)", "name": "US", "matchPattern": "*://*/*", "code": "window.__a=1;", "enabled": true, "runAt": "document_idle", "updatedAt": "2026-12-16T22:57:15.789Z" }],
          "zapperRules": [{ "id": "\(longId)", "hostPattern": "example.org", "cssSelector": ".ad", "createdAt": "2026-12-16T22:57:15.999Z" }]
        }
        """
        let fractionalPayload = try NyxPackCrypto.decodePayload(Data(fractionalDesktopJson.utf8))
        let persistedDesktop = try await coordinator.importNyxPackPayload(fractionalPayload)
        XCTAssertEqual(coordinator.listBookmarks(for: persistedDesktop.id).count, 1)
        XCTAssertEqual(coordinator.listUserScripts(for: persistedDesktop.id).count, 1)
        XCTAssertEqual(coordinator.listZapperRules(for: persistedDesktop.id).count, 1)
    }

    func testEncodePayloadPopulatesCoherentDesktopFingerprintAndDecryptAutoHandlesRawKeys() throws {
        let proxy = ProfileProxyConfig(
            proxyProtocol: .socks5,
            host: "45.33.32.156",
            port: 1080,
            username: "nyx",
            rotationURL: "https://rotate.example.com/ip"
        )
        let policy = ProfilePolicyConfig(
            adBlockEnabled: true,
            adBlockLevel: .strict,
            dohMode: .custom,
            dohCustomURL: "https://dns.example.com/dns-query",
            webrtcRelayGuardEnabled: true,
            popupMode: .block
        )
        let profile = NyxiumProfileRecord(
            id: "ios_export_01",
            name: "iOS Export",
            fingerprintSeed: 123456,
            locale: "vi-VN",
            proxy: proxy,
            policy: policy,
            bookmarks: [ProfileBookmark(title: "Home", url: "https://example.com")]
        )
        let script = ProfileUserScript(
            id: "us_exp_1",
            profileId: profile.id,
            name: "Clean",
            matchPattern: "*://*/*",
            source: "window.__clean = true;",
            runAt: .documentStart
        )
        let zapper = ZapperRule(
            id: "zap_exp_1",
            profileId: profile.id,
            hostPattern: "example.com",
            selector: ".promo-banner"
        )
        let payload = NyxPackPayload(
            profile: profile,
            proxyPassword: "pw-export",
            bookmarks: profile.bookmarks,
            userScripts: [script],
            zapperRules: [zapper]
        )

        let encoded = try NyxPackCrypto.encodePayload(payload)
        let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        let profileDict = try XCTUnwrap(root["profile"] as? [String: Any])
        let fp = try XCTUnwrap(profileDict["fingerprint"] as? [String: Any])

        XCTAssertEqual(fp["os"] as? String, "macos")
        XCTAssertEqual(fp["cpuArch"] as? String, "arm64")
        XCTAssertEqual(fp["cpuCores"] as? Int, 8)
        XCTAssertEqual(fp["deviceMemoryGb"] as? Int, 8)
        XCTAssertEqual(fp["gpuAnchor"] as? String, "macos-metal-apple-850a91233555")
        XCTAssertEqual(fp["webglVendor"] as? String, "Google Inc. (Apple)")
        XCTAssertEqual(
            fp["webglRenderer"] as? String,
            "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)"
        )
        XCTAssertTrue((fp["userAgent"] as? String)?.contains("Macintosh") ?? false)
        XCTAssertEqual(fp["platform"] as? String, "MacIntel")
        XCTAssertEqual(fp["noiseStrategy"] as? String, "zero-pixel-noise")
        XCTAssertEqual(fp["locale"] as? String, "vi-VN")
        XCTAssertEqual(fp["languages"] as? [String], ["vi-VN", "vi", "en-US", "en"])
        XCTAssertEqual(fp["timezoneId"] as? String, "Asia/Ho_Chi_Minh")
        XCTAssertEqual(fp["webrtcPolicy"] as? String, "disable_non_proxied_udp")

        let screen = try XCTUnwrap(fp["screen"] as? [String: Any])
        XCTAssertEqual(screen["width"] as? Int, 1440)
        XCTAssertEqual(screen["height"] as? Int, 900)
        XCTAssertEqual(screen["colorDepth"] as? Int, 24)
        XCTAssertEqual(screen["deviceScaleFactor"] as? Int, 2)

        let proxyDict = try XCTUnwrap(profileDict["proxy"] as? [String: Any])
        XCTAssertEqual(proxyDict["protocol"] as? String, "socks5")
        XCTAssertEqual(proxyDict["rotationUrl"] as? String, "https://rotate.example.com/ip")

        let policyDict = try XCTUnwrap(profileDict["policy"] as? [String: Any])
        XCTAssertEqual(policyDict["dohCustomUrl"] as? String, "https://dns.example.com/dns-query")

        let scriptsOut = try XCTUnwrap(root["userScripts"] as? [[String: Any]])
        XCTAssertEqual(scriptsOut.first?["code"] as? String, "window.__clean = true;")

        let zappersOut = try XCTUnwrap(root["zapperRules"] as? [[String: Any]])
        XCTAssertEqual(zappersOut.first?["cssSelector"] as? String, ".promo-banner")

        var directProfile = profile
        directProfile.proxy = nil
        directProfile.policy.webrtcRelayGuardEnabled = false
        let directEncoded = try NyxPackCrypto.encodePayload(NyxPackPayload(profile: directProfile))
        let directRoot = try XCTUnwrap(try JSONSerialization.jsonObject(with: directEncoded) as? [String: Any])
        let directFp = try XCTUnwrap((directRoot["profile"] as? [String: Any])?["fingerprint"] as? [String: Any])
        XCTAssertEqual(directFp["webrtcPolicy"] as? String, "default_public_interface_only")

        // Verify decryptAuto handles raw keys (via flexible Base64URL) and passphrase envelopes.
        let rawKey = try XCTUnwrap(NyxPackCrypto.decodeBase64Flexible(Self.goldenKeyBase64Url))
        let autoRaw = try NyxPackCrypto.decryptAuto(Data(Self.goldenRawEnvelopeJSON.utf8), keyData: rawKey)
        XCTAssertEqual(autoRaw.profile.id, "golden_01")

        XCTAssertThrowsError(
            try NyxPackCrypto.decryptAuto(Data(Self.goldenRawEnvelopeJSON.utf8), keyData: nil, passphrase: "ignored")
        ) { err in
            XCTAssertEqual(err as? NyxPackCryptoError, .invalidKeyLength(0))
        }

        let autoPass = try NyxPackCrypto.decryptAuto(
            Data(Self.goldenPbkdfEnvelopeJSON.utf8),
            passphrase: Self.goldenPassphrase
        )
        XCTAssertEqual(autoPass.profile.id, "golden_01")
    }

    @MainActor
    func testImportProfileBundleAtomicRollsBackCompletelyOnChildValidationFailure() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-atomic-import-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = try ProfileSQLiteStore(databaseURL: tempDir.appendingPathComponent("profiles.sqlite"))
        defer { store.close() }

        let targetId = "atomic_rollback_01"
        let record = NyxiumProfileRecord(
            id: targetId,
            name: "Atomic Rollback",
            fingerprintSeed: 778899,
            bookmarks: [ProfileBookmark(title: "BM", url: "https://example.com")]
        )
        let validScript = ProfileUserScript(
            id: "script_ok",
            profileId: targetId,
            name: "Valid Script",
            matchPattern: "*://*/*",
            source: "window.__ok = 1;"
        )
        let invalidRule = ZapperRule(
            id: "rule_bad",
            profileId: targetId,
            hostPattern: "*",
            selector: "   "
        )

        XCTAssertThrowsError(
            try store.importProfileBundleAtomic(
                profile: record,
                bookmarks: record.bookmarks,
                userScripts: [validScript],
                zapperRules: [invalidRule]
            )
        ) { err in
            guard case ProfileSQLiteError.invalidInput = err else {
                XCTFail("Expected invalidInput, got \(err)")
                return
            }
        }

        XCTAssertNil(try store.getProfile(id: targetId))
        XCTAssertTrue(try store.listBookmarks(profileId: targetId).isEmpty)
        XCTAssertTrue(try store.listUserScripts(profileId: targetId).isEmpty)
        XCTAssertTrue(try store.listZapperRules(profileId: targetId).isEmpty)

        // End-to-end coordinator rollback also cleans up saved proxy password from Keychain.
        let secrets = PackTestSecretStore()
        let suiteName = "com.nyxium.atomic.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let coordinator = ProfileSessionCoordinator(
            store: store,
            secrets: secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: tempDir.appendingPathComponent(".install_marker"),
            userDefaults: defaults
        )
        await coordinator.bootstrap()

        let badPackProfile = NyxiumProfileRecord(
            id: "atomic_coord_fail",
            name: "Atomic Coordinator Fail",
            fingerprintSeed: 991122,
            proxy: ProfileProxyConfig(proxyProtocol: .socks5, host: "45.33.32.156", port: 1080, username: "u"),
            bookmarks: [ProfileBookmark(title: "Doc", url: "https://example.org")]
        )
        let badPayload = NyxPackPayload(
            profile: badPackProfile,
            proxyPassword: "should-be-rolled-back",
            bookmarks: badPackProfile.bookmarks,
            userScripts: [
                ProfileUserScript(
                    id: "us1",
                    profileId: badPackProfile.id,
                    name: "Good",
                    source: "window.__a=1;"
                ),
            ],
            zapperRules: [
                ZapperRule(id: "zr_bad", profileId: badPackProfile.id, hostPattern: "*", selector: ""),
            ]
        )

        do {
            _ = try await coordinator.importNyxPackPayload(badPayload)
            XCTFail("Expected atomic import failure")
        } catch {}

        XCTAssertNil(try store.getProfile(id: badPackProfile.id))
        XCTAssertTrue(try store.listBookmarks(profileId: badPackProfile.id).isEmpty)
        XCTAssertTrue(try store.listUserScripts(profileId: badPackProfile.id).isEmpty)
        XCTAssertTrue(try store.listZapperRules(profileId: badPackProfile.id).isEmpty)
        XCTAssertNil(try secrets.loadProxyPassword(forProfileId: badPackProfile.id))
        XCTAssertFalse(coordinator.profiles.contains { $0.id == badPackProfile.id })
    }

    private static func dataFromHex(_ hex: String) -> Data? {
        let chars = Array(hex)
        guard chars.count % 2 == 0 else { return nil }
        var bytes: [UInt8] = []
        bytes.reserveCapacity(chars.count / 2)
        for i in stride(from: 0, to: chars.count, by: 2) {
            let pair = String(chars[i...i + 1])
            guard let b = UInt8(pair, radix: 16) else { return nil }
            bytes.append(b)
        }
        return Data(bytes)
    }
}

private final class PackTestSecretStore: SecretStoring {
    private let lock = OSAllocatedUnfairLock(initialState: [String: String]())

    func saveProxyPassword(_ password: String, forProfileId profileId: String) throws {
        lock.withLock { $0[profileId.lowercased()] = password }
    }

    func loadProxyPassword(forProfileId profileId: String) throws -> String? {
        lock.withLock { $0[profileId.lowercased()] }
    }

    func deleteProxyPassword(forProfileId profileId: String) throws {
        _ = lock.withLock { $0.removeValue(forKey: profileId.lowercased()) }
    }

    func purgeAllForFreshInstallIfNeeded(markerURL: URL) throws {
        if FileManager.default.fileExists(atPath: markerURL.path) { return }
        lock.withLock { $0.removeAll() }
        try FileManager.default.createDirectory(at: markerURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("installed\n".utf8).write(to: markerURL, options: .atomic)
    }
}
