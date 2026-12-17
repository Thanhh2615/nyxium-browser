import Foundation
import Security

/// Typed Keychain error mapping `-34018` (`errSecMissingEntitlement`) for sideload diagnostics.
public enum KeychainStoreError: LocalizedError, Equatable, Sendable {
    case missingEntitlement
    case unexpectedStatus(OSStatus)

    public var errorDescription: String? {
        switch self {
        case .missingEntitlement:
            return "Không thể lưu hoặc đọc mật khẩu proxy từ Keychain (lỗi -34018: thiếu quyền Keychain). Nếu dùng TrollStore hãy cài gói .tipa; nếu dùng AltStore/SideStore/Sideloadly hãy đảm bảo đã ký bằng Apple ID hợp lệ."
        case .unexpectedStatus(let status):
            return "Lỗi thao tác Keychain (OSStatus: \(status))."
        }
    }
}

/// Abstraction for per-profile proxy password storage and fresh-install purge.
public protocol SecretStoring: Sendable {
    func saveProxyPassword(_ password: String, forProfileId profileId: String) throws
    func loadProxyPassword(forProfileId profileId: String) throws -> String?
    func deleteProxyPassword(forProfileId profileId: String) throws
    func purgeAllForFreshInstallIfNeeded(markerURL: URL) throws
}

/// Testability seam wrapping Security.framework Keychain C APIs.
public protocol KeychainDriver: Sendable {
    func addItem(query: [String: Any]) -> OSStatus
    func updateItem(query: [String: Any], attributes: [String: Any]) -> OSStatus
    func copyItemData(query: [String: Any]) -> (status: OSStatus, data: Data?)
    func deleteItem(query: [String: Any]) -> OSStatus
}

/// Production driver forwarding directly to Apple's Security.framework Keychain.
public struct SystemKeychainDriver: KeychainDriver, Sendable {
    public init() {}

    public func addItem(query: [String: Any]) -> OSStatus {
        SecItemAdd(query as CFDictionary, nil)
    }

    public func updateItem(query: [String: Any], attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    public func copyItemData(query: [String: Any]) -> (status: OSStatus, data: Data?) {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        return (status, item as? Data)
    }

    public func deleteItem(query: [String: Any]) -> OSStatus {
        SecItemDelete(query as CFDictionary)
    }
}

/// Keychain secret manager storing proxy credentials with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`.
public final class KeychainSecretStore: SecretStoring {
    public static let defaultServiceName = "com.nyxium.browser.ios.proxy"

    private let service: String
    private let driver: any KeychainDriver

    public init(
        service: String = KeychainSecretStore.defaultServiceName,
        driver: any KeychainDriver = SystemKeychainDriver()
    ) {
        self.service = service
        self.driver = driver
    }

    public func saveProxyPassword(_ password: String, forProfileId profileId: String) throws {
        let account = try accountKey(for: profileId)
        let data = Data(password.utf8)
        let base = baseQuery(account: account)

        var addQuery = base
        addQuery[kSecValueData as String] = data
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly

        let addStatus = driver.addItem(query: addQuery)
        if addStatus == errSecSuccess {
            return
        }
        if addStatus == errSecDuplicateItem {
            let updateAttributes: [String: Any] = [
                kSecValueData as String: data,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]
            let updateStatus = driver.updateItem(query: base, attributes: updateAttributes)
            try checkStatus(updateStatus)
            return
        }
        try checkStatus(addStatus)
    }

    public func loadProxyPassword(forProfileId profileId: String) throws -> String? {
        let account = try accountKey(for: profileId)
        var query = baseQuery(account: account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne

        let result = driver.copyItemData(query: query)
        if result.status == errSecItemNotFound {
            return nil
        }
        try checkStatus(result.status)
        guard let data = result.data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public func deleteProxyPassword(forProfileId profileId: String) throws {
        let account = try accountKey(for: profileId)
        let status = driver.deleteItem(query: baseQuery(account: account))
        if status == errSecItemNotFound {
            return
        }
        try checkStatus(status)
    }

    public func purgeAllForFreshInstallIfNeeded(markerURL: URL) throws {
        let fileManager = FileManager.default
        if fileManager.fileExists(atPath: markerURL.path) {
            return
        }

        let deleteStatus = driver.deleteItem(query: [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
        ])
        if deleteStatus != errSecItemNotFound {
            try checkStatus(deleteStatus)
        }

        let parentDir = markerURL.deletingLastPathComponent()
        try fileManager.createDirectory(at: parentDir, withIntermediateDirectories: true)
        var dirValues = URLResourceValues()
        dirValues.isExcludedFromBackup = true
        var mutableParent = parentDir
        try mutableParent.setResourceValues(dirValues)

        let stamp = Data("\(ISO8601DateFormatter().string(from: Date()))\n".utf8)
        try stamp.write(to: markerURL, options: .atomic)

        var fileValues = URLResourceValues()
        fileValues.isExcludedFromBackup = true
        var mutableMarker = markerURL
        try mutableMarker.setResourceValues(fileValues)
    }

    public static func defaultInstallMarkerURL() throws -> URL {
        let appSupport = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        return appSupport
            .appendingPathComponent("Nyxium", isDirectory: true)
            .appendingPathComponent(".install_marker", isDirectory: false)
    }

    private func accountKey(for profileId: String) throws -> String {
        let trimmed = profileId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard ProfileValidation.isValidProfileId(trimmed) else {
            throw KeychainStoreError.unexpectedStatus(errSecParam)
        }
        return "proxy:\(trimmed.lowercased())"
    }

    private func baseQuery(account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    private func checkStatus(_ status: OSStatus) throws {
        guard status != errSecSuccess else { return }
        if status == errSecMissingEntitlement || status == -34018 {
            throw KeychainStoreError.missingEntitlement
        }
        throw KeychainStoreError.unexpectedStatus(status)
    }
}
