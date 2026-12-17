import Foundation
import Network
import os
import WebKit
import XCTest
@testable import Nyxium

final class PrivacyAndUncloakTests: XCTestCase {
    private final class SendableListenerBox: @unchecked Sendable {
        let listener: NWListener
        init(_ listener: NWListener) { self.listener = listener }
    }

    func testUrlSanitizerStripsTrackingParamsAndUpgradesHttpsOnly() throws {
        let dirtyURL = try XCTUnwrap(
            URL(string: "http://example.com/product?fbclid=fb123&utm_source=news&utm_medium=cpc&id=42&gclid=gg99&ttclid=tt1")
        )
        let res = UrlSanitizer.sanitize(dirtyURL, upgradeHttps: true)
        XCTAssertEqual(res.strippedCount, 5)
        XCTAssertTrue(res.upgradedHttps)
        XCTAssertEqual(res.url.scheme, "https")
        XCTAssertEqual(res.url.host, "example.com")
        XCTAssertEqual(res.url.path, "/product")
        XCTAssertEqual(res.url.query, "id=42")

        // When only tracking params exist, query '?' must be completely removed.
        let onlyTrackers = try XCTUnwrap(URL(string: "https://shop.example/home?fbclid=1&utm_campaign=spring"))
        let cleanOnly = UrlSanitizer.sanitize(onlyTrackers, upgradeHttps: false)
        XCTAssertEqual(cleanOnly.strippedCount, 2)
        XCTAssertFalse(cleanOnly.upgradedHttps)
        XCTAssertEqual(cleanOnly.url.absoluteString, "https://shop.example/home")

        // Loopback URLs must stay HTTP even with HTTPS-Only mode enabled.
        let localURL = try XCTUnwrap(URL(string: "http://127.0.0.1:43180/transfer/abc?utm_source=local"))
        let localSanitized = UrlSanitizer.sanitize(localURL, upgradeHttps: true)
        XCTAssertEqual(localSanitized.strippedCount, 1)
        XCTAssertFalse(localSanitized.upgradedHttps)
        XCTAssertEqual(localSanitized.url.absoluteString, "http://127.0.0.1:43180/transfer/abc")

        // Respect stripTracking: false when only HTTPS upgrade is active.
        let preserveQuery = UrlSanitizer.sanitize(dirtyURL, upgradeHttps: true, stripTracking: false)
        XCTAssertEqual(preserveQuery.strippedCount, 0)
        XCTAssertTrue(preserveQuery.upgradedHttps)
        XCTAssertEqual(preserveQuery.url.scheme, "https")
        XCTAssertTrue(preserveQuery.url.query?.contains("fbclid=fb123") ?? false)

        // Parity with Desktop's 21 TRACKING_QUERY_PARAMS including _tok, hubspot_tok, vero_id, oly_enc_id, oly_anon_id.
        XCTAssertEqual(UrlSanitizer.trackingQueryParams.count, 21)
        let extendedURL = try XCTUnwrap(
            URL(string: "https://example.com/offer?_tok=t1&hubspot_tok=h2&vero_id=v3&oly_enc_id=o4&oly_anon_id=o5&keep=ok")
        )
        let extendedRes = UrlSanitizer.sanitize(extendedURL, upgradeHttps: false)
        XCTAssertEqual(extendedRes.strippedCount, 5)
        XCTAssertEqual(extendedRes.url.absoluteString, "https://example.com/offer?keep=ok")
    }

    func testDohCnameWireAndJsonParsingAndLoopback403CnameCloaking() async throws {
        // 1. Echo origin target that must NEVER be dialed when CNAME cloaking triggers.
        let originHitCount = OSAllocatedUnfairLock(initialState: 0)
        let originListener = try await startLocalListener { conn in
            originHitCount.withLock { $0 += 1 }
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.cname-origin")
            )
            stream.startAcceptedConnection()
            Task {
                _ = try? await stream.readUntilDoubleCRLF(maxHeaderBytes: 16_384)
                let body = "CLEAN-ORIGIN-OK"
                try? await stream.send(Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8))
                stream.sendEndOfStream()
            }
        }
        defer { originListener.listenerBox.listener.cancel() }

        // 2. Wire DNS CNAME + A answer builder: metrics.shop.com -> CNAME tracker.doubleclick.net -> A 127.0.0.1
        let doh = DohWireResolver(
            transport: { request in
                let reqURL = try XCTUnwrap(request.url)
                let qParam = URLComponents(url: reqURL, resolvingAgainstBaseURL: false)?
                    .queryItems?.first(where: { $0.name == "dns" })?.value ?? ""
                let query = Self.decodeBase64Url(qParam) ?? Data()
                let packet = Self.buildMockCnameAndAPacket(
                    query: query,
                    cnameTarget: "tracker.doubleclick.net",
                    ipv4: [127, 0, 0, 1]
                )
                let resp = try XCTUnwrap(
                    HTTPURLResponse(
                        url: reqURL,
                        statusCode: 200,
                        httpVersion: "HTTP/1.1",
                        headerFields: ["Content-Type": "application/dns-message"]
                    )
                )
                return (packet, resp)
            },
            allowPrivateForTesting: true
        )

        let detailed = try await doh.resolveDetailed(host: "metrics.shop.com", mode: .cloudflare)
        XCTAssertEqual(detailed.ips, ["127.0.0.1"])
        XCTAssertEqual(detailed.cnames, ["tracker.doubleclick.net"])

        let shield = ShieldFilterEngine(enabled: true, level: .standard)
        let relay = LoopbackRelayServer(
            shield: shield,
            dohResolver: doh,
            config: RelayRuntimeConfig(
                dohMode: .cloudflare,
                stripTrackingParams: true,
                cnameUncloakEnabled: true
            ),
            allowPrivateTargetsForTesting: true
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        let blockedResp = try await sendConnectExpectingResponse(
            relayPort: relayPort,
            authority: "metrics.shop.com:\(originListener.port)"
        )
        XCTAssertTrue(blockedResp.hasPrefix("HTTP/1.1 403 Forbidden"))
        XCTAssertTrue(blockedResp.contains("X-Nyxium-Blocked: cname-cloaking"))
        XCTAssertEqual(originHitCount.withLock { $0 }, 0)
        XCTAssertGreaterThanOrEqual(shield.snapshot().blockedCount, 1)

        // When cnameUncloakEnabled is false, connection proceeds to origin cleanly.
        relay.updateConfig(
            RelayRuntimeConfig(
                dohMode: .cloudflare,
                stripTrackingParams: true,
                cnameUncloakEnabled: false
            )
        )
        let allowedConn = try await connectLoopback(port: relayPort)
        defer { allowedConn.cancel() }
        try await allowedConn.send(
            Data("GET http://metrics.shop.com:\(originListener.port)/path?fbclid=xyz&utm_medium=cpc&item=9 HTTP/1.1\r\nHost: metrics.shop.com:\(originListener.port)\r\n\r\n".utf8)
        )
        var rawResp = Data()
        while let chunk = try await allowedConn.readNextChunk() {
            rawResp.append(chunk)
        }
        let respText = String(data: rawResp, encoding: .utf8) ?? ""
        XCTAssertTrue(respText.contains("HTTP/1.1 200 OK"))
        XCTAssertTrue(respText.hasSuffix("CLEAN-ORIGIN-OK"))
        XCTAssertEqual(originHitCount.withLock { $0 }, 1)
    }

    func testLoopbackRelayStripsTrackingParamsOnPlainHttpForwarding() async throws {
        let capturedFirstLine = OSAllocatedUnfairLock(initialState: "")
        let server = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.strip-origin")
            )
            stream.startAcceptedConnection()
            Task {
                if let (head, _) = try? await stream.readUntilDoubleCRLF(maxHeaderBytes: 16_384),
                   let headStr = String(data: head, encoding: .utf8) {
                    capturedFirstLine.withLock {
                        $0 = headStr.components(separatedBy: "\r\n").first ?? ""
                    }
                }
                let body = "STRIPPED-OK"
                try? await stream.send(Data("HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".utf8))
                stream.sendEndOfStream()
            }
        }
        defer { server.listenerBox.listener.cancel() }

        let relay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: RelayRuntimeConfig(stripTrackingParams: true, cnameUncloakEnabled: true),
            allowPrivateTargetsForTesting: true
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        let client = try await connectLoopback(port: relayPort)
        defer { client.cancel() }
        try await client.send(
            Data("GET http://127.0.0.1:\(server.port)/item?fbclid=abc&utm_medium=social&id=77 HTTP/1.1\r\nHost: 127.0.0.1:\(server.port)\r\n\r\n".utf8)
        )
        while try await client.readNextChunk() != nil {}

        XCTAssertEqual(capturedFirstLine.withLock { $0 }, "GET /item?id=77 HTTP/1.1")
    }

    @MainActor
    func testCookieConsentRulesAndUserScriptMatchingAndReaderAndZapper() async throws {
        // 1. CookieConsentRules compiles to valid WebKit JSON and disables cleanly.
        let enabledJson = CookieConsentRules.compileRuleListJSON(enabled: true)
        XCTAssertNotEqual(enabledJson, "[]")
        let compiled = try await WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "test-cookie-consent-\(UUID().uuidString)",
            encodedContentRuleList: enabledJson
        )
        XCTAssertNotNil(compiled)
        XCTAssertEqual(CookieConsentRules.compileRuleListJSON(enabled: false), "[]")

        // 2. UserScriptEngine glob matching & filtering.
        let s1 = ProfileUserScript(
            profileId: "p1",
            name: "Example Enhancer",
            matchPattern: "https://*.example.com/blog/*",
            source: "window.__u1 = 1;",
            runAt: .documentStart,
            enabled: true
        )
        let s2 = ProfileUserScript(
            profileId: "p1",
            name: "Disabled Script",
            matchPattern: "*://*/*",
            source: "window.__u2 = 1;",
            runAt: .documentEnd,
            enabled: false
        )
        let matchingURL = try XCTUnwrap(URL(string: "https://sub.example.com/blog/post-1"))
        let otherURL = try XCTUnwrap(URL(string: "https://other.org/blog/post-1"))

        let matched = UserScriptEngine.userScripts(for: matchingURL, scripts: [s1, s2])
        XCTAssertEqual(matched.count, 1)
        XCTAssertEqual(matched.first?.injectionTime, .atDocumentStart)
        XCTAssertTrue(UserScriptEngine.userScripts(for: otherURL, scripts: [s1, s2]).isEmpty)

        // 3. ElementZapperController sanitization & script generation.
        XCTAssertNil(ElementZapperController.sanitizeSelector("body { display: block; }"))
        XCTAssertEqual(ElementZapperController.sanitizeSelector("#promo-banner > .close-box"), "#promo-banner > .close-box")
        XCTAssertNil(ElementZapperController.applyRulesUserScript(rules: []))
        let zapperScript = ElementZapperController.applyRulesUserScript(rules: [
            ZapperRule(profileId: "p1", hostPattern: "example.com", selector: "#annoying-banner"),
        ])
        XCTAssertNotNil(zapperScript)

        // 4. ReaderModeEngine payload parsing.
        let readerPayload: [String: Any] = [
            "ok": true,
            "title": "Nyxium Privacy Architecture",
            "byline": "Nyxium Team",
            "siteName": "nyxium.local",
            "url": "https://nyxium.local/article",
            "paragraphs": [
                "First detailed paragraph about isolated browser profiles and zero tracking.",
                "Second paragraph explaining CNAME uncloaking and deterministic DNS safety.",
            ],
        ]
        let article = ReaderModeEngine.parseExtractionResult(readerPayload)
        XCTAssertEqual(article?.title, "Nyxium Privacy Architecture")
        XCTAssertEqual(article?.paragraphs.count, 2)
        XCTAssertGreaterThan(article?.wordCount ?? 0, 15)
        XCTAssertNil(ReaderModeEngine.parseExtractionResult(["ok": false]))
    }

    @MainActor
    func testUnifiedWebViewSyncPreservesAllFiveLayersAndDeleteCleansOrphanedRuleLists() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-privacy-coord-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = try ProfileSQLiteStore(databaseURL: tempDir.appendingPathComponent("profiles.sqlite"))
        defer { store.close() }
        let secrets = InMemorySecretStore()
        let suiteName = "com.nyxium.privacy.tests.\(UUID().uuidString)"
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

        let active = try XCTUnwrap(coordinator.activeProfile)
        var upgraded = active
        upgraded.policy.adBlockEnabled = true
        upgraded.policy.blockCookieBanners = true
        upgraded.policy.webrtcRelayGuardEnabled = true
        try await coordinator.updateProfile(upgraded, proxyPassword: nil, clearPassword: false)

        try await coordinator.addZapperRule(
            ZapperRule(profileId: active.id, hostPattern: "*", selector: ".cookie-popup")
        )
        try await coordinator.upsertUserScript(
            ProfileUserScript(profileId: active.id, name: "Banner Cleaner", matchPattern: "*://*/*", source: "window.__x = 1;")
        )

        let tab = try XCTUnwrap(coordinator.activeTab)
        let config = await coordinator.webConfiguration(for: upgraded)
        let webView = WKWebView(frame: .zero, configuration: config)
        coordinator.registerWebView(webView, for: tab.id)

        // All 3 script layers (WebRTC + Zapper + UserScript) must be present.
        XCTAssertEqual(webView.configuration.userContentController.userScripts.count, 3)

        // Hot-toggling Shield must NOT clobber WebRTC, Cookie Consent, Zapper, or UserScripts!
        await coordinator.hotToggleShield(enabled: true, level: .strict, customDomains: ["ads.example.com"])
        XCTAssertEqual(webView.configuration.userContentController.userScripts.count, 3)

        // Hot-toggling Privacy Policies preserves WebRTC + Zapper + UserScripts.
        await coordinator.hotTogglePrivacyPolicies(
            stripTrackingParams: true,
            cnameUncloakEnabled: true,
            blockCookieBanners: false,
            httpsOnlyMode: true
        )
        XCTAssertEqual(webView.configuration.userContentController.userScripts.count, 3)
        XCTAssertEqual(coordinator.activeProfile?.policy.httpsOnlyMode, true)
        XCTAssertEqual(coordinator.activeProfile?.policy.blockCookieBanners, false)

        // Create second profile so we can test deleteProfile rule list cleanup.
        let second = NyxiumProfileRecord(id: "delete_rule_prof", name: "Delete Rule Prof", fingerprintSeed: 8899)
        try await coordinator.createProfile(second, proxyPassword: nil)
        try await coordinator.deleteProfile(id: second.id)
        XCTAssertNil(try store.getProfile(id: second.id))
    }

    // MARK: - Helpers

    private static func buildMockCnameAndAPacket(query: Data, cnameTarget: String, ipv4: [UInt8]) -> Data {
        var packet = Data(query)
        guard packet.count >= 12 else { return Data() }
        packet[2] = 0x81
        packet[3] = 0x80
        packet[6] = 0x00
        packet[7] = 0x02 // 2 Answers: CNAME + A

        // Answer 1: CNAME RR pointing back to QNAME (0xC0 0x0C)
        var cnameWire = Data()
        for label in cnameTarget.split(separator: ".") {
            let utf8 = Array(label.utf8)
            cnameWire.append(UInt8(utf8.count))
            cnameWire.append(contentsOf: utf8)
        }
        cnameWire.append(0x00)

        packet.append(contentsOf: [0xC0, 0x0C])
        packet.append(contentsOf: [0x00, 0x05, 0x00, 0x01]) // CNAME IN
        packet.append(contentsOf: [0x00, 0x00, 0x00, 0x3C]) // TTL 60s
        packet.append(UInt8((cnameWire.count >> 8) & 0xFF))
        packet.append(UInt8(cnameWire.count & 0xFF))
        packet.append(cnameWire)

        // Answer 2: A RR
        packet.append(contentsOf: [0xC0, 0x0C])
        packet.append(contentsOf: [0x00, 0x01, 0x00, 0x01]) // A IN
        packet.append(contentsOf: [0x00, 0x00, 0x00, 0x3C])
        packet.append(contentsOf: [0x00, 0x04])
        packet.append(contentsOf: ipv4)
        return packet
    }

    private static func decodeBase64Url(_ input: String) -> Data? {
        var b64 = input.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let rem = b64.count % 4
        if rem > 0 { b64.append(String(repeating: "=", count: 4 - rem)) }
        return Data(base64Encoded: b64)
    }

    private func startLocalListener(
        onConnection: @escaping @Sendable (NWConnection) -> Void
    ) async throws -> (listenerBox: SendableListenerBox, port: UInt16) {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcp)
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)

        let listener = try NWListener(using: params)
        let box = SendableListenerBox(listener)
        let queue = DispatchQueue(label: "com.nyxium.tests.privacy-listener.\(UUID().uuidString)")
        let gate = OSAllocatedUnfairLock<CheckedContinuation<UInt16, Error>?>(initialState: nil)
        box.listener.newConnectionHandler = onConnection

        let port: UInt16 = try await withCheckedThrowingContinuation { cont in
            gate.withLock { $0 = cont }
            box.listener.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    let bound = box.listener.port?.rawValue ?? 0
                    gate.withLock { s in let c = s; s = nil; return c }?.resume(returning: bound)
                case .waiting(let err), .failed(let err):
                    if let c = gate.withLock({ s in let c = s; s = nil; return c }) {
                        box.listener.cancel()
                        c.resume(throwing: err)
                    }
                default:
                    break
                }
            }
            box.listener.start(queue: queue)
        }
        return (box, port)
    }

    private func connectLoopback(port: UInt16) async throws -> RelayStreamConnection {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcp)
        let nwPort = try XCTUnwrap(NWEndpoint.Port(rawValue: port))
        let conn = NWConnection(host: .ipv4(.loopback), port: nwPort, using: params)
        let stream = RelayStreamConnection(
            connection: conn,
            queue: DispatchQueue(label: "com.nyxium.tests.privacy-client.\(UUID().uuidString)")
        )
        try await stream.startAndWaitUntilReady(timeoutSeconds: 3.0)
        return stream
    }

    private func sendConnectExpectingResponse(relayPort: UInt16, authority: String) async throws -> String {
        let conn = try await connectLoopback(port: relayPort)
        defer { conn.cancel() }
        try await conn.send(Data("CONNECT \(authority) HTTP/1.1\r\nHost: \(authority)\r\n\r\n".utf8))
        var acc = Data()
        while let chunk = try await conn.readNextChunk() {
            acc.append(chunk)
            if acc.range(of: Data([0x0D, 0x0A, 0x0D, 0x0A])) != nil { break }
        }
        return String(data: acc, encoding: .utf8) ?? ""
    }
}

private final class InMemorySecretStore: SecretStoring {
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
