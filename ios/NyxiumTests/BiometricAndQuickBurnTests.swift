import Foundation
import os
import SwiftUI
import WebKit
import XCTest
@testable import Nyxium

final class BiometricAndQuickBurnTests: XCTestCase {
    private struct Harness {
        let tempDir: URL
        let store: ProfileSQLiteStore
        let secrets: MockBioSecretStore
        let defaults: UserDefaults
        let suiteName: String

        func cleanup() {
            store.close()
            defaults.removePersistentDomain(forName: suiteName)
            try? FileManager.default.removeItem(at: tempDir)
        }
    }

    private func makeHarness() throws -> Harness {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-bio-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let store = try ProfileSQLiteStore(databaseURL: tempDir.appendingPathComponent("profiles.sqlite"))
        let suiteName = "com.nyxium.bio.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        return Harness(
            tempDir: tempDir,
            store: store,
            secrets: MockBioSecretStore(),
            defaults: defaults,
            suiteName: suiteName
        )
    }

    @MainActor
    func testLockedProfileSwitchDeniesOnRejectionAndActivatesOnSuccess() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let mockBio = MockBiometricAuthenticator(canEvaluateResult: true, outcome: .success(false))
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: harness.tempDir.appendingPathComponent(".install_marker"),
            userDefaults: harness.defaults,
            biometricAuth: mockBio
        )

        await coordinator.bootstrap()
        let initialId = try XCTUnwrap(coordinator.activeProfile?.id)

        let lockedProfile = NyxiumProfileRecord(
            id: "locked_vip",
            name: "Locked VIP",
            fingerprintSeed: 112233,
            requireBiometricLock: true
        )
        try await coordinator.createProfile(lockedProfile, proxyPassword: nil)

        // 1. Rejection leaves initial profile & relay completely untouched.
        await coordinator.switchProfile(to: lockedProfile.id)
        XCTAssertEqual(mockBio.callCount, 1)
        XCTAssertEqual(coordinator.activeProfile?.id, initialId)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)

        // 2. Thrown biometric error also denies switch safely.
        mockBio.setOutcome(.failure(BiometricAuthError.cancelled))
        await coordinator.switchProfile(to: lockedProfile.id)
        XCTAssertEqual(mockBio.callCount, 2)
        XCTAssertEqual(coordinator.activeProfile?.id, initialId)

        // 3. Acceptance switches cleanly into the locked profile.
        mockBio.setOutcome(.success(true))
        await coordinator.switchProfile(to: lockedProfile.id)
        XCTAssertEqual(mockBio.callCount, 3)
        XCTAssertEqual(coordinator.activeProfile?.id, lockedProfile.id)
    }

    @MainActor
    func testPrivacyCurtainMasksBackgroundAndUnlocksViaBiometricAuthenticator() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let mockBio = MockBiometricAuthenticator(canEvaluateResult: true, outcome: .failure(BiometricAuthError.failed("Mismatch")))
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: harness.tempDir.appendingPathComponent(".install_marker"),
            userDefaults: harness.defaults,
            biometricAuth: mockBio
        )

        await coordinator.bootstrap()
        XCTAssertFalse(coordinator.isPrivacyCurtainVisible)
        XCTAssertFalse(coordinator.isAppLocked)

        // Enable global Face ID lock
        coordinator.appBiometricLockEnabled = true

        // Transitioning to .inactive masks curtain immediately
        await coordinator.handleScenePhaseChange(.inactive)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)

        // Returning to .active while unlocked clears curtain
        await coordinator.handleScenePhaseChange(.active)
        XCTAssertFalse(coordinator.isPrivacyCurtainVisible)

        // Entering .background locks app and enforces curtain even after returning .active
        await coordinator.handleScenePhaseChange(.background)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)
        XCTAssertTrue(coordinator.isAppLocked)

        await coordinator.handleScenePhaseChange(.active)
        XCTAssertTrue(coordinator.isAppLocked)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)

        // Failed unlock keeps curtain raised
        let rejected = await coordinator.unlockApp()
        XCTAssertFalse(rejected)
        XCTAssertTrue(coordinator.isAppLocked)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)
        XCTAssertNotNil(coordinator.biometricErrorMessage)

        // Successful unlock dismisses curtain
        mockBio.setOutcome(.success(true))
        let unlocked = await coordinator.unlockApp()
        XCTAssertTrue(unlocked)
        XCTAssertFalse(coordinator.isAppLocked)
        XCTAssertFalse(coordinator.isPrivacyCurtainVisible)
        XCTAssertNil(coordinator.biometricErrorMessage)
    }

    @MainActor
    func testQuickBurnClearsSessionDataAndTabsWhilePreservingIdentityAndKeychain() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let cleanedStoreIds = OSAllocatedUnfairLock(initialState: [UUID?]())
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: harness.tempDir.appendingPathComponent(".install_marker"),
            userDefaults: harness.defaults,
            biometricAuth: MockBiometricAuthenticator(),
            dataStoreCleaner: { dataStore in
                let storeId = dataStore.identifier
                cleanedStoreIds.withLock { $0.append(storeId) }
            }
        )

        await coordinator.bootstrap()
        let proxy = ProfileProxyConfig(proxyProtocol: .socks5, host: "45.33.32.156", port: 1080, username: "u")
        let profile = NyxiumProfileRecord(
            id: "quick_burn_prof",
            name: "Burn Target",
            fingerprintSeed: 445566,
            proxy: proxy,
            policy: .defaultPolicy(for: proxy)
        )
        try await coordinator.createProfile(profile, proxyPassword: "keep-my-password")
        await coordinator.switchProfile(to: profile.id)

        let originalUuid = try XCTUnwrap(coordinator.activeProfile?.dataStoreUuid)
        let originalSeed = try XCTUnwrap(coordinator.activeProfile?.fingerprintSeed)
        coordinator.openNewTab(urlString: "https://example.org/private")
        coordinator.openNewTab(urlString: "https://example.net/account")
        XCTAssertEqual(coordinator.tabs.count, 3)

        try await coordinator.quickBurnActiveProfile()

        XCTAssertEqual(cleanedStoreIds.withLock { $0 }, [originalUuid])
        XCTAssertEqual(coordinator.tabs.count, 1)
        XCTAssertEqual(coordinator.tabs.first?.urlString, "https://www.google.com")
        XCTAssertEqual(coordinator.activeProfile?.id, profile.id)
        XCTAssertEqual(coordinator.activeProfile?.dataStoreUuid, originalUuid)
        XCTAssertEqual(coordinator.activeProfile?.fingerprintSeed, originalSeed)
        XCTAssertEqual(coordinator.activeProfile?.proxy, proxy)
        XCTAssertEqual(try harness.secrets.loadProxyPassword(forProfileId: profile.id), "keep-my-password")
    }

    @MainActor
    func testUnavailableBiometricsNeverTrapsAppInLockedState() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let mockBio = MockBiometricAuthenticator(
            canEvaluateResult: false,
            outcome: .failure(BiometricAuthError.unavailable("No passcode"))
        )

        // 1. Even if UserDefaults previously persisted app lock, bootstrapping without biometrics never locks the app.
        harness.defaults.set(true, forKey: "nyxium.ios.appBiometricLockEnabled")
        let prePersistedCoordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: harness.tempDir.appendingPathComponent(".install_marker_pre"),
            userDefaults: harness.defaults,
            biometricAuth: mockBio
        )
        XCTAssertFalse(prePersistedCoordinator.isAppLocked)
        XCTAssertFalse(prePersistedCoordinator.isPrivacyCurtainVisible)
        await prePersistedCoordinator.bootstrap()
        XCTAssertFalse(prePersistedCoordinator.isAppLocked)
        XCTAssertFalse(prePersistedCoordinator.isPrivacyCurtainVisible)

        // 2. setAppBiometricLockEnabled(true) refuses activation and sets error toast when biometrics are unavailable.
        let freshSuiteName = "com.nyxium.bio.tests.fresh.\(UUID().uuidString)"
        let freshDefaults = try XCTUnwrap(UserDefaults(suiteName: freshSuiteName))
        defer { freshDefaults.removePersistentDomain(forName: freshSuiteName) }

        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: harness.tempDir.appendingPathComponent(".install_marker_fresh"),
            userDefaults: freshDefaults,
            biometricAuth: mockBio
        )
        await coordinator.bootstrap()

        let didEnable = coordinator.setAppBiometricLockEnabled(true)
        XCTAssertFalse(didEnable)
        XCTAssertFalse(coordinator.appBiometricLockEnabled)
        XCTAssertEqual(coordinator.toastMessage, "Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa.")
        XCTAssertTrue(coordinator.toastIsError)

        // 3. Even if lock flags were enabled earlier or imported on a profile, backgrounding shows curtain without locking.
        coordinator.appBiometricLockEnabled = true
        coordinator.scheduleScenePhaseChange(.background)
        XCTAssertFalse(coordinator.isAppLocked)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)

        await coordinator.handleScenePhaseChange(.inactive)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)
        XCTAssertFalse(coordinator.isAppLocked)

        await coordinator.handleScenePhaseChange(.background)
        XCTAssertTrue(coordinator.isPrivacyCurtainVisible)
        XCTAssertFalse(coordinator.isAppLocked)

        await coordinator.handleScenePhaseChange(.active)
        XCTAssertFalse(coordinator.isPrivacyCurtainVisible)
        XCTAssertFalse(coordinator.isAppLocked)
    }
}

private final class MockBioSecretStore: SecretStoring {
    private let lock = OSAllocatedUnfairLock(initialState: [String: String]())

    func saveProxyPassword(_ password: String, forProfileId profileId: String) throws {
        lock.withLock { $0[profileId.lowercased()] = password }
    }

    func loadProxyPassword(forProfileId profileId: String) throws -> String? {
        lock.withLock { $0[profileId.lowercased()] }
    }

    func deleteProxyPassword(forProfileId profileId: String) throws {
        _ = lock.withLock { $0.removeValue(forKey: profileId.lowercased()) }
    }

    func purgeAllForFreshInstallIfNeeded(markerURL: URL) throws {
        if FileManager.default.fileExists(atPath: markerURL.path) { return }
        lock.withLock { $0.removeAll() }
        try FileManager.default.createDirectory(at: markerURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("installed\n".utf8).write(to: markerURL, options: .atomic)
    }
}
