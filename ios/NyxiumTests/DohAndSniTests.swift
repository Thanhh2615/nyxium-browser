import Foundation
import Network
import os
import XCTest
@testable import Nyxium

final class DohAndSniTests: XCTestCase {
    func testDohWireQueryEncodingAndResponseParsingWithCompressionPointers() throws {
        let queryA = try DohWireResolver.buildDNSWireQuery(hostname: "example.com.", qtype: 1)
        XCTAssertGreaterThan(queryA.count, 12)
        XCTAssertEqual([UInt8](queryA.prefix(12)), [0x00, 0x00, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
        XCTAssertEqual([UInt8](queryA.suffix(5)), [0x00, 0x00, 0x01, 0x00, 0x01])

        let queryAAAA = try DohWireResolver.buildDNSWireQuery(hostname: "example.com", qtype: 28)
        XCTAssertEqual([UInt8](queryAAAA.suffix(5)), [0x00, 0x00, 0x1C, 0x00, 0x01])

        let aPacket = Self.buildMockDnsAnswerPacket(
            query: queryA,
            qtype: 1,
            rdata: [93, 184, 216, 34]
        )
        XCTAssertEqual(DohWireResolver.parseDNSWireResponseIPs(aPacket), ["93.184.216.34"])

        let aaaaPacket = Self.buildMockDnsAnswerPacket(
            query: queryAAAA,
            qtype: 28,
            rdata: [0x26, 0x06, 0x28, 0x00, 0x02, 0x20, 0x00, 0x01, 0x02, 0x48, 0x18, 0x93, 0x25, 0xC8, 0x19, 0x46]
        )
        XCTAssertEqual(DohWireResolver.parseDNSWireResponseIPs(aaaaPacket), ["2606:2800:220:1:248:1893:25c8:1946"])
    }

    func testDohResolverQueriesDirectProvidersAndCaches60Seconds() async throws {
        let transportCalls = OSAllocatedUnfairLock(initialState: 0)
        let seenHosts = OSAllocatedUnfairLock(initialState: [String]())

        let resolver = DohWireResolver(transport: { request in
            transportCalls.withLock { $0 += 1 }
            if let host = request.url?.host {
                seenHosts.withLock { $0.append(host) }
            }
            let reqURL = try XCTUnwrap(request.url)
            let dnsParam = URLComponents(url: reqURL, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "dns" })?.value ?? ""
            let queryData = Self.decodeBase64Url(dnsParam) ?? Data()
            let qtype: UInt16 = queryData.count >= 4 ? (UInt16(queryData[queryData.count - 4]) << 8) | UInt16(queryData[queryData.count - 3]) : 1

            let body: Data
            if qtype == 1 {
                body = Self.buildMockDnsAnswerPacket(query: queryData, qtype: 1, rdata: [93, 184, 216, 34])
            } else {
                body = Self.buildMockDnsAnswerPacket(
                    query: queryData,
                    qtype: 28,
                    rdata: [0x26, 0x06, 0x28, 0x00, 0x02, 0x20, 0x00, 0x01, 0x02, 0x48, 0x18, 0x93, 0x25, 0xC8, 0x19, 0x46]
                )
            }
            let response = try XCTUnwrap(
                HTTPURLResponse(
                    url: reqURL,
                    statusCode: 200,
                    httpVersion: "HTTP/1.1",
                    headerFields: ["Content-Type": "application/dns-message"]
                )
            )
            return (body, response)
        })

        let first = try await resolver.resolve(host: "example.com", mode: .cloudflare)
        XCTAssertEqual(first, ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"])
        XCTAssertEqual(transportCalls.withLock { $0 }, 2)
        XCTAssertTrue(seenHosts.withLock { $0 }.allSatisfy { $0 == "1.1.1.1" })

        let second = try await resolver.resolve(host: "example.com", mode: .cloudflare)
        XCTAssertEqual(second, first)
        XCTAssertEqual(transportCalls.withLock { $0 }, 2)
        let hits = await resolver.cacheHitCount
        XCTAssertEqual(hits, 1)

        _ = try await resolver.resolve(host: "example.com", mode: .google)
        _ = try await resolver.resolve(host: "example.com", mode: .quad9)
        let recordedHosts = seenHosts.withLock { $0 }
        XCTAssertTrue(recordedHosts.contains("8.8.8.8"))
        XCTAssertTrue(recordedHosts.contains("9.9.9.9"))
    }

    func testDohResolverFailsClosedOnSsrfAnswerIps() async throws {
        let resolver = DohWireResolver(transport: { request in
            let reqURL = try XCTUnwrap(request.url)
            let dnsParam = URLComponents(url: reqURL, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "dns" })?.value ?? ""
            let queryData = Self.decodeBase64Url(dnsParam) ?? Data()
            let qtype: UInt16 = queryData.count >= 4 ? (UInt16(queryData[queryData.count - 4]) << 8) | UInt16(queryData[queryData.count - 3]) : 1

            let body: Data
            if qtype == 1 {
                body = Self.buildMockDnsAnswerPacket(query: queryData, qtype: 1, rdata: [127, 0, 0, 1])
            } else {
                body = Self.buildMockDnsAnswerPacket(
                    query: queryData,
                    qtype: 28,
                    rdata: [0, 0x64, 0xFF, 0x9B, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 5]
                )
            }
            let response = try XCTUnwrap(
                HTTPURLResponse(
                    url: reqURL,
                    statusCode: 200,
                    httpVersion: "HTTP/1.1",
                    headerFields: ["Content-Type": "application/dns-message"]
                )
            )
            return (body, response)
        })

        do {
            _ = try await resolver.resolve(host: "rebind.example.com", mode: .cloudflare)
            XCTFail("Expected SSRF rejection on DoH answer IP")
        } catch let error as DohResolverError {
            guard case .ssrfBlockedIP = error else {
                XCTFail("Expected ssrfBlockedIP, got \(error)")
                return
            }
        }
        let hits = await resolver.cacheHitCount
        XCTAssertEqual(hits, 0)
    }

    func testDohWireParserRejectsCompressionPointerLoopsAndPreRequestCustomDnsSsrf() async throws {
        // 1. Self-loop pointer at offset 12 (0xC0 0x0C) -> must reject cleanly
        let selfLoopPacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
        ])
        XCTAssertTrue(DohWireResolver.parseDNSWireResponseIPs(selfLoopPacket).isEmpty)

        // 2. Mutual/forward pointer cycle inside Answer RRs (offset 12 -> 14 -> 12) -> must reject
        let mutualLoopPacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
            0xC0, 0x0E, 0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
        ])
        XCTAssertTrue(DohWireResolver.parseDNSWireResponseIPs(mutualLoopPacket).isEmpty)

        // 3. Out-of-bounds pointer and header-pointing compression pointer -> must reject
        let oobPointerPacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
            0x03, 0x63, 0x6F, 0x6D, 0x00, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x02, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
        ])
        XCTAssertTrue(DohWireResolver.parseDNSWireResponseIPs(oobPointerPacket).isEmpty)

        // 4. Pre-request SSRF check blocks custom DoH hostname resolving to loopback before transport executes
        let resolver = DohWireResolver(
            transport: { _ in
                XCTFail("Transport should never be called when custom DoH host resolves to private IP")
                throw DohResolverError.invalidResponse
            },
            allowPrivateForTesting: false,
            systemDnsResolver: { _ in ["127.0.0.1"] }
        )

        do {
            _ = try await resolver.resolve(
                host: "example.com",
                mode: .custom,
                customURL: "https://rebind-doh.example/dns-query"
            )
            XCTFail("Expected ssrfBlockedIP for custom DoH host")
        } catch let error as DohResolverError {
            guard case .ssrfBlockedIP = error else {
                XCTFail("Expected ssrfBlockedIP, got \(error)")
                return
            }
        }

        // 5. CNAME RDATA compression pointer loop must reject CNAME cleanly without hanging
        let cnameLoopPacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
            0x07, 0x65, 0x78, 0x61, 0x6D, 0x70, 0x6C, 0x65, 0x03, 0x63, 0x6F, 0x6D, 0x00, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x02, 0xC0, 0x27,
        ])
        let cnameLoopRes = DohWireResolver.parseDNSWireResponse(cnameLoopPacket)
        XCTAssertTrue(cnameLoopRes.cnames.isEmpty)

        // 6. JSON DoH CNAME + A parsing
        let jsonDoh = Data(#"{"Answer":[{"type":5,"data":"tracker.doubleclick.net."},{"type":1,"data":"93.184.216.34"}]}"#.utf8)
        let jsonRes = DohWireResolver.parseDNSJsonResponse(jsonDoh)
        XCTAssertEqual(jsonRes.ips, ["93.184.216.34"])
        XCTAssertEqual(jsonRes.cnames, ["tracker.doubleclick.net"])
    }

    func testDohWireParserRejectsWholePacketWhenValidAIpIsPairedWithMalformedCname() {
        // 1. Valid A RR (93.184.216.34) followed by self-loop CNAME pointer at offset 57 (0xC0 0x39) -> must fail closed.
        let aPlusCyclicCnamePacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
            0x07, 0x65, 0x78, 0x61, 0x6D, 0x70, 0x6C, 0x65, 0x03, 0x63, 0x6F, 0x6D, 0x00, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
            0xC0, 0x0C, 0x00, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x02, 0xC0, 0x39,
        ])
        let cyclicRes = DohWireResolver.parseDNSWireResponse(aPlusCyclicCnamePacket)
        XCTAssertTrue(cyclicRes.ips.isEmpty)
        XCTAssertTrue(cyclicRes.cnames.isEmpty)

        // 2. Empty CNAME RDATA (rdLength = 0) followed by valid A RR -> must fail closed.
        let emptyCnamePlusAPacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
            0x07, 0x65, 0x78, 0x61, 0x6D, 0x70, 0x6C, 0x65, 0x03, 0x63, 0x6F, 0x6D, 0x00, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x00,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
        ])
        let emptyCnameRes = DohWireResolver.parseDNSWireResponse(emptyCnamePlusAPacket)
        XCTAssertTrue(emptyCnameRes.ips.isEmpty)
        XCTAssertTrue(emptyCnameRes.cnames.isEmpty)

        // 3. Valid A RR followed by CNAME with trailing unconsumed byte in RDATA (nextOffset != rdataEnd) -> must fail closed.
        let aPlusTrailingCnamePacket = Data([
            0x00, 0x00, 0x81, 0x80,
            0x00, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
            0x07, 0x65, 0x78, 0x61, 0x6D, 0x70, 0x6C, 0x65, 0x03, 0x63, 0x6F, 0x6D, 0x00, 0x00, 0x01, 0x00, 0x01,
            0xC0, 0x0C, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 93, 184, 216, 34,
            0xC0, 0x0C, 0x00, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x04, 0x01, 0x61, 0x00, 0x99,
        ])
        let trailingRes = DohWireResolver.parseDNSWireResponse(aPlusTrailingCnamePacket)
        XCTAssertTrue(trailingRes.ips.isEmpty)
        XCTAssertTrue(trailingRes.cnames.isEmpty)
    }

    func testTlsSniFragmenterSplitsClientHelloAndPassesThroughNonTls() async throws {
        var clientHello = Data([0x16, 0x03, 0x01, 0x00, 0x80, 0x01])
        clientHello.append(Data(repeating: 0xAA, count: 127))
        XCTAssertTrue(TlsSniFragmenter.isTlsClientHello(clientHello))

        let chunks = TlsSniFragmenter.splitClientHello(clientHello, firstFragmentSize: 5)
        XCTAssertEqual(chunks.count, 3)
        XCTAssertEqual(chunks[0].count, 5)
        XCTAssertLessThanOrEqual(chunks[1].count, 40)
        XCTAssertEqual(chunks.reduce(Data(), +), clientHello)

        let clampedLow = TlsSniFragmenter.splitClientHello(clientHello, firstFragmentSize: 0)
        XCTAssertEqual(clampedLow.first?.count, 1)

        let clampedHigh = TlsSniFragmenter.splitClientHello(clientHello, firstFragmentSize: 999)
        XCTAssertEqual(clampedHigh.first?.count, 64)

        let plainHttp = Data("GET / HTTP/1.1\r\nHost: example.com\r\n\r\n".utf8)
        XCTAssertFalse(TlsSniFragmenter.isTlsClientHello(plainHttp))
        XCTAssertEqual(TlsSniFragmenter.splitClientHello(plainHttp, firstFragmentSize: 2), [plainHttp])

        // End-to-end NWConnection fragmented send verification over local loopback.
        let tcpOpts = NWProtocolTCP.Options()
        tcpOpts.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOpts)
        params.allowLocalEndpointReuse = true

        let listener = try NWListener(using: params, on: .any)
        let queue = DispatchQueue(label: "com.nyxium.tests.sni-loopback")
        let receivedData = OSAllocatedUnfairLock(initialState: Data())
        let serverDone = expectation(description: "Loopback received fragmented ClientHello")
        let listenerReady = expectation(description: "Listener ready")
        let serverDoneBox = SendableBox(serverDone)
        let listenerReadyBox = SendableBox(listenerReady)

        let expectedByteCount = clientHello.count
        listener.newConnectionHandler = { serverConn in
            let connBox = SendableBox(serverConn)
            serverConn.start(queue: queue)
            Self.receiveLoop(
                connection: connBox,
                expectedBytes: expectedByteCount,
                receivedData: receivedData,
                done: serverDoneBox
            )
        }

        listener.stateUpdateHandler = { state in
            if case .ready = state {
                listenerReadyBox.value.fulfill()
            }
        }
        listener.start(queue: queue)
        await fulfillment(of: [listenerReady], timeout: 3.0)

        let port = try XCTUnwrap(listener.port)
        let clientConn = NWConnection(host: .ipv4(.loopback), port: port, using: params)
        let clientReady = expectation(description: "Client connected")
        let clientReadyBox = SendableBox(clientReady)
        clientConn.stateUpdateHandler = { state in
            if case .ready = state {
                clientReadyBox.value.fulfill()
            }
        }
        clientConn.start(queue: queue)
        await fulfillment(of: [clientReady], timeout: 3.0)

        try await TlsSniFragmenter.sendFragmented(
            clientHello,
            firstFragmentSize: 3,
            pacingNanoseconds: 1_000_000,
            on: clientConn
        )
        await fulfillment(of: [serverDone], timeout: 3.0)

        XCTAssertEqual(receivedData.withLock { $0 }, clientHello)
        clientConn.cancel()
        listener.cancel()
    }

    // MARK: - Helpers

    private final class SendableBox<T>: @unchecked Sendable {
        let value: T
        init(_ value: T) { self.value = value }
    }

    private static func receiveLoop(
        connection: SendableBox<NWConnection>,
        expectedBytes: Int,
        receivedData: OSAllocatedUnfairLock<Data>,
        done: SendableBox<XCTestExpectation>
    ) {
        connection.value.receive(minimumIncompleteLength: 1, maximumLength: 4096) { chunk, _, isComplete, _ in
            if let chunk {
                let totalCount = receivedData.withLock { buf -> Int in
                    buf.append(chunk)
                    return buf.count
                }
                if totalCount >= expectedBytes {
                    done.value.fulfill()
                    connection.value.cancel()
                    return
                }
            }
            if !isComplete {
                receiveLoop(
                    connection: connection,
                    expectedBytes: expectedBytes,
                    receivedData: receivedData,
                    done: done
                )
            }
        }
    }

    private static func buildMockDnsAnswerPacket(query: Data, qtype: UInt16, rdata: [UInt8]) -> Data {
        var packet = Data(query)
        guard packet.count >= 12 else { return Data() }
        // Response flags: QR=1, RD=1, RA=1 (0x81 0x80), ANCOUNT=1
        packet[2] = 0x81
        packet[3] = 0x80
        packet[6] = 0x00
        packet[7] = 0x01

        // Answer RR with 0xC0 0x0C pointer to QNAME at offset 12
        packet.append(contentsOf: [0xC0, 0x0C])
        packet.append(UInt8((qtype >> 8) & 0xFF))
        packet.append(UInt8(qtype & 0xFF))
        packet.append(contentsOf: [0x00, 0x01]) // CLASS IN
        packet.append(contentsOf: [0x00, 0x00, 0x00, 0x3C]) // TTL 60s
        packet.append(UInt8((rdata.count >> 8) & 0xFF))
        packet.append(UInt8(rdata.count & 0xFF))
        packet.append(contentsOf: rdata)
        return packet
    }

    private static func decodeBase64Url(_ input: String) -> Data? {
        var base64 = input
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 {
            base64.append(String(repeating: "=", count: 4 - remainder))
        }
        return Data(base64Encoded: base64)
    }
}
