import Darwin
import Foundation

/// Injectable HTTP wire transport used by `DohWireResolver` (defaults to ephemeral `URLSession`).
public typealias WireTransport = @Sendable (_ request: URLRequest) async throws -> (Data, HTTPURLResponse)

/// Errors emitted during DoH endpoint resolution or RFC 8484 wire parsing/validation.
public enum DohResolverError: LocalizedError, Equatable, Sendable {
    case dohDisabled
    case invalidCustomEndpoint(String)
    case invalidHostname(String)
    case httpError(Int)
    case ssrfBlockedIP(String)
    case noRecordsFound(String)
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .dohDisabled:
            return "DoH đang tắt cho hồ sơ này."
        case .invalidCustomEndpoint(let url):
            return "Endpoint DoH tùy chỉnh không hợp lệ: '\(url)'."
        case .invalidHostname(let host):
            return "Tên miền truy vấn DNS không hợp lệ: '\(host)'."
        case .httpError(let status):
            return "Máy chủ DoH trả về mã lỗi HTTP \(status)."
        case .ssrfBlockedIP(let ip):
            return "IP '\(ip)' từ phản hồi DoH bị chặn bởi SSRF guard."
        case .noRecordsFound(let host):
            return "Không tìm thấy bản ghi DNS A/AAAA cho '\(host)'."
        case .invalidResponse:
            return "Phản hồi DoH không hợp lệ."
        }
    }
}

/// Combined DoH DNS resolution output containing validated A/AAAA IPs and any decoded CNAME targets.
public struct DohResolutionResult: Sendable, Equatable {
    public let ips: [String]
    public let cnames: [String]

    public init(ips: [String], cnames: [String] = []) {
        self.ips = ips
        self.cnames = cnames
    }
}

/// Direct-IP RFC 8484 DNS-over-HTTPS actor with A + AAAA + CNAME resolution, bounded 0xC0 pointer decoding,
/// 512-entry 60s TTL cache, and C++20 SSRF fail-closed IP verification.
public actor DohWireResolver {
    public static let maxCacheEntries = 512
    public static let cacheTTLSeconds: TimeInterval = 60.0

    public static let providerURLs: [DohMode: URL] = {
        var map: [DohMode: URL] = [:]
        if let cf = URL(string: "https://1.1.1.1/dns-query") { map[.cloudflare] = cf }
        if let gg = URL(string: "https://8.8.8.8/dns-query") { map[.google] = gg }
        if let q9 = URL(string: "https://9.9.9.9/dns-query") { map[.quad9] = q9 }
        return map
    }()

    private struct CacheEntry {
        let ips: [String]
        let cnames: [String]
        let expiresAt: Date
    }

    private let transport: WireTransport
    private let usesDefaultTransport: Bool
    private let systemDnsResolver: UpstreamDialer.SystemDnsResolver
    private let hasCustomSystemDnsResolver: Bool
    private let allowPrivateForTesting: Bool
    private let timeoutSeconds: TimeInterval

    private var cache: [String: CacheEntry] = [:]
    private var cacheInsertionOrder: [String] = []

    public private(set) var queryCount: Int = 0
    public private(set) var cacheHitCount: Int = 0

    public init(
        transport: WireTransport? = nil,
        allowPrivateForTesting: Bool = false,
        timeoutSeconds: TimeInterval = 4.5,
        systemDnsResolver: UpstreamDialer.SystemDnsResolver? = nil
    ) {
        let timeout = max(0.5, timeoutSeconds.isFinite ? timeoutSeconds : 4.5)
        self.timeoutSeconds = timeout
        self.allowPrivateForTesting = allowPrivateForTesting
        self.usesDefaultTransport = (transport == nil)
        self.hasCustomSystemDnsResolver = (systemDnsResolver != nil)
        self.systemDnsResolver = systemDnsResolver ?? UpstreamDialer.defaultSystemDnsResolve
        self.transport = transport ?? Self.makeDefaultTransport(timeoutSeconds: timeout)
    }

    public nonisolated static func endpointURL(
        for mode: DohMode,
        customURL: String?,
        allowPrivateForTesting: Bool = false
    ) throws -> URL? {
        switch mode {
        case .off:
            return nil
        case .cloudflare, .google, .quad9:
            return providerURLs[mode]
        case .custom:
            let trimmed = customURL?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard !trimmed.isEmpty,
                  !trimmed.contains("\\"),
                  trimmed.unicodeScalars.allSatisfy({ $0.value >= 0x20 && $0.value != 0x7F }),
                  let url = URL(string: trimmed),
                  url.scheme?.lowercased() == "https",
                  url.user == nil,
                  url.password == nil,
                  let host = url.host,
                  !host.isEmpty else {
                throw DohResolverError.invalidCustomEndpoint(trimmed)
            }
            if !allowPrivateForTesting {
                let decision = NyxiumCoreBridge.validateDestinationURL(trimmed, allowPrivate: false)
                guard decision.allowed else {
                    throw DohResolverError.ssrfBlockedIP(decision.normalizedHost.isEmpty ? host : decision.normalizedHost)
                }
            }
            return url
        }
    }

    public nonisolated static func buildDNSWireQuery(hostname: String, qtype: UInt16) throws -> Data {
        var clean = hostname.trimmingCharacters(in: .whitespacesAndNewlines)
        while clean.hasSuffix(".") {
            clean.removeLast()
        }
        guard !clean.isEmpty, clean.utf8.count <= 253 else {
            throw DohResolverError.invalidHostname(hostname)
        }

        let labels = clean.split(separator: ".", omittingEmptySubsequences: false)
        var packet = Data(capacity: 12 + clean.utf8.count + 6)

        // DNS Header (RFC 8484: ID=0x0000 for HTTP cacheability, RD=1, QDCOUNT=1)
        packet.append(contentsOf: [
            0x00, 0x00,
            0x01, 0x00,
            0x00, 0x01,
            0x00, 0x00,
            0x00, 0x00,
            0x00, 0x00,
        ])

        for label in labels {
            let utf8 = Array(label.utf8)
            guard !utf8.isEmpty, utf8.count <= 63 else {
                throw DohResolverError.invalidHostname(hostname)
            }
            packet.append(UInt8(utf8.count))
            packet.append(contentsOf: utf8)
        }

        // Terminating root label + QTYPE (BE) + QCLASS IN (1)
        packet.append(0x00)
        packet.append(UInt8((qtype >> 8) & 0xFF))
        packet.append(UInt8(qtype & 0xFF))
        packet.append(0x00)
        packet.append(0x01)
        return packet
    }

    public nonisolated static func decodeDNSName(
        _ bytes: [UInt8],
        startOffset: Int
    ) -> (name: String, nextOffset: Int)? {
        var cursor = startOffset
        var endOffsetAfterName: Int?
        var visitedPointers = Set<Int>()
        var jumps = 0
        var labelCount = 0
        var totalWireLength = 0
        var labels: [String] = []

        while cursor < bytes.count && labelCount <= 128 && jumps <= 64 {
            let len = bytes[cursor]
            if len == 0 {
                let nextOffset = endOffsetAfterName ?? (cursor + 1)
                return (labels.joined(separator: ".").lowercased(), nextOffset)
            }
            if (len & 0xC0) == 0xC0 {
                guard cursor + 1 < bytes.count else { return nil }
                guard visitedPointers.insert(cursor).inserted else { return nil }
                let target = (Int(len & 0x3F) << 8) | Int(bytes[cursor + 1])
                // Strict monotonic backward bound prevents self-loops, mutual loops, and forward jumps.
                guard target >= 12, target < cursor else { return nil }
                if endOffsetAfterName == nil {
                    endOffsetAfterName = cursor + 2
                }
                cursor = target
                jumps += 1
                continue
            }
            if (len & 0xC0) != 0 {
                return nil
            }
            let labelLen = Int(len)
            let nextCursor = cursor + 1 + labelLen
            guard nextCursor <= bytes.count else { return nil }
            totalWireLength += labelLen + 1
            guard totalWireLength <= 255 else { return nil }

            let labelSlice = bytes[(cursor + 1)..<nextCursor]
            guard let label = String(bytes: labelSlice, encoding: .utf8),
                  !label.isEmpty,
                  !label.contains("\0") else {
                return nil
            }
            labels.append(label)
            labelCount += 1
            cursor = nextCursor
        }
        return nil
    }

    public nonisolated static func parseDNSWireResponse(_ packet: Data) -> DohResolutionResult {
        let bytes = [UInt8](packet)
        guard bytes.count >= 12 else { return DohResolutionResult(ips: [], cnames: []) }

        let qdCount = Int(readUInt16BE(bytes, at: 4))
        let anCount = Int(readUInt16BE(bytes, at: 6))
        var pos = 12

        for _ in 0..<qdCount {
            pos = skipDNSName(bytes, startOffset: pos)
            guard pos >= 0, pos + 4 <= bytes.count else {
                return DohResolutionResult(ips: [], cnames: [])
            }
            pos += 4
        }

        var ips: [String] = []
        var cnames: [String] = []
        var seenIPs = Set<String>()
        var seenCnames = Set<String>()

        for _ in 0..<anCount {
            pos = skipDNSName(bytes, startOffset: pos)
            guard pos >= 0, pos + 10 <= bytes.count else { break }

            let rrType = readUInt16BE(bytes, at: pos)
            let rrClass = readUInt16BE(bytes, at: pos + 2)
            let rdLength = Int(readUInt16BE(bytes, at: pos + 8))
            let rdataStart = pos + 10
            let rdataEnd = rdataStart + rdLength
            guard rdataEnd <= bytes.count else { break }

            if rrClass == 1 && rrType == 1 && rdLength == 4 {
                let ip4 = "\(bytes[rdataStart]).\(bytes[rdataStart + 1]).\(bytes[rdataStart + 2]).\(bytes[rdataStart + 3])"
                if isValidIPv4(ip4) && seenIPs.insert(ip4).inserted {
                    ips.append(ip4)
                }
            } else if rrClass == 1 && rrType == 28 && rdLength == 16 {
                let slice = Data(bytes[rdataStart..<rdataEnd])
                if let ip6 = UpstreamDialer.formatIPv6(slice), seenIPs.insert(ip6).inserted {
                    ips.append(ip6)
                }
            } else if rrClass == 1 && rrType == 5 {
                guard rdLength >= 1,
                      let decoded = decodeDNSName(bytes, startOffset: rdataStart),
                      decoded.nextOffset == rdataEnd else {
                    return DohResolutionResult(ips: [], cnames: [])
                }
                let cleanCname = UpstreamDialer.cleanHost(decoded.name).lowercased()
                if !cleanCname.isEmpty && !Self.isIPLiteral(cleanCname) && seenCnames.insert(cleanCname).inserted {
                    cnames.append(cleanCname)
                }
            }
            pos = rdataEnd
        }

        return DohResolutionResult(ips: ips, cnames: cnames)
    }

    public nonisolated static func parseDNSWireResponseIPs(_ packet: Data) -> [String] {
        parseDNSWireResponse(packet).ips
    }

    public nonisolated static func parseDNSJsonResponse(_ data: Data) -> DohResolutionResult {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let answers = root["Answer"] as? [[String: Any]] else {
            return DohResolutionResult(ips: [], cnames: [])
        }

        var ips: [String] = []
        var cnames: [String] = []
        var seenIPs = Set<String>()
        var seenCnames = Set<String>()
        for entry in answers {
            guard let typeVal = entry["type"] as? Int,
                  let rawData = entry["data"] as? String else {
                continue
            }
            let candidate = rawData.trimmingCharacters(in: .whitespacesAndNewlines)
            if typeVal == 1 || typeVal == 28 {
                if Self.isIPLiteral(candidate) && seenIPs.insert(candidate).inserted {
                    ips.append(candidate)
                }
            } else if typeVal == 5 {
                let cleanCname = UpstreamDialer.cleanHost(candidate).lowercased()
                if !cleanCname.isEmpty
                    && !Self.isIPLiteral(cleanCname)
                    && cleanCname.rangeOfCharacter(from: .whitespacesAndNewlines) == nil
                    && seenCnames.insert(cleanCname).inserted {
                    cnames.append(cleanCname)
                }
            }
        }
        return DohResolutionResult(ips: ips, cnames: cnames)
    }

    public nonisolated static func parseDNSJsonResponseIPs(_ data: Data) -> [String] {
        parseDNSJsonResponse(data).ips
    }

    public func clearCache() {
        cache.removeAll()
        cacheInsertionOrder.removeAll()
    }

    public nonisolated static func validateEndpointHostDNS(
        _ url: URL,
        allowPrivateForTesting: Bool = false,
        systemDnsResolver: UpstreamDialer.SystemDnsResolver = UpstreamDialer.defaultSystemDnsResolve
    ) async throws {
        guard let host = url.host, !host.isEmpty else {
            throw DohResolverError.invalidCustomEndpoint(url.absoluteString)
        }
        do {
            _ = try await UpstreamDialer.resolveAndValidateHostIPs(
                host,
                allowPrivate: allowPrivateForTesting,
                resolver: systemDnsResolver
            )
        } catch UpstreamDialerError.ssrfBlocked(let detail) {
            let clean = UpstreamDialer.cleanHost(host)
            throw DohResolverError.ssrfBlockedIP(detail.isEmpty ? clean : detail)
        } catch {
            throw DohResolverError.invalidCustomEndpoint(url.absoluteString)
        }
    }

    public func resolve(
        host: String,
        mode: DohMode,
        customURL: String? = nil
    ) async throws -> [String] {
        let detailed = try await resolveDetailed(host: host, mode: mode, customURL: customURL)
        if detailed.ips.isEmpty {
            throw DohResolverError.noRecordsFound(UpstreamDialer.cleanHost(host))
        }
        return detailed.ips
    }

    public func resolveDetailed(
        host: String,
        mode: DohMode,
        customURL: String? = nil
    ) async throws -> DohResolutionResult {
        let bareHost = UpstreamDialer.cleanHost(host)
        guard !bareHost.isEmpty else {
            throw DohResolverError.invalidHostname(host)
        }

        if Self.isIPLiteral(bareHost) {
            if !allowPrivateForTesting && (NyxiumCoreBridge.isForbiddenIP(bareHost) || NyxiumCoreBridge.isLocalhostDomain(bareHost)) {
                throw DohResolverError.ssrfBlockedIP(bareHost)
            }
            return DohResolutionResult(ips: [bareHost], cnames: [])
        }

        if !allowPrivateForTesting && NyxiumCoreBridge.isLocalhostDomain(bareHost) {
            throw DohResolverError.ssrfBlockedIP(bareHost)
        }

        guard let endpoint = try Self.endpointURL(
            for: mode,
            customURL: customURL,
            allowPrivateForTesting: allowPrivateForTesting
        ) else {
            throw DohResolverError.dohDisabled
        }

        if mode == .custom && (usesDefaultTransport || hasCustomSystemDnsResolver) {
            try await Self.validateEndpointHostDNS(
                endpoint,
                allowPrivateForTesting: allowPrivateForTesting,
                systemDnsResolver: systemDnsResolver
            )
        }

        let cacheKey = "\(endpoint.absoluteString)|\(bareHost.lowercased())"
        let now = Date()
        if let cached = cache[cacheKey], cached.expiresAt > now {
            cacheHitCount += 1
            return DohResolutionResult(ips: cached.ips, cnames: cached.cnames)
        }

        let transportFn = self.transport
        let timeout = self.timeoutSeconds

        async let aAttempt = Self.queryRecordDetailedCatching(
            hostname: bareHost,
            qtype: 1,
            endpoint: endpoint,
            timeoutSeconds: timeout,
            transport: transportFn
        )
        async let aaaaAttempt = Self.queryRecordDetailedCatching(
            hostname: bareHost,
            qtype: 28,
            endpoint: endpoint,
            timeoutSeconds: timeout,
            transport: transportFn
        )

        let (aRes, aaaaRes) = await (aAttempt, aaaaAttempt)
        queryCount += 1

        var mergedIPs: [String] = []
        var mergedCnames: [String] = []
        var seenIPs = Set<String>()
        var seenCnames = Set<String>()
        var firstError: Error?

        switch aRes {
        case .success(let res):
            for ip in res.ips where seenIPs.insert(ip).inserted {
                mergedIPs.append(ip)
            }
            for cname in res.cnames where seenCnames.insert(cname).inserted {
                mergedCnames.append(cname)
            }
        case .failure(let error):
            firstError = error
        }

        switch aaaaRes {
        case .success(let res):
            for ip in res.ips where seenIPs.insert(ip).inserted {
                mergedIPs.append(ip)
            }
            for cname in res.cnames where seenCnames.insert(cname).inserted {
                mergedCnames.append(cname)
            }
        case .failure(let error):
            if firstError == nil {
                firstError = error
            }
        }

        if !allowPrivateForTesting {
            for ip in mergedIPs {
                if ip.isEmpty || NyxiumCoreBridge.isForbiddenIP(ip) || NyxiumCoreBridge.isLocalhostDomain(ip) {
                    throw DohResolverError.ssrfBlockedIP(ip)
                }
            }
        }

        if mergedIPs.isEmpty && mergedCnames.isEmpty {
            if let firstError, case .failure = aRes, case .failure = aaaaRes {
                throw firstError
            }
            throw DohResolverError.noRecordsFound(bareHost)
        }

        let result = DohResolutionResult(ips: mergedIPs, cnames: mergedCnames)
        insertCache(
            key: cacheKey,
            ips: mergedIPs,
            cnames: mergedCnames,
            expiresAt: now.addingTimeInterval(Self.cacheTTLSeconds)
        )
        return result
    }

    // MARK: - Private Helpers

    private func insertCache(key: String, ips: [String], cnames: [String], expiresAt: Date) {
        let now = Date()
        if cache[key] != nil {
            cache[key] = CacheEntry(ips: ips, cnames: cnames, expiresAt: expiresAt)
            return
        }

        if cache.count >= Self.maxCacheEntries {
            // Evict expired entries first, then oldest inserted key.
            let expiredKeys = cache.compactMap { entryKey, value in
                value.expiresAt <= now ? entryKey : nil
            }
            if !expiredKeys.isEmpty {
                for expired in expiredKeys {
                    cache.removeValue(forKey: expired)
                }
                cacheInsertionOrder.removeAll { cache[$0] == nil }
            }
            while cache.count >= Self.maxCacheEntries, !cacheInsertionOrder.isEmpty {
                let oldest = cacheInsertionOrder.removeFirst()
                cache.removeValue(forKey: oldest)
            }
        }

        cache[key] = CacheEntry(ips: ips, cnames: cnames, expiresAt: expiresAt)
        cacheInsertionOrder.append(key)
    }

    private nonisolated static func queryRecordDetailedCatching(
        hostname: String,
        qtype: UInt16,
        endpoint: URL,
        timeoutSeconds: TimeInterval,
        transport: WireTransport
    ) async -> Result<DohResolutionResult, Error> {
        do {
            let res = try await queryRecordDetailed(
                hostname: hostname,
                qtype: qtype,
                endpoint: endpoint,
                timeoutSeconds: timeoutSeconds,
                transport: transport
            )
            return .success(res)
        } catch {
            return .failure(error)
        }
    }

    private nonisolated static func queryRecordDetailed(
        hostname: String,
        qtype: UInt16,
        endpoint: URL,
        timeoutSeconds: TimeInterval,
        transport: WireTransport
    ) async throws -> DohResolutionResult {
        let wire = try buildDNSWireQuery(hostname: hostname, qtype: qtype)
        let b64Url = wire.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")

        guard var components = URLComponents(url: endpoint, resolvingAgainstBaseURL: false) else {
            throw DohResolverError.invalidCustomEndpoint(endpoint.absoluteString)
        }
        var items = components.queryItems ?? []
        items.append(URLQueryItem(name: "dns", value: b64Url))
        components.queryItems = items

        guard let requestURL = components.url else {
            throw DohResolverError.invalidCustomEndpoint(endpoint.absoluteString)
        }

        var request = URLRequest(
            url: requestURL,
            cachePolicy: .reloadIgnoringLocalAndRemoteCacheData,
            timeoutInterval: timeoutSeconds
        )
        request.httpMethod = "GET"
        request.setValue("application/dns-message, application/dns-json", forHTTPHeaderField: "Accept")

        let (data, response) = try await transport(request)
        guard (200..<300).contains(response.statusCode) else {
            throw DohResolverError.httpError(response.statusCode)
        }

        let contentType = (response.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        if contentType.contains("json") {
            return parseDNSJsonResponse(data)
        }
        return parseDNSWireResponse(data)
    }

    private nonisolated static func makeDefaultTransport(timeoutSeconds: TimeInterval) -> WireTransport {
        { request in
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = timeoutSeconds
            config.timeoutIntervalForResource = timeoutSeconds
            config.httpShouldSetCookies = false
            config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData

            let delegate = RedirectBlockerDelegate()
            let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
            defer { session.finishTasksAndInvalidate() }

            let (data, response) = try await session.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw DohResolverError.invalidResponse
            }
            return (data, httpResponse)
        }
    }

    private nonisolated static func skipDNSName(_ bytes: [UInt8], startOffset: Int) -> Int {
        decodeDNSName(bytes, startOffset: startOffset)?.nextOffset ?? -1
    }

    private nonisolated static func readUInt16BE(_ bytes: [UInt8], at offset: Int) -> UInt16 {
        (UInt16(bytes[offset]) << 8) | UInt16(bytes[offset + 1])
    }

    private nonisolated static func isIPLiteral(_ candidate: String) -> Bool {
        isValidIPv4(candidate) || isValidIPv6(candidate)
    }

    private nonisolated static func isValidIPv4(_ candidate: String) -> Bool {
        var addr = in_addr()
        return candidate.withCString { inet_pton(AF_INET, $0, &addr) == 1 }
    }

    private nonisolated static func isValidIPv6(_ candidate: String) -> Bool {
        var addr = in6_addr()
        return candidate.withCString { inet_pton(AF_INET6, $0, &addr) == 1 }
    }
}
