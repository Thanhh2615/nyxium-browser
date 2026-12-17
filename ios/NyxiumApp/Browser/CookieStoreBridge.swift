import Foundation
import WebKit

/// Supported Cookie export/import formats aligned between Nyxium Desktop and iOS.
public enum CookieExportFormat: String, Codable, Sendable, CaseIterable {
    case json
    case netscape

    public var displayNameVi: String {
        switch self {
        case .json: return "JSON"
        case .netscape: return "Netscape TXT"
        }
    }
}

/// Errors emitted while parsing or exporting cookies.
public enum CookieStoreBridgeError: LocalizedError, Equatable, Sendable {
    case invalidFormat(String)

    public var errorDescription: String? {
        switch self {
        case .invalidFormat(let msg):
            return "Định dạng Cookie không hợp lệ: \(msg)"
        }
    }
}

/// Serializable cross-platform cookie record compatible with `WKHTTPCookieStore`, Desktop JSON, and Netscape TXT.
public struct NyxPackCookie: Codable, Sendable, Equatable, Identifiable {
    public var id: String { "\(domain)|\(path)|\(name)" }

    public var domain: String
    public var path: String
    public var name: String
    public var value: String
    public var secure: Bool
    public var httpOnly: Bool
    public var expiresAt: Double?
    public var sameSite: String?

    public init(
        domain: String,
        path: String = "/",
        name: String,
        value: String,
        secure: Bool = false,
        httpOnly: Bool = false,
        expiresAt: Double? = nil,
        sameSite: String? = nil
    ) {
        self.domain = domain.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanPath = path.trimmingCharacters(in: .whitespacesAndNewlines)
        self.path = cleanPath.isEmpty ? "/" : cleanPath
        self.name = name
        self.value = value
        self.secure = secure
        self.httpOnly = httpOnly
        self.expiresAt = expiresAt
        self.sameSite = sameSite
    }

    private enum CodingKeys: String, CodingKey {
        case domain
        case path
        case name
        case value
        case secure
        case httpOnly
        case expiresAt
        case expirationDate
        case expires
        case sameSite
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let domain = try container.decode(String.self, forKey: .domain)
        let path = try container.decodeIfPresent(String.self, forKey: .path) ?? "/"
        let name = try container.decode(String.self, forKey: .name)
        let value = try container.decodeIfPresent(String.self, forKey: .value) ?? ""
        let secure = try container.decodeIfPresent(Bool.self, forKey: .secure) ?? false
        let httpOnly = try container.decodeIfPresent(Bool.self, forKey: .httpOnly) ?? false
        let expiresAt = try container.decodeIfPresent(Double.self, forKey: .expiresAt)
            ?? (try container.decodeIfPresent(Double.self, forKey: .expirationDate))
            ?? (try container.decodeIfPresent(Double.self, forKey: .expires))
        let sameSite = try container.decodeIfPresent(String.self, forKey: .sameSite)
        self.init(
            domain: domain,
            path: path,
            name: name,
            value: value,
            secure: secure,
            httpOnly: httpOnly,
            expiresAt: expiresAt,
            sameSite: sameSite
        )
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(domain, forKey: .domain)
        try container.encode(path, forKey: .path)
        try container.encode(name, forKey: .name)
        try container.encode(value, forKey: .value)
        try container.encode(secure, forKey: .secure)
        try container.encode(httpOnly, forKey: .httpOnly)
        try container.encodeIfPresent(expiresAt, forKey: .expiresAt)
        try container.encodeIfPresent(sameSite, forKey: .sameSite)
    }
}

/// Bridges `WKHTTPCookieStore` with JSON and Netscape 7-column cookie import/export.
public enum CookieStoreBridge: Sendable {
    private static let httpOnlyPrefix = "#HttpOnly_"

    @MainActor
    public static func exportCookies(
        from dataStore: WKWebsiteDataStore,
        format: CookieExportFormat
    ) async throws -> String {
        let rawCookies = await dataStore.httpCookieStore.allCookies()
        let mapped = rawCookies.map { cookie in
            NyxPackCookie(
                domain: cookie.domain,
                path: cookie.path,
                name: cookie.name,
                value: cookie.value,
                secure: cookie.isSecure,
                httpOnly: cookie.isHTTPOnly,
                expiresAt: cookie.expiresDate?.timeIntervalSince1970,
                sameSite: cookie.sameSitePolicy?.rawValue
            )
        }
        return try serializeCookies(mapped, format: format)
    }

    @MainActor
    @discardableResult
    public static func importCookies(
        _ rawText: String,
        format: CookieExportFormat,
        into dataStore: WKWebsiteDataStore
    ) async throws -> Int {
        let parsed = try parseCookies(rawText, format: format)
        return await applyCookies(parsed, into: dataStore)
    }

    @MainActor
    @discardableResult
    public static func applyCookies(
        _ cookies: [NyxPackCookie],
        into dataStore: WKWebsiteDataStore
    ) async -> Int {
        let httpCookies = toHTTPCookies(cookies)
        for cookie in httpCookies {
            await dataStore.httpCookieStore.setCookie(cookie)
        }
        return httpCookies.count
    }

    public static func serializeCookies(
        _ cookies: [NyxPackCookie],
        format: CookieExportFormat
    ) throws -> String {
        switch format {
        case .json:
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(cookies)
            return String(data: data, encoding: .utf8) ?? "[]"
        case .netscape:
            var lines = [
                "# Netscape HTTP Cookie File",
                "# Generated by Nyxium Browser",
            ]
            for c in cookies where !c.domain.isEmpty && !c.name.isEmpty {
                let domainPrefix = c.httpOnly ? httpOnlyPrefix : ""
                let domainCol = "\(domainPrefix)\(c.domain)"
                let flagCol = c.domain.hasPrefix(".") ? "TRUE" : "FALSE"
                let secureCol = c.secure ? "TRUE" : "FALSE"
                let expCol = c.expiresAt.map { String(Int64($0)) } ?? "0"
                lines.append([domainCol, flagCol, c.path, secureCol, expCol, c.name, c.value].joined(separator: "\t"))
            }
            return lines.joined(separator: "\n") + "\n"
        }
    }

    public static func parseCookies(
        _ rawText: String,
        format: CookieExportFormat
    ) throws -> [NyxPackCookie] {
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return []
        }

        switch format {
        case .json:
            guard let data = trimmed.data(using: .utf8) else {
                throw CookieStoreBridgeError.invalidFormat("Dữ liệu không phải UTF-8.")
            }
            do {
                let decoded = try JSONDecoder().decode([NyxPackCookie].self, from: data)
                return decoded.filter { !$0.domain.isEmpty && !$0.name.isEmpty }
            } catch {
                throw CookieStoreBridgeError.invalidFormat(error.localizedDescription)
            }

        case .netscape:
            var results: [NyxPackCookie] = []
            let lines = trimmed.components(separatedBy: .newlines)
            for rawLine in lines {
                let line = rawLine.trimmingCharacters(in: .newlines)
                let stripped = line.trimmingCharacters(in: .whitespaces)
                if stripped.isEmpty { continue }

                var isHttpOnly = false
                var workingLine = line
                if stripped.hasPrefix(httpOnlyPrefix) {
                    isHttpOnly = true
                    if let range = workingLine.range(of: httpOnlyPrefix) {
                        workingLine.removeSubrange(range)
                    }
                } else if stripped.hasPrefix("#") {
                    continue
                }

                let cols = workingLine.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
                guard cols.count >= 7 else { continue }

                let domain = cols[0].trimmingCharacters(in: .whitespacesAndNewlines)
                let path = cols[2].trimmingCharacters(in: .whitespacesAndNewlines)
                let secure = cols[3].trimmingCharacters(in: .whitespacesAndNewlines).uppercased() == "TRUE"
                let expRaw = Double(cols[4].trimmingCharacters(in: .whitespacesAndNewlines))
                let expiresAt = (expRaw ?? 0) > 0 ? expRaw : nil
                let name = cols[5].trimmingCharacters(in: .whitespacesAndNewlines)
                let value = cols.dropFirst(6).joined(separator: "\t")

                guard !domain.isEmpty, !name.isEmpty else { continue }
                results.append(
                    NyxPackCookie(
                        domain: domain,
                        path: path.isEmpty ? "/" : path,
                        name: name,
                        value: value,
                        secure: secure,
                        httpOnly: isHttpOnly,
                        expiresAt: expiresAt
                    )
                )
            }
            return results
        }
    }

    public static func toHTTPCookies(_ cookies: [NyxPackCookie]) -> [HTTPCookie] {
        cookies.compactMap { item in
            guard !item.domain.isEmpty, !item.name.isEmpty else { return nil }
            var props: [HTTPCookiePropertyKey: Any] = [
                .domain: item.domain,
                .path: item.path.isEmpty ? "/" : item.path,
                .name: item.name,
                .value: item.value,
            ]
            if item.secure {
                props[.secure] = "TRUE"
            }
            if item.httpOnly {
                props[HTTPCookiePropertyKey("HttpOnly")] = "TRUE"
            }
            if let exp = item.expiresAt, exp > 0 {
                props[.expires] = Date(timeIntervalSince1970: exp)
            }
            if let sameSite = item.sameSite?.lowercased() {
                if sameSite == "strict" {
                    props[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteStrict
                } else if sameSite == "lax" {
                    props[.sameSitePolicy] = HTTPCookieStringPolicy.sameSiteLax
                }
            }
            return HTTPCookie(properties: props)
        }
    }
}
