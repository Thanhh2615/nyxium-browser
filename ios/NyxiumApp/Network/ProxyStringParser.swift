import Foundation

/// Parsed proxy configuration paired with its optional plaintext password (destined strictly for Keychain).
public struct ParsedProxyInput: Sendable, Equatable {
    public let config: ProfileProxyConfig
    public let password: String?

    public init(config: ProfileProxyConfig, password: String?) {
        self.config = config
        self.password = password
    }
}

/// Errors produced when parsing or validating proxy strings and HTTPS rotation URLs.
public enum ProxyStringParserError: LocalizedError, Equatable, Sendable {
    case emptyOrMultiline
    case unsupportedProtocol(String)
    case invalidFormat(String)
    case invalidPort(String)
    case invalidHost(String)
    case ssrfBlocked(String)
    case invalidRotationURL(String)

    public var errorDescription: String? {
        switch self {
        case .emptyOrMultiline:
            return "Chuỗi proxy phải là một dòng duy nhất và không chứa khoảng trắng."
        case .unsupportedProtocol(let proto):
            return "Giao thức proxy '\(proto)' không được hỗ trợ (chỉ nhận http, https, socks5)."
        case .invalidFormat(let raw):
            return "Định dạng proxy không hợp lệ: '\(raw)'. Hỗ trợ protocol://[user:pass@]host:port hoặc host:port[:user:pass]."
        case .invalidPort(let port):
            return "Cổng proxy không hợp lệ: '\(port)' (phải từ 1 đến 65535)."
        case .invalidHost(let host):
            return "Tên miền hoặc IP proxy không hợp lệ: '\(host)'."
        case .ssrfBlocked(let host):
            return "Địa chỉ '\(host)' bị chặn bởi SSRF guard (nội bộ / localhost / link-local)."
        case .invalidRotationURL(let msg):
            return "URL xoay IP không hợp lệ: \(msg)"
        }
    }
}

/// Parses proxy strings in URL or colon-delimited formats and validates against C++20 SSRF rules.
public enum ProxyStringParser {
    public static func parse(
        _ raw: String,
        allowPrivateForTesting: Bool = false
    ) throws -> ParsedProxyInput {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.contains("\0"),
              trimmed.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else {
            throw ProxyStringParserError.emptyOrMultiline
        }

        var proxyProtocol: ProxyProtocol = .http
        var host = ""
        var portStr = ""
        var username: String?
        var password: String?

        if let schemeRange = trimmed.range(of: "://") {
            let schemeRaw = String(trimmed[..<schemeRange.lowerBound]).lowercased()
            guard let parsedProto = ProxyProtocol(rawValue: schemeRaw) else {
                throw ProxyStringParserError.unsupportedProtocol(schemeRaw)
            }
            proxyProtocol = parsedProto

            var remainder = String(trimmed[schemeRange.upperBound...])
            while remainder.hasSuffix("/") {
                remainder.removeLast()
            }
            guard !remainder.isEmpty,
                  !remainder.contains("/"),
                  !remainder.contains("?"),
                  !remainder.contains("#"),
                  !remainder.contains("\\") else {
                throw ProxyStringParserError.invalidFormat(trimmed)
            }

            let hostPortSegment: String
            if let atIdx = remainder.lastIndex(of: "@") {
                let userInfo = String(remainder[..<atIdx])
                hostPortSegment = String(remainder[remainder.index(after: atIdx)...])
                if let colonIdx = userInfo.firstIndex(of: ":") {
                    let rawUser = String(userInfo[..<colonIdx])
                    let rawPass = String(userInfo[userInfo.index(after: colonIdx)...])
                    let decodedUser = rawUser.removingPercentEncoding ?? rawUser
                    let decodedPass = rawPass.removingPercentEncoding ?? rawPass
                    username = decodedUser.isEmpty ? nil : decodedUser
                    password = decodedPass.isEmpty ? nil : decodedPass
                } else {
                    let decodedUser = userInfo.removingPercentEncoding ?? userInfo
                    username = decodedUser.isEmpty ? nil : decodedUser
                }
            } else {
                hostPortSegment = remainder
            }

            (host, portStr) = try parseHostAndPort(hostPortSegment, original: trimmed)
        } else if trimmed.hasPrefix("[") {
            guard let closeIdx = trimmed.firstIndex(of: "]"), closeIdx > trimmed.index(after: trimmed.startIndex) else {
                throw ProxyStringParserError.invalidFormat(trimmed)
            }
            host = String(trimmed[trimmed.index(after: trimmed.startIndex)..<closeIdx])
            let afterBracket = trimmed[trimmed.index(after: closeIdx)...]
            guard afterBracket.hasPrefix(":") else {
                throw ProxyStringParserError.invalidFormat(trimmed)
            }
            let tailParts = afterBracket.dropFirst().split(separator: ":", omittingEmptySubsequences: false).map(String.init)
            guard !tailParts.isEmpty else {
                throw ProxyStringParserError.invalidFormat(trimmed)
            }
            portStr = tailParts[0]
            if tailParts.count == 2 {
                username = tailParts[1].isEmpty ? nil : tailParts[1]
            } else if tailParts.count >= 3 {
                username = tailParts[1].isEmpty ? nil : tailParts[1]
                let passJoined = tailParts.dropFirst(2).joined(separator: ":")
                password = passJoined.isEmpty ? nil : passJoined
            }
        } else {
            let parts = trimmed.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
            if parts.count == 2 {
                host = parts[0]
                portStr = parts[1]
            } else if parts.count >= 4 {
                host = parts[0]
                portStr = parts[1]
                username = parts[2].isEmpty ? nil : parts[2]
                let passJoined = parts.dropFirst(3).joined(separator: ":")
                password = passJoined.isEmpty ? nil : passJoined
            } else {
                throw ProxyStringParserError.invalidFormat(trimmed)
            }
        }

        let cleanHost = stripBrackets(host.trimmingCharacters(in: .whitespacesAndNewlines))
        try validateHost(cleanHost, allowPrivateForTesting: allowPrivateForTesting)
        let port = try parsePort(portStr)

        let config = ProfileProxyConfig(
            proxyProtocol: proxyProtocol,
            host: cleanHost,
            port: port,
            username: username,
            rotationURL: nil
        )
        return ParsedProxyInput(config: config, password: password)
    }

    public static func validateRotationURL(
        _ raw: String,
        allowPrivateForTesting: Bool = false
    ) throws -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw ProxyStringParserError.invalidRotationURL("URL rỗng.")
        }
        guard !trimmed.contains("\\"),
              trimmed.unicodeScalars.allSatisfy({ $0.value >= 0x20 && $0.value != 0x7F }) else {
            throw ProxyStringParserError.invalidRotationURL("Chứa ký tự điều khiển không hợp lệ.")
        }
        guard let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" else {
            throw ProxyStringParserError.invalidRotationURL("iOS chỉ cho phép URL xoay IP dùng giao thức https://.")
        }
        guard url.user == nil, url.password == nil else {
            throw ProxyStringParserError.invalidRotationURL("Không được nhúng thông tin xác thực trong URL xoay IP.")
        }

        let decision = NyxiumCoreBridge.validateDestinationURL(trimmed, allowPrivate: allowPrivateForTesting)
        guard decision.allowed else {
            throw ProxyStringParserError.ssrfBlocked(decision.normalizedHost.isEmpty ? trimmed : decision.normalizedHost)
        }
        return trimmed
    }

    private static func parseHostAndPort(_ segment: String, original: String) throws -> (String, String) {
        if segment.hasPrefix("[") {
            guard let closeIdx = segment.firstIndex(of: "]"), closeIdx > segment.index(after: segment.startIndex) else {
                throw ProxyStringParserError.invalidFormat(original)
            }
            let host = String(segment[segment.index(after: segment.startIndex)..<closeIdx])
            let rest = segment[segment.index(after: closeIdx)...]
            guard rest.hasPrefix(":") else {
                throw ProxyStringParserError.invalidFormat(original)
            }
            let portStr = String(rest.dropFirst())
            return (host, portStr)
        }

        let parts = segment.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 2 else {
            throw ProxyStringParserError.invalidFormat(original)
        }
        return (parts[0], parts[1])
    }

    private static func parsePort(_ raw: String) throws -> UInt16 {
        guard !raw.isEmpty,
              raw.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }),
              let portInt = Int(raw),
              portInt >= 1 && portInt <= 65535 else {
            throw ProxyStringParserError.invalidPort(raw)
        }
        return UInt16(portInt)
    }

    private static func validateHost(_ bareHost: String, allowPrivateForTesting: Bool) throws {
        guard !bareHost.isEmpty,
              !bareHost.contains("["),
              !bareHost.contains("]"),
              !bareHost.contains("/"),
              !bareHost.contains("\\"),
              !bareHost.contains("@"),
              !bareHost.contains("#"),
              !bareHost.contains("?"),
              bareHost.unicodeScalars.allSatisfy({ $0.value > 0x20 && $0.value != 0x7F }) else {
            throw ProxyStringParserError.invalidHost(bareHost)
        }

        if !allowPrivateForTesting {
            if NyxiumCoreBridge.isLocalhostDomain(bareHost) || NyxiumCoreBridge.isForbiddenIP(bareHost) {
                throw ProxyStringParserError.ssrfBlocked(bareHost)
            }
        }
    }

    private static func stripBrackets(_ host: String) -> String {
        if host.hasPrefix("[") && host.hasSuffix("]") && host.count >= 2 {
            return String(host.dropFirst().dropLast())
        }
        return host
    }
}
