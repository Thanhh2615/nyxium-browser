import Foundation

/// Supported upstream proxy transport protocols on Nyxium iOS.
public enum ProxyProtocol: String, Codable, Sendable, CaseIterable {
    case http
    case https
    case socks5

    public var displayName: String {
        switch self {
        case .http: return "HTTP"
        case .https: return "HTTPS"
        case .socks5: return "SOCKS5"
        }
    }
}

/// DNS-over-HTTPS resolver selection for Direct-mode ISP bypass.
public enum DohMode: String, Codable, Sendable, CaseIterable {
    case off
    case cloudflare
    case google
    case quad9
    case custom
}

/// Nyxium Shield domain-blocking strictness level.
public enum AdBlockLevel: String, Codable, Sendable, CaseIterable {
    case standard
    case strict
}

/// Popup window handling policy for WKWebView navigation.
public enum PopupMode: String, Codable, Sendable, CaseIterable {
    case block
    case allow
}

/// Native app appearance preference.
public enum AppThemeMode: String, Codable, Sendable, CaseIterable {
    case system
    case light
    case dark
}

/// Non-secret upstream proxy configuration stored in SQLite.
/// Passwords are never stored here; they live exclusively in iOS Keychain.
public struct ProfileProxyConfig: Codable, Sendable, Equatable {
    public var proxyProtocol: ProxyProtocol
    public var host: String
    public var port: UInt16
    public var username: String?
    public var rotationURL: String?

    public var redactedSummary: String {
        let formattedHost = (host.contains(":") && !host.hasPrefix("[")) ? "[\(host)]" : host
        let hasUser = username.map { !$0.isEmpty } ?? false
        let authSegment = hasUser ? "***:***@" : ""
        return "\(proxyProtocol.rawValue)://\(authSegment)\(formattedHost):\(port)"
    }

    public init(
        proxyProtocol: ProxyProtocol,
        host: String,
        port: UInt16,
        username: String? = nil,
        rotationURL: String? = nil
    ) {
        self.proxyProtocol = proxyProtocol
        self.host = host
        self.port = port
        self.username = username.flatMap { $0.isEmpty ? nil : $0 }
        self.rotationURL = rotationURL.flatMap {
            let trimmed = $0.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
    }

    private enum CodingKeys: String, CodingKey {
        case proxyProtocol
        case host
        case port
        case username
        case rotationURL
    }
}

/// Execution timing for custom per-profile UserScripts.
public enum UserScriptRunAt: String, Codable, Sendable, CaseIterable {
    case documentStart = "document_start"
    case documentEnd = "document_end"
    case documentIdle = "document_idle"

    public var displayNameVi: String {
        switch self {
        case .documentStart: return "Trước khi dựng DOM (document_start)"
        case .documentEnd: return "Khi DOM sẵn sàng (document_end)"
        case .documentIdle: return "Sau khi tải xong (document_idle)"
        }
    }
}

/// Persistent bookmark attached to a profile.
public struct ProfileBookmark: Identifiable, Codable, Sendable, Equatable {
    public let id: UUID
    public var title: String
    public var url: String
    public var createdAt: Date

    public init(
        id: UUID = UUID(),
        title: String,
        url: String,
        createdAt: Date = Date()
    ) {
        self.id = id
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        self.url = url.trimmingCharacters(in: .whitespacesAndNewlines)
        self.title = trimmedTitle.isEmpty ? (URL(string: self.url)?.host ?? "Bookmark") : String(trimmedTitle.prefix(120))
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case title
        case url
        case createdAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decodeIfPresent(UUID.self, forKey: .id) ?? UUID()
        let url = try container.decode(String.self, forKey: .url)
        let title = try container.decodeIfPresent(String.self, forKey: .title) ?? ""
        let createdAt = try container.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
        self.init(id: id, title: title, url: url, createdAt: createdAt)
    }
}

/// Custom per-profile JavaScript snippet executed via WKUserScript.
public struct ProfileUserScript: Identifiable, Codable, Sendable, Equatable {
    public static let maxSourceBytes = 262_144

    public let id: String
    public var profileId: String
    public var name: String
    public var matchPattern: String
    public var source: String
    public var runAt: UserScriptRunAt
    public var enabled: Bool
    public var updatedAt: Date

    public init(
        id: String = UUID().uuidString,
        profileId: String,
        name: String,
        matchPattern: String = "*://*/*",
        source: String,
        runAt: UserScriptRunAt = .documentEnd,
        enabled: Bool = true,
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.profileId = profileId
        self.name = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
        let trimmedMatch = matchPattern.trimmingCharacters(in: .whitespacesAndNewlines)
        self.matchPattern = trimmedMatch.isEmpty ? "*://*/*" : String(trimmedMatch.prefix(256))
        self.source = source
        self.runAt = runAt
        self.enabled = enabled
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case profileId
        case name
        case matchPattern
        case matches
        case source
        case code
        case runAt
        case enabled
        case updatedAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        let profileId = try container.decodeIfPresent(String.self, forKey: .profileId) ?? ""
        let name = try container.decodeIfPresent(String.self, forKey: .name) ?? "UserScript"
        let matchPattern = try container.decodeIfPresent(String.self, forKey: .matchPattern)
            ?? (try container.decodeIfPresent(String.self, forKey: .matches))
            ?? "*://*/*"
        let source = try container.decodeIfPresent(String.self, forKey: .source)
            ?? (try container.decodeIfPresent(String.self, forKey: .code))
            ?? ""
        let runAt = try container.decodeIfPresent(UserScriptRunAt.self, forKey: .runAt) ?? .documentEnd
        let enabled = try container.decodeIfPresent(Bool.self, forKey: .enabled) ?? true
        let updatedAt = try container.decodeIfPresent(Date.self, forKey: .updatedAt) ?? Date()
        self.init(
            id: id,
            profileId: profileId,
            name: name,
            matchPattern: matchPattern,
            source: source,
            runAt: runAt,
            enabled: enabled,
            updatedAt: updatedAt
        )
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(profileId, forKey: .profileId)
        try container.encode(name, forKey: .name)
        try container.encode(matchPattern, forKey: .matchPattern)
        try container.encode(source, forKey: .source)
        try container.encode(runAt, forKey: .runAt)
        try container.encode(enabled, forKey: .enabled)
        try container.encode(updatedAt, forKey: .updatedAt)
    }
}

/// Persistent Element Zapper CSS selector rule scoped to a profile and host pattern.
public struct ZapperRule: Identifiable, Codable, Sendable, Equatable {
    public let id: String
    public var profileId: String
    public var hostPattern: String
    public var selector: String
    public var createdAt: Date

    public init(
        id: String = UUID().uuidString,
        profileId: String,
        hostPattern: String = "*",
        selector: String,
        createdAt: Date = Date()
    ) {
        self.id = id
        self.profileId = profileId
        let trimmedHost = hostPattern.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        self.hostPattern = trimmedHost.isEmpty ? "*" : String(trimmedHost.prefix(253))
        self.selector = String(selector.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1024))
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case profileId
        case hostPattern
        case selector
        case cssSelector
        case createdAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        let profileId = try container.decodeIfPresent(String.self, forKey: .profileId) ?? ""
        let hostPattern = try container.decodeIfPresent(String.self, forKey: .hostPattern) ?? "*"
        let selector: String
        if let direct = try container.decodeIfPresent(String.self, forKey: .selector) {
            selector = direct
        } else {
            selector = try container.decode(String.self, forKey: .cssSelector)
        }
        let createdAt = try container.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
        self.init(
            id: id,
            profileId: profileId,
            hostPattern: hostPattern,
            selector: selector,
            createdAt: createdAt
        )
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(id, forKey: .id)
        try container.encode(profileId, forKey: .profileId)
        try container.encode(hostPattern, forKey: .hostPattern)
        try container.encode(selector, forKey: .selector)
        try container.encode(createdAt, forKey: .createdAt)
    }
}

/// Per-profile network protection, Shield, DoH, SNI, WebRTC, and popup policies.
public struct ProfilePolicyConfig: Codable, Sendable, Equatable {
    public var adBlockEnabled: Bool
    public var adBlockLevel: AdBlockLevel
    public var adBlockCustomDomains: [String]
    public var dohMode: DohMode
    public var dohCustomURL: String?
    public var tlsFragmentEnabled: Bool
    public var tlsFragmentSize: Int
    public var webrtcRelayGuardEnabled: Bool
    public var popupMode: PopupMode
    public var stripTrackingParams: Bool
    public var cnameUncloakEnabled: Bool
    public var blockCookieBanners: Bool
    public var httpsOnlyMode: Bool

    public static var defaultDirect: ProfilePolicyConfig {
        ProfilePolicyConfig(
            adBlockEnabled: true,
            adBlockLevel: .standard,
            adBlockCustomDomains: [],
            dohMode: .off,
            dohCustomURL: nil,
            tlsFragmentEnabled: false,
            tlsFragmentSize: 2,
            webrtcRelayGuardEnabled: false,
            popupMode: .block,
            stripTrackingParams: true,
            cnameUncloakEnabled: true,
            blockCookieBanners: true,
            httpsOnlyMode: false
        )
    }

    public static func defaultPolicy(for proxy: ProfileProxyConfig?) -> ProfilePolicyConfig {
        var policy = defaultDirect
        policy.webrtcRelayGuardEnabled = (proxy != nil)
        return policy
    }

    public init(
        adBlockEnabled: Bool = true,
        adBlockLevel: AdBlockLevel = .standard,
        adBlockCustomDomains: [String] = [],
        dohMode: DohMode = .off,
        dohCustomURL: String? = nil,
        tlsFragmentEnabled: Bool = false,
        tlsFragmentSize: Int = 2,
        webrtcRelayGuardEnabled: Bool = false,
        popupMode: PopupMode = .block,
        stripTrackingParams: Bool = true,
        cnameUncloakEnabled: Bool = true,
        blockCookieBanners: Bool = true,
        httpsOnlyMode: Bool = false
    ) {
        self.adBlockEnabled = adBlockEnabled
        self.adBlockLevel = adBlockLevel
        self.adBlockCustomDomains = ProfileValidation.normalizeCustomDomains(adBlockCustomDomains)
        self.dohMode = dohMode
        self.dohCustomURL = dohCustomURL.flatMap {
            let trimmed = $0.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }
        self.tlsFragmentEnabled = tlsFragmentEnabled
        self.tlsFragmentSize = Self.clampFragmentSize(tlsFragmentSize)
        self.webrtcRelayGuardEnabled = webrtcRelayGuardEnabled
        self.popupMode = popupMode
        self.stripTrackingParams = stripTrackingParams
        self.cnameUncloakEnabled = cnameUncloakEnabled
        self.blockCookieBanners = blockCookieBanners
        self.httpsOnlyMode = httpsOnlyMode
    }

    private enum CodingKeys: String, CodingKey {
        case adBlockEnabled
        case adBlockLevel
        case adBlockCustomDomains
        case dohMode
        case dohCustomURL
        case tlsFragmentEnabled
        case tlsFragmentSize
        case webrtcRelayGuardEnabled
        case popupMode
        case stripTrackingParams
        case cnameUncloakEnabled
        case blockCookieBanners
        case httpsOnlyMode
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let adBlockEnabled = try container.decodeIfPresent(Bool.self, forKey: .adBlockEnabled) ?? true
        let adBlockLevel = try container.decodeIfPresent(AdBlockLevel.self, forKey: .adBlockLevel) ?? .standard
        let customDomains = try container.decodeIfPresent([String].self, forKey: .adBlockCustomDomains) ?? []
        let dohMode = try container.decodeIfPresent(DohMode.self, forKey: .dohMode) ?? .off
        let dohCustomURL = try container.decodeIfPresent(String.self, forKey: .dohCustomURL)
        let tlsFragmentEnabled = try container.decodeIfPresent(Bool.self, forKey: .tlsFragmentEnabled) ?? false
        let tlsFragmentSize = try container.decodeIfPresent(Int.self, forKey: .tlsFragmentSize) ?? 2
        let webrtcRelayGuardEnabled = try container.decodeIfPresent(Bool.self, forKey: .webrtcRelayGuardEnabled) ?? false
        let popupMode = try container.decodeIfPresent(PopupMode.self, forKey: .popupMode) ?? .block
        let stripTrackingParams = try container.decodeIfPresent(Bool.self, forKey: .stripTrackingParams) ?? true
        let cnameUncloakEnabled = try container.decodeIfPresent(Bool.self, forKey: .cnameUncloakEnabled) ?? true
        let blockCookieBanners = try container.decodeIfPresent(Bool.self, forKey: .blockCookieBanners) ?? true
        let httpsOnlyMode = try container.decodeIfPresent(Bool.self, forKey: .httpsOnlyMode) ?? false

        self.init(
            adBlockEnabled: adBlockEnabled,
            adBlockLevel: adBlockLevel,
            adBlockCustomDomains: customDomains,
            dohMode: dohMode,
            dohCustomURL: dohCustomURL,
            tlsFragmentEnabled: tlsFragmentEnabled,
            tlsFragmentSize: tlsFragmentSize,
            webrtcRelayGuardEnabled: webrtcRelayGuardEnabled,
            popupMode: popupMode,
            stripTrackingParams: stripTrackingParams,
            cnameUncloakEnabled: cnameUncloakEnabled,
            blockCookieBanners: blockCookieBanners,
            httpsOnlyMode: httpsOnlyMode
        )
    }

    public static func clampFragmentSize(_ size: Int) -> Int {
        max(1, min(64, size))
    }
}

/// Persistent Nyxium browser profile metadata and isolation identifiers.
public struct NyxiumProfileRecord: Identifiable, Codable, Sendable, Equatable {
    public let id: String
    public var name: String
    public var customNo: String?
    public var group: String?
    public var dataStoreUuid: UUID
    public var fingerprintSeed: UInt32
    public var locale: String
    public var desktopMode: Bool
    public var proxy: ProfileProxyConfig?
    public var policy: ProfilePolicyConfig
    public var notes: String?
    public var requireBiometricLock: Bool
    public var bookmarks: [ProfileBookmark]
    public let createdAt: Date
    public var updatedAt: Date

    public init(
        id: String,
        name: String,
        customNo: String? = nil,
        group: String? = nil,
        dataStoreUuid: UUID = UUID(),
        fingerprintSeed: UInt32,
        locale: String = "vi-VN",
        desktopMode: Bool = false,
        proxy: ProfileProxyConfig? = nil,
        policy: ProfilePolicyConfig = .defaultDirect,
        createdAt: Date = Date(),
        updatedAt: Date = Date(),
        notes: String? = nil,
        requireBiometricLock: Bool = false,
        bookmarks: [ProfileBookmark] = []
    ) {
        self.id = id
        self.name = name
        self.customNo = ProfileValidation.normalizeCustomNo(customNo)
        self.group = group.flatMap {
            let trimmed = $0.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : String(trimmed.prefix(64))
        }
        self.dataStoreUuid = dataStoreUuid
        self.fingerprintSeed = fingerprintSeed == 0 ? NyxiumCoreBridge.fnv1a32NonZero(id) : fingerprintSeed
        let trimmedLocale = locale.trimmingCharacters(in: .whitespacesAndNewlines)
        self.locale = trimmedLocale.isEmpty ? "vi-VN" : trimmedLocale
        self.desktopMode = desktopMode
        self.proxy = proxy
        self.policy = policy
        self.notes = ProfileValidation.normalizeNotes(notes)
        self.requireBiometricLock = requireBiometricLock
        self.bookmarks = ProfileValidation.normalizeBookmarks(bookmarks)
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case customNo
        case group
        case dataStoreUuid
        case fingerprintSeed
        case locale
        case desktopMode
        case proxy
        case policy
        case notes
        case requireBiometricLock
        case bookmarks
        case createdAt
        case updatedAt
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = try container.decode(String.self, forKey: .id)
        let name = try container.decode(String.self, forKey: .name)
        let customNo = try container.decodeIfPresent(String.self, forKey: .customNo)
        let group = try container.decodeIfPresent(String.self, forKey: .group)
        let dataStoreUuid = try container.decodeIfPresent(UUID.self, forKey: .dataStoreUuid) ?? UUID()
        let fingerprintSeed = try container.decodeIfPresent(UInt32.self, forKey: .fingerprintSeed) ?? 0
        let locale = try container.decodeIfPresent(String.self, forKey: .locale) ?? "vi-VN"
        let desktopMode = try container.decodeIfPresent(Bool.self, forKey: .desktopMode) ?? false
        let proxy = try container.decodeIfPresent(ProfileProxyConfig.self, forKey: .proxy)
        let policy = try container.decodeIfPresent(ProfilePolicyConfig.self, forKey: .policy) ?? .defaultDirect
        let notes = try container.decodeIfPresent(String.self, forKey: .notes)
        let requireBiometricLock = try container.decodeIfPresent(Bool.self, forKey: .requireBiometricLock) ?? false
        let bookmarks = try container.decodeIfPresent([ProfileBookmark].self, forKey: .bookmarks) ?? []
        let createdAt = try container.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
        let updatedAt = try container.decodeIfPresent(Date.self, forKey: .updatedAt) ?? createdAt

        self.init(
            id: id,
            name: name,
            customNo: customNo,
            group: group,
            dataStoreUuid: dataStoreUuid,
            fingerprintSeed: fingerprintSeed,
            locale: locale,
            desktopMode: desktopMode,
            proxy: proxy,
            policy: policy,
            createdAt: createdAt,
            updatedAt: updatedAt,
            notes: notes,
            requireBiometricLock: requireBiometricLock,
            bookmarks: bookmarks
        )
    }
}

/// Persistent tab snapshot row scoped strictly to a single profile.
public struct ProfileTabRecord: Identifiable, Codable, Sendable, Equatable {
    public let id: UUID
    public var profileId: String
    public var urlString: String
    public var title: String
    public var position: Int
    public var interactionState: Data?
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        profileId: String,
        urlString: String,
        title: String = "Trang mới",
        position: Int = 0,
        interactionState: Data? = nil,
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.profileId = profileId
        self.urlString = urlString
        self.title = title
        self.position = position
        self.interactionState = interactionState
        self.updatedAt = updatedAt
    }
}

/// Validation and deterministic ID/seed generation helpers matching desktop control-plane rules.
public enum ProfileValidation {
    public static let maxCustomDomains = 200
    public static let maxNotesLength = 2000
    public static let maxBookmarksCount = 100

    public static func normalizeNotes(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return String(trimmed.prefix(maxNotesLength))
    }

    public static func isValidBookmarkURL(_ raw: String) -> Bool {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.contains("\\"),
              trimmed.unicodeScalars.allSatisfy({ $0.value > 0x20 && $0.value != 0x7F }),
              let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host,
              !host.isEmpty else {
            return false
        }
        return true
    }

    public static func normalizeBookmarks(_ raw: [ProfileBookmark]) -> [ProfileBookmark] {
        var result: [ProfileBookmark] = []
        var seen = Set<String>()
        result.reserveCapacity(min(raw.count, maxBookmarksCount))
        for item in raw {
            let cleanUrl = item.url.trimmingCharacters(in: .whitespacesAndNewlines)
            guard isValidBookmarkURL(cleanUrl), seen.insert(cleanUrl).inserted else { continue }
            result.append(ProfileBookmark(id: item.id, title: item.title, url: cleanUrl, createdAt: item.createdAt))
            if result.count >= maxBookmarksCount {
                break
            }
        }
        return result
    }

    private static let firstIdAlphabet: [Character] = Array("abcdefghijklmnopqrstuvwxyz")
    private static let tailIdAlphabet: [Character] = Array("0123456789abcdefghijklmnopqrstuvwxyz")

    public static func isValidProfileId(_ raw: String) -> Bool {
        guard !raw.isEmpty, raw.count <= 128 else { return false }
        if raw.hasSuffix(".") || raw.contains("\0") || raw.contains("/") || raw.contains("\\") || raw.contains("..") {
            return false
        }

        let scalars = Array(raw.unicodeScalars)
        guard let first = scalars.first, isAsciiAlnum(first) else { return false }
        for scalar in scalars.dropFirst() {
            guard isAsciiAlnum(scalar) || scalar == "_" || scalar == "-" else {
                return false
            }
        }

        let lower = raw.lowercased()
        let baseName = lower.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? lower
        switch baseName {
        case "con", "prn", "aux", "nul",
             "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
             "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9":
            return false
        default:
            return true
        }
    }

    public static func normalizeCustomNo(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 12 else { return nil }
        guard trimmed.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }) else {
            return nil
        }
        return trimmed
    }

    public static func normalizeCustomDomains(_ raw: [String]) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        result.reserveCapacity(min(raw.count, maxCustomDomains))

        for item in raw {
            guard let normalized = normalizeSingleDomainRule(item) else { continue }
            if seen.insert(normalized).inserted {
                result.append(normalized)
                if result.count >= maxCustomDomains {
                    break
                }
            }
        }
        return result
    }

    public static func normalizeCustomDomains(fromText rawText: String) -> [String] {
        let separators = CharacterSet(charactersIn: "\r\n,;")
        return normalizeCustomDomains(rawText.components(separatedBy: separators))
    }

    public static func normalizeSingleDomainRule(_ raw: String) -> String? {
        var clean = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !clean.isEmpty, clean.count <= 253 else { return nil }

        if clean.hasPrefix("||") { clean.removeFirst(2) }
        if clean.hasPrefix("*.") { clean.removeFirst(2) }
        if clean.hasPrefix(".") { clean.removeFirst(1) }
        if clean.hasSuffix("^") { clean.removeLast(1) }
        if let slashIdx = clean.firstIndex(of: "/") {
            clean = String(clean[..<slashIdx])
        }
        while clean.hasSuffix(".") {
            clean.removeLast()
        }
        guard !clean.isEmpty, clean.count <= 253, isValidHostname(clean) else {
            return nil
        }
        return clean
    }

    public static func generateSafeProfileId(takenIds: Set<String> = []) -> String {
        let takenLower = Set(takenIds.map { $0.lowercased() })
        var rng = SystemRandomNumberGenerator()

        for _ in 0..<200 {
            var chars: [Character] = []
            chars.reserveCapacity(10)
            chars.append(firstIdAlphabet[Int.random(in: 0..<firstIdAlphabet.count, using: &rng)])
            for _ in 0..<9 {
                chars.append(tailIdAlphabet[Int.random(in: 0..<tailIdAlphabet.count, using: &rng)])
            }
            let candidate = String(chars)
            if isValidProfileId(candidate) && !takenLower.contains(candidate.lowercased()) {
                return candidate
            }
        }

        let fallback = "nx" + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(10).lowercased()
        return fallback
    }

    public static func generateUniqueSeed(takenSeeds: Set<UInt32> = []) -> UInt32 {
        var rng = SystemRandomNumberGenerator()
        for _ in 0..<200 {
            let candidate = UInt32.random(in: 1...UInt32.max, using: &rng)
            if !takenSeeds.contains(candidate) {
                return candidate
            }
        }
        var linear: UInt32 = 1
        while takenSeeds.contains(linear) && linear < UInt32.max {
            linear &+= 1
        }
        return linear == 0 ? 1 : linear
    }

    private static func isAsciiAlnum(_ scalar: UnicodeScalar) -> Bool {
        (scalar.value >= 48 && scalar.value <= 57)
            || (scalar.value >= 65 && scalar.value <= 90)
            || (scalar.value >= 97 && scalar.value <= 122)
    }

    private static func isValidHostname(_ domain: String) -> Bool {
        let labels = domain.split(separator: ".", omittingEmptySubsequences: false)
        guard labels.count >= 2 else { return false }
        for label in labels {
            guard !label.isEmpty, label.count <= 63 else { return false }
            let scalars = Array(label.unicodeScalars)
            guard let first = scalars.first, let last = scalars.last else { return false }
            guard isLowerAlnum(first), isLowerAlnum(last) else { return false }
            for scalar in scalars {
                guard isLowerAlnum(scalar) || scalar == "-" else { return false }
            }
        }
        return true
    }

    private static func isLowerAlnum(_ scalar: UnicodeScalar) -> Bool {
        (scalar.value >= 48 && scalar.value <= 57) || (scalar.value >= 97 && scalar.value <= 122)
    }
}
