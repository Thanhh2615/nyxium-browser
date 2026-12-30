import Foundation
import XCTest
@testable import Nyxium

final class ProxyAndShieldTests: XCTestCase {
    func testProxyStringParserSupportsUrlAndColonFormats() throws {
        let urlParsed = try ProxyStringParser.parse("socks5://nyx%40user:p%40ss%3A1@45.33.32.156:1080")
        XCTAssertEqual(urlParsed.config.proxyProtocol, .socks5)
        XCTAssertEqual(urlParsed.config.host, "45.33.32.156")
        XCTAssertEqual(urlParsed.config.port, 1080)
        XCTAssertEqual(urlParsed.config.username, "nyx@user")
        XCTAssertEqual(urlParsed.password, "p@ss:1")
        XCTAssertEqual(urlParsed.config.redactedSummary, "socks5://***:***@45.33.32.156:1080")
        XCTAssertFalse(urlParsed.config.redactedSummary.contains("p@ss:1"))

        let colonNoAuth = try ProxyStringParser.parse("45.33.32.156:8080")
        XCTAssertEqual(colonNoAuth.config.proxyProtocol, .http)
        XCTAssertEqual(colonNoAuth.config.host, "45.33.32.156")
        XCTAssertEqual(colonNoAuth.config.port, 8080)
        XCTAssertNil(colonNoAuth.password)
        XCTAssertEqual(colonNoAuth.config.redactedSummary, "http://45.33.32.156:8080")

        let colonWithAuth = try ProxyStringParser.parse("45.33.32.156:3128:user1:pass:with:colons")
        XCTAssertEqual(colonWithAuth.config.username, "user1")
        XCTAssertEqual(colonWithAuth.password, "pass:with:colons")

        let ipv6Parsed = try ProxyStringParser.parse("https://[2606:4700:4700::1111]:443")
        XCTAssertEqual(ipv6Parsed.config.proxyProtocol, .https)
        XCTAssertEqual(ipv6Parsed.config.host, "2606:4700:4700::1111")
        XCTAssertEqual(ipv6Parsed.config.port, 443)
        XCTAssertEqual(ipv6Parsed.config.redactedSummary, "https://[2606:4700:4700::1111]:443")
    }

    func testProxyStringParserRejectsSsrfHostsAndObfuscatedIps() throws {
        let forbiddenInputs = [
            "http://127.0.0.1:8080",
            "http://0x7f000001:8080",
            "2130706433:8080",
            "socks5://[::1]:1080",
            "http://[64:ff9b::127.0.0.1]:8080",
            "http://localhost.:8080",
            "169.254.169.254:80",
            "10.0.0.1:3128",
        ]

        for input in forbiddenInputs {
            XCTAssertThrowsError(try ProxyStringParser.parse(input), "Expected SSRF rejection for \(input)") { error in
                guard case ProxyStringParserError.ssrfBlocked = error else {
                    XCTFail("Expected ssrfBlocked for \(input), got \(error)")
                    return
                }
            }
        }

        let testingAllowed = try ProxyStringParser.parse("http://127.0.0.1:8888", allowPrivateForTesting: true)
        XCTAssertEqual(testingAllowed.config.host, "127.0.0.1")
        XCTAssertEqual(testingAllowed.config.port, 8888)
    }

    func testRotationUrlValidationEnforcesHttpsAndBlocksRedirects() async throws {
        XCTAssertThrowsError(try ProxyStringParser.validateRotationURL("http://rotate.example.com/reset"))
        XCTAssertThrowsError(try ProxyStringParser.validateRotationURL("https://127.0.0.1/reset"))
        XCTAssertThrowsError(try ProxyStringParser.validateRotationURL("https://169.254.169.254/latest"))
        XCTAssertThrowsError(try ProxyStringParser.validateRotationURL("https://user:pass@rotate.example.com/reset"))

        let okStatus = try await ProxyProbeService.triggerRotation(
            urlString: "https://rotate.example.com/reset",
            allowPrivateForTesting: false
        ) { req in
            let url = try XCTUnwrap(req.url)
            return try XCTUnwrap(
                HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)
            )
        }
        XCTAssertEqual(okStatus, 200)

        do {
            _ = try await ProxyProbeService.triggerRotation(
                urlString: "https://rotate.example.com/reset",
                allowPrivateForTesting: false
            ) { req in
                let url = try XCTUnwrap(req.url)
                return try XCTUnwrap(
                    HTTPURLResponse(
                        url: url,
                        statusCode: 302,
                        httpVersion: "HTTP/1.1",
                        headerFields: ["Location": "http://127.0.0.1/internal"]
                    )
                )
            }
            XCTFail("Expected redirectBlocked error")
        } catch let error as ProxyProbeError {
            XCTAssertEqual(error, .redirectBlocked(302))
        }

        let probeSsrf = await ProxyProbeService.checkTCPReachability(host: "127.0.0.1", port: 8080)
        XCTAssertFalse(probeSsrf.reachable)
        XCTAssertNotNil(probeSsrf.error)
    }

    func testProbeClampsNonFiniteTimeoutFailsFastOnWaitingAndBlocksPrivateDns() async throws {
        // 1. Pre-connect DNS SSRF blocks private IP resolved from hostname
        let dnsBlocked = await ProxyProbeService.checkTCPReachability(
            host: "evil-proxy.example",
            port: 8080,
            timeoutSeconds: .nan,
            allowPrivateForTesting: false,
            systemDnsResolver: { _ in ["127.0.0.1"] }
        )
        XCTAssertFalse(dnsBlocked.reachable)
        XCTAssertTrue(dnsBlocked.error?.contains("SSRF") ?? false)

        // 2. Non-finite timeout clamps safely and .waiting(ECONNREFUSED) fails fast well before timeout
        let startedAt = ContinuousClock.now
        let closedPortResult = await ProxyProbeService.checkTCPReachability(
            host: "127.0.0.1",
            port: 1,
            timeoutSeconds: .infinity,
            allowPrivateForTesting: true,
            systemDnsResolver: { _ in ["127.0.0.1"] }
        )
        let elapsed = startedAt.duration(to: .now)
        XCTAssertFalse(closedPortResult.reachable)
        XCTAssertLessThan(elapsed, .seconds(5))

        // 3. Rotation pre-request DNS SSRF blocks private resolved host before invoking fetcher
        do {
            _ = try await ProxyProbeService.triggerRotation(
                urlString: "https://rebind-rotate.example/reset",
                allowPrivateForTesting: false,
                systemDnsResolver: { _ in ["169.254.169.254"] }
            ) { req in
                XCTFail("Fetcher should not run for SSRF DNS IP")
                let url = try XCTUnwrap(req.url)
                return try XCTUnwrap(
                    HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)
                )
            }
            XCTFail("Expected ssrfBlocked error")
        } catch let error as ProxyProbeError {
            guard case .ssrfBlocked = error else {
                XCTFail("Expected ssrfBlocked, got \(error)")
                return
            }
        }
    }

    func testShieldFilterEngineExactCountsDotBoundaryAndHotToggle() {
        XCTAssertEqual(ShieldFilterEngine.standardAdDomains.count, 145)
        XCTAssertEqual(ShieldFilterEngine.strictExtraDomains.count, 37)

        let engine = ShieldFilterEngine(enabled: true, level: .standard, customDomains: [])
        XCTAssertTrue(engine.shouldBlock(host: "doubleclick.net"))
        XCTAssertTrue(engine.shouldBlock(host: "ads.doubleclick.net."))
        XCTAssertTrue(engine.shouldBlock(host: "SUB.SCOREcardRESEARCH.COM:443"))
        XCTAssertTrue(engine.shouldBlock(host: "static.trafficjunky.com"))
        XCTAssertFalse(engine.shouldBlock(host: "notdoubleclick.net"))
        XCTAssertFalse(engine.shouldBlock(host: "hotjar.com"))

        let overLimit = (1...250).map { "ad\($0).example.org" }
        engine.update(
            enabled: true,
            level: .strict,
            customDomains: ["||ads.custom.vn^", "*.tracker.example.net/path"] + overLimit
        )
        XCTAssertTrue(engine.shouldBlock(host: "hotjar.com"))
        XCTAssertTrue(engine.shouldBlock(host: "static.hotjar.com"))
        XCTAssertTrue(engine.shouldBlock(host: "sub.ads.custom.vn"))
        XCTAssertTrue(engine.shouldBlock(host: "tracker.example.net"))
        XCTAssertEqual(engine.snapshot().customDomains.count, 200)

        for idx in 1...30 {
            engine.recordBlocked(host: "blocked-\(idx).doubleclick.net")
        }
        let snap = engine.snapshot()
        XCTAssertEqual(snap.blockedCount, 30)
        XCTAssertEqual(snap.recentBlockedHosts.count, 25)
        XCTAssertEqual(snap.recentBlockedHosts.first, "blocked-30.doubleclick.net")

        engine.update(enabled: false, level: .strict, customDomains: [])
        XCTAssertFalse(engine.shouldBlock(host: "doubleclick.net"))
        XCTAssertFalse(engine.shouldBlock(host: "hotjar.com"))
    }

    func testShieldCosmeticRuleListCompilesValidWebKitJson() throws {
        let engine = ShieldFilterEngine(enabled: true, level: .standard, customDomains: [])
        let jsonString = engine.compileCosmeticRuleListJSON()
        let data = try XCTUnwrap(jsonString.data(using: .utf8))
        let parsed = try JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        let rules = try XCTUnwrap(parsed)

        XCTAssertFalse(rules.isEmpty)
        let first = try XCTUnwrap(rules.first)
        let trigger = try XCTUnwrap(first["trigger"] as? [String: Any])
        let action = try XCTUnwrap(first["action"] as? [String: Any])
        XCTAssertEqual(trigger["url-filter"] as? String, ".*")
        XCTAssertEqual(action["type"] as? String, "css-display-none")
        XCTAssertFalse(((action["selector"] as? String) ?? "").isEmpty)

        engine.update(enabled: false, level: .standard, customDomains: [])
        XCTAssertEqual(engine.compileCosmeticRuleListJSON(), "[]")
    }
}
