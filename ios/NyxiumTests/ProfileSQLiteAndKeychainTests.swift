import Foundation
import os
import Security
import SQLite3
import XCTest
@testable import Nyxium

private final class MockKeychainDriver: KeychainDriver, @unchecked Sendable {
    private struct Storage: Sendable {
        var items: [String: Data] = [:]
        var forcedStatus: OSStatus?
        var deleteAllCount: Int = 0
    }

    private let lock = OSAllocatedUnfairLock(initialState: Storage())

    func setForcedStatus(_ status: OSStatus?) {
        lock.withLock { $0.forcedStatus = status }
    }

    func seedItem(service: String, account: String, password: String) {
        lock.withLock { $0.items["\(service)|\(account)"] = Data(password.utf8) }
    }

    var itemCount: Int {
        lock.withLock { $0.items.count }
    }

    var deleteAllCalls: Int {
        lock.withLock { $0.deleteAllCount }
    }

    func addItem(query: [String: Any]) -> OSStatus {
        let service = (query[kSecAttrService as String] as? String) ?? ""
        let account = (query[kSecAttrAccount as String] as? String) ?? ""
        let data = (query[kSecValueData as String] as? Data) ?? Data()

        return lock.withLock { state in
            if let forced = state.forcedStatus { return forced }
            let key = "\(service)|\(account)"
            if state.items[key] != nil {
                return errSecDuplicateItem
            }
            state.items[key] = data
            return errSecSuccess
        }
    }

    func updateItem(query: [String: Any], attributes: [String: Any]) -> OSStatus {
        let service = (query[kSecAttrService as String] as? String) ?? ""
        let account = (query[kSecAttrAccount as String] as? String) ?? ""
        let data = (attributes[kSecValueData as String] as? Data) ?? Data()

        return lock.withLock { state in
            if let forced = state.forcedStatus { return forced }
            let key = "\(service)|\(account)"
            guard state.items[key] != nil else { return errSecItemNotFound }
            state.items[key] = data
            return errSecSuccess
        }
    }

    func copyItemData(query: [String: Any]) -> (status: OSStatus, data: Data?) {
        let service = (query[kSecAttrService as String] as? String) ?? ""
        let account = (query[kSecAttrAccount as String] as? String) ?? ""

        return lock.withLock { state in
            if let forced = state.forcedStatus { return (forced, nil) }
            let key = "\(service)|\(account)"
            guard let data = state.items[key] else {
                return (errSecItemNotFound, nil)
            }
            return (errSecSuccess, data)
        }
    }

    func deleteItem(query: [String: Any]) -> OSStatus {
        let service = (query[kSecAttrService as String] as? String) ?? ""
        let account = query[kSecAttrAccount as String] as? String

        return lock.withLock { state in
            if let forced = state.forcedStatus { return forced }
            if let account {
                let key = "\(service)|\(account)"
                if state.items.removeValue(forKey: key) == nil {
                    return errSecItemNotFound
                }
                return errSecSuccess
            } else {
                state.deleteAllCount += 1
                let prefix = "\(service)|"
                let before = state.items.count
                state.items = state.items.filter { !$0.key.hasPrefix(prefix) }
                return state.items.count == before ? errSecItemNotFound : errSecSuccess
            }
        }
    }
}

final class ProfileSQLiteAndKeychainTests: XCTestCase {
    private var tempDir: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("nyxium-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        if let tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        try super.tearDownWithError()
    }

    private func makeStore() throws -> ProfileSQLiteStore {
        let dbURL = tempDir.appendingPathComponent("profiles-\(UUID().uuidString).sqlite")
        return try ProfileSQLiteStore(databaseURL: dbURL)
    }

    func testWalModeAndSeedDefaultProfileNyxiumVN() throws {
        let store = try makeStore()
        defer { store.close() }

        XCTAssertEqual(try store.currentJournalMode(), "wal")

        let seeded = try store.seedDefaultProfileIfEmpty()
        XCTAssertNotNil(seeded)
        XCTAssertEqual(seeded?.name, "Nyxium VN")
        XCTAssertEqual(seeded?.locale, "vi-VN")
        XCTAssertNil(seeded?.proxy)
        XCTAssertEqual(seeded?.policy.adBlockEnabled, true)
        XCTAssertEqual(seeded?.policy.adBlockLevel, .standard)
        XCTAssertEqual(seeded?.policy.dohMode, .off)

        let secondSeed = try store.seedDefaultProfileIfEmpty()
        XCTAssertNil(secondSeed)
    }

    func testPaginationClampsDefault20AndMax50WithDeterministicOrder() throws {
        let store = try makeStore()
        defer { store.close() }

        let baseTime = Date(timeIntervalSince1970: 1_700_000_000)
        for index in 0..<60 {
            let id = String(format: "prof_%02d", index)
            let record = NyxiumProfileRecord(
                id: id,
                name: "Profile \(index)",
                customNo: "\(index + 1)",
                fingerprintSeed: UInt32(index + 100),
                createdAt: baseTime,
                updatedAt: baseTime.addingTimeInterval(Double(index))
            )
            try store.upsertProfile(record)
        }

        let defaultPage = try store.listProfiles()
        XCTAssertEqual(defaultPage.count, 20)
        XCTAssertEqual(defaultPage.first?.id, "prof_59")
        XCTAssertEqual(defaultPage.last?.id, "prof_40")

        let maxClamped = try store.listProfiles(limit: 999, offset: 0)
        XCTAssertEqual(maxClamped.count, 50)
        XCTAssertEqual(maxClamped.first?.id, "prof_59")
        XCTAssertEqual(maxClamped.last?.id, "prof_10")

        let remainderPage = try store.listProfiles(limit: 50, offset: 50)
        XCTAssertEqual(remainderPage.count, 10)
        XCTAssertEqual(remainderPage.first?.id, "prof_09")
        XCTAssertEqual(remainderPage.last?.id, "prof_00")

        let minClamped = try store.listProfiles(limit: -5, offset: -10)
        XCTAssertEqual(minClamped.count, 1)
        XCTAssertEqual(minClamped.first?.id, "prof_59")
    }

    func testProxyPasswordNeverPersistedInSqlitePayload() throws {
        let store = try makeStore()
        defer { store.close() }

        let driver = MockKeychainDriver()
        let secrets = KeychainSecretStore(driver: driver)
        let secretPassword = "S3cr3tProxyPassword!999"

        let proxy = ProfileProxyConfig(
            proxyProtocol: .socks5,
            host: "45.33.32.156",
            port: 1080,
            username: "nyxuser",
            rotationURL: "https://rotate.example.com/ip"
        )
        let profile = NyxiumProfileRecord(
            id: "proxy_profile_01",
            name: "Proxy Profile",
            fingerprintSeed: 4242,
            proxy: proxy
        )
        try store.upsertProfile(profile)
        try secrets.saveProxyPassword(secretPassword, forProfileId: profile.id)
        XCTAssertEqual(try secrets.loadProxyPassword(forProfileId: profile.id), secretPassword)

        var rawHandle: OpaquePointer?
        XCTAssertEqual(sqlite3_open_v2(store.databaseURL.path, &rawHandle, SQLITE_OPEN_READONLY, nil), SQLITE_OK)
        defer {
            if let rawHandle {
                sqlite3_close_v2(rawHandle)
            }
        }

        var stmt: OpaquePointer?
        XCTAssertEqual(sqlite3_prepare_v2(rawHandle, "SELECT json_payload FROM profiles WHERE id = 'proxy_profile_01';", -1, &stmt, nil), SQLITE_OK)
        defer { sqlite3_finalize(stmt) }
        XCTAssertEqual(sqlite3_step(stmt), SQLITE_ROW)

        let payloadPtr = try XCTUnwrap(sqlite3_column_text(stmt, 0))
        let payloadText = String(cString: payloadPtr)
        XCTAssertFalse(payloadText.contains(secretPassword))
        XCTAssertFalse(payloadText.contains("\"password\""))
    }

    func testRotateIdentityAtomicEnqueuesOldUuidAndClearsTabs() throws {
        let store = try makeStore()
        defer { store.close() }

        let oldUuid = UUID()
        let newUuid = UUID()
        let profile = NyxiumProfileRecord(
            id: "rot_profile",
            name: "Rotate Test",
            dataStoreUuid: oldUuid,
            fingerprintSeed: 10101
        )
        try store.upsertProfile(profile)

        let tab1 = ProfileTabRecord(
            profileId: profile.id,
            urlString: "https://example.com",
            title: "Example",
            position: 0,
            interactionState: Data([0x01, 0x02, 0x03])
        )
        let tab2 = ProfileTabRecord(
            profileId: profile.id,
            urlString: "https://nyxium.example",
            title: "Nyxium",
            position: 1,
            interactionState: nil
        )
        try store.saveTabs(profileId: profile.id, tabs: [tab1, tab2])
        XCTAssertEqual(try store.loadTabs(profileId: profile.id).count, 2)

        let returnedOldUuid = try store.rotateIdentityAtomic(
            profileId: profile.id,
            newUuid: newUuid,
            newSeed: 20202
        )
        XCTAssertEqual(returnedOldUuid, oldUuid)

        let updated = try store.getProfile(id: profile.id)
        XCTAssertEqual(updated?.dataStoreUuid, newUuid)
        XCTAssertEqual(updated?.fingerprintSeed, 20202)
        XCTAssertTrue(try store.loadTabs(profileId: profile.id).isEmpty)

        let pending = try store.listPendingStoreDeletions()
        XCTAssertEqual(pending, [oldUuid])

        try store.markStoreDeletionCompleted(oldUuid)
        XCTAssertTrue(try store.listPendingStoreDeletions().isEmpty)

        let events = try store.listEvents(profileId: profile.id, limit: 10)
        XCTAssertTrue(events.contains { $0.eventType == "rotate_identity" })
    }

    func testCaseInsensitiveProfileIdCollisionRejected() throws {
        let store = try makeStore()
        defer { store.close() }

        try store.upsertProfile(NyxiumProfileRecord(id: "ProfileAlpha", name: "Alpha", fingerprintSeed: 77))
        XCTAssertThrowsError(
            try store.upsertProfile(NyxiumProfileRecord(id: "profilealpha", name: "Alpha 2", fingerprintSeed: 88))
        ) { error in
            guard case ProfileSQLiteError.caseInsensitiveIdCollision = error else {
                XCTFail("Expected caseInsensitiveIdCollision, got \(error)")
                return
            }
        }
    }

    func testFreshInstallMarkerPurgesOrphanedSecrets() throws {
        let driver = MockKeychainDriver()
        driver.seedItem(service: KeychainSecretStore.defaultServiceName, account: "proxy:stale_01", password: "old-password")
        XCTAssertEqual(driver.itemCount, 1)

        let secrets = KeychainSecretStore(driver: driver)
        let markerURL = tempDir.appendingPathComponent("Nyxium/.install_marker")

        try secrets.purgeAllForFreshInstallIfNeeded(markerURL: markerURL)
        XCTAssertTrue(FileManager.default.fileExists(atPath: markerURL.path))
        XCTAssertEqual(driver.itemCount, 0)
        XCTAssertEqual(driver.deleteAllCalls, 1)

        try secrets.saveProxyPassword("fresh-password", forProfileId: "fresh_01")
        try secrets.purgeAllForFreshInstallIfNeeded(markerURL: markerURL)
        XCTAssertEqual(try secrets.loadProxyPassword(forProfileId: "fresh_01"), "fresh-password")
        XCTAssertEqual(driver.deleteAllCalls, 1)
    }

    func testMapsMissingEntitlementErrorGracefully() throws {
        let driver = MockKeychainDriver()
        driver.setForcedStatus(errSecMissingEntitlement)
        let secrets = KeychainSecretStore(driver: driver)

        XCTAssertThrowsError(try secrets.saveProxyPassword("pw", forProfileId: "p1")) { error in
            XCTAssertEqual(error as? KeychainStoreError, .missingEntitlement)
            XCTAssertTrue(error.localizedDescription.contains("-34018"))
            XCTAssertTrue(error.localizedDescription.contains("TrollStore"))
        }

        XCTAssertThrowsError(try secrets.loadProxyPassword(forProfileId: "p1")) { error in
            XCTAssertEqual(error as? KeychainStoreError, .missingEntitlement)
        }

        XCTAssertThrowsError(try secrets.deleteProxyPassword(forProfileId: "p1")) { error in
            XCTAssertEqual(error as? KeychainStoreError, .missingEntitlement)
        }

        let markerURL = tempDir.appendingPathComponent(".missing_entitlement_marker")
        XCTAssertThrowsError(try secrets.purgeAllForFreshInstallIfNeeded(markerURL: markerURL)) { error in
            XCTAssertEqual(error as? KeychainStoreError, .missingEntitlement)
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: markerURL.path))
    }

    func testValidateStorageRejectsInsecureRotationAndMalformedDohUrls() throws {
        let store = try makeStore()
        defer { store.close() }

        let badRotation = NyxiumProfileRecord(
            id: "bad_rot_profile",
            name: "Bad Rotation",
            fingerprintSeed: 1234,
            proxy: ProfileProxyConfig(
                proxyProtocol: .socks5,
                host: "45.33.32.156",
                port: 1080,
                rotationURL: "http://user:pass@rotate.example.com/reset"
            )
        )
        XCTAssertThrowsError(try store.upsertProfile(badRotation)) { error in
            guard case ProfileSQLiteError.invalidProxyConfig = error else {
                XCTFail("Expected invalidProxyConfig, got \(error)")
                return
            }
        }

        let badDoh = NyxiumProfileRecord(
            id: "bad_doh_profile",
            name: "Bad DoH",
            fingerprintSeed: 5678,
            policy: ProfilePolicyConfig(
                dohMode: .custom,
                dohCustomURL: "https://dns.example\\evil"
            )
        )
        XCTAssertThrowsError(try store.upsertProfile(badDoh)) { error in
            guard case ProfileSQLiteError.invalidDohCustomURL = error else {
                XCTFail("Expected invalidDohCustomURL, got \(error)")
                return
            }
        }
    }

    func testListProfilesSkipsCorruptedJsonRowWithoutHidingHealthyRows() throws {
        let store = try makeStore()
        defer { store.close() }

        let healthy1 = NyxiumProfileRecord(id: "healthy_01", name: "Healthy 1", fingerprintSeed: 101)
        let healthy2 = NyxiumProfileRecord(id: "healthy_02", name: "Healthy 2", fingerprintSeed: 102)
        let corruptTarget = NyxiumProfileRecord(id: "corrupt_01", name: "Corrupt", fingerprintSeed: 103)
        try store.upsertProfile(healthy1)
        try store.upsertProfile(corruptTarget)
        try store.upsertProfile(healthy2)

        var rawHandle: OpaquePointer?
        XCTAssertEqual(sqlite3_open_v2(store.databaseURL.path, &rawHandle, SQLITE_OPEN_READWRITE, nil), SQLITE_OK)
        defer {
            if let rawHandle {
                sqlite3_close_v2(rawHandle)
            }
        }
        var updateStmt: OpaquePointer?
        XCTAssertEqual(
            sqlite3_prepare_v2(rawHandle, "UPDATE profiles SET json_payload = '{bad-json' WHERE id = 'corrupt_01';", -1, &updateStmt, nil),
            SQLITE_OK
        )
        defer { sqlite3_finalize(updateStmt) }
        XCTAssertEqual(sqlite3_step(updateStmt), SQLITE_DONE)

        let listed = try store.listProfiles(limit: 20, offset: 0)
        XCTAssertEqual(Set(listed.map(\.id)), Set(["healthy_01", "healthy_02"]))
    }

    func testDeleteProfileEnqueuesStoreUuidUntilMarkedCompleted() throws {
        let store = try makeStore()
        defer { store.close() }

        let storeUuid = UUID()
        let profile = NyxiumProfileRecord(
            id: "delete_enqueue_01",
            name: "Delete Enqueue",
            dataStoreUuid: storeUuid,
            fingerprintSeed: 9090
        )
        try store.upsertProfile(profile)
        try store.deleteProfile(id: profile.id)

        XCTAssertNil(try store.getProfile(id: profile.id))
        XCTAssertEqual(try store.listPendingStoreDeletions(), [storeUuid])

        try store.markStoreDeletionCompleted(storeUuid)
        XCTAssertTrue(try store.listPendingStoreDeletions().isEmpty)
    }

    func testLegacyV1JsonDecodingAndSqliteV2MigrationCrudAndCascade() throws {
        // 1. Legacy v1 JSON missing new fields decodes with safe defaults.
        let v1Json = """
        {
          "id": "legacy_v1",
          "name": "Legacy Profile",
          "dataStoreUuid": "11111111-1111-1111-1111-111111111111",
          "fingerprintSeed": 777,
          "locale": "vi-VN",
          "desktopMode": false,
          "policy": {
            "adBlockEnabled": true,
            "adBlockLevel": "standard",
            "adBlockCustomDomains": [],
            "dohMode": "off",
            "tlsFragmentEnabled": false,
            "tlsFragmentSize": 2,
            "webrtcRelayGuardEnabled": false,
            "popupMode": "block"
          },
          "createdAt": "2025-01-01T00:00:00Z",
          "updatedAt": "2025-01-01T00:00:00Z"
        }
        """
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        let decoded = try dec.decode(NyxiumProfileRecord.self, from: Data(v1Json.utf8))
        XCTAssertEqual(decoded.id, "legacy_v1")
        XCTAssertNil(decoded.notes)
        XCTAssertFalse(decoded.requireBiometricLock)
        XCTAssertTrue(decoded.bookmarks.isEmpty)
        XCTAssertTrue(decoded.policy.stripTrackingParams)
        XCTAssertTrue(decoded.policy.cnameUncloakEnabled)
        XCTAssertTrue(decoded.policy.blockCookieBanners)
        XCTAssertFalse(decoded.policy.httpsOnlyMode)

        // 2. Pre-create a v1 SQLite DB (user_version = 0) and confirm v2 migration + CRUD + ON DELETE CASCADE.
        let v1DbURL = tempDir.appendingPathComponent("legacy-v1.sqlite")
        var rawHandle: OpaquePointer?
        XCTAssertEqual(sqlite3_open_v2(v1DbURL.path, &rawHandle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil), SQLITE_OK)
        let v1SchemaSql = """
        CREATE TABLE profiles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            custom_no TEXT,
            group_name TEXT,
            data_store_uuid TEXT NOT NULL,
            fingerprint_seed INTEGER NOT NULL,
            json_payload TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE profile_tabs (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL,
            url_string TEXT NOT NULL,
            title TEXT NOT NULL,
            position INTEGER NOT NULL,
            interaction_state BLOB,
            updated_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );
        CREATE TABLE profile_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            profile_id TEXT NOT NULL,
            event_type TEXT NOT NULL,
            detail TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );
        CREATE TABLE pending_store_deletions (
            store_uuid TEXT PRIMARY KEY,
            created_at TEXT NOT NULL
        );
        PRAGMA user_version = 0;
        """
        XCTAssertEqual(sqlite3_exec(rawHandle, v1SchemaSql, nil, nil, nil), SQLITE_OK)
        sqlite3_close_v2(rawHandle)

        let migratedStore = try ProfileSQLiteStore(databaseURL: v1DbURL)
        defer { migratedStore.close() }
        XCTAssertEqual(try migratedStore.schemaUserVersion(), 2)

        try migratedStore.upsertProfile(decoded)
        let bm = ProfileBookmark(title: "Example", url: "https://example.com")
        try migratedStore.upsertBookmark(profileId: decoded.id, bookmark: bm)
        XCTAssertEqual(try migratedStore.listBookmarks(profileId: decoded.id).count, 1)

        let script = ProfileUserScript(
            id: "script_01",
            profileId: decoded.id,
            name: "Clean Script",
            matchPattern: "*://*/*",
            source: "console.log('ok');"
        )
        try migratedStore.upsertUserScript(script)
        XCTAssertEqual(try migratedStore.listUserScripts(profileId: decoded.id).count, 1)

        let zapper = ZapperRule(id: "zap_01", profileId: decoded.id, hostPattern: "example.com", selector: ".promo")
        try migratedStore.addZapperRule(zapper)
        XCTAssertEqual(try migratedStore.listZapperRules(profileId: decoded.id).count, 1)

        // Deleting profile cascades cleanly to all v2 tables.
        try migratedStore.deleteProfile(id: decoded.id)
        XCTAssertTrue(try migratedStore.listBookmarks(profileId: decoded.id).isEmpty)
        XCTAssertTrue(try migratedStore.listUserScripts(profileId: decoded.id).isEmpty)
        XCTAssertTrue(try migratedStore.listZapperRules(profileId: decoded.id).isEmpty)
    }
}
