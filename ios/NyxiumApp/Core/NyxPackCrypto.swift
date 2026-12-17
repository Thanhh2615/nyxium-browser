@preconcurrency import CommonCrypto
import CryptoKit
import Foundation

/// Errors produced during `.nyxpack` encryption, PBKDF2 derivation, AES-256-GCM decryption, or payload decoding.
public enum NyxPackCryptoError: LocalizedError, Equatable, Sendable {
    case invalidEnvelope(String)
    case unsupportedVersion(Int)
    case unsupportedAlgorithm(String)
    case unsupportedKdf(String)
    case invalidKeyLength(Int)
    case invalidPassphrase
    case keyDerivationFailed(Int32)
    case authenticationFailed
    case invalidPayload(String)

    public var errorDescription: String? {
        switch self {
        case .invalidEnvelope(let detail):
            return "Định dạng gói .nyxpack không hợp lệ: \(detail)"
        case .unsupportedVersion(let version):
            return "Phiên bản .nyxpack không được hỗ trợ (\(version))."
        case .unsupportedAlgorithm(let alg):
            return "Thuật toán mã hóa .nyxpack không hợp lệ: \(alg)"
        case .unsupportedKdf(let kdf):
            return "KDF .nyxpack không được hỗ trợ: \(kdf)"
        case .invalidKeyLength(let count):
            return "Khóa giải mã phải đúng 32 bytes (nhận \(count) bytes)."
        case .invalidPassphrase:
            return "Mật khẩu giải mã không được để trống."
        case .keyDerivationFailed(let status):
            return "Không thể dẫn xuất khóa PBKDF2-SHA256 (mã \(status))."
        case .authenticationFailed:
            return "Xác thực AES-256-GCM thất bại: sai mật khẩu/khóa hoặc dữ liệu đã bị chỉnh sửa."
        case .invalidPayload(let detail):
            return "Dữ liệu hồ sơ bên trong .nyxpack không hợp lệ: \(detail)"
        }
    }
}

/// Wire JSON envelope matching Desktop `nyxpack_crypto.ts` byte-for-byte.
public struct NyxPackEnvelope: Codable, Sendable, Equatable {
    public let v: Int
    public let alg: String
    public let kdf: String
    public let iter: Int?
    public let salt: String?
    public let iv: String
    public let tag: String
    public let ct: String

    public init(
        v: Int = 1,
        alg: String = "AES-256-GCM",
        kdf: String,
        iter: Int? = nil,
        salt: String? = nil,
        iv: String,
        tag: String,
        ct: String
    ) {
        self.v = v
        self.alg = alg
        self.kdf = kdf
        self.iter = iter
        self.salt = salt
        self.iv = iv
        self.tag = tag
        self.ct = ct
    }
}

/// Decoded cross-platform `.nyxpack` payload containing profile settings, secrets, cookies, bookmarks, scripts, and zapper rules.
public struct NyxPackPayload: Sendable, Equatable {
    public let version: Int
    public let exportedAt: Date
    public let profile: NyxiumProfileRecord
    public let proxyPassword: String?
    public let cookies: [NyxPackCookie]
    public let bookmarks: [ProfileBookmark]
    public let userScripts: [ProfileUserScript]
    public let zapperRules: [ZapperRule]

    public init(
        version: Int = 1,
        exportedAt: Date = Date(),
        profile: NyxiumProfileRecord,
        proxyPassword: String? = nil,
        cookies: [NyxPackCookie] = [],
        bookmarks: [ProfileBookmark] = [],
        userScripts: [ProfileUserScript] = [],
        zapperRules: [ZapperRule] = []
    ) {
        self.version = version
        self.exportedAt = exportedAt
        self.profile = profile
        self.proxyPassword = proxyPassword
        self.cookies = cookies
        self.bookmarks = bookmarks.isEmpty ? profile.bookmarks : bookmarks
        self.userScripts = userScripts
        self.zapperRules = zapperRules
    }
}

/// Byte-compatible AES-256-GCM + PBKDF2-HMAC-SHA256 `.nyxpack` codec matching Desktop `nyxpack_crypto.ts`.
public enum NyxPackCrypto: Sendable {
    public static let pbkdf2Iterations: UInt32 = 210_000
    public static let keyByteCount = 32
    public static let ivByteCount = 12
    public static let saltByteCount = 16
    public static let tagByteCount = 16

    public static func deriveKey(
        passphrase: String,
        salt: Data,
        iterations: UInt32 = pbkdf2Iterations
    ) throws -> Data {
        let passBytes = Array(passphrase.utf8)
        guard !passBytes.isEmpty else {
            throw NyxPackCryptoError.invalidPassphrase
        }
        guard !salt.isEmpty, iterations >= 1 else {
            throw NyxPackCryptoError.invalidEnvelope("Salt hoặc số vòng PBKDF2 không hợp lệ.")
        }

        let saltBytes = [UInt8](salt)
        var derived = [UInt8](repeating: 0, count: keyByteCount)
        let status = passBytes.withUnsafeBufferPointer { passBuf in
            saltBytes.withUnsafeBufferPointer { saltBuf -> Int32 in
                let passPtr = passBuf.baseAddress.map {
                    UnsafeRawPointer($0).assumingMemoryBound(to: Int8.self)
                }
                return CCKeyDerivationPBKDF(
                    CCPBKDFAlgorithm(kCCPBKDF2),
                    passPtr,
                    passBytes.count,
                    saltBuf.baseAddress,
                    saltBytes.count,
                    CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                    iterations,
                    &derived,
                    keyByteCount
                )
            }
        }
        guard status == Int32(kCCSuccess) else {
            throw NyxPackCryptoError.keyDerivationFailed(status)
        }
        return Data(derived)
    }

    public static func encryptRawWithKey(
        _ plaintext: Data,
        keyData: Data,
        ivData: Data? = nil
    ) throws -> Data {
        guard keyData.count == keyByteCount else {
            throw NyxPackCryptoError.invalidKeyLength(keyData.count)
        }
        let nonceBytes = ivData ?? randomBytes(count: ivByteCount)
        guard nonceBytes.count == ivByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("IV phải dài 12 bytes.")
        }

        let key = SymmetricKey(data: keyData)
        let nonce = try AES.GCM.Nonce(data: nonceBytes)
        let sealed = try AES.GCM.seal(plaintext, using: key, nonce: nonce)

        let envelope = NyxPackEnvelope(
            v: 1,
            alg: "AES-256-GCM",
            kdf: "raw",
            iter: nil,
            salt: nil,
            iv: nonceBytes.base64EncodedString(),
            tag: sealed.tag.base64EncodedString(),
            ct: sealed.ciphertext.base64EncodedString()
        )
        return try encodeEnvelope(envelope)
    }

    public static func encryptRawWithPassphrase(
        _ plaintext: Data,
        passphrase: String,
        saltData: Data? = nil,
        ivData: Data? = nil
    ) throws -> Data {
        let salt = saltData ?? randomBytes(count: saltByteCount)
        guard salt.count == saltByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("Salt phải dài 16 bytes.")
        }
        let derivedKey = try deriveKey(passphrase: passphrase, salt: salt, iterations: pbkdf2Iterations)
        let nonceBytes = ivData ?? randomBytes(count: ivByteCount)
        guard nonceBytes.count == ivByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("IV phải dài 12 bytes.")
        }

        let key = SymmetricKey(data: derivedKey)
        let nonce = try AES.GCM.Nonce(data: nonceBytes)
        let sealed = try AES.GCM.seal(plaintext, using: key, nonce: nonce)

        let envelope = NyxPackEnvelope(
            v: 1,
            alg: "AES-256-GCM",
            kdf: "pbkdf2-sha256",
            iter: Int(pbkdf2Iterations),
            salt: salt.base64EncodedString(),
            iv: nonceBytes.base64EncodedString(),
            tag: sealed.tag.base64EncodedString(),
            ct: sealed.ciphertext.base64EncodedString()
        )
        return try encodeEnvelope(envelope)
    }

    public static func decryptRawWithKey(_ envelopeData: Data, keyData: Data) throws -> Data {
        guard keyData.count == keyByteCount else {
            throw NyxPackCryptoError.invalidKeyLength(keyData.count)
        }
        let envelope = try decodeAndValidateEnvelope(envelopeData, expectedKdf: "raw")
        return try openEnvelope(envelope, keyData: keyData)
    }

    public static func decryptRawWithPassphrase(_ envelopeData: Data, passphrase: String) throws -> Data {
        let envelope = try decodeAndValidateEnvelope(envelopeData, expectedKdf: "pbkdf2-sha256")
        guard let saltStr = envelope.salt,
              let saltData = decodeBase64Flexible(saltStr),
              saltData.count == saltByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("Salt PBKDF2 không hợp lệ (cần 16 bytes).")
        }
        guard let iter = envelope.iter, iter >= 100_000, iter <= 1_000_000 else {
            throw NyxPackCryptoError.invalidEnvelope("Số vòng lặp PBKDF2 không hợp lệ.")
        }
        let derivedKey = try deriveKey(passphrase: passphrase, salt: saltData, iterations: UInt32(iter))
        return try openEnvelope(envelope, keyData: derivedKey)
    }

    public static func encryptWithPassphrase(
        _ payload: NyxPackPayload,
        passphrase: String
    ) throws -> Data {
        let plaintext = try encodePayload(payload)
        return try encryptRawWithPassphrase(plaintext, passphrase: passphrase)
    }

    public static func decryptWithKey(_ data: Data, keyData: Data) throws -> NyxPackPayload {
        let plaintext = try decryptRawWithKey(data, keyData: keyData)
        return try decodePayload(plaintext)
    }

    public static func decryptWithPassphrase(_ data: Data, passphrase: String) throws -> NyxPackPayload {
        let plaintext = try decryptRawWithPassphrase(data, passphrase: passphrase)
        return try decodePayload(plaintext)
    }

    public static func decryptAuto(
        _ data: Data,
        keyData: Data? = nil,
        passphrase: String? = nil
    ) throws -> NyxPackPayload {
        let envelope: NyxPackEnvelope
        do {
            envelope = try JSONDecoder().decode(NyxPackEnvelope.self, from: data)
        } catch {
            throw NyxPackCryptoError.invalidEnvelope(error.localizedDescription)
        }
        switch envelope.kdf.lowercased() {
        case "raw":
            guard let keyData else {
                throw NyxPackCryptoError.invalidKeyLength(0)
            }
            return try decryptWithKey(data, keyData: keyData)
        case "pbkdf2-sha256":
            guard let passphrase, !passphrase.isEmpty else {
                throw NyxPackCryptoError.invalidPassphrase
            }
            return try decryptWithPassphrase(data, passphrase: passphrase)
        default:
            throw NyxPackCryptoError.unsupportedKdf(envelope.kdf)
        }
    }

    public static func decodeBase64Flexible(_ raw: String) -> Data? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        var normalized = trimmed
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let rem = normalized.count % 4
        if rem > 0 {
            normalized.append(String(repeating: "=", count: 4 - rem))
        }
        return Data(base64Encoded: normalized)
    }

    // MARK: - Payload Codec (Desktop + iOS Interop)

    public static func encodePayload(_ payload: NyxPackPayload) throws -> Data {
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        encoder.dateEncodingStrategy = .iso8601

        let profileData = try encoder.encode(payload.profile)
        guard var profileDict = try JSONSerialization.jsonObject(with: profileData) as? [String: Any] else {
            throw NyxPackCryptoError.invalidPayload("Không thể tuần tự hóa hồ sơ.")
        }

        // Populate coherent Desktop-compatible fingerprint and schema aliases for bidirectional .nyxpack interop.
        let localeMeta = desktopLocaleMetadata(for: payload.profile.locale)
        profileDict["seed"] = String(payload.profile.fingerprintSeed)
        profileDict["fingerprint"] = [
            "os": "macos",
            "cpuArch": "arm64",
            "cpuCores": 8,
            "deviceMemoryGb": 8,
            "gpuAnchor": "macos-metal-apple-850a91233555",
            "webglVendor": "Google Inc. (Apple)",
            "webglRenderer": "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
            "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
            "platform": "MacIntel",
            "noiseStrategy": "zero-pixel-noise",
            "locale": payload.profile.locale,
            "languages": localeMeta.languages,
            "timezoneId": localeMeta.timezoneId,
            "screen": [
                "width": 1440,
                "height": 900,
                "colorDepth": 24,
                "deviceScaleFactor": 2,
            ],
            "webrtcPolicy": payload.profile.policy.webrtcRelayGuardEnabled
                ? "disable_non_proxied_udp"
                : "default_public_interface_only",
        ]

        if var proxyDict = profileDict["proxy"] as? [String: Any] {
            if proxyDict["protocol"] == nil, let proto = proxyDict["proxyProtocol"] {
                proxyDict["protocol"] = proto
            }
            if proxyDict["rotationUrl"] == nil, let rot = proxyDict["rotationURL"] {
                proxyDict["rotationUrl"] = rot
            }
            profileDict["proxy"] = proxyDict
        }

        if var policyDict = profileDict["policy"] as? [String: Any] {
            if policyDict["dohCustomUrl"] == nil, let dohUrl = policyDict["dohCustomURL"] {
                policyDict["dohCustomUrl"] = dohUrl
            }
            profileDict["policy"] = policyDict
        }

        let cookiesData = try encoder.encode(payload.cookies)
        let cookiesObj = try JSONSerialization.jsonObject(with: cookiesData)
        let bookmarksData = try encoder.encode(payload.bookmarks)
        let bookmarksObj = try JSONSerialization.jsonObject(with: bookmarksData)

        let scriptsData = try encoder.encode(payload.userScripts)
        let rawScriptsObj = try JSONSerialization.jsonObject(with: scriptsData)
        let scriptsObj: Any
        if let scriptDicts = rawScriptsObj as? [[String: Any]] {
            scriptsObj = scriptDicts.map { item -> [String: Any] in
                var copy = item
                if copy["code"] == nil, let source = copy["source"] {
                    copy["code"] = source
                }
                return copy
            }
        } else {
            scriptsObj = rawScriptsObj
        }

        let zapperData = try encoder.encode(payload.zapperRules)
        let rawZapperObj = try JSONSerialization.jsonObject(with: zapperData)
        let zapperObj: Any
        if let zapperDicts = rawZapperObj as? [[String: Any]] {
            zapperObj = zapperDicts.map { item -> [String: Any] in
                var copy = item
                if copy["cssSelector"] == nil, let selector = copy["selector"] {
                    copy["cssSelector"] = selector
                }
                return copy
            }
        } else {
            zapperObj = rawZapperObj
        }

        var root: [String: Any] = [
            "version": payload.version,
            "exportedAt": iso.string(from: payload.exportedAt),
            "profile": profileDict,
            "cookies": cookiesObj,
            "bookmarks": bookmarksObj,
            "userScripts": scriptsObj,
            "zapperRules": zapperObj,
        ]
        if let pw = payload.proxyPassword, !pw.isEmpty {
            root["proxyPassword"] = pw
        }
        return try JSONSerialization.data(withJSONObject: root, options: [.sortedKeys])
    }

    private static func desktopLocaleMetadata(for locale: String) -> (languages: [String], timezoneId: String) {
        let trimmed = locale.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = trimmed.isEmpty ? "vi-VN" : trimmed
        switch normalized.lowercased() {
        case "vi-vn":
            return (["vi-VN", "vi", "en-US", "en"], "Asia/Ho_Chi_Minh")
        case "en-us":
            return (["en-US", "en"], "America/New_York")
        case "en-gb":
            return (["en-GB", "en"], "Europe/London")
        case "en-sg":
            return (["en-SG", "en"], "Asia/Singapore")
        case "ja-jp":
            return (["ja-JP", "ja", "en-US"], "Asia/Tokyo")
        case "ko-kr":
            return (["ko-KR", "ko", "en-US"], "Asia/Seoul")
        case "de-de":
            return (["de-DE", "de", "en"], "Europe/Berlin")
        case "fr-fr":
            return (["fr-FR", "fr", "en"], "Europe/Paris")
        case "en-au":
            return (["en-AU", "en"], "Australia/Sydney")
        case "en-ca":
            return (["en-CA", "en", "fr-CA"], "America/Toronto")
        default:
            let base = normalized.split(separator: "-").first.map(String.init)
            var langs: [String] = [normalized]
            if let base, !base.isEmpty, base.lowercased() != normalized.lowercased() {
                langs.append(base)
            }
            if !langs.contains(where: { $0.lowercased() == "en" }) {
                langs.append("en")
            }
            return (langs, "America/New_York")
        }
    }

    public static func decodePayload(_ data: Data) throws -> NyxPackPayload {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw NyxPackCryptoError.invalidPayload("JSON gốc không hợp lệ.")
        }

        let version = (root["version"] as? Int) ?? (root["v"] as? Int) ?? 1
        guard version == 1 else {
            throw NyxPackCryptoError.invalidPayload("Phiên bản payload không hỗ trợ: \(version)")
        }
        guard let profileDict = root["profile"] as? [String: Any] else {
            throw NyxPackCryptoError.invalidPayload("Thiếu trường profile.")
        }

        let (profile, embeddedPassword) = try parseCrossPlatformProfile(profileDict)
        let topPassword = (root["proxyPassword"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let resolvedPassword = topPassword ?? embeddedPassword

        let decoder = makeFlexibleISO8601Decoder()

        let cookies: [NyxPackCookie] = decodeSubArray(root["cookies"], with: decoder)
        var bookmarks: [ProfileBookmark] = decodeSubArray(root["bookmarks"], with: decoder)
        if bookmarks.isEmpty {
            bookmarks = profile.bookmarks
        } else {
            bookmarks = ProfileValidation.normalizeBookmarks(bookmarks)
        }

        let rawScripts: [ProfileUserScript] = decodeSubArray(root["userScripts"], with: decoder)
        let userScripts = rawScripts.map { script in
            ProfileUserScript(
                id: script.id,
                profileId: profile.id,
                name: script.name,
                matchPattern: script.matchPattern,
                source: script.source,
                runAt: script.runAt,
                enabled: script.enabled,
                updatedAt: script.updatedAt
            )
        }

        let rawZapper: [ZapperRule] = decodeSubArray(root["zapperRules"], with: decoder)
        let zapperRules = rawZapper.map { rule in
            ZapperRule(
                id: rule.id,
                profileId: profile.id,
                hostPattern: rule.hostPattern,
                selector: rule.selector,
                createdAt: rule.createdAt
            )
        }

        let exportedAt = (root["exportedAt"] as? String).flatMap(parseISODate) ?? Date()
        var finalProfile = profile
        finalProfile.bookmarks = bookmarks

        return NyxPackPayload(
            version: version,
            exportedAt: exportedAt,
            profile: finalProfile,
            proxyPassword: resolvedPassword,
            cookies: cookies,
            bookmarks: bookmarks,
            userScripts: userScripts,
            zapperRules: zapperRules
        )
    }

    // MARK: - Private Crypto & Interop Helpers

    private static func encodeEnvelope(_ envelope: NyxPackEnvelope) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(envelope)
    }

    private static func decodeAndValidateEnvelope(
        _ data: Data,
        expectedKdf: String
    ) throws -> NyxPackEnvelope {
        let envelope: NyxPackEnvelope
        do {
            envelope = try JSONDecoder().decode(NyxPackEnvelope.self, from: data)
        } catch {
            throw NyxPackCryptoError.invalidEnvelope(error.localizedDescription)
        }
        guard envelope.v == 1 else {
            throw NyxPackCryptoError.unsupportedVersion(envelope.v)
        }
        guard envelope.alg.uppercased() == "AES-256-GCM" else {
            throw NyxPackCryptoError.unsupportedAlgorithm(envelope.alg)
        }
        guard envelope.kdf.lowercased() == expectedKdf else {
            throw NyxPackCryptoError.unsupportedKdf(envelope.kdf)
        }
        return envelope
    }

    private static func openEnvelope(_ envelope: NyxPackEnvelope, keyData: Data) throws -> Data {
        guard let ivData = decodeBase64Flexible(envelope.iv), ivData.count == ivByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("IV không hợp lệ.")
        }
        guard let tagData = decodeBase64Flexible(envelope.tag), tagData.count == tagByteCount else {
            throw NyxPackCryptoError.invalidEnvelope("Authentication tag không hợp lệ.")
        }
        guard let ctData = decodeBase64Flexible(envelope.ct) else {
            throw NyxPackCryptoError.invalidEnvelope("Ciphertext base64 không hợp lệ.")
        }

        do {
            let key = SymmetricKey(data: keyData)
            let nonce = try AES.GCM.Nonce(data: ivData)
            let sealedBox = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ctData, tag: tagData)
            return try AES.GCM.open(sealedBox, using: key)
        } catch {
            throw NyxPackCryptoError.authenticationFailed
        }
    }

    private static func randomBytes(count: Int) -> Data {
        var bytes = [UInt8](repeating: 0, count: count)
        for i in 0..<count {
            bytes[i] = UInt8.random(in: 0...255)
        }
        return Data(bytes)
    }

    private static func makeFlexibleISO8601Decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { dec in
            let container = try dec.singleValueContainer()
            let raw = try container.decode(String.self)
            if let parsed = parseISODate(raw) {
                return parsed
            }
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Invalid ISO-8601 date: \(raw)"
            )
        }
        return decoder
    }

    private static func decodeSubArray<T: Decodable>(_ raw: Any?, with decoder: JSONDecoder) -> [T] {
        guard let array = raw as? [Any] else {
            return []
        }
        var decodedItems: [T] = []
        decodedItems.reserveCapacity(array.count)
        for element in array {
            guard JSONSerialization.isValidJSONObject(element),
                  let serialized = try? JSONSerialization.data(withJSONObject: element),
                  let item = try? decoder.decode(T.self, from: serialized) else {
                continue
            }
            decodedItems.append(item)
        }
        return decodedItems
    }

    private static func parseCrossPlatformProfile(
        _ dict: [String: Any]
    ) throws -> (profile: NyxiumProfileRecord, proxyPassword: String?) {
        let rawId = ((dict["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let safeId = ProfileValidation.isValidProfileId(rawId)
            ? rawId
            : ProfileValidation.generateSafeProfileId()

        let rawName = ((dict["name"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let safeName = rawName.isEmpty ? "Imported Profile" : rawName

        let customNo = dict["customNo"] as? String
        let group = dict["group"] as? String

        let dataStoreUuid = (dict["dataStoreUuid"] as? String).flatMap(UUID.init(uuidString:)) ?? UUID()
        let rawSeed = (dict["fingerprintSeed"] as? NSNumber)?.uint32Value ?? 0
        let fingerprintSeed = rawSeed == 0 ? NyxiumCoreBridge.fnv1a32NonZero(safeId) : rawSeed

        let fpDict = dict["fingerprint"] as? [String: Any]
        let locale = (dict["locale"] as? String)
            ?? (fpDict?["locale"] as? String)
            ?? "vi-VN"
        let desktopMode = (dict["desktopMode"] as? Bool) ?? false

        var parsedProxy: ProfileProxyConfig?
        var embeddedPassword: String?
        if let proxyDict = dict["proxy"] as? [String: Any],
           let rawProto = ((proxyDict["proxyProtocol"] as? String) ?? (proxyDict["protocol"] as? String))?.lowercased(),
           let proto = ProxyProtocol(rawValue: rawProto),
           let host = proxyDict["host"] as? String,
           let rawPort = (proxyDict["port"] as? NSNumber)?.intValue,
           rawPort >= 1 && rawPort <= 65535 {
            let username = proxyDict["username"] as? String
            let rotationURL = (proxyDict["rotationURL"] as? String) ?? (proxyDict["rotationUrl"] as? String)
            parsedProxy = ProfileProxyConfig(
                proxyProtocol: proto,
                host: host,
                port: UInt16(rawPort),
                username: username,
                rotationURL: rotationURL
            )
            if let pw = proxyDict["password"] as? String, !pw.isEmpty {
                embeddedPassword = pw
            }
        }

        let polDict = dict["policy"] as? [String: Any] ?? [:]
        let adBlockEnabled = (polDict["adBlockEnabled"] as? Bool) ?? true
        let adBlockLevel = (polDict["adBlockLevel"] as? String).flatMap(AdBlockLevel.init(rawValue:)) ?? .standard
        let adBlockCustomDomains = (polDict["adBlockCustomDomains"] as? [String]) ?? []
        let dohMode = (polDict["dohMode"] as? String).flatMap(DohMode.init(rawValue:)) ?? .off
        let dohCustomURL = (polDict["dohCustomURL"] as? String) ?? (polDict["dohCustomUrl"] as? String)
        let tlsFragmentEnabled = (polDict["tlsFragmentEnabled"] as? Bool) ?? false
        let tlsFragmentSize = (polDict["tlsFragmentSize"] as? NSNumber)?.intValue ?? 2

        let webrtcRelayGuardEnabled: Bool
        if let explicit = polDict["webrtcRelayGuardEnabled"] as? Bool {
            webrtcRelayGuardEnabled = explicit
        } else if let webrtcPol = fpDict?["webrtcPolicy"] as? String {
            webrtcRelayGuardEnabled = (webrtcPol == "disable_non_proxied_udp") || (parsedProxy != nil)
        } else {
            webrtcRelayGuardEnabled = (parsedProxy != nil)
        }

        let rawPopup = (polDict["popupMode"] as? String)?.lowercased() ?? "block"
        let popupMode: PopupMode = (rawPopup == "allow") ? .allow : .block

        let policy = ProfilePolicyConfig(
            adBlockEnabled: adBlockEnabled,
            adBlockLevel: adBlockLevel,
            adBlockCustomDomains: adBlockCustomDomains,
            dohMode: dohMode,
            dohCustomURL: dohCustomURL,
            tlsFragmentEnabled: tlsFragmentEnabled,
            tlsFragmentSize: tlsFragmentSize,
            webrtcRelayGuardEnabled: webrtcRelayGuardEnabled,
            popupMode: popupMode,
            stripTrackingParams: (polDict["stripTrackingParams"] as? Bool) ?? true,
            cnameUncloakEnabled: (polDict["cnameUncloakEnabled"] as? Bool) ?? true,
            blockCookieBanners: (polDict["blockCookieBanners"] as? Bool) ?? true,
            httpsOnlyMode: (polDict["httpsOnlyMode"] as? Bool) ?? false
        )

        let notes = dict["notes"] as? String
        let requireBiometricLock = (dict["requireBiometricLock"] as? Bool) ?? false

        let decoder = makeFlexibleISO8601Decoder()
        let bookmarks: [ProfileBookmark] = decodeSubArray(dict["bookmarks"], with: decoder)

        let createdAt = (dict["createdAt"] as? String).flatMap(parseISODate) ?? Date()
        let updatedAt = (dict["updatedAt"] as? String).flatMap(parseISODate) ?? createdAt

        let record = NyxiumProfileRecord(
            id: safeId,
            name: safeName,
            customNo: customNo,
            group: group,
            dataStoreUuid: dataStoreUuid,
            fingerprintSeed: fingerprintSeed,
            locale: locale,
            desktopMode: desktopMode,
            proxy: parsedProxy,
            policy: policy,
            createdAt: createdAt,
            updatedAt: updatedAt,
            notes: notes,
            requireBiometricLock: requireBiometricLock,
            bookmarks: bookmarks
        )
        return (record, embeddedPassword)
    }

    private static func parseISODate(_ raw: String) -> Date? {
        let f1 = ISO8601DateFormatter()
        f1.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f1.date(from: raw) { return d }
        let f2 = ISO8601DateFormatter()
        f2.formatOptions = [.withInternetDateTime]
        return f2.date(from: raw)
    }
}
