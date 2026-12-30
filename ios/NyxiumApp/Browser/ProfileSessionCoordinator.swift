import Foundation
import Network
import Observation
import os
import OSLog
import SwiftUI
import UIKit
import WebKit

/// Errors emitted by `ProfileSessionCoordinator` during profile lifecycle and identity operations.
public enum ProfileSessionCoordinatorError: LocalizedError, Equatable, Sendable {
    case profileNotFound(String)
    case duplicateProfileId(String)
    case invalidProfileName
    case invalidProfileId(String)
    case cannotDeleteLastProfile
    case relayStartupFailed(String)

    public var errorDescription: String? {
        switch self {
        case .profileNotFound(let id):
            return "Không tìm thấy hồ sơ '\(id)'."
        case .duplicateProfileId(let id):
            return "Mã hồ sơ '\(id)' đã tồn tại."
        case .invalidProfileName:
            return "Tên hồ sơ không được để trống."
        case .invalidProfileId(let id):
            return "Mã hồ sơ không hợp lệ: '\(id)'."
        case .cannotDeleteLastProfile:
            return "Không thể xóa hồ sơ cuối cùng. Hãy tạo hồ sơ mới trước khi xóa."
        case .relayStartupFailed(let detail):
            return "Không thể khởi chạy loopback relay cho hồ sơ: \(detail)"
        }
    }
}

/// Main-actor coordinator owning active profile isolation (`WKWebsiteDataStore(forIdentifier:)`),
/// loopback relay lifecycle, tab persistence, foreground/background recovery, and crash-safe `New Identity`.
@MainActor
@Observable
public final class ProfileSessionCoordinator {
    public typealias StoreRemover = @Sendable (UUID) async throws -> Void
    public typealias DataStoreCleaner = @MainActor @Sendable (WKWebsiteDataStore) async -> Void

    public private(set) var profiles: [NyxiumProfileRecord] = []
    public private(set) var activeProfile: NyxiumProfileRecord?
    public private(set) var tabs: [BrowserTabModel] = []
    public private(set) var activeTabId: UUID?
    public private(set) var activeBlockedCount: Int = 0
    public private(set) var activeRelayPort: UInt16?
    public private(set) var isBootstrapCompleted: Bool = false
    public private(set) var relayBlockedErrorMessage: String?

    public private(set) var isAppLocked: Bool = false
    public private(set) var isPrivacyCurtainVisible: Bool = false
    public private(set) var isUnlockingApp: Bool = false
    public private(set) var biometricErrorMessage: String?
    public private(set) var isElementZapperActive: Bool = false

    public var appBiometricLockEnabled: Bool {
        didSet {
            userDefaults.set(appBiometricLockEnabled, forKey: Self.appBiometricLockDefaultsKey)
            if !appBiometricLockEnabled && !(activeProfile?.requireBiometricLock ?? false) {
                isAppLocked = false
                if latestScenePhase == .active {
                    isPrivacyCurtainVisible = false
                }
            }
        }
    }

    public var themeMode: AppThemeMode {
        didSet {
            userDefaults.set(themeMode.rawValue, forKey: Self.themeModeDefaultsKey)
        }
    }
    public var toastMessage: String?
    public var toastIsError: Bool = false

    public let zapperController = ElementZapperController()

    public var canEvaluateBiometrics: Bool {
        biometricAuth.canEvaluate()
    }

    @discardableResult
    public func setAppBiometricLockEnabled(_ enabled: Bool) -> Bool {
        if enabled && !biometricAuth.canEvaluate() {
            showToast("Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa.", isError: true)
            return false
        }
        appBiometricLockEnabled = enabled
        return true
    }

    private var shouldEnforceAppBiometricLock: Bool {
        (appBiometricLockEnabled || (activeProfile?.requireBiometricLock ?? false))
            && biometricAuth.canEvaluate()
    }

    private func applyBackgroundLockPolicyIfNeeded() {
        if shouldEnforceAppBiometricLock {
            isAppLocked = true
        } else if !biometricAuth.canEvaluate() {
            isAppLocked = false
        }
    }

    public var activeTab: BrowserTabModel? {
        guard let activeTabId else { return tabs.first }
        return tabs.first(where: { $0.id == activeTabId }) ?? tabs.first
    }

    /// Exposed read-only handle for diagnostics and testing.
    public var currentRelay: LoopbackRelayServer? {
        activeRelay
    }

    internal typealias RelayStarter = @Sendable (LoopbackRelayServer, UInt16?) async throws -> UInt16

    private let store: ProfileSQLiteStore
    private let secrets: any SecretStoring
    private let dohResolver: DohWireResolver
    private let storeRemover: StoreRemover
    private let dataStoreCleaner: DataStoreCleaner
    private let biometricAuth: any BiometricAuthenticating
    private let relayStarter: RelayStarter
    private let allowPrivateTargetsForTesting: Bool
    private let installMarkerURL: URL?
    private let userDefaults: UserDefaults

    private let activeShield = ShieldFilterEngine()
    private var activeRelay: LoopbackRelayServer?
    private var lastSuspendedPort: UInt16?
    private var retainedWebViews: [UUID: WKWebView] = [:]
    private var cachedDataStores: [UUID: WKWebsiteDataStore] = [:]
    private var toastDismissTask: Task<Void, Never>?
    private var lifecycleQueueTail: Task<Void, Never>?
    private var latestScenePhase: ScenePhase = .active

    private static let logger = Logger(subsystem: "com.nyxium.browser.ios", category: "ProfileSessionCoordinator")
    private static let themeModeDefaultsKey = "nyxium.ios.themeMode"
    private static let activeProfileDefaultsKey = "nyxium.ios.activeProfileId"
    private static let appBiometricLockDefaultsKey = "nyxium.ios.appBiometricLockEnabled"
    private static let defaultHomepage = "https://www.google.com"

    public static let defaultDataStoreCleaner: DataStoreCleaner = { dataStore in
        let types = WKWebsiteDataStore.allWebsiteDataTypes()
        await dataStore.removeData(ofTypes: types, modifiedSince: .distantPast)
    }

    public convenience init(
        store: ProfileSQLiteStore,
        secrets: any SecretStoring,
        dohResolver: DohWireResolver = DohWireResolver(),
        storeRemover: @escaping StoreRemover = { uuid in
            try await WKWebsiteDataStore.remove(forIdentifier: uuid)
        },
        allowPrivateTargetsForTesting: Bool = false,
        installMarkerURL: URL? = nil,
        userDefaults: UserDefaults = .standard,
        biometricAuth: any BiometricAuthenticating = SystemBiometricAuthenticator(),
        dataStoreCleaner: @escaping DataStoreCleaner = ProfileSessionCoordinator.defaultDataStoreCleaner
    ) {
        self.init(
            store: store,
            secrets: secrets,
            dohResolver: dohResolver,
            storeRemover: storeRemover,
            relayStarter: { relay, preferredPort in
                try await relay.start(preferredPort: preferredPort)
            },
            allowPrivateTargetsForTesting: allowPrivateTargetsForTesting,
            installMarkerURL: installMarkerURL,
            userDefaults: userDefaults,
            biometricAuth: biometricAuth,
            dataStoreCleaner: dataStoreCleaner
        )
    }

    internal init(
        store: ProfileSQLiteStore,
        secrets: any SecretStoring,
        dohResolver: DohWireResolver = DohWireResolver(),
        storeRemover: @escaping StoreRemover = { uuid in
            try await WKWebsiteDataStore.remove(forIdentifier: uuid)
        },
        relayStarter: @escaping RelayStarter,
        allowPrivateTargetsForTesting: Bool = false,
        installMarkerURL: URL? = nil,
        userDefaults: UserDefaults = .standard,
        biometricAuth: any BiometricAuthenticating = SystemBiometricAuthenticator(),
        dataStoreCleaner: @escaping DataStoreCleaner = ProfileSessionCoordinator.defaultDataStoreCleaner
    ) {
        self.store = store
        self.secrets = secrets
        self.dohResolver = dohResolver
        self.storeRemover = storeRemover
        self.relayStarter = relayStarter
        self.allowPrivateTargetsForTesting = allowPrivateTargetsForTesting
        self.installMarkerURL = installMarkerURL
        self.userDefaults = userDefaults
        self.biometricAuth = biometricAuth
        self.dataStoreCleaner = dataStoreCleaner

        let appLocked = userDefaults.bool(forKey: Self.appBiometricLockDefaultsKey)
        self.appBiometricLockEnabled = appLocked
        let canLockOnInit = appLocked && biometricAuth.canEvaluate()
        self.isAppLocked = canLockOnInit
        self.isPrivacyCurtainVisible = canLockOnInit

        if let rawTheme = userDefaults.string(forKey: Self.themeModeDefaultsKey),
           let parsedTheme = AppThemeMode(rawValue: rawTheme) {
            self.themeMode = parsedTheme
        } else {
            self.themeMode = .system
        }

        self.zapperController.onSelectorPicked = { [weak self] host, selector in
            Task { @MainActor [weak self] in
                await self?.handleZapperPicked(host: host, selector: selector)
            }
        }
    }

    public convenience init() {
        let store = Self.makeDefaultStore()
        let secrets = KeychainSecretStore()
        let dohResolver = DohWireResolver()
        let marker = try? KeychainSecretStore.defaultInstallMarkerURL()
        self.init(
            store: store,
            secrets: secrets,
            dohResolver: dohResolver,
            storeRemover: { uuid in
                try await WKWebsiteDataStore.remove(forIdentifier: uuid)
            },
            allowPrivateTargetsForTesting: false,
            installMarkerURL: marker,
            userDefaults: .standard,
            biometricAuth: SystemBiometricAuthenticator(),
            dataStoreCleaner: Self.defaultDataStoreCleaner
        )
    }

    // MARK: - Bootstrap & Scene Lifecycle

    public func bootstrap() async {
        await enqueueLifecycle {
            await self.bootstrapLocked()
        }
    }

    public func switchProfile(to profileId: String) async {
        await enqueueLifecycle {
            await self.switchProfileLocked(to: profileId)
        }
    }

    public func scheduleScenePhaseChange(_ phase: ScenePhase) {
        latestScenePhase = phase
        if phase == .inactive || phase == .background {
            isPrivacyCurtainVisible = true
        }
        if phase == .background {
            applyBackgroundLockPolicyIfNeeded()
        }
        Task { @MainActor [weak self] in
            await self?.handleScenePhaseChange(phase)
        }
    }

    public func handleScenePhaseChange(_ phase: ScenePhase) async {
        latestScenePhase = phase
        if phase == .inactive || phase == .background {
            isPrivacyCurtainVisible = true
        }
        if phase == .background {
            applyBackgroundLockPolicyIfNeeded()
        }
        await enqueueLifecycle {
            await self.handleScenePhaseChangeLocked(phase)
        }
    }

    @discardableResult
    public func unlockApp() async -> Bool {
        await enqueueLifecycleReturning {
            await self.unlockAppLocked()
        }
    }

    public func quickBurnActiveProfile() async throws {
        try await enqueueLifecycleThrowing {
            try await self.quickBurnActiveProfileLocked()
        }
    }

    public func retryActiveRelay() async {
        await enqueueLifecycle {
            await self.rebindActiveRelayAfterForegroundIfNeeded(forceRestart: true)
        }
    }

    private func bootstrapLocked() async {
        guard !isBootstrapCompleted else { return }

        do {
            let marker = try installMarkerURL ?? KeychainSecretStore.defaultInstallMarkerURL()
            try secrets.purgeAllForFreshInstallIfNeeded(markerURL: marker)
        } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
            showToast(kcError.localizedDescription, isError: true)
        } catch {
            showToast("Không thể kiểm tra trạng thái Keychain: \(error.localizedDescription)", isError: true)
        }

        await reapPendingDataStoresLocked()

        do {
            _ = try store.seedDefaultProfileIfEmpty()
            reloadProfilesFromStore()
        } catch {
            showToast("Lỗi khởi tạo cơ sở dữ liệu hồ sơ: \(error.localizedDescription)", isError: true)
        }

        if let savedId = userDefaults.string(forKey: Self.activeProfileDefaultsKey),
           let savedProfile = profiles.first(where: { $0.id == savedId }) {
            await activateProfileSession(savedProfile)
        } else if let first = profiles.first {
            await activateProfileSession(first)
        }

        if shouldEnforceAppBiometricLock {
            isAppLocked = true
            isPrivacyCurtainVisible = true
        } else if !biometricAuth.canEvaluate() {
            isAppLocked = false
            if latestScenePhase == .active {
                isPrivacyCurtainVisible = false
            }
        }

        isBootstrapCompleted = true
    }

    private func switchProfileLocked(to profileId: String) async {
        if activeProfile?.id == profileId && relayBlockedErrorMessage == nil {
            return
        }

        let target: NyxiumProfileRecord?
        if let inMemory = profiles.first(where: { $0.id == profileId }) {
            target = inMemory
        } else {
            target = try? store.getProfile(id: profileId)
        }

        guard let targetProfile = target else {
            showToast("Không tìm thấy hồ sơ '\(profileId)'.", isError: true)
            return
        }

        if targetProfile.requireBiometricLock {
            do {
                let allowed = try await biometricAuth.authenticate(
                    reason: "Mở khóa hồ sơ \"\(targetProfile.name)\""
                )
                guard allowed else {
                    showToast("Xác thực sinh trắc học thất bại, giữ nguyên hồ sơ hiện tại.", isError: true)
                    return
                }
            } catch {
                showToast("Không thể mở khóa hồ sơ \"\(targetProfile.name)\": \(error.localizedDescription)", isError: true)
                return
            }
        }

        await persistCurrentTabs()
        teardownActiveRuntime()
        lastSuspendedPort = nil
        isElementZapperActive = false

        await activateProfileSession(targetProfile)
    }

    private func handleScenePhaseChangeLocked(_ phase: ScenePhase) async {
        switch phase {
        case .background:
            isPrivacyCurtainVisible = true
            applyBackgroundLockPolicyIfNeeded()
            await persistCurrentTabs()
            if let port = activeRelay?.currentPort {
                lastSuspendedPort = port
            }
            activeRelay?.stop()
            activeRelayPort = nil

        case .inactive:
            isPrivacyCurtainVisible = true
            await persistCurrentTabs()

        case .active:
            guard isBootstrapCompleted else { return }
            await reapPendingDataStoresLocked()
            guard latestScenePhase != .background else { return }
            await rebindActiveRelayAfterForegroundIfNeeded()
            if isAppLocked && !biometricAuth.canEvaluate() {
                isAppLocked = false
            }
            if !isAppLocked && latestScenePhase == .active {
                isPrivacyCurtainVisible = false
            }

        @unknown default:
            break
        }
    }

    private func unlockAppLocked() async -> Bool {
        guard isAppLocked else {
            biometricErrorMessage = nil
            if latestScenePhase == .active {
                isPrivacyCurtainVisible = false
            }
            return true
        }

        guard biometricAuth.canEvaluate() else {
            isAppLocked = false
            biometricErrorMessage = nil
            if latestScenePhase == .active {
                isPrivacyCurtainVisible = false
            }
            return true
        }

        isUnlockingApp = true
        defer { isUnlockingApp = false }

        do {
            let success = try await biometricAuth.authenticate(reason: "Mở khóa trình duyệt Nyxium")
            if success {
                isAppLocked = false
                biometricErrorMessage = nil
                if latestScenePhase == .active {
                    isPrivacyCurtainVisible = false
                }
                return true
            }
            isAppLocked = true
            isPrivacyCurtainVisible = true
            biometricErrorMessage = "Xác thực không thành công."
            return false
        } catch {
            isAppLocked = true
            isPrivacyCurtainVisible = true
            biometricErrorMessage = error.localizedDescription
            return false
        }
    }

    private func quickBurnActiveProfileLocked() async throws {
        guard let profile = activeProfile else {
            throw ProfileSessionCoordinatorError.profileNotFound("")
        }

        isElementZapperActive = false
        clearTabWebViews()

        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        await dataStoreCleaner(dataStore)

        if let port = activeRelayPort,
           relayBlockedErrorMessage == nil,
           let nwPort = NWEndpoint.Port(rawValue: port) {
            let endpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)
            dataStore.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: endpoint)]
        } else {
            Self.applyFailClosedProxyConfig(to: dataStore)
        }

        let cleanTab = BrowserTabModel(
            profileId: profile.id,
            urlString: Self.defaultHomepage,
            title: "Trang mới",
            desktopMode: profile.desktopMode
        )
        tabs = [cleanTab]
        activeTabId = cleanTab.id
        try store.saveTabs(profileId: profile.id, tabs: makeTabRecords(for: profile.id))
        showToast("Đã dọn nhanh phiên duyệt hiện tại (Quick Burn)")
    }

    // MARK: - Tab Management & Browser Navigation

    public func openNewTab(urlString: String = "https://www.google.com") {
        guard let profile = activeProfile,
              activeRelayPort != nil,
              relayBlockedErrorMessage == nil else {
            if let blocked = relayBlockedErrorMessage {
                showToast(blocked, isError: true)
            }
            return
        }
        let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
        let targetURL = trimmed.isEmpty ? Self.defaultHomepage : trimmed

        let tab = BrowserTabModel(
            profileId: profile.id,
            urlString: targetURL,
            title: "Trang mới",
            desktopMode: profile.desktopMode
        )
        tabs.append(tab)
        activeTabId = tab.id
        scheduleTabPersistence()
    }

    public func selectTab(_ tabId: UUID) {
        guard tabs.contains(where: { $0.id == tabId }) else { return }
        activeTabId = tabId
    }

    public func closeTab(_ tabId: UUID) {
        guard let index = tabs.firstIndex(where: { $0.id == tabId }) else { return }
        let closingTab = tabs[index]
        closingTab.webView?.stopLoading()
        closingTab.webView?.removeFromSuperview()
        closingTab.webView = nil
        retainedWebViews.removeValue(forKey: tabId)
        tabs.remove(at: index)

        if tabs.isEmpty {
            openNewTab()
            return
        }

        if activeTabId == tabId {
            let nextIndex = min(index, tabs.count - 1)
            activeTabId = tabs[nextIndex].id
        }
        scheduleTabPersistence()
    }

    public func openStartPageInActiveTab() {
        guard activeRelayPort != nil, relayBlockedErrorMessage == nil else {
            if let blocked = relayBlockedErrorMessage {
                showToast(blocked, isError: true)
            }
            return
        }
        guard let tab = activeTab else { return }
        tab.urlString = "nyxium://start"
        tab.title = "Trang mở đầu"
        scheduleTabPersistence()
    }

    public func findOnActivePage(_ query: String) async -> Bool {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let webView = activeTab?.webView else { return false }
        guard let encodedData = try? JSONSerialization.data(withJSONObject: [trimmed]),
              let encodedArray = String(data: encodedData, encoding: .utf8) else {
            return false
        }
        let script = "Boolean(window.find && window.find(\(encodedArray)[0], false, false, true, false, false, false))"
        return (try? await webView.evaluateJavaScript(script)) as? Bool ?? false
    }

    public func navigateActiveTab(input: String) {
        guard activeRelayPort != nil, relayBlockedErrorMessage == nil else {
            if let blocked = relayBlockedErrorMessage {
                showToast(blocked, isError: true)
            }
            return
        }
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        if lower == "nyxium://start" || lower == "about:blank" || lower == "start" {
            openStartPageInActiveTab()
            return
        }
        guard let tab = activeTab else { return }
        guard var resolvedURL = resolveNavigationInput(trimmed) else {
            return
        }

        let policy = activeProfile?.policy ?? .defaultDirect
        if policy.stripTrackingParams || policy.httpsOnlyMode {
            resolvedURL = UrlSanitizer.sanitize(
                resolvedURL,
                upgradeHttps: policy.httpsOnlyMode,
                stripTracking: policy.stripTrackingParams
            ).url
        }

        tab.urlString = resolvedURL.absoluteString
        if let webView = tab.webView {
            webView.load(URLRequest(url: resolvedURL))
        }
        scheduleTabPersistence()
    }

    public func reloadOrStopActiveTab() {
        guard activeRelayPort != nil, relayBlockedErrorMessage == nil else { return }
        guard let tab = activeTab else { return }
        guard let webView = tab.webView else { return }
        if tab.isLoading {
            webView.stopLoading()
        } else if webView.url != nil {
            webView.reload()
        } else if let url = URL(string: tab.urlString),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" {
            webView.load(URLRequest(url: url))
        }
    }

    public func goBackActiveTab() {
        guard let tab = activeTab, tab.canGoBack else { return }
        tab.webView?.goBack()
    }

    public func goForwardActiveTab() {
        guard let tab = activeTab, tab.canGoForward else { return }
        tab.webView?.goForward()
    }

    public func toggleDesktopModeForActiveTab() {
        guard let tab = activeTab else { return }
        tab.desktopMode.toggle()
        if let webView = tab.webView {
            webView.configuration.defaultWebpagePreferences.preferredContentMode = tab.desktopMode ? .desktop : .recommended
            if webView.url != nil {
                webView.reload()
            }
        }
        showToast(tab.desktopMode ? "Đã bật chế độ Desktop Safari" : "Đã chuyển về chế độ Di động")
    }

    public func updateTabSnapshot(_ tab: BrowserTabModel) async {
        if let webView = tab.webView {
            if let state = webView.interactionState as? Data {
                tab.interactionStateData = state
            }
            let snapConfig = WKSnapshotConfiguration()
            snapConfig.afterScreenUpdates = false
            if let image = try? await webView.takeSnapshot(configuration: snapConfig) {
                tab.snapshotImage = image
            }
        }
        tab.updatedAt = Date()
        await persistCurrentTabs()
    }

    // MARK: - Profile CRUD & New Identity

    public func createProfile(_ profile: NyxiumProfileRecord, proxyPassword: String?) async throws {
        try await enqueueLifecycleThrowing {
            try await self.createProfileLocked(profile, proxyPassword: proxyPassword)
        }
    }

    private func createProfileLocked(_ profile: NyxiumProfileRecord, proxyPassword: String?) async throws {
        let trimmedName = profile.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw ProfileSessionCoordinatorError.invalidProfileName
        }
        guard ProfileValidation.isValidProfileId(profile.id) else {
            throw ProfileSessionCoordinatorError.invalidProfileId(profile.id)
        }
        if profiles.contains(where: { $0.id.caseInsensitiveCompare(profile.id) == .orderedSame }) {
            throw ProfileSessionCoordinatorError.duplicateProfileId(profile.id)
        }

        var nextProfile = profile
        nextProfile.name = trimmedName

        var wrotePassword = false
        if nextProfile.proxy != nil, let pw = proxyPassword, !pw.isEmpty {
            do {
                try secrets.saveProxyPassword(pw, forProfileId: nextProfile.id)
                wrotePassword = true
            } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
                showToast(kcError.localizedDescription, isError: true)
                throw kcError
            }
        }

        do {
            try store.upsertProfile(nextProfile)
            if !nextProfile.bookmarks.isEmpty {
                try store.replaceBookmarks(profileId: nextProfile.id, bookmarks: nextProfile.bookmarks)
            }
        } catch {
            if wrotePassword {
                try? secrets.deleteProxyPassword(forProfileId: nextProfile.id)
            }
            throw error
        }

        reloadProfilesFromStore()
        showToast("Đã tạo hồ sơ \"\(nextProfile.name)\"")
    }

    public func updateProfile(
        _ profile: NyxiumProfileRecord,
        proxyPassword: String?,
        clearPassword: Bool
    ) async throws {
        try await enqueueLifecycleThrowing {
            try await self.updateProfileLocked(profile, proxyPassword: proxyPassword, clearPassword: clearPassword)
        }
    }

    private func updateProfileLocked(
        _ profile: NyxiumProfileRecord,
        proxyPassword: String?,
        clearPassword: Bool
    ) async throws {
        let trimmedName = profile.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw ProfileSessionCoordinatorError.invalidProfileName
        }

        let existing = try store.getProfile(id: profile.id)
            ?? profiles.first(where: { $0.id == profile.id })

        var nextProfile = profile
        nextProfile.name = trimmedName
        nextProfile.updatedAt = Date()

        // Auto-enable WebRTC relay guard when attaching a proxy to a previously Direct profile.
        let previouslyHadProxy = (existing?.proxy != nil)
        if !previouslyHadProxy && nextProfile.proxy != nil {
            nextProfile.policy.webrtcRelayGuardEnabled = true
        }

        let newNonEmptyPassword = (proxyPassword?.isEmpty == false) ? proxyPassword : nil

        if nextProfile.proxy != nil, let pw = newNonEmptyPassword {
            // A newly entered password takes precedence over an explicit clear toggle and rolls back on SQLite error.
            let previousPassword = try? secrets.loadProxyPassword(forProfileId: nextProfile.id)
            do {
                try secrets.saveProxyPassword(pw, forProfileId: nextProfile.id)
            } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
                showToast(kcError.localizedDescription, isError: true)
                throw kcError
            }

            do {
                try store.upsertProfile(nextProfile)
            } catch {
                if let previousPassword {
                    try? secrets.saveProxyPassword(previousPassword, forProfileId: nextProfile.id)
                } else {
                    try? secrets.deleteProxyPassword(forProfileId: nextProfile.id)
                }
                throw error
            }
        } else if nextProfile.proxy == nil || clearPassword {
            // Persist SQLite first so storage validation/IO errors never destroy Keychain credentials.
            try store.upsertProfile(nextProfile)
            do {
                try secrets.deleteProxyPassword(forProfileId: nextProfile.id)
            } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
                if let existing {
                    try? store.upsertProfile(existing)
                }
                showToast(kcError.localizedDescription, isError: true)
                throw kcError
            }
        } else {
            try store.upsertProfile(nextProfile)
        }

        if nextProfile.bookmarks != (existing?.bookmarks ?? []) {
            try? store.replaceBookmarks(profileId: nextProfile.id, bookmarks: nextProfile.bookmarks)
        }

        reloadProfilesFromStore()

        if activeProfile?.id == nextProfile.id {
            activeProfile = nextProfile
            activeShield.update(
                enabled: nextProfile.policy.adBlockEnabled,
                level: nextProfile.policy.adBlockLevel,
                customDomains: nextProfile.policy.adBlockCustomDomains
            )
            activeBlockedCount = activeShield.snapshot().blockedCount

            let loadedPassword = loadProxyPasswordSafely(forProfileId: nextProfile.id)
            activeRelay?.updateConfig(makeRelayConfig(for: nextProfile, password: loadedPassword))
            await syncWebViewExtensionsAndRulesLocked(for: nextProfile)
        }

        showToast("Đã lưu thay đổi cho \"\(nextProfile.name)\"")
    }

    public func deleteProfile(id: String) async throws {
        try await enqueueLifecycleThrowing {
            try await self.deleteProfileLocked(id: id)
        }
    }

    public func performNewIdentity(for profileId: String) async throws {
        try await enqueueLifecycleThrowing {
            try await self.performNewIdentityLocked(for: profileId)
        }
    }

    private func deleteProfileLocked(id: String) async throws {
        guard profiles.count > 1 else {
            throw ProfileSessionCoordinatorError.cannotDeleteLastProfile
        }

        let target: NyxiumProfileRecord?
        if let existing = profiles.first(where: { $0.id == id }) {
            target = existing
        } else {
            target = try store.getProfile(id: id)
        }
        guard let deletedProfile = target else {
            throw ProfileSessionCoordinatorError.profileNotFound(id)
        }

        let wasActive = (activeProfile?.id == id)
        if wasActive {
            teardownActiveRuntime()
            activeProfile = nil
        }

        try? secrets.deleteProxyPassword(forProfileId: id)
        // Atomically enqueues deletedProfile.dataStoreUuid into pending_store_deletions before deleting row.
        try store.deleteProfile(id: id)

        if let ruleStore = WKContentRuleListStore.default() {
            for identifier in Self.ruleListIdentifiers(forProfileId: id) {
                try? await ruleStore.removeContentRuleList(forIdentifier: identifier)
            }
        }

        cachedDataStores.removeValue(forKey: deletedProfile.dataStoreUuid)
        do {
            try await storeRemover(deletedProfile.dataStoreUuid)
            try? store.markStoreDeletionCompleted(deletedProfile.dataStoreUuid)
        } catch {
            // Retain uuid in pending_store_deletions for automatic cleanup by reapPendingDataStores().
        }

        reloadProfilesFromStore()
        if wasActive, let fallback = profiles.first {
            await activateProfileSession(fallback)
        }

        showToast("Đã xóa hồ sơ \"\(deletedProfile.name)\"")
    }

    private func performNewIdentityLocked(for profileId: String) async throws {
        let wasActive = (activeProfile?.id == profileId)
        if wasActive {
            teardownActiveRuntime()
        }

        let takenSeeds = Set(profiles.map(\.fingerprintSeed))
        let newSeed = ProfileValidation.generateUniqueSeed(takenSeeds: takenSeeds)
        let newUuid = UUID()

        let oldUuid = try store.rotateIdentityAtomic(
            profileId: profileId,
            newUuid: newUuid,
            newSeed: newSeed
        )

        cachedDataStores.removeValue(forKey: oldUuid)
        reloadProfilesFromStore()

        // Best-effort immediate store deletion; transient errors remain queued in `pending_store_deletions`.
        do {
            try await storeRemover(oldUuid)
            try? store.markStoreDeletionCompleted(oldUuid)
        } catch {
            // Intentionally keep `oldUuid` in `pending_store_deletions` for next launch / foreground reaper.
        }

        if wasActive, let refreshed = profiles.first(where: { $0.id == profileId }) ?? (try? store.getProfile(id: profileId)) {
            await activateProfileSession(refreshed)
        }

        showToast("Đã cấp danh tính mới và làm sạch dữ liệu phiên cũ")
    }

    // MARK: - Live Hot-Toggles, Zapper, Bookmarks & UserScripts

    public func hotToggleShield(enabled: Bool, level: AdBlockLevel, customDomains: [String]) async {
        await enqueueLifecycle {
            await self.hotToggleShieldLocked(enabled: enabled, level: level, customDomains: customDomains)
        }
    }

    private func hotToggleShieldLocked(enabled: Bool, level: AdBlockLevel, customDomains: [String]) async {
        let normalizedDomains = ProfileValidation.normalizeCustomDomains(customDomains)
        activeShield.update(enabled: enabled, level: level, customDomains: normalizedDomains)
        activeBlockedCount = activeShield.snapshot().blockedCount

        guard var profile = activeProfile else { return }
        profile.policy.adBlockEnabled = enabled
        profile.policy.adBlockLevel = level
        profile.policy.adBlockCustomDomains = normalizedDomains
        profile.updatedAt = Date()

        do {
            try store.upsertProfile(profile)
            activeProfile = profile
            replaceInProfilesList(profile)
        } catch {
            showToast("Không lưu được trạng thái Shield: \(error.localizedDescription)", isError: true)
        }

        await syncWebViewExtensionsAndRulesLocked(for: profile)
    }

    public func hotToggleIspBypass(
        dohMode: DohMode,
        customURL: String?,
        tlsFragmentEnabled: Bool,
        tlsFragmentSize: Int
    ) async {
        await enqueueLifecycle {
            await self.hotToggleIspBypassLocked(
                dohMode: dohMode,
                customURL: customURL,
                tlsFragmentEnabled: tlsFragmentEnabled,
                tlsFragmentSize: tlsFragmentSize
            )
        }
    }

    private func hotToggleIspBypassLocked(
        dohMode: DohMode,
        customURL: String?,
        tlsFragmentEnabled: Bool,
        tlsFragmentSize: Int
    ) async {
        let clampedSize = ProfilePolicyConfig.clampFragmentSize(tlsFragmentSize)
        let cleanedCustom = customURL.flatMap { raw -> String? in
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? nil : trimmed
        }

        if dohMode == .custom {
            do {
                _ = try DohWireResolver.endpointURL(
                    for: .custom,
                    customURL: cleanedCustom,
                    allowPrivateForTesting: allowPrivateTargetsForTesting
                )
            } catch {
                showToast(error.localizedDescription, isError: true)
                return
            }
        }

        guard var profile = activeProfile else { return }
        profile.policy.dohMode = dohMode
        profile.policy.dohCustomURL = cleanedCustom
        profile.policy.tlsFragmentEnabled = tlsFragmentEnabled
        profile.policy.tlsFragmentSize = clampedSize
        profile.updatedAt = Date()

        do {
            try store.upsertProfile(profile)
            activeProfile = profile
            replaceInProfilesList(profile)
        } catch {
            showToast("Không lưu được cấu hình vượt chặn: \(error.localizedDescription)", isError: true)
            return
        }

        let loadedPassword = loadProxyPasswordSafely(forProfileId: profile.id)
        activeRelay?.updateConfig(makeRelayConfig(for: profile, password: loadedPassword))
    }

    public func hotTogglePrivacyPolicies(
        stripTrackingParams: Bool,
        cnameUncloakEnabled: Bool,
        blockCookieBanners: Bool,
        httpsOnlyMode: Bool
    ) async {
        await enqueueLifecycle {
            await self.hotTogglePrivacyPoliciesLocked(
                stripTrackingParams: stripTrackingParams,
                cnameUncloakEnabled: cnameUncloakEnabled,
                blockCookieBanners: blockCookieBanners,
                httpsOnlyMode: httpsOnlyMode
            )
        }
    }

    private func hotTogglePrivacyPoliciesLocked(
        stripTrackingParams: Bool,
        cnameUncloakEnabled: Bool,
        blockCookieBanners: Bool,
        httpsOnlyMode: Bool
    ) async {
        guard var profile = activeProfile else { return }
        profile.policy.stripTrackingParams = stripTrackingParams
        profile.policy.cnameUncloakEnabled = cnameUncloakEnabled
        profile.policy.blockCookieBanners = blockCookieBanners
        profile.policy.httpsOnlyMode = httpsOnlyMode
        profile.updatedAt = Date()

        do {
            try store.upsertProfile(profile)
            activeProfile = profile
            replaceInProfilesList(profile)
        } catch {
            showToast("Không lưu được tùy chọn quyền riêng tư: \(error.localizedDescription)", isError: true)
            return
        }

        let loadedPassword = loadProxyPasswordSafely(forProfileId: profile.id)
        activeRelay?.updateConfig(makeRelayConfig(for: profile, password: loadedPassword))
        await syncWebViewExtensionsAndRulesLocked(for: profile)
    }

    public func setElementZapperActive(_ active: Bool) async {
        await enqueueLifecycle {
            self.isElementZapperActive = active
            await self.zapperController.setPickerActive(active, on: self.activeTab?.webView)
        }
    }

    public func listZapperRules(for profileId: String) -> [ZapperRule] {
        (try? store.loadAllZapperRules(profileId: profileId)) ?? []
    }

    public func addZapperRule(_ rule: ZapperRule) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.addZapperRule(rule)
            if let active = self.activeProfile, active.id == rule.profileId {
                await self.syncWebViewExtensionsAndRulesLocked(for: active)
            }
        }
    }

    public func deleteZapperRule(profileId: String, id: String) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.deleteZapperRule(profileId: profileId, id: id)
            if let active = self.activeProfile, active.id == profileId {
                await self.syncWebViewExtensionsAndRulesLocked(for: active)
            }
        }
    }

    public func clearZapperRules(for profileId: String) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.clearZapperRules(profileId: profileId)
            if let active = self.activeProfile, active.id == profileId {
                await self.syncWebViewExtensionsAndRulesLocked(for: active)
            }
        }
    }

    public func listUserScripts(for profileId: String) -> [ProfileUserScript] {
        (try? store.loadAllUserScripts(profileId: profileId)) ?? []
    }

    public func upsertUserScript(_ script: ProfileUserScript) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.upsertUserScript(script)
            if let active = self.activeProfile, active.id == script.profileId {
                await self.syncWebViewExtensionsAndRulesLocked(for: active)
            }
        }
    }

    public func deleteUserScript(profileId: String, id: String) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.deleteUserScript(profileId: profileId, id: id)
            if let active = self.activeProfile, active.id == profileId {
                await self.syncWebViewExtensionsAndRulesLocked(for: active)
            }
        }
    }

    public func listBookmarks(for profileId: String) -> [ProfileBookmark] {
        let fromTable = (try? store.loadAllBookmarks(profileId: profileId)) ?? []
        if !fromTable.isEmpty {
            return fromTable
        }
        return profiles.first(where: { $0.id == profileId })?.bookmarks ?? []
    }

    public func upsertBookmark(profileId: String, bookmark: ProfileBookmark) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.upsertBookmark(profileId: profileId, bookmark: bookmark)
            self.syncBookmarksIntoProfileRecordLocked(profileId: profileId)
        }
    }

    public func deleteBookmark(profileId: String, id: UUID) async throws {
        try await enqueueLifecycleThrowing {
            try self.store.deleteBookmark(profileId: profileId, id: id)
            self.syncBookmarksIntoProfileRecordLocked(profileId: profileId)
        }
    }

    public func duplicateProxyHostPorts() -> Set<String> {
        var counts: [String: Int] = [:]
        for profile in profiles {
            guard let proxy = profile.proxy else { continue }
            let host = UpstreamDialer.cleanHost(proxy.host).lowercased()
            let key = host.contains(":") ? "[\(host)]:\(proxy.port)" : "\(host):\(proxy.port)"
            counts[key, default: 0] += 1
        }
        return Set(counts.compactMap { $0.value > 1 ? $0.key : nil })
    }

    public func activeWebsiteDataStore() -> WKWebsiteDataStore? {
        guard let activeProfile else { return nil }
        return resolvedDataStore(for: activeProfile.dataStoreUuid)
    }

    public func websiteDataStore(for profile: NyxiumProfileRecord) -> WKWebsiteDataStore {
        resolvedDataStore(for: profile.dataStoreUuid)
    }

    public static func proxyHostPortKey(for proxy: ProfileProxyConfig) -> String {
        let host = UpstreamDialer.cleanHost(proxy.host).lowercased()
        return host.contains(":") ? "[\(host)]:\(proxy.port)" : "\(host):\(proxy.port)"
    }

    @discardableResult
    public func importNyxPackPayload(_ payload: NyxPackPayload) async throws -> NyxiumProfileRecord {
        try await enqueueLifecycleThrowing {
            try await self.importNyxPackPayloadLocked(payload)
        }
    }

    private func importNyxPackPayloadLocked(_ payload: NyxPackPayload) async throws -> NyxiumProfileRecord {
        let takenIds = Set(profiles.map(\.id))
        let requestedId = payload.profile.id
        let finalId: String
        if ProfileValidation.isValidProfileId(requestedId)
            && !profiles.contains(where: { $0.id.caseInsensitiveCompare(requestedId) == .orderedSame }) {
            finalId = requestedId
        } else {
            finalId = ProfileValidation.generateSafeProfileId(takenIds: takenIds)
        }

        if let proxy = payload.profile.proxy, !allowPrivateTargetsForTesting {
            if NyxiumCoreBridge.isLocalhostDomain(proxy.host) || NyxiumCoreBridge.isForbiddenIP(proxy.host) {
                throw ProxyStringParserError.ssrfBlocked(proxy.host)
            }
        }

        let takenSeeds = Set(profiles.map(\.fingerprintSeed))
        let finalSeed = takenSeeds.contains(payload.profile.fingerprintSeed)
            ? ProfileValidation.generateUniqueSeed(takenSeeds: takenSeeds)
            : payload.profile.fingerprintSeed

        let newDataStoreUuid = UUID()
        let now = Date()
        let record = NyxiumProfileRecord(
            id: finalId,
            name: payload.profile.name,
            customNo: payload.profile.customNo,
            group: payload.profile.group,
            dataStoreUuid: newDataStoreUuid,
            fingerprintSeed: finalSeed,
            locale: payload.profile.locale,
            desktopMode: payload.profile.desktopMode,
            proxy: payload.profile.proxy,
            policy: payload.profile.policy,
            createdAt: now,
            updatedAt: now,
            notes: payload.profile.notes,
            requireBiometricLock: payload.profile.requireBiometricLock,
            bookmarks: payload.bookmarks
        )

        var wrotePassword = false
        if record.proxy != nil, let pw = payload.proxyPassword, !pw.isEmpty {
            do {
                try secrets.saveProxyPassword(pw, forProfileId: record.id)
                wrotePassword = true
            } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
                showToast(kcError.localizedDescription, isError: true)
                throw kcError
            }
        }

        let scopedScripts = payload.userScripts.map { script in
            ProfileUserScript(
                id: Self.scopedChildId(profileId: record.id, itemId: script.id),
                profileId: record.id,
                name: script.name,
                matchPattern: script.matchPattern,
                source: script.source,
                runAt: script.runAt,
                enabled: script.enabled,
                updatedAt: script.updatedAt
            )
        }
        let scopedZapperRules = payload.zapperRules.map { rule in
            ZapperRule(
                id: Self.scopedChildId(profileId: record.id, itemId: rule.id),
                profileId: record.id,
                hostPattern: rule.hostPattern,
                selector: rule.selector,
                createdAt: rule.createdAt
            )
        }

        do {
            try store.importProfileBundleAtomic(
                profile: record,
                bookmarks: payload.bookmarks,
                userScripts: scopedScripts,
                zapperRules: scopedZapperRules
            )
        } catch {
            if wrotePassword {
                try? secrets.deleteProxyPassword(forProfileId: record.id)
            }
            throw error
        }

        if !payload.cookies.isEmpty {
            let dataStore = resolvedDataStore(for: newDataStoreUuid)
            _ = await CookieStoreBridge.applyCookies(payload.cookies, into: dataStore)
        }

        reloadProfilesFromStore()
        showToast("Đã nhập hồ sơ \"\(record.name)\"")
        return record
    }

    private static func scopedChildId(profileId: String, itemId: String) -> String {
        let combined = "\(profileId)_\(itemId)"
        if combined.count <= 128 {
            return combined
        }
        let hashHex = String(format: "%08x", NyxiumCoreBridge.fnv1a32NonZero(combined))
        let prefixProfile = String(profileId.prefix(40))
        let suffixItem = String(itemId.suffix(70))
        return "\(prefixProfile)_\(hashHex)_\(suffixItem)"
    }

    public func exportCookies(for profile: NyxiumProfileRecord, format: CookieExportFormat) async throws -> String {
        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        return try await CookieStoreBridge.exportCookies(from: dataStore, format: format)
    }

    @discardableResult
    public func importCookies(
        _ rawText: String,
        format: CookieExportFormat,
        for profile: NyxiumProfileRecord
    ) async throws -> Int {
        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        return try await CookieStoreBridge.importCookies(rawText, format: format, into: dataStore)
    }

    public func extractActiveReaderArticle() async -> ReaderArticle? {
        guard let webView = activeTab?.webView else { return nil }
        return await ReaderModeEngine.extract(from: webView)
    }

    public func copyCleanActiveLink() -> (urlString: String, strippedCount: Int)? {
        guard let raw = activeTab?.urlString, !raw.isEmpty else { return nil }
        let res = UrlSanitizer.sanitizeString(raw, upgradeHttps: false)
        UIPasteboard.general.string = res.urlString
        if res.strippedCount > 0 {
            showToast("Đã sao chép link sạch (-\(res.strippedCount) tham số theo dõi)")
        } else {
            showToast("Đã sao chép liên kết")
        }
        return (res.urlString, res.strippedCount)
    }

    private func handleZapperPicked(host: String, selector: String) async {
        await enqueueLifecycle {
            self.isElementZapperActive = false
            guard let profile = self.activeProfile else { return }
            let rule = ZapperRule(
                profileId: profile.id,
                hostPattern: host,
                selector: selector
            )
            do {
                try self.store.addZapperRule(rule)
                await self.syncWebViewExtensionsAndRulesLocked(for: profile)
                self.showToast("Đã ẩn phần tử trên \(host)")
            } catch {
                self.showToast("Không lưu được luật Zapper: \(error.localizedDescription)", isError: true)
            }
        }
    }

    private func syncBookmarksIntoProfileRecordLocked(profileId: String) {
        guard var target = profiles.first(where: { $0.id == profileId }) ?? (try? store.getProfile(id: profileId)) else {
            return
        }
        target.bookmarks = (try? store.loadAllBookmarks(profileId: profileId)) ?? []
        target.updatedAt = Date()
        try? store.upsertProfile(target)
        replaceInProfilesList(target)
        if activeProfile?.id == profileId {
            activeProfile = target
        }
    }

    // MARK: - WKWebView Configuration & Registration

    public func webConfiguration(for profile: NyxiumProfileRecord) async -> WKWebViewConfiguration {
        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        if activeProfile?.id == profile.id {
            if let port = activeRelayPort,
               relayBlockedErrorMessage == nil,
               let nwPort = NWEndpoint.Port(rawValue: port) {
                let endpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)
                dataStore.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: endpoint)]
            } else {
                Self.applyFailClosedProxyConfig(to: dataStore)
            }
        }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = dataStore
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.preferredContentMode = profile.desktopMode ? .desktop : .recommended
        config.preferences.javaScriptCanOpenWindowsAutomatically = (profile.policy.popupMode == .allow)

        let userContentController = WKUserContentController()
        await applyExtensionsAndRules(to: userContentController, for: profile)
        config.userContentController = userContentController
        return config
    }

    public func syncWebViewExtensionsAndRules(for profile: NyxiumProfileRecord) async {
        await enqueueLifecycle {
            await self.syncWebViewExtensionsAndRulesLocked(for: profile)
        }
    }

    public func registerWebView(_ webView: WKWebView, for tabId: UUID) {
        retainedWebViews[tabId] = webView
        if let tab = tabs.first(where: { $0.id == tabId }) {
            tab.webView = webView
        }
    }

    public func showToast(_ message: String, isError: Bool = false) {
        toastDismissTask?.cancel()
        toastMessage = message
        toastIsError = isError

        toastDismissTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            guard !Task.isCancelled, let self else { return }
            self.toastMessage = nil
        }
    }

    /// Reaps any `WKWebsiteDataStore` identifiers queued in `pending_store_deletions` from interrupted `New Identity` runs.
    public func reapPendingDataStores() async {
        await enqueueLifecycle {
            await self.reapPendingDataStoresLocked()
        }
    }

    private func reapPendingDataStoresLocked() async {
        guard let pending = try? store.listPendingStoreDeletions(), !pending.isEmpty else {
            return
        }
        for uuid in pending {
            cachedDataStores.removeValue(forKey: uuid)
            do {
                try await storeRemover(uuid)
                try? store.markStoreDeletionCompleted(uuid)
            } catch {
                // Keep queued until next launch/foreground when WebKit releases its lock.
            }
        }
    }

    // MARK: - Private Session & Relay Helpers

    private final class WeakRelayRef: @unchecked Sendable {
        private struct Box: @unchecked Sendable {
            weak var value: LoopbackRelayServer?
        }

        private let lock = OSAllocatedUnfairLock<Box>(initialState: Box())

        var relay: LoopbackRelayServer? {
            get { lock.withLock { $0.value } }
            set { lock.withLock { $0.value = newValue } }
        }
    }

    private func enqueueLifecycle(_ operation: @MainActor @escaping () async -> Void) async {
        let previous = lifecycleQueueTail
        let opTask = Task { @MainActor in
            _ = await previous?.result
            await operation()
        }
        lifecycleQueueTail = opTask
        await opTask.value
    }

    private func enqueueLifecycleReturning<T: Sendable>(
        _ operation: @MainActor @escaping () async -> T
    ) async -> T {
        let previous = lifecycleQueueTail
        let opTask = Task<T, Never> { @MainActor in
            _ = await previous?.result
            return await operation()
        }
        lifecycleQueueTail = Task { @MainActor in
            _ = await opTask.result
        }
        return await opTask.value
    }

    private func enqueueLifecycleThrowing<T: Sendable>(
        _ operation: @MainActor @escaping () async throws -> T
    ) async throws -> T {
        let previous = lifecycleQueueTail
        let opTask = Task<T, Error> { @MainActor in
            _ = await previous?.result
            return try await operation()
        }
        lifecycleQueueTail = Task { @MainActor in
            _ = await opTask.result
        }
        return try await opTask.value
    }

    private func makeRelayServer(for profile: NyxiumProfileRecord, password: String?) -> LoopbackRelayServer {
        let relayConfig = makeRelayConfig(for: profile, password: password)
        let relayRef = WeakRelayRef()
        let relay = LoopbackRelayServer(
            shield: activeShield,
            dohResolver: dohResolver,
            config: relayConfig,
            allowPrivateTargetsForTesting: allowPrivateTargetsForTesting,
            onBlockedCountChanged: { [weak self, relayRef] newCount in
                Task { @MainActor [weak self, relayRef] in
                    guard let self,
                          let emittingRelay = relayRef.relay,
                          let currentRelay = self.activeRelay,
                          ObjectIdentifier(currentRelay) == ObjectIdentifier(emittingRelay) else {
                        return
                    }
                    self.activeBlockedCount = newCount
                }
            }
        )
        relayRef.relay = relay
        return relay
    }

    private func activateProfileSession(_ profile: NyxiumProfileRecord) async {
        activeRelay?.stop()
        activeRelay = nil
        activeRelayPort = nil
        relayBlockedErrorMessage = nil

        userDefaults.set(profile.id, forKey: Self.activeProfileDefaultsKey)

        activeShield.resetStats()
        activeShield.update(
            enabled: profile.policy.adBlockEnabled,
            level: profile.policy.adBlockLevel,
            customDomains: profile.policy.adBlockCustomDomains
        )
        activeBlockedCount = 0

        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        Self.applyFailClosedProxyConfig(to: dataStore)

        let storedTabs = (try? store.loadTabs(profileId: profile.id)) ?? []
        let loadedTabs = buildTabModels(for: profile, storedTabs: storedTabs)

        if latestScenePhase == .background {
            activeProfile = profile
            tabs = loadedTabs
            activeTabId = tabs.first?.id
            scheduleTabPersistence()
            return
        }

        let password = loadProxyPasswordSafely(forProfileId: profile.id)
        let relay = makeRelayServer(for: profile, password: password)

        do {
            let port = try await relayStarter(relay, lastSuspendedPort)
            if latestScenePhase == .background {
                relay.stop()
                activeRelay = nil
                activeRelayPort = nil
                activeProfile = profile
                tabs = loadedTabs
                activeTabId = tabs.first?.id
                scheduleTabPersistence()
                return
            }

            guard let nwPort = NWEndpoint.Port(rawValue: port) else {
                throw LoopbackRelayError.portUnavailable
            }

            let endpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: nwPort)
            dataStore.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: endpoint)]

            activeRelay = relay
            activeRelayPort = port
            lastSuspendedPort = port
            relayBlockedErrorMessage = nil
        } catch {
            relay.stop()
            activeRelay = nil
            activeRelayPort = nil
            Self.applyFailClosedProxyConfig(to: dataStore)
            clearTabWebViews()

            let blockedMessage = ProfileSessionCoordinatorError.relayStartupFailed(error.localizedDescription).localizedDescription
            relayBlockedErrorMessage = blockedMessage
            showToast(blockedMessage, isError: true)
        }

        activeProfile = profile
        tabs = loadedTabs
        activeTabId = tabs.first?.id
        scheduleTabPersistence()
    }

    private func rebindActiveRelayAfterForegroundIfNeeded(forceRestart: Bool = false) async {
        guard latestScenePhase != .background else { return }
        guard let profile = activeProfile else { return }
        if !forceRestart, let existing = activeRelay, existing.isRunning, relayBlockedErrorMessage == nil {
            return
        }

        if forceRestart {
            activeRelay?.stop()
            activeRelay = nil
            activeRelayPort = nil
        }

        let password = loadProxyPasswordSafely(forProfileId: profile.id)
        let relayConfig = makeRelayConfig(for: profile, password: password)
        let relay: LoopbackRelayServer
        if !forceRestart, let existing = activeRelay {
            existing.updateConfig(relayConfig)
            relay = existing
        } else {
            relay = makeRelayServer(for: profile, password: password)
        }

        let previousPort = lastSuspendedPort
        let reboundPort: UInt16
        do {
            reboundPort = try await relayStarter(relay, previousPort)
        } catch {
            relay.stop()
            activeRelay = nil
            activeRelayPort = nil
            let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
            Self.applyFailClosedProxyConfig(to: dataStore)
            snapshotAndClearTabWebViews()

            let blockedMessage = ProfileSessionCoordinatorError.relayStartupFailed(error.localizedDescription).localizedDescription
            relayBlockedErrorMessage = blockedMessage
            showToast(blockedMessage, isError: true)
            return
        }

        if latestScenePhase == .background {
            relay.stop()
            activeRelayPort = nil
            let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
            Self.applyFailClosedProxyConfig(to: dataStore)
            return
        }

        guard let nwPort = NWEndpoint.Port(rawValue: reboundPort) else {
            relay.stop()
            activeRelay = nil
            activeRelayPort = nil
            let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
            Self.applyFailClosedProxyConfig(to: dataStore)
            snapshotAndClearTabWebViews()

            let blockedMessage = ProfileSessionCoordinatorError.relayStartupFailed("Port invalid").localizedDescription
            relayBlockedErrorMessage = blockedMessage
            showToast(blockedMessage, isError: true)
            return
        }

        activeRelay = relay
        activeRelayPort = reboundPort
        lastSuspendedPort = reboundPort
        relayBlockedErrorMessage = nil

        let dataStore = resolvedDataStore(for: profile.dataStoreUuid)
        dataStore.proxyConfigurations = [
            ProxyConfiguration(httpCONNECTProxy: .hostPort(host: .ipv4(.loopback), port: nwPort))
        ]

        // If the OS reassigned a different loopback port, recreate open WKWebViews so their
        // network process picks up the new `proxyConfigurations` while preserving `interactionState`.
        // Defer loading fallback URLs until `NyxiumWebViewContainer.attach` installs delegates & KVO.
        if let previousPort, reboundPort != previousPort {
            let freshConfig = await webConfiguration(for: profile)
            for tab in tabs {
                let savedState = (tab.webView?.interactionState as? Data) ?? tab.interactionStateData
                tab.interactionStateData = savedState
                tab.webView?.stopLoading()
                tab.webView?.removeFromSuperview()

                let newWebView = WKWebView(frame: .zero, configuration: freshConfig)
                newWebView.isOpaque = true
                newWebView.backgroundColor = UIColor(NyxiumTheme.bg)
                newWebView.configuration.defaultWebpagePreferences.preferredContentMode = tab.desktopMode ? .desktop : .recommended

                let restored = Self.restoreInteractionState(savedState, into: newWebView)
                tab.needsDeferredReloadAfterRebind = !restored

                retainedWebViews[tab.id] = newWebView
                tab.webView = newWebView
            }
            await persistCurrentTabs()
        }
    }

    public static func restoreInteractionState(_ stateData: Data?, into webView: WKWebView) -> Bool {
        guard let stateData, !stateData.isEmpty else {
            return false
        }
        webView.interactionState = stateData
        let currentURL = webView.url?.absoluteString ?? ""
        let hasValidURL = !currentURL.isEmpty && currentURL != "about:blank"
        let hasHistoryItem = webView.backForwardList.currentItem != nil
        return hasValidURL || hasHistoryItem || webView.isLoading
    }

    private func buildTabModels(
        for profile: NyxiumProfileRecord,
        storedTabs: [ProfileTabRecord]
    ) -> [BrowserTabModel] {
        if storedTabs.isEmpty {
            return [
                BrowserTabModel(
                    profileId: profile.id,
                    urlString: Self.defaultHomepage,
                    title: "Trang mới",
                    desktopMode: profile.desktopMode
                )
            ]
        }
        return storedTabs.map { record in
            BrowserTabModel(
                id: record.id,
                profileId: record.profileId,
                urlString: record.urlString,
                title: record.title,
                desktopMode: profile.desktopMode,
                interactionStateData: record.interactionState,
                updatedAt: record.updatedAt
            )
        }
    }

    private func clearTabWebViews() {
        for tab in tabs {
            tab.webView?.stopLoading()
            tab.webView?.removeFromSuperview()
            tab.webView = nil
        }
        retainedWebViews.removeAll()
    }

    private func snapshotAndClearTabWebViews() {
        for tab in tabs {
            if let state = tab.webView?.interactionState as? Data, !state.isEmpty {
                tab.interactionStateData = state
            }
            tab.webView?.stopLoading()
            tab.webView?.removeFromSuperview()
            tab.webView = nil
        }
        retainedWebViews.removeAll()
    }

    private static func applyFailClosedProxyConfig(to dataStore: WKWebsiteDataStore) {
        if let deadPort = NWEndpoint.Port(rawValue: 1) {
            let deadEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: deadPort)
            dataStore.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: deadEndpoint)]
        }
    }

    private func teardownActiveRuntime() {
        clearTabWebViews()
        tabs.removeAll()
        activeTabId = nil

        activeRelay?.stop()
        activeRelay = nil
        activeRelayPort = nil
        relayBlockedErrorMessage = nil
    }

    private func resolvedDataStore(for uuid: UUID) -> WKWebsiteDataStore {
        if let existing = cachedDataStores[uuid] {
            return existing
        }
        let store = WKWebsiteDataStore(forIdentifier: uuid)
        cachedDataStores[uuid] = store
        return store
    }

    private func makeRelayConfig(for profile: NyxiumProfileRecord, password: String?) -> RelayRuntimeConfig {
        RelayRuntimeConfig(
            upstream: profile.proxy,
            upstreamPassword: password,
            dohMode: profile.policy.dohMode,
            dohCustomURL: profile.policy.dohCustomURL,
            tlsFragmentEnabled: profile.policy.tlsFragmentEnabled,
            tlsFragmentSize: profile.policy.tlsFragmentSize,
            stripTrackingParams: profile.policy.stripTrackingParams,
            cnameUncloakEnabled: profile.policy.cnameUncloakEnabled
        )
    }

    private func loadProxyPasswordSafely(forProfileId profileId: String) -> String? {
        do {
            return try secrets.loadProxyPassword(forProfileId: profileId)
        } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
            showToast(kcError.localizedDescription, isError: true)
            return nil
        } catch {
            return nil
        }
    }

    private static func ruleListIdentifiers(forProfileId profileId: String) -> [String] {
        [
            "nyxium-cosmetic-\(profileId)-standard",
            "nyxium-cosmetic-\(profileId)-strict",
            "nyxium-cookie-consent-\(profileId)",
        ]
    }

    private func compileCosmeticRuleList(for profile: NyxiumProfileRecord) async -> WKContentRuleList? {
        guard profile.policy.adBlockEnabled, let ruleStore = WKContentRuleListStore.default() else {
            return nil
        }
        let json = activeShield.compileCosmeticRuleListJSON()
        guard json != "[]" else { return nil }
        let identifier = "nyxium-cosmetic-\(profile.id)-\(profile.policy.adBlockLevel.rawValue)"
        return try? await ruleStore.compileContentRuleList(
            forIdentifier: identifier,
            encodedContentRuleList: json
        )
    }

    private func compileCookieConsentRuleList(for profile: NyxiumProfileRecord) async -> WKContentRuleList? {
        guard profile.policy.blockCookieBanners, let ruleStore = WKContentRuleListStore.default() else {
            return nil
        }
        let json = CookieConsentRules.compileRuleListJSON(enabled: true)
        guard json != "[]" else { return nil }
        let identifier = "nyxium-cookie-consent-\(profile.id)"
        return try? await ruleStore.compileContentRuleList(
            forIdentifier: identifier,
            encodedContentRuleList: json
        )
    }

    private func applyExtensionsAndRules(
        to ucc: WKUserContentController,
        for profile: NyxiumProfileRecord
    ) async {
        // Compile async content rule lists sequentially on @MainActor so non-Sendable WKContentRuleList stays actor-bound.
        let cosmeticRuleList = await compileCosmeticRuleList(for: profile)
        let cookieConsentRuleList = await compileCookieConsentRuleList(for: profile)

        let zapperRules = (try? store.loadAllZapperRules(profileId: profile.id)) ?? []
        let userScripts = (try? store.loadAllUserScripts(profileId: profile.id)) ?? []

        ucc.removeAllContentRuleLists()
        if let cosmeticRuleList {
            ucc.add(cosmeticRuleList)
        }
        if let cookieConsentRuleList {
            ucc.add(cookieConsentRuleList)
        }

        ucc.removeAllUserScripts()
        if profile.policy.webrtcRelayGuardEnabled {
            ucc.addUserScript(WebRtcGuardScript.relayOnlyUserScript())
        }
        if let zapperScript = ElementZapperController.applyRulesUserScript(rules: zapperRules) {
            ucc.addUserScript(zapperScript)
        }
        for userScript in UserScriptEngine.allEnabledUserScripts(from: userScripts) {
            ucc.addUserScript(userScript)
        }

        ucc.removeScriptMessageHandler(forName: ElementZapperController.messageHandlerName)
        ucc.add(zapperController.makeMessageProxy(), name: ElementZapperController.messageHandlerName)
    }

    private func syncWebViewExtensionsAndRulesLocked(for profile: NyxiumProfileRecord) async {
        for tab in tabs {
            guard let webView = tab.webView ?? retainedWebViews[tab.id] else { continue }
            await applyExtensionsAndRules(to: webView.configuration.userContentController, for: profile)
            webView.configuration.preferences.javaScriptCanOpenWindowsAutomatically = (profile.policy.popupMode == .allow)
        }
    }

    private func resolveNavigationInput(_ rawInput: String) -> URL? {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let lower = trimmed.lowercased()
        let candidateString: String
        if lower.hasPrefix("http://") || lower.hasPrefix("https://") {
            candidateString = trimmed
        } else if lower.contains("://") {
            let decision = NyxiumCoreBridge.validateDestinationURL(trimmed, allowPrivate: allowPrivateTargetsForTesting)
            if !decision.allowed {
                showToast("URL không hợp lệ hoặc bị chặn bởi chính sách SSRF.", isError: true)
                return nil
            }
            candidateString = trimmed
        } else if !trimmed.contains(" "), trimmed.contains(".") {
            candidateString = "https://\(trimmed)"
        } else {
            var components = URLComponents(string: "https://www.google.com/search")
            components?.queryItems = [URLQueryItem(name: "q", value: trimmed)]
            return components?.url
        }

        let decision = NyxiumCoreBridge.validateDestinationURL(candidateString, allowPrivate: allowPrivateTargetsForTesting)
        guard decision.allowed else {
            showToast("Địa chỉ bị chặn bởi chính sách bảo mật SSRF (\(decision.reason)).", isError: true)
            return nil
        }
        return URL(string: candidateString)
    }

    private func reloadProfilesFromStore() {
        var collected: [NyxiumProfileRecord] = []
        var offset = 0
        let pageSize = ProfileSQLiteStore.maxPageLimit

        while true {
            do {
                let page = try store.listProfilesPage(limit: pageSize, offset: offset)
                if page.rawRowCount == 0 {
                    break
                }
                collected.append(contentsOf: page.profiles)
                if page.rawRowCount < pageSize {
                    break
                }
                offset += page.rawRowCount
                if offset > 5000 {
                    break
                }
            } catch {
                Self.logger.error("[ProfileSessionCoordinator] Failed to reload profiles page [offset=\(offset)] | error=\(error.localizedDescription, privacy: .public)")
                break
            }
        }
        profiles = collected
    }

    private func replaceInProfilesList(_ updated: NyxiumProfileRecord) {
        if let idx = profiles.firstIndex(where: { $0.id == updated.id }) {
            profiles[idx] = updated
        }
    }

    private func scheduleTabPersistence() {
        guard let profileId = activeProfile?.id else { return }
        let snapshotRecords = makeTabRecords(for: profileId)
        try? store.saveTabs(profileId: profileId, tabs: snapshotRecords)
    }

    private func persistCurrentTabs() async {
        guard let profileId = activeProfile?.id else { return }
        for tab in tabs {
            if let state = tab.webView?.interactionState as? Data {
                tab.interactionStateData = state
            }
        }
        let snapshotRecords = makeTabRecords(for: profileId)
        try? store.saveTabs(profileId: profileId, tabs: snapshotRecords)
    }

    private func makeTabRecords(for profileId: String) -> [ProfileTabRecord] {
        tabs.enumerated().map { index, tab in
            ProfileTabRecord(
                id: tab.id,
                profileId: profileId,
                urlString: tab.urlString,
                title: tab.title,
                position: index,
                interactionState: tab.interactionStateData,
                updatedAt: tab.updatedAt
            )
        }
    }

    private static func makeDefaultStore() -> ProfileSQLiteStore {
        do {
            return try ProfileSQLiteStore()
        } catch {
            logger.error("[ProfileSessionCoordinator] Primary SQLite store init failed, falling back to temp | error=\(error.localizedDescription, privacy: .public)")
        }
        let fallbackURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium_fallback.sqlite", isDirectory: false)
        do {
            return try ProfileSQLiteStore(databaseURL: fallbackURL)
        } catch {
            preconditionFailure("Unable to initialize ProfileSQLiteStore: \(error)")
        }
    }
}
