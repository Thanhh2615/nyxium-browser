import CryptoKit
import Darwin
import Foundation

/// Errors emitted while validating or receiving an encrypted `.nyxpack` payload over LAN.
public enum LanTransferError: LocalizedError, Equatable, Sendable {
    case invalidShareURI(String)
    case forbiddenTransferHost(String)
    case httpError(Int)
    case invalidResponse
    case payloadTooLarge
    case sha256Mismatch

    public var errorDescription: String? {
        switch self {
        case .invalidShareURI(let detail):
            return "Liên kết truyền LAN không hợp lệ: \(detail)"
        case .forbiddenTransferHost(let host):
            return "Chặn địa chỉ máy chủ truyền tải không hợp lệ (\(host)). Chỉ cho phép địa chỉ LAN RFC1918 hoặc loopback."
        case .httpError(let status):
            return "Máy chủ Desktop trả về mã HTTP \(status) (liên kết có thể đã hết hạn hoặc đã được dùng)."
        case .invalidResponse:
            return "Phản hồi từ Desktop không hợp lệ."
        case .payloadTooLarge:
            return "Gói .nyxpack vượt quá giới hạn tối đa 4 MiB."
        case .sha256Mismatch:
            return "Kiểm tra toàn vẹn SHA-256 thất bại trước khi giải mã."
        }
    }
}

/// Parsed parameters extracted from a `nyxium://import?...` QR or handoff URI.
public struct LanShareDescriptor: Sendable, Equatable {
    public let transferURL: URL
    public let keyData: Data
    public let expectedSha256Hex: String?

    public init(transferURL: URL, keyData: Data, expectedSha256Hex: String?) {
        self.transferURL = transferURL
        self.keyData = keyData
        self.expectedSha256Hex = expectedSha256Hex
    }
}

/// Ephemeral single-use RFC1918 LAN `.nyxpack` receiver enforcing metadata blocks and SHA-256 verification before decrypt.
public enum LanTransferReceiver: Sendable {
    public typealias DataFetcher = @Sendable (_ request: URLRequest) async throws -> (Data, HTTPURLResponse)

    public static let maxPayloadBytes = 4 * 1024 * 1024

    public static func parseAndValidateShareURI(_ uriString: String) throws -> LanShareDescriptor {
        let trimmed = uriString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed),
              components.scheme?.lowercased() == "nyxium",
              components.host?.lowercased() == "import" else {
            throw LanTransferError.invalidShareURI("Phải có tiền tố nyxium://import.")
        }

        let items = components.queryItems ?? []
        let urlStr = items.first(where: { $0.name == "u" })?.value ?? ""
        let keyStr = items.first(where: { $0.name == "k" })?.value ?? ""
        let shaStr = items.first(where: { $0.name == "sha256" || $0.name == "h" || $0.name == "hash" })?.value

        guard !urlStr.isEmpty,
              let transferURL = URL(string: urlStr),
              let scheme = transferURL.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              transferURL.user == nil,
              transferURL.password == nil,
              let host = transferURL.host,
              !host.isEmpty else {
            throw LanTransferError.invalidShareURI("Thiếu hoặc sai URL tải về (u).")
        }

        guard isAllowedLanTransferHost(host) else {
            throw LanTransferError.forbiddenTransferHost(host)
        }

        guard transferURL.path.hasPrefix("/transfer/") else {
            throw LanTransferError.invalidShareURI("Đường dẫn chuyển gói phải bắt đầu bằng /transfer/.")
        }

        guard let keyData = NyxPackCrypto.decodeBase64Flexible(keyStr),
              keyData.count == NyxPackCrypto.keyByteCount else {
            throw LanTransferError.invalidShareURI("Khóa AES-256 (k) không hợp lệ.")
        }

        var normalizedSha: String?
        if let shaStr, !shaStr.isEmpty {
            let cleanSha = shaStr.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let isHex64 = cleanSha.count == 64 && cleanSha.unicodeScalars.allSatisfy {
                ($0.value >= 48 && $0.value <= 57) || ($0.value >= 97 && $0.value <= 102)
            }
            guard isHex64 else {
                throw LanTransferError.invalidShareURI("Tham số SHA-256 không hợp lệ.")
            }
            normalizedSha = cleanSha
        }

        return LanShareDescriptor(
            transferURL: transferURL,
            keyData: keyData,
            expectedSha256Hex: normalizedSha
        )
    }

    public static func importFromShareURI(
        _ uriString: String,
        fetcher: DataFetcher? = nil
    ) async throws -> NyxPackPayload {
        let descriptor = try parseAndValidateShareURI(uriString)

        var request = URLRequest(
            url: descriptor.transferURL,
            cachePolicy: .reloadIgnoringLocalAndRemoteCacheData,
            timeoutInterval: 10.0
        )
        request.httpMethod = "GET"

        let effectiveFetcher = fetcher ?? defaultLanFetcher
        let (data, response) = try await effectiveFetcher(request)
        guard (200..<300).contains(response.statusCode) else {
            throw LanTransferError.httpError(response.statusCode)
        }
        guard data.count <= maxPayloadBytes else {
            throw LanTransferError.payloadTooLarge
        }

        let actualHex = sha256Hex(data)
        if let expectedSha = descriptor.expectedSha256Hex {
            guard NyxiumCoreBridge.constantTimeEquals(actualHex, expectedSha) else {
                throw LanTransferError.sha256Mismatch
            }
        }
        if let headerSha = response.value(forHTTPHeaderField: "X-Nyxium-Sha256")?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased(),
           !headerSha.isEmpty {
            guard NyxiumCoreBridge.constantTimeEquals(actualHex, headerSha) else {
                throw LanTransferError.sha256Mismatch
            }
        }

        return try NyxPackCrypto.decryptWithKey(data, keyData: descriptor.keyData)
    }

    public static func sha256Hex(_ data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    /// Allows only RFC1918 private IPv4 LAN literals and loopback (`127.0.0.0/8`, `::1`);
    /// explicitly blocks link-local cloud metadata `169.254.0.0/16` and public internet hosts.
    public static func isAllowedLanTransferHost(_ rawHost: String) -> Bool {
        let clean = UpstreamDialer.cleanHost(rawHost).lowercased()
        guard !clean.isEmpty else { return false }

        var ipv4 = in_addr()
        if clean.withCString({ inet_pton(AF_INET, $0, &ipv4) }) == 1 {
            let addr = UInt32(bigEndian: ipv4.s_addr)
            let b0 = (addr >> 24) & 0xFF
            let b1 = (addr >> 16) & 0xFF

            // Explicitly block link-local metadata 169.254.0.0/16.
            if b0 == 169 && b1 == 254 {
                return false
            }
            // Loopback 127.0.0.0/8
            if b0 == 127 {
                return true
            }
            // RFC1918 10.0.0.0/8
            if b0 == 10 {
                return true
            }
            // RFC1918 172.16.0.0/12
            if b0 == 172 && (16...31).contains(b1) {
                return true
            }
            // RFC1918 192.168.0.0/16
            if b0 == 192 && b1 == 168 {
                return true
            }
            return false
        }

        var ipv6 = in6_addr()
        if clean.withCString({ inet_pton(AF_INET6, $0, &ipv6) }) == 1 {
            let bytes = withUnsafeBytes(of: ipv6.__u6_addr.__u6_addr8) { Array($0) }
            // Allow only ::1 loopback
            let isLoopbackV6 = bytes.dropLast().allSatisfy({ $0 == 0 }) && bytes.last == 1
            return isLoopbackV6
        }

        return false
    }

    private static let defaultLanFetcher: DataFetcher = { request in
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10.0
        config.timeoutIntervalForResource = 10.0
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        let delegate = RedirectBlockerDelegate()
        let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }

        let (data, response) = try await session.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw LanTransferError.invalidResponse
        }
        return (data, httpResponse)
    }
}
