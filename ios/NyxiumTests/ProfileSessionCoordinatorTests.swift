import Foundation
import Network
import os
import SwiftUI
import WebKit
import XCTest
@testable import Nyxium

private final class InMemorySecretStore: SecretStoring {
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
        if FileManager.default.fileExists(atPath: markerURL.path) {
            return
        }
        lock.withLock { $0.removeAll() }
        try FileManager.default.createDirectory(
            at: markerURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try Data("installed\n".utf8).write(to: markerURL, options: .atomic)
    }
}

final class ProfileSessionCoordinatorTests: XCTestCase {
    private final class SendableListenerBox: @unchecked Sendable {
        let listener: NWListener
        init(_ listener: NWListener) { self.listener = listener }
    }

    private struct Harness {
        let tempDir: URL
        let store: ProfileSQLiteStore
        let secrets: InMemorySecretStore
        let userDefaults: UserDefaults
        let defaultsSuiteName: String

        func cleanup() {
            store.close()
            userDefaults.removePersistentDomain(forName: defaultsSuiteName)
            try? FileManager.default.removeItem(at: tempDir)
        }
    }

    private func makeHarness() throws -> Harness {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-coord-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let dbURL = tempDir.appendingPathComponent("profiles.sqlite")
        let store = try ProfileSQLiteStore(databaseURL: dbURL)
        let secrets = InMemorySecretStore()
        let suiteName = "com.nyxium.tests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        return Harness(
            tempDir: tempDir,
            store: store,
            secrets: secrets,
            userDefaults: defaults,
            defaultsSuiteName: suiteName
        )
    }

    @MainActor
    func testBootstrapSeedsDefaultProfileAndSwitchIsolatesTabsAndSingleRelay() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        XCTAssertTrue(coordinator.isBootstrapCompleted)
        XCTAssertEqual(coordinator.profiles.count, 1)
        XCTAssertEqual(coordinator.activeProfile?.name, "Nyxium VN")
        XCTAssertEqual(coordinator.activeProfile?.locale, "vi-VN")
        XCTAssertEqual(coordinator.tabs.count, 1)
        XCTAssertNotNil(coordinator.activeRelayPort)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)

        let profileAId = try XCTUnwrap(coordinator.activeProfile?.id)
        let profileA = try XCTUnwrap(coordinator.activeProfile)
        coordinator.openNewTab(urlString: "https://example.org")
        XCTAssertEqual(coordinator.tabs.count, 2)

        // Verify WKWebViewConfiguration wires profile-scoped WKWebsiteDataStore + loopback ProxyConfiguration.
        let configA = await coordinator.webConfiguration(for: profileA)
        XCTAssertEqual(configA.websiteDataStore.proxyConfigurations.count, 1)

        // Create Profile B and switch to it
        let profileB = NyxiumProfileRecord(
            id: "prof_b_isolated",
            name: "Profile B",
            customNo: "2",
            fingerprintSeed: 987654321
        )
        try await coordinator.createProfile(profileB, proxyPassword: nil)

        let previousRelay = coordinator.currentRelay
        await coordinator.switchProfile(to: profileB.id)
        XCTAssertFalse(previousRelay?.isRunning ?? true)
        XCTAssertEqual(coordinator.activeProfile?.id, profileB.id)
        XCTAssertEqual(coordinator.tabs.count, 1)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)

        // Switch back to Profile A and confirm its 2 tabs were persisted & restored
        await coordinator.switchProfile(to: profileAId)
        XCTAssertEqual(coordinator.activeProfile?.id, profileAId)
        XCTAssertEqual(coordinator.tabs.count, 2)
        XCTAssertEqual(coordinator.tabs.last?.urlString, "https://example.org")
    }

    @MainActor
    func testNewIdentityFallbackQueueEnqueuesOnTransientErrorAndReapsOnRetry() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let shouldFailRemoval = OSAllocatedUnfairLock(initialState: true)
        let removedUuids = OSAllocatedUnfairLock(initialState: [UUID]())
        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")

        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { uuid in
                if shouldFailRemoval.withLock({ $0 }) {
                    throw NSError(domain: "WKErrorDomain", code: 99, userInfo: nil)
                }
                removedUuids.withLock { $0.append(uuid) }
            },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        let initialProfile = try XCTUnwrap(coordinator.activeProfile)
        let oldUuid = initialProfile.dataStoreUuid
        let oldSeed = initialProfile.fingerprintSeed
        coordinator.openNewTab(urlString: "https://example.com")
        XCTAssertEqual(coordinator.tabs.count, 2)

        // First New Identity: simulated WebKit XPC error retains oldUuid in `pending_store_deletions`.
        try await coordinator.performNewIdentity(for: initialProfile.id)
        let rotated = try XCTUnwrap(coordinator.activeProfile)
        XCTAssertNotEqual(rotated.dataStoreUuid, oldUuid)
        XCTAssertNotEqual(rotated.fingerprintSeed, oldSeed)
        XCTAssertEqual(coordinator.tabs.count, 1)
        XCTAssertEqual(try harness.store.listPendingStoreDeletions(), [oldUuid])
        XCTAssertTrue(removedUuids.withLock { $0.isEmpty })

        // When transient lock clears, foreground reaper removes oldUuid and drains the queue.
        shouldFailRemoval.withLock { $0 = false }
        await coordinator.reapPendingDataStores()
        XCTAssertTrue(try harness.store.listPendingStoreDeletions().isEmpty)
        XCTAssertEqual(removedUuids.withLock { $0 }, [oldUuid])
    }

    @MainActor
    func testBackgroundStopAndForegroundRebindSamePortOrFallbackRecreatesWebViewWithInteractionState() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        let profile = try XCTUnwrap(coordinator.activeProfile)
        let tab = try XCTUnwrap(coordinator.activeTab)
        let initialPort = try XCTUnwrap(coordinator.activeRelayPort)

        let config = await coordinator.webConfiguration(for: profile)
        let initialWebView = WKWebView(frame: .zero, configuration: config)
        coordinator.registerWebView(initialWebView, for: tab.id)
        let sentinelState = Data([0x62, 0x70, 0x6C, 0x69, 0x73, 0x74, 0x30, 0x30])
        tab.interactionStateData = sentinelState
        let expectedStateData = (initialWebView.interactionState as? Data) ?? sentinelState

        // 1. Background stops relay; Foreground rebinds SAME preferred port without recreating WKWebView.
        await coordinator.handleScenePhaseChange(.background)
        XCTAssertNil(coordinator.activeRelayPort)
        XCTAssertFalse(coordinator.currentRelay?.isRunning ?? true)

        await coordinator.handleScenePhaseChange(.active)
        XCTAssertEqual(coordinator.activeRelayPort, initialPort)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)
        XCTAssertTrue(tab.webView === initialWebView)

        // 2. Background stops relay; external listener occupies `initialPort`; Foreground falls back to
        //    a new port, updates `proxyConfigurations`, recreates WKWebView, and preserves `interactionStateData`.
        await coordinator.handleScenePhaseChange(.background)
        let occupier = try await Self.occupyLoopbackPort(initialPort)
        defer { occupier.listener.cancel() }

        await coordinator.handleScenePhaseChange(.active)
        let reboundPort = try XCTUnwrap(coordinator.activeRelayPort)
        XCTAssertNotEqual(reboundPort, initialPort)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)
        XCTAssertNotNil(tab.webView)
        XCTAssertFalse(tab.webView === initialWebView)
        XCTAssertEqual(tab.interactionStateData, expectedStateData)

        let updatedStoreConfig = await coordinator.webConfiguration(for: profile)
        XCTAssertEqual(updatedStoreConfig.websiteDataStore.proxyConfigurations.count, 1)
    }

    @MainActor
    func testProxiedProfileAutoEnablesWebRtcGuardAndEnforcesRelayPolicyInJs() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        let directProfile = try XCTUnwrap(coordinator.activeProfile)
        XCTAssertFalse(directProfile.policy.webrtcRelayGuardEnabled)

        let directConfig = await coordinator.webConfiguration(for: directProfile)
        XCTAssertTrue(directConfig.userContentController.userScripts.isEmpty)

        // Creating a proxied profile using proxied policy defaults to webrtcRelayGuardEnabled = true
        let proxyCfg = ProfileProxyConfig(
            proxyProtocol: .socks5,
            host: "45.33.32.156",
            port: 1080,
            username: "nyx"
        )
        let proxiedRecord = NyxiumProfileRecord(
            id: "proxied_auto_webrtc",
            name: "Proxied Auto",
            fingerprintSeed: 555666,
            proxy: proxyCfg,
            policy: .defaultPolicy(for: proxyCfg)
        )
        try await coordinator.createProfile(proxiedRecord, proxyPassword: "secret")
        let savedProxied = try XCTUnwrap(coordinator.profiles.first { $0.id == "proxied_auto_webrtc" })
        XCTAssertTrue(savedProxied.policy.webrtcRelayGuardEnabled)
        XCTAssertEqual(try harness.secrets.loadProxyPassword(forProfileId: "proxied_auto_webrtc"), "secret")

        // Explicit user opt-out on creation MUST be respected
        let optOutRecord = NyxiumProfileRecord(
            id: "proxied_optout_webrtc",
            name: "Proxied OptOut",
            fingerprintSeed: 555777,
            proxy: proxyCfg,
            policy: ProfilePolicyConfig(webrtcRelayGuardEnabled: false)
        )
        try await coordinator.createProfile(optOutRecord, proxyPassword: "secret")
        let savedOptOut = try XCTUnwrap(coordinator.profiles.first { $0.id == "proxied_optout_webrtc" })
        XCTAssertFalse(savedOptOut.policy.webrtcRelayGuardEnabled)

        // Attaching a proxy to an existing Direct profile via updateProfile also auto-enables guard
        var upgradedDirect = directProfile
        upgradedDirect.proxy = proxyCfg
        try await coordinator.updateProfile(upgradedDirect, proxyPassword: "pw2", clearPassword: false)
        let refreshedDirect = try XCTUnwrap(coordinator.profiles.first { $0.id == directProfile.id })
        XCTAssertTrue(refreshedDirect.policy.webrtcRelayGuardEnabled)

        // Verify WKWebViewConfiguration attaches the guard user script
        let proxiedWebConfig = await coordinator.webConfiguration(for: savedProxied)
        XCTAssertEqual(proxiedWebConfig.userContentController.userScripts.count, 1)
        let userScript = try XCTUnwrap(proxiedWebConfig.userContentController.userScripts.first)
        XCTAssertEqual(userScript.injectionTime, .atDocumentStart)
        XCTAssertFalse(userScript.isForMainFrameOnly)

        // Verify WebRtcGuardScript forces `iceTransportPolicy: "relay"` inside WKWebView JS runtime
        let testWebConfig = WKWebViewConfiguration()
        testWebConfig.websiteDataStore = .nonPersistent()
        let testWebView = WKWebView(frame: CGRect(x: 0, y: 0, width: 100, height: 100), configuration: testWebConfig)
        let navDelegate = TestNavigationWaiter()
        testWebView.navigationDelegate = navDelegate
        try await navDelegate.loadAndAwaitFinish(
            webView: testWebView,
            html: "<!doctype html><html><body>ok</body></html>",
            baseURL: URL(string: "https://example.com")
        )

        let jsProbe = """
        window.RTCPeerConnection = function(cfg) {
            this.capturedConfig = cfg;
        };
        window.RTCPeerConnection.prototype.setConfiguration = function(nextCfg) {
            this.capturedConfig = nextCfg;
        };
        \(WebRtcGuardScript.scriptSource)
        const pc = new window.RTCPeerConnection({ iceTransportPolicy: "all", iceServers: [] });
        const initialPolicy = pc.capturedConfig.iceTransportPolicy;
        pc.setConfiguration({ iceTransportPolicy: "all" });
        const updatedPolicy = pc.capturedConfig.iceTransportPolicy;
        window.RTCPeerConnection.prototype.setConfiguration.call(pc, { iceTransportPolicy: "all" });
        const protoPolicy = pc.capturedConfig.iceTransportPolicy;
        return initialPolicy + "|" + updatedPolicy + "|" + protoPolicy;
        """
        let evalResult = try await testWebView.callAsyncJavaScript(
            jsProbe,
            arguments: [:],
            in: nil,
            contentWorld: .page
        ) as? String
        XCTAssertEqual(evalResult, "relay|relay|relay")
    }

    @MainActor
    func testHotToggleShieldAndIspBypassUpdateLiveRelayAndPersist() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        let portBefore = coordinator.activeRelayPort

        await coordinator.hotToggleShield(
            enabled: true,
            level: .strict,
            customDomains: ["ads.example.vn"]
        )
        XCTAssertEqual(coordinator.activeProfile?.policy.adBlockLevel, .strict)
        XCTAssertEqual(coordinator.activeProfile?.policy.adBlockCustomDomains, ["ads.example.vn"])

        await coordinator.hotToggleIspBypass(
            dohMode: .quad9,
            customURL: nil,
            tlsFragmentEnabled: true,
            tlsFragmentSize: 8
        )
        XCTAssertEqual(coordinator.activeRelayPort, portBefore)
        XCTAssertEqual(coordinator.currentRelay?.currentConfig.dohMode, .quad9)
        XCTAssertEqual(coordinator.currentRelay?.currentConfig.tlsFragmentEnabled, true)
        XCTAssertEqual(coordinator.currentRelay?.currentConfig.tlsFragmentSize, 8)

        let persisted = try harness.store.getProfile(id: try XCTUnwrap(coordinator.activeProfile?.id))
        XCTAssertEqual(persisted?.policy.adBlockLevel, .strict)
        XCTAssertEqual(persisted?.policy.dohMode, .quad9)
        XCTAssertEqual(persisted?.policy.tlsFragmentEnabled, true)
        XCTAssertEqual(persisted?.policy.tlsFragmentSize, 8)
    }

    @MainActor
    func testRelayStartupFailureFailsClosedAndRecoversOnRetry() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let shouldFailStart = OSAllocatedUnfairLock(initialState: true)
        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            relayStarter: { relay, preferredPort in
                if shouldFailStart.withLock({ $0 }) {
                    throw LoopbackRelayError.bindFailed("Simulated bind failure")
                }
                return try await relay.start(preferredPort: preferredPort)
            },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()
        XCTAssertTrue(coordinator.isBootstrapCompleted)
        XCTAssertNil(coordinator.activeRelayPort)
        XCTAssertNotNil(coordinator.relayBlockedErrorMessage)

        let activeProfile = try XCTUnwrap(coordinator.activeProfile)
        let failedConfig = await coordinator.webConfiguration(for: activeProfile)
        // Must NEVER leave proxyConfigurations empty (which would bypass relay directly to internet)
        XCTAssertEqual(failedConfig.websiteDataStore.proxyConfigurations.count, 1)
        XCTAssertNil(coordinator.activeTab?.webView)

        shouldFailStart.withLock { $0 = false }
        await coordinator.retryActiveRelay()
        XCTAssertNil(coordinator.relayBlockedErrorMessage)
        XCTAssertNotNil(coordinator.activeRelayPort)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)
    }

    @MainActor
    func testSerializedLifecyclePreventsBackgroundRelayLeak() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        async let bootTask: Void = coordinator.bootstrap()
        async let bgTask: Void = coordinator.handleScenePhaseChange(.background)
        _ = await (bootTask, bgTask)

        XCTAssertTrue(coordinator.isBootstrapCompleted)
        XCTAssertNil(coordinator.activeRelayPort)
        XCTAssertFalse(coordinator.currentRelay?.isRunning ?? false)

        await coordinator.handleScenePhaseChange(.active)
        XCTAssertNotNil(coordinator.activeRelayPort)
        XCTAssertTrue(coordinator.currentRelay?.isRunning ?? false)
    }

    @MainActor
    func testDeleteProfileEnqueuesStoreDeletionAndUpdateProfilePreservesKeychainAtomicity() async throws {
        let harness = try makeHarness()
        defer { harness.cleanup() }

        let failRemoval = OSAllocatedUnfairLock(initialState: true)
        let markerURL = harness.tempDir.appendingPathComponent(".install_marker")
        let coordinator = ProfileSessionCoordinator(
            store: harness.store,
            secrets: harness.secrets,
            dohResolver: DohWireResolver(allowPrivateForTesting: true),
            storeRemover: { _ in
                if failRemoval.withLock({ $0 }) {
                    throw NSError(domain: "WKErrorDomain", code: 55, userInfo: nil)
                }
            },
            allowPrivateTargetsForTesting: true,
            installMarkerURL: markerURL,
            userDefaults: harness.userDefaults
        )

        await coordinator.bootstrap()

        let proxyCfg = ProfileProxyConfig(proxyProtocol: .socks5, host: "45.33.32.156", port: 1080, username: "u1")
        let extraUuid = UUID()
        let extraProfile = NyxiumProfileRecord(
            id: "extra_keychain_prof",
            name: "Extra Keychain",
            dataStoreUuid: extraUuid,
            fingerprintSeed: 777888,
            proxy: proxyCfg,
            policy: .defaultPolicy(for: proxyCfg)
        )
        try await coordinator.createProfile(extraProfile, proxyPassword: "initial-password")

        // 1. Failing SQLite update (invalid custom DoH) must NOT wipe or corrupt Keychain password
        var invalidUpdate = extraProfile
        invalidUpdate.policy.dohMode = .custom
        invalidUpdate.policy.dohCustomURL = "http://insecure-doh.example/dns-query"
        do {
            try await coordinator.updateProfile(invalidUpdate, proxyPassword: nil, clearPassword: true)
            XCTFail("Expected invalidDohCustomURL error")
        } catch {}
        XCTAssertEqual(try harness.secrets.loadProxyPassword(forProfileId: extraProfile.id), "initial-password")

        // 2. Newly entered non-empty password overrides stale clearPassword=true
        try await coordinator.updateProfile(extraProfile, proxyPassword: "updated-password", clearPassword: true)
        XCTAssertEqual(try harness.secrets.loadProxyPassword(forProfileId: extraProfile.id), "updated-password")

        // 3. deleteProfile retains dataStoreUuid in pending_store_deletions on transient storeRemover error
        try await coordinator.deleteProfile(id: extraProfile.id)
        XCTAssertEqual(try harness.store.listPendingStoreDeletions(), [extraUuid])

        failRemoval.withLock { $0 = false }
        await coordinator.reapPendingDataStores()
        XCTAssertTrue(try harness.store.listPendingStoreDeletions().isEmpty)
    }

    @MainActor
    func testCorruptAndEmptyInteractionStateTriggersFallbackReload() throws {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let webView = WKWebView(frame: .zero, configuration: config)

        XCTAssertFalse(ProfileSessionCoordinator.restoreInteractionState(nil, into: webView))
        XCTAssertFalse(ProfileSessionCoordinator.restoreInteractionState(Data(), into: webView))
        XCTAssertFalse(ProfileSessionCoordinator.restoreInteractionState(Data([0xDE, 0xAD, 0xBE, 0xEF]), into: webView))
    }

    // MARK: - Helpers

    @MainActor
    private final class TestNavigationWaiter: NSObject, WKNavigationDelegate {
        private var continuation: CheckedContinuation<Void, Error>?

        func loadAndAwaitFinish(webView: WKWebView, html: String, baseURL: URL?) async throws {
            try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
                self.continuation = cont
                webView.loadHTMLString(html, baseURL: baseURL)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            continuation?.resume()
            continuation = nil
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            continuation?.resume(throwing: error)
            continuation = nil
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            continuation?.resume(throwing: error)
            continuation = nil
        }
    }

    private static func occupyLoopbackPort(_ port: UInt16) async throws -> SendableListenerBox {
        let nwPort = try XCTUnwrap(NWEndpoint.Port(rawValue: port))
        var lastError: Error?
        for attempt in 0..<5 {
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = NWEndpoint.hostPort(
                host: .ipv4(.loopback),
                port: nwPort
            )
            let listener = try NWListener(using: params)
            let box = SendableListenerBox(listener)
            let queue = DispatchQueue(label: "com.nyxium.tests.coord-occupy.\(UUID().uuidString)")
            let readyGate = OSAllocatedUnfairLock<CheckedContinuation<Void, Error>?>(initialState: nil)
            box.listener.newConnectionHandler = { conn in
                conn.cancel()
            }
            do {
                try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                    readyGate.withLock { $0 = continuation }
                    box.listener.stateUpdateHandler = { state in
                        switch state {
                        case .ready:
                            let cont = readyGate.withLock { slot -> CheckedContinuation<Void, Error>? in
                                let c = slot
                                slot = nil
                                return c
                            }
                            cont?.resume()
                        case .waiting(let err), .failed(let err):
                            let cont = readyGate.withLock { slot -> CheckedContinuation<Void, Error>? in
                                let c = slot
                                slot = nil
                                return c
                            }
                            if let cont {
                                box.listener.cancel()
                                cont.resume(throwing: err)
                            }
                        default:
                            break
                        }
                    }
                    box.listener.start(queue: queue)
                }
                return box
            } catch {
                lastError = error
                box.listener.cancel()
                if attempt < 4 {
                    try? await Task.sleep(nanoseconds: 50_000_000)
                }
            }
        }
        throw lastError ?? NSError(domain: "ProfileSessionCoordinatorTests", code: -1)
    }
}
