import Foundation
import Network
import os
import XCTest
@testable import Nyxium

final class LoopbackRelayTests: XCTestCase {
    private final class SendableBox<T>: @unchecked Sendable {
        let value: T
        init(_ value: T) { self.value = value }
    }

    private final class SendableListenerBox: @unchecked Sendable {
        let listener: NWListener
        init(_ listener: NWListener) { self.listener = listener }
    }

    func testDirectConnectTunnelAndPlainHttpForwarding() async throws {
        // 1. Echo server for CONNECT tunnel verification.
        let echoServer = try await startEchoServer()
        defer { echoServer.listenerBox.listener.cancel() }

        // 2. Origin HTTP server asserting proxy headers are stripped and origin-form path preserved.
        let capturedRequest = OSAllocatedUnfairLock(initialState: "")
        let httpServer = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.http-origin")
            )
            stream.startAcceptedConnection()
            Task {
                if let (head, _) = try? await stream.readUntilDoubleCRLF(maxHeaderBytes: 16_384),
                   let text = String(data: head, encoding: .utf8) {
                    capturedRequest.withLock { $0 = text }
                }
                let body = "HELLO-NYXIUM-HTTP"
                let response = "HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
                try? await stream.send(Data(response.utf8))
                stream.sendEndOfStream()
            }
        }
        defer { httpServer.listenerBox.listener.cancel() }

        let shield = ShieldFilterEngine(enabled: true, level: .standard)
        let doh = DohWireResolver(allowPrivateForTesting: true)
        let relay = LoopbackRelayServer(
            shield: shield,
            dohResolver: doh,
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        // CONNECT echo round-trip
        let connectConn = try await connectLoopback(port: relayPort)
        defer { connectConn.cancel() }

        try await connectConn.send(
            Data("CONNECT 127.0.0.1:\(echoServer.port) HTTP/1.1\r\nHost: 127.0.0.1:\(echoServer.port)\r\n\r\n".utf8)
        )
        let (connectHead, connectTail) = try await connectConn.readUntilDoubleCRLF()
        let connectStatus = String(data: connectHead, encoding: .utf8) ?? ""
        XCTAssertTrue(connectStatus.hasPrefix("HTTP/1.1 200"))
        if !connectTail.isEmpty {
            XCTFail("Unexpected trailing data after 200 Connection Established")
        }

        try await connectConn.send(Data("PING-NYXIUM-CONNECT".utf8))
        let echoed = try await connectConn.readAtLeast("PING-NYXIUM-CONNECT".utf8.count)
        XCTAssertEqual(String(data: echoed, encoding: .utf8), "PING-NYXIUM-CONNECT")

        // Plain HTTP forwarding round-trip
        let plainConn = try await connectLoopback(port: relayPort)
        defer { plainConn.cancel() }
        let rawPlainReq = """
        GET http://127.0.0.1:\(httpServer.port)/hello?k=1 HTTP/1.1\r
        Host: 127.0.0.1:\(httpServer.port)\r
        Proxy-Authorization: Basic c2VjcmV0\r
        Proxy-Connection: keep-alive\r
        \r

        """
        try await plainConn.send(Data(rawPlainReq.utf8))
        var httpResponseBytes = Data()
        while let chunk = try await plainConn.readNextChunk() {
            httpResponseBytes.append(chunk)
        }
        let httpResponseStr = String(data: httpResponseBytes, encoding: .utf8) ?? ""
        XCTAssertTrue(httpResponseStr.contains("HTTP/1.1 200 OK"))
        XCTAssertTrue(httpResponseStr.hasSuffix("HELLO-NYXIUM-HTTP"))

        let originReq = capturedRequest.withLock { $0 }
        XCTAssertTrue(originReq.hasPrefix("GET /hello?k=1 HTTP/1.1\r\n"))
        XCTAssertFalse(originReq.lowercased().contains("proxy-authorization"))
        XCTAssertFalse(originReq.lowercased().contains("proxy-connection"))
        XCTAssertTrue(originReq.lowercased().contains("connection: close"))

        // 16 KiB header limit enforcement -> 431
        let overConn = try await connectLoopback(port: relayPort)
        defer { overConn.cancel() }
        let pad = String(repeating: "A", count: 17_000)
        try await overConn.send(Data("CONNECT example.com:443 HTTP/1.1\r\nX-Pad: \(pad)\r\n\r\n".utf8))
        var overResp = Data()
        while let chunk = try await overConn.readNextChunk() {
            overResp.append(chunk)
        }
        let overRespStr = String(data: overResp, encoding: .utf8) ?? ""
        XCTAssertTrue(overRespStr.hasPrefix("HTTP/1.1 431"))

        // CONNECT authority parser hardening checks
        let v6 = LoopbackRelayServer.parseConnectAuthority("[2606:4700:4700::1111]:443")
        XCTAssertEqual(v6?.host, "2606:4700:4700::1111")
        XCTAssertEqual(v6?.port, 443)
        XCTAssertNil(LoopbackRelayServer.parseConnectAuthority("127.0.0.1@public.test:443"))
        XCTAssertNil(LoopbackRelayServer.parseConnectAuthority("example.com:443\r"))
        XCTAssertNil(LoopbackRelayServer.parseConnectAuthority("[]:443"))
        XCTAssertNil(LoopbackRelayServer.parseConnectAuthority("example.com:443foo"))
    }

    func testHotShieldToggleBlocksWith403AndIncrementsBlockedCount() async throws {
        let echoServer = try await startEchoServer()
        defer { echoServer.listenerBox.listener.cancel() }

        let shield = ShieldFilterEngine(enabled: true, level: .standard, customDomains: [])
        let doh = DohWireResolver(allowPrivateForTesting: true)
        let echoPort = echoServer.port
        let relay = LoopbackRelayServer(
            shield: shield,
            dohResolver: doh,
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true,
            systemDnsResolver: { _ in ["127.0.0.1"] }
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        // Blocked under .standard
        let resp1 = try await sendConnectExpectingResponse(
            relayPort: relayPort,
            authority: "ads.doubleclick.net:\(echoPort)"
        )
        XCTAssertTrue(resp1.hasPrefix("HTTP/1.1 403 Forbidden"))
        XCTAssertTrue(resp1.contains("X-Nyxium-Blocked: shield"))
        XCTAssertEqual(shield.snapshot().blockedCount, 1)

        // Hot-toggle to .strict + custom domain
        shield.update(enabled: true, level: .strict, customDomains: ["custom-ad.example"])

        let resp2 = try await sendConnectExpectingResponse(
            relayPort: relayPort,
            authority: "static.hotjar.com:\(echoPort)"
        )
        XCTAssertTrue(resp2.hasPrefix("HTTP/1.1 403 Forbidden"))

        let resp3 = try await sendConnectExpectingResponse(
            relayPort: relayPort,
            authority: "sub.custom-ad.example:\(echoPort)"
        )
        XCTAssertTrue(resp3.hasPrefix("HTTP/1.1 403 Forbidden"))
        XCTAssertEqual(shield.snapshot().blockedCount, 3)

        // Hot-toggle Shield OFF -> CONNECT is no longer 403-blocked by Shield (dials via custom DNS to echo server)
        shield.update(enabled: false, level: .strict, customDomains: ["custom-ad.example"])
        let unblockedConn = try await connectLoopback(port: relayPort)
        defer { unblockedConn.cancel() }
        try await unblockedConn.send(
            Data("CONNECT ads.doubleclick.net:\(echoPort) HTTP/1.1\r\nHost: ads.doubleclick.net:\(echoPort)\r\n\r\n".utf8)
        )
        let (head, _) = try await unblockedConn.readUntilDoubleCRLF()
        let headStr = String(data: head, encoding: .utf8) ?? ""
        XCTAssertTrue(headStr.hasPrefix("HTTP/1.1 200"))
        try await unblockedConn.send(Data("UNBLOCKED-OK".utf8))
        let echoBytes = try await unblockedConn.readAtLeast("UNBLOCKED-OK".utf8.count)
        XCTAssertEqual(String(data: echoBytes, encoding: .utf8), "UNBLOCKED-OK")
        XCTAssertEqual(shield.snapshot().blockedCount, 3)
    }

    func testSocks5Rfc1929AuthHandshakeUsesKeychainPassword() async throws {
        let echoServer = try await startEchoServer()
        defer { echoServer.listenerBox.listener.cancel() }

        let observedGreeting = OSAllocatedUnfairLock(initialState: [UInt8]())
        let observedUser = OSAllocatedUnfairLock(initialState: "")
        let observedPass = OSAllocatedUnfairLock(initialState: "")
        let echoPort = echoServer.port

        let socksServer = try await startLocalListener { client in
            let clientStream = RelayStreamConnection(
                connection: client,
                queue: DispatchQueue(label: "com.nyxium.tests.socks5-mock")
            )
            clientStream.startAcceptedConnection()
            Task {
                defer { clientStream.cancel() }

                guard let greeting = try? await clientStream.readAtLeast(3) else { return }
                let gBytes = [UInt8](greeting)
                observedGreeting.withLock { $0 = gBytes }
                guard gBytes == [0x05, 0x01, 0x02] else {
                    try? await clientStream.send(Data([0x05, 0xFF]))
                    return
                }
                try? await clientStream.send(Data([0x05, 0x02]))

                guard let authHead = try? await clientStream.readAtLeast(2) else { return }
                let uLen = Int(authHead[1])
                guard let uBytes = try? await clientStream.readAtLeast(uLen),
                      let pLenByte = try? await clientStream.readAtLeast(1) else { return }
                let pLen = Int(pLenByte[0])
                guard let pBytes = try? await clientStream.readAtLeast(pLen) else { return }

                let uStr = String(data: uBytes, encoding: .utf8) ?? ""
                let pStr = String(data: pBytes, encoding: .utf8) ?? ""
                observedUser.withLock { $0 = uStr }
                observedPass.withLock { $0 = pStr }

                guard uStr == "nyx-user", pStr == "keychain-secret-pw" else {
                    try? await clientStream.send(Data([0x01, 0x01]))
                    return
                }
                try? await clientStream.send(Data([0x01, 0x00]))

                // Read SOCKS5 CONNECT header (4 + addr + 2)
                guard let reqHead = try? await clientStream.readAtLeast(4) else { return }
                let atyp = reqHead[3]
                if atyp == 0x01 {
                    _ = try? await clientStream.readAtLeast(6)
                } else if atyp == 0x03 {
                    let lenBuf = (try? await clientStream.readAtLeast(1)) ?? Data([0])
                    _ = try? await clientStream.readAtLeast(Int(lenBuf[0]) + 2)
                } else if atyp == 0x04 {
                    _ = try? await clientStream.readAtLeast(18)
                }

                // Dial echo target and bridge
                let nwEchoPort = try XCTUnwrap(NWEndpoint.Port(rawValue: echoPort))
                let targetConn = NWConnection(
                    host: .ipv4(.loopback),
                    port: nwEchoPort,
                    using: .tcp
                )
                let targetStream = RelayStreamConnection(
                    connection: targetConn,
                    queue: DispatchQueue(label: "com.nyxium.tests.socks5-target")
                )
                try? await targetStream.startAndWaitUntilReady(timeoutSeconds: 3.0)
                defer { targetStream.cancel() }

                try? await clientStream.send(Data([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]))

                await withTaskGroup(of: Void.self) { group in
                    group.addTask {
                        while let chunk = try? await clientStream.readNextChunk() {
                            try? await targetStream.send(chunk)
                        }
                        targetStream.sendEndOfStream()
                    }
                    group.addTask {
                        while let chunk = try? await targetStream.readNextChunk() {
                            try? await clientStream.send(chunk)
                        }
                        clientStream.sendEndOfStream()
                    }
                    await group.waitForAll()
                }
            }
        }
        defer { socksServer.listenerBox.listener.cancel() }

        let shield = ShieldFilterEngine(enabled: false)
        let doh = DohWireResolver(allowPrivateForTesting: true)
        let proxyConfig = ProfileProxyConfig(
            proxyProtocol: .socks5,
            host: "127.0.0.1",
            port: socksServer.port,
            username: "nyx-user"
        )
        let relay = LoopbackRelayServer(
            shield: shield,
            dohResolver: doh,
            config: RelayRuntimeConfig(upstream: proxyConfig, upstreamPassword: "keychain-secret-pw"),
            allowPrivateTargetsForTesting: true
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        let conn = try await connectLoopback(port: relayPort)
        defer { conn.cancel() }
        try await conn.send(
            Data("CONNECT 127.0.0.1:\(echoPort) HTTP/1.1\r\nHost: 127.0.0.1:\(echoPort)\r\n\r\n".utf8)
        )
        let (head, _) = try await conn.readUntilDoubleCRLF()
        XCTAssertTrue((String(data: head, encoding: .utf8) ?? "").hasPrefix("HTTP/1.1 200"))

        try await conn.send(Data("SOCKS5-KEYCHAIN-ECHO".utf8))
        let echoed = try await conn.readAtLeast("SOCKS5-KEYCHAIN-ECHO".utf8.count)
        XCTAssertEqual(String(data: echoed, encoding: .utf8), "SOCKS5-KEYCHAIN-ECHO")
        XCTAssertEqual(observedGreeting.withLock { $0 }, [0x05, 0x01, 0x02])
        XCTAssertEqual(observedUser.withLock { $0 }, "nyx-user")
        XCTAssertEqual(observedPass.withLock { $0 }, "keychain-secret-pw")

        // Also verify HTTP upstream rejects forged "407 ... 200" status line with 502.
        XCTAssertFalse(UpstreamDialer.isValidHttp200StatusLine("HTTP/1.1 407 Proxy Auth Required 200"))
        XCTAssertTrue(UpstreamDialer.isValidHttp200StatusLine("HTTP/1.1 200 Connection Established"))

        // Also verify HTTPS upstream initiates TLS handshake (first byte == 0x16) before sending CONNECT.
        let firstTlsByte = OSAllocatedUnfairLock<UInt8?>(initialState: nil)
        let tlsSeenBox = SendableBox(expectation(description: "TLS ClientHello first byte observed"))
        let tlsProbe = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.tls-probe")
            )
            stream.startAcceptedConnection()
            Task {
                if let chunk = try? await stream.readNextChunk(), let first = chunk.first {
                    firstTlsByte.withLock { $0 = first }
                    tlsSeenBox.value.fulfill()
                }
                stream.cancel()
            }
        }
        defer { tlsProbe.listenerBox.listener.cancel() }

        let httpsRelay = LoopbackRelayServer(
            shield: shield,
            dohResolver: doh,
            config: RelayRuntimeConfig(
                upstream: ProfileProxyConfig(proxyProtocol: .https, host: "127.0.0.1", port: tlsProbe.port)
            ),
            allowPrivateTargetsForTesting: true
        )
        let httpsRelayPort = try await httpsRelay.start()
        defer { httpsRelay.stop() }

        _ = try? await sendConnectExpectingResponse(relayPort: httpsRelayPort, authority: "example.com:443")
        await fulfillment(of: [tlsSeenBox.value], timeout: 3.0)
        XCTAssertEqual(firstTlsByte.withLock { $0 }, 0x16)
    }

    func testStopAndRebindSamePreferredPort() async throws {
        let relay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true
        )
        defer { relay.stop() }

        let port1 = try await relay.start()
        XCTAssertTrue(relay.isRunning)
        XCTAssertEqual(relay.currentPort, port1)
        XCTAssertGreaterThan(port1, 0)

        relay.stop()
        XCTAssertFalse(relay.isRunning)
        XCTAssertNil(relay.currentPort)

        let port2 = try await relay.start(preferredPort: port1)
        XCTAssertTrue(relay.isRunning)
        XCTAssertEqual(port2, port1)
        XCTAssertEqual(relay.currentPort, port1)

        // When preferredPort is occupied, relay cleanly falls back to a different ephemeral port.
        relay.stop()
        let occupier = try await bindSpecificLoopbackPort(port1)
        defer { occupier.listener.cancel() }

        let fallbackPort = try await relay.start(preferredPort: port1)
        XCTAssertTrue(relay.isRunning)
        XCTAssertNotEqual(fallbackPort, port1)
        XCTAssertGreaterThan(fallbackPort, 0)
    }

    func testHandshakeTimeout15sAndIdleTimeout300sConfiguration() async throws {
        let defaultRelay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true
        )
        XCTAssertEqual(defaultRelay.handshakeTimeoutSeconds, 15.0)
        XCTAssertEqual(defaultRelay.idleTimeoutSeconds, 300.0)

        // Verify short configured handshake timeout tears down stalled client connections cleanly.
        let fastTimeoutRelay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true,
            handshakeTimeoutSeconds: 0.25,
            idleTimeoutSeconds: 0.25
        )
        let relayPort = try await fastTimeoutRelay.start()
        defer { fastTimeoutRelay.stop() }

        let stalledClient = try await connectLoopback(port: relayPort)
        defer { stalledClient.cancel() }
        // Send partial header without "\r\n\r\n" and verify relay closes socket after ~0.25s.
        try await stalledClient.send(Data("CONNECT example.com:443 HTTP/1.1\r\n".utf8))
        let chunk = try await stalledClient.readNextChunk()
        XCTAssertNil(chunk)
    }

    func testDohSsrfFailClosedAndTlsSniFragmentationIntegration() async throws {
        // 1. DoH answer returning 127.0.0.1 must fail closed with 403 when allowPrivateTargetsForTesting == false
        let maliciousDoh = DohWireResolver(transport: { request in
            let qParam = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "dns" })?.value ?? ""
            let qData = Self.decodeBase64Url(qParam) ?? Data()
            var resp = Data(qData)
            if resp.count >= 12 {
                resp[2] = 0x81
                resp[3] = 0x80
                resp[6] = 0x00
                resp[7] = 0x01
                resp.append(contentsOf: [0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 127, 0, 0, 1])
            }
            let httpResp = try XCTUnwrap(
                HTTPURLResponse(
                    url: try XCTUnwrap(request.url),
                    statusCode: 200,
                    httpVersion: "HTTP/1.1",
                    headerFields: ["Content-Type": "application/dns-message"]
                )
            )
            return (resp, httpResp)
        })

        let ssrfRelay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: maliciousDoh,
            config: RelayRuntimeConfig(dohMode: .cloudflare, tlsFragmentEnabled: false),
            allowPrivateTargetsForTesting: false
        )
        let ssrfPort = try await ssrfRelay.start()
        defer { ssrfRelay.stop() }

        let ssrfResp = try await sendConnectExpectingResponse(relayPort: ssrfPort, authority: "evil-rebind.example:443")
        XCTAssertTrue(ssrfResp.hasPrefix("HTTP/1.1 403 Forbidden"))

        // 2. Direct-mode TLS SNI fragmentation preserves exact ClientHello bytes through relay
        var clientHello = Data([0x16, 0x03, 0x01, 0x00, 0x60, 0x01])
        clientHello.append(Data(repeating: 0xCD, count: 95))
        let expectedLen = clientHello.count

        let receivedHello = OSAllocatedUnfairLock(initialState: Data())
        let serverGotAllBox = SendableBox(expectation(description: "Target server received full ClientHello"))
        let sniTarget = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.sni-target")
            )
            stream.startAcceptedConnection()
            Task {
                var acc = Data()
                while acc.count < expectedLen, let chunk = try? await stream.readNextChunk() {
                    acc.append(chunk)
                }
                let snapshot = acc
                receivedHello.withLock { $0 = snapshot }
                if acc.count >= expectedLen {
                    try? await stream.send(Data("SERVER-ACK".utf8))
                    serverGotAllBox.value.fulfill()
                }
                stream.cancel()
            }
        }
        defer { sniTarget.listenerBox.listener.cancel() }

        let sniRelay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: RelayRuntimeConfig(dohMode: .off, tlsFragmentEnabled: true, tlsFragmentSize: 2),
            allowPrivateTargetsForTesting: true
        )
        let sniRelayPort = try await sniRelay.start()
        defer { sniRelay.stop() }

        let sniConn = try await connectLoopback(port: sniRelayPort)
        defer { sniConn.cancel() }
        try await sniConn.send(
            Data("CONNECT 127.0.0.1:\(sniTarget.port) HTTP/1.1\r\nHost: 127.0.0.1:\(sniTarget.port)\r\n\r\n".utf8)
        )
        let (sniHead, _) = try await sniConn.readUntilDoubleCRLF()
        XCTAssertTrue((String(data: sniHead, encoding: .utf8) ?? "").hasPrefix("HTTP/1.1 200"))

        try await sniConn.send(clientHello)
        let ackData = try await sniConn.readAtLeast("SERVER-ACK".utf8.count)
        await fulfillment(of: [serverGotAllBox.value], timeout: 3.0)
        XCTAssertEqual(String(data: ackData, encoding: .utf8), "SERVER-ACK")
        XCTAssertEqual(receivedHello.withLock { $0 }, clientHello)
    }

    func testPlainHttpPipelinedKeepAliveIsolationAndIsoLatin1Headers() async throws {
        let receivedPaths = OSAllocatedUnfairLock(initialState: [String]())
        let server = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.keepalive-origin")
            )
            stream.startAcceptedConnection()
            Task {
                defer { stream.cancel() }
                if let (head, _) = try? await stream.readUntilDoubleCRLF(maxHeaderBytes: 16_384),
                   let text = String(data: head, encoding: .isoLatin1) {
                    let firstLine = text.components(separatedBy: "\r\n").first ?? ""
                    receivedPaths.withLock { $0.append(firstLine) }
                }
                let body = "FIRST-ONLY"
                // Origin intentionally ignores Connection: close and keeps its socket open briefly.
                let resp = "HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: keep-alive\r\n\r\n\(body)"
                try? await stream.send(Data(resp.utf8))
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
        defer { server.listenerBox.listener.cancel() }

        let relay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true,
            halfCloseDrainSeconds: 0.2
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        let client = try await connectLoopback(port: relayPort)
        defer { client.cancel() }

        // Include ISO-8859-1 obs-text byte 0xE9 in X-Obs-Latin1 plus a smuggled 2nd pipelined request.
        var payload = Data("GET http://127.0.0.1:\(server.port)/first HTTP/1.1\r\nHost: 127.0.0.1:\(server.port)\r\nX-Obs-Latin1: caf".utf8)
        payload.append(0xE9)
        payload.append(Data("\r\nConnection: keep-alive\r\n\r\nGET http://127.0.0.1:\(server.port)/smuggled-second HTTP/1.1\r\nHost: 127.0.0.1:\(server.port)\r\n\r\n".utf8))
        try await client.send(payload)

        var responseBytes = Data()
        while let chunk = try await client.readNextChunk() {
            responseBytes.append(chunk)
        }
        let responseText = String(data: responseBytes, encoding: .isoLatin1) ?? ""
        XCTAssertTrue(responseText.contains("HTTP/1.1 200 OK"))
        XCTAssertTrue(responseText.lowercased().contains("connection: close"))
        XCTAssertTrue(responseText.hasSuffix("FIRST-ONLY"))
        XCTAssertEqual(receivedPaths.withLock { $0 }.count, 1)
        XCTAssertTrue(receivedPaths.withLock { $0.first?.contains("/first") ?? false })
    }

    func testConnectTunnelHalfCloseDrainDoesNotHangWhenClientStaysOpen() async throws {
        let serverDone = SendableBox(expectation(description: "Server sent banner and closed"))
        let server = try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.halfclose-origin")
            )
            stream.startAcceptedConnection()
            Task {
                try? await stream.send(Data("BANNER".utf8))
                await stream.sendEndOfStreamAndWait()
                stream.cancel()
                serverDone.value.fulfill()
            }
        }
        defer { server.listenerBox.listener.cancel() }

        let relay = LoopbackRelayServer(
            shield: ShieldFilterEngine(enabled: false),
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            config: .defaultDirect,
            allowPrivateTargetsForTesting: true,
            handshakeTimeoutSeconds: 5.0,
            idleTimeoutSeconds: 30.0,
            halfCloseDrainSeconds: 0.15
        )
        let relayPort = try await relay.start()
        defer { relay.stop() }

        let client = try await connectLoopback(port: relayPort)
        defer { client.cancel() }
        try await client.send(
            Data("CONNECT 127.0.0.1:\(server.port) HTTP/1.1\r\nHost: 127.0.0.1:\(server.port)\r\n\r\n".utf8)
        )
        let (head, tail) = try await client.readUntilDoubleCRLF()
        XCTAssertTrue((String(data: head, encoding: .isoLatin1) ?? "").hasPrefix("HTTP/1.1 200"))

        var received = tail
        while let chunk = try await client.readNextChunk() {
            received.append(chunk)
        }
        await fulfillment(of: [serverDone.value], timeout: 2.0)
        XCTAssertEqual(String(data: received, encoding: .utf8), "BANNER")
    }

    func testMultiIpFallbackFallsBackFromUnreachableIpv6ToReachableIpv4() async throws {
        let ipv4OnlyServer = try await startEchoServer()
        defer { ipv4OnlyServer.listenerBox.listener.cancel() }

        let dialer = UpstreamDialer(
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            allowPrivateTargetsForTesting: true,
            handshakeTimeoutSeconds: 2.0,
            systemDnsResolver: { _ in ["::1", "127.0.0.1"] }
        )

        let conn = try await dialer.dial(
            targetHost: "dualstack.test.local",
            targetPort: ipv4OnlyServer.port,
            isConnect: true,
            config: .defaultDirect
        )
        defer { conn.cancel() }

        try await conn.send(Data("MULTI-IP-OK".utf8))
        let echoed = try await conn.readAtLeast("MULTI-IP-OK".utf8.count)
        XCTAssertEqual(String(data: echoed, encoding: .utf8), "MULTI-IP-OK")
    }

    // MARK: - Test Network Helpers

    private func startLocalListener(
        onConnection: @escaping @Sendable (NWConnection) -> Void
    ) async throws -> (listenerBox: SendableListenerBox, port: UInt16) {
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOptions)
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)

        let listener = try NWListener(using: params)
        let box = SendableListenerBox(listener)
        let queue = DispatchQueue(label: "com.nyxium.tests.listener.\(UUID().uuidString)")
        let readyGate = OSAllocatedUnfairLock<CheckedContinuation<UInt16, Error>?>(initialState: nil)

        box.listener.newConnectionHandler = { conn in
            onConnection(conn)
        }

        let boundPort: UInt16 = try await withCheckedThrowingContinuation { continuation in
            readyGate.withLock { $0 = continuation }
            box.listener.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    let port = box.listener.port?.rawValue ?? 0
                    let cont = readyGate.withLock { slot -> CheckedContinuation<UInt16, Error>? in
                        let c = slot
                        slot = nil
                        return c
                    }
                    cont?.resume(returning: port)
                case .waiting(let err), .failed(let err):
                    let cont = readyGate.withLock { slot -> CheckedContinuation<UInt16, Error>? in
                        let c = slot
                        slot = nil
                        return c
                    }
                    if let cont {
                        box.listener.cancel()
                        cont.resume(throwing: err)
                    }
                default:
                    break
                }
            }
            box.listener.start(queue: queue)
        }
        return (box, boundPort)
    }

    private func bindSpecificLoopbackPort(_ port: UInt16) async throws -> SendableListenerBox {
        let nwPort = try XCTUnwrap(NWEndpoint.Port(rawValue: port))
        var lastError: Error?
        for attempt in 0..<5 {
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = NWEndpoint.hostPort(
                host: .ipv4(.loopback),
                port: nwPort
            )
            let listener = try NWListener(using: params)
            let box = SendableListenerBox(listener)
            let queue = DispatchQueue(label: "com.nyxium.tests.occupy.\(UUID().uuidString)")
            let readyGate = OSAllocatedUnfairLock<CheckedContinuation<Void, Error>?>(initialState: nil)
            box.listener.newConnectionHandler = { conn in
                conn.cancel()
            }
            do {
                try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                    readyGate.withLock { $0 = continuation }
                    box.listener.stateUpdateHandler = { state in
                        switch state {
                        case .ready:
                            let cont = readyGate.withLock { slot -> CheckedContinuation<Void, Error>? in
                                let c = slot
                                slot = nil
                                return c
                            }
                            cont?.resume()
                        case .waiting(let err), .failed(let err):
                            let cont = readyGate.withLock { slot -> CheckedContinuation<Void, Error>? in
                                let c = slot
                                slot = nil
                                return c
                            }
                            if let cont {
                                box.listener.cancel()
                                cont.resume(throwing: err)
                            }
                        default:
                            break
                        }
                    }
                    box.listener.start(queue: queue)
                }
                return box
            } catch {
                lastError = error
                box.listener.cancel()
                if attempt < 4 {
                    try? await Task.sleep(nanoseconds: 50_000_000)
                }
            }
        }
        throw lastError ?? NSError(domain: "LoopbackRelayTests", code: -1)
    }

    private func startEchoServer() async throws -> (listenerBox: SendableListenerBox, port: UInt16) {
        try await startLocalListener { conn in
            let stream = RelayStreamConnection(
                connection: conn,
                queue: DispatchQueue(label: "com.nyxium.tests.echo.\(UUID().uuidString)")
            )
            stream.startAcceptedConnection()
            Task {
                while let chunk = try? await stream.readNextChunk() {
                    try? await stream.send(chunk)
                }
                stream.cancel()
            }
        }
    }

    private func connectLoopback(port: UInt16) async throws -> RelayStreamConnection {
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOptions)
        let nwPort = try XCTUnwrap(NWEndpoint.Port(rawValue: port))
        let conn = NWConnection(
            host: .ipv4(.loopback),
            port: nwPort,
            using: params
        )
        let stream = RelayStreamConnection(
            connection: conn,
            queue: DispatchQueue(label: "com.nyxium.tests.client.\(UUID().uuidString)")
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
            if acc.range(of: Data([0x0D, 0x0A, 0x0D, 0x0A])) != nil {
                break
            }
        }
        return String(data: acc, encoding: .utf8) ?? ""
    }

    private static func decodeBase64Url(_ input: String) -> Data? {
        var b64 = input.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let rem = b64.count % 4
        if rem > 0 {
            b64.append(String(repeating: "=", count: 4 - rem))
        }
        return Data(base64Encoded: b64)
    }
}
