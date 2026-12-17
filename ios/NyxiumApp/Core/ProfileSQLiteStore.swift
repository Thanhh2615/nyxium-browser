import Foundation
import OSLog
import SQLite3

/// Audit event persisted in `profile_events` table.
public struct ProfileEventRecord: Identifiable, Codable, Sendable, Equatable {
    public let id: Int64
    public let profileId: String
    public let eventType: String
    public let detail: String
    public let createdAt: Date

    public init(id: Int64, profileId: String, eventType: String, detail: String, createdAt: Date) {
        self.id = id
        self.profileId = profileId
        self.eventType = eventType
        self.detail = detail
        self.createdAt = createdAt
    }
}

/// Errors emitted by `ProfileSQLiteStore`.
public enum ProfileSQLiteError: LocalizedError, Equatable, Sendable {
    case openFailed(String)
    case prepareFailed(String)
    case stepFailed(String)
    case invalidProfileId(String)
    case caseInsensitiveIdCollision(requested: String, existing: String)
    case profileNotFound(String)
    case invalidCustomNo(String)
    case invalidProxyConfig(String)
    case invalidDohCustomURL(String)
    case encodingFailed(String)
    case invalidInput(String)

    public var errorDescription: String? {
        switch self {
        case .openFailed(let msg):
            return "Không thể mở cơ sở dữ liệu hồ sơ: \(msg)"
        case .prepareFailed(let msg):
            return "Lỗi biên dịch truy vấn SQLite: \(msg)"
        case .stepFailed(let msg):
            return "Lỗi thực thi truy vấn SQLite: \(msg)"
        case .invalidProfileId(let id):
            return "Mã hồ sơ không hợp lệ: \(id)"
        case .caseInsensitiveIdCollision(let requested, let existing):
            return "Mã hồ sơ '\(requested)' trùng không phân biệt hoa/thường với '\(existing)'."
        case .profileNotFound(let id):
            return "Không tìm thấy hồ sơ '\(id)'."
        case .invalidCustomNo(let val):
            return "Số thứ tự customNo '\(val)' không hợp lệ (chỉ nhận 1-12 chữ số)."
        case .invalidProxyConfig(let msg):
            return "Cấu hình proxy không hợp lệ: \(msg)"
        case .invalidDohCustomURL(let msg):
            return "URL DoH tùy chỉnh không hợp lệ: \(msg)"
        case .encodingFailed(let msg):
            return "Không thể mã hóa dữ liệu hồ sơ: \(msg)"
        case .invalidInput(let msg):
            return "Dữ liệu đầu vào không hợp lệ: \(msg)"
        }
    }
}

private let nyxiumSQLiteTransient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

/// Serialized libsqlite3 WAL persistence store for Nyxium profiles, tabs, audit events, and crash-safe data store reaper queue.
public final class ProfileSQLiteStore: @unchecked Sendable {
    public static let defaultPageLimit = 20
    public static let maxPageLimit = 50
    private static let logger = Logger(subsystem: "com.nyxium.browser.ios", category: "ProfileSQLiteStore")

    public let databaseURL: URL

    private let queue = DispatchQueue(label: "com.nyxium.browser.sqlite", qos: .userInitiated)
    private var db: OpaquePointer?
    private let isoFormatter: ISO8601DateFormatter
    private let fallbackIsoFormatter: ISO8601DateFormatter
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(databaseURL: URL? = nil) throws {
        let resolvedURL: URL
        if let databaseURL {
            resolvedURL = databaseURL
        } else {
            let appSupport = try FileManager.default.url(
                for: .applicationSupportDirectory,
                in: .userDomainMask,
                appropriateFor: nil,
                create: true
            )
            let dir = appSupport.appendingPathComponent("Nyxium", isDirectory: true)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            resolvedURL = dir.appendingPathComponent("nyxium.sqlite", isDirectory: false)
        }

        let parentDir = resolvedURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: parentDir, withIntermediateDirectories: true)
        Self.excludeFromBackup(parentDir)

        self.databaseURL = resolvedURL

        let fmt = ISO8601DateFormatter()
        fmt.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        self.isoFormatter = fmt

        let fallbackFmt = ISO8601DateFormatter()
        fallbackFmt.formatOptions = [.withInternetDateTime]
        self.fallbackIsoFormatter = fallbackFmt

        let enc = JSONEncoder()
        enc.outputFormatting = [.sortedKeys]
        enc.dateEncodingStrategy = .iso8601
        self.encoder = enc

        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        self.decoder = dec

        var handle: OpaquePointer?
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        let openRc = sqlite3_open_v2(resolvedURL.path, &handle, flags, nil)
        guard openRc == SQLITE_OK, let opened = handle else {
            let msg = handle.flatMap { String(cString: sqlite3_errmsg($0)) } ?? "rc=\(openRc)"
            if let handle {
                sqlite3_close_v2(handle)
            }
            throw ProfileSQLiteError.openFailed(msg)
        }
        self.db = opened
        Self.excludeFromBackup(resolvedURL)

        try queue.sync {
            try executeRaw("PRAGMA journal_mode = WAL;")
            try executeRaw("PRAGMA foreign_keys = ON;")
            try executeRaw("PRAGMA busy_timeout = 5000;")
            try createSchemaLocked()
        }
    }

    deinit {
        if let db {
            sqlite3_close_v2(db)
            self.db = nil
        }
    }

    public func close() {
        queue.sync {
            if let db {
                sqlite3_close_v2(db)
                self.db = nil
            }
        }
    }

    public func currentJournalMode() throws -> String {
        try queue.sync {
            let stmt = try prepare("PRAGMA journal_mode;")
            defer { sqlite3_finalize(stmt) }
            guard sqlite3_step(stmt) == SQLITE_ROW, let ptr = sqlite3_column_text(stmt, 0) else {
                return ""
            }
            return String(cString: ptr).lowercased()
        }
    }

    public func schemaUserVersion() throws -> Int {
        try queue.sync {
            try readUserVersionLocked()
        }
    }

    public func listProfiles(limit: Int? = nil, offset: Int = 0) throws -> [NyxiumProfileRecord] {
        try listProfilesPage(limit: limit, offset: offset).profiles
    }

    internal func listProfilesPage(
        limit: Int? = nil,
        offset: Int = 0
    ) throws -> (profiles: [NyxiumProfileRecord], rawRowCount: Int) {
        let appliedLimit = min(Self.maxPageLimit, max(1, limit ?? Self.defaultPageLimit))
        let appliedOffset = max(0, offset)

        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT json_payload
                FROM profiles
                ORDER BY updated_at DESC, id ASC
                LIMIT ?1 OFFSET ?2;
                """
            )
            defer { sqlite3_finalize(stmt) }

            sqlite3_bind_int(stmt, 1, Int32(appliedLimit))
            sqlite3_bind_int(stmt, 2, Int32(appliedOffset))

            var results: [NyxiumProfileRecord] = []
            var rawRowCount = 0
            while true {
                let stepRc = sqlite3_step(stmt)
                if stepRc == SQLITE_ROW {
                    rawRowCount += 1
                    guard let jsonText = columnString(stmt, index: 0),
                          let data = jsonText.data(using: .utf8) else {
                        Self.logger.error("[ProfileSQLiteStore] Skipped profile row with unreadable UTF-8 payload")
                        continue
                    }
                    do {
                        let decoded = try decoder.decode(NyxiumProfileRecord.self, from: data)
                        results.append(decoded)
                    } catch {
                        Self.logger.error("[ProfileSQLiteStore] Skipped corrupted profile JSON row | error=\(error.localizedDescription, privacy: .public)")
                    }
                } else if stepRc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return (results, rawRowCount)
        }
    }

    public func getProfile(id: String) throws -> NyxiumProfileRecord? {
        guard ProfileValidation.isValidProfileId(id) else {
            throw ProfileSQLiteError.invalidProfileId(id)
        }
        return try queue.sync {
            try getProfileLocked(id: id)
        }
    }

    public func upsertProfile(_ profile: NyxiumProfileRecord) throws {
        try queue.sync {
            try withTransactionLocked {
                try upsertProfileLocked(profile)
            }
        }
    }

    public func importProfileBundleAtomic(
        profile: NyxiumProfileRecord,
        bookmarks: [ProfileBookmark],
        userScripts: [ProfileUserScript],
        zapperRules: [ZapperRule]
    ) throws {
        try queue.sync {
            try withTransactionLocked {
                try upsertProfileLocked(profile)
                try replaceBookmarksLocked(profileId: profile.id, bookmarks: bookmarks)
                for script in userScripts {
                    guard script.profileId == profile.id else {
                        throw ProfileSQLiteError.invalidInput("UserScript profileId không khớp hồ sơ nhập.")
                    }
                    try upsertUserScriptLocked(script)
                }
                for rule in zapperRules {
                    guard rule.profileId == profile.id else {
                        throw ProfileSQLiteError.invalidInput("ZapperRule profileId không khớp hồ sơ nhập.")
                    }
                    try addZapperRuleLocked(rule)
                }
            }
        }
    }

    public func deleteProfile(id: String) throws {
        guard ProfileValidation.isValidProfileId(id) else {
            throw ProfileSQLiteError.invalidProfileId(id)
        }
        try queue.sync {
            try withTransactionLocked {
                let selectStmt = try prepare("SELECT data_store_uuid FROM profiles WHERE id = ?1 LIMIT 1;")
                defer { sqlite3_finalize(selectStmt) }
                bindText(selectStmt, index: 1, value: id)
                if sqlite3_step(selectStmt) == SQLITE_ROW,
                   let uuidStr = columnString(selectStmt, index: 0),
                   let uuid = UUID(uuidString: uuidStr) {
                    let enqueueStmt = try prepare(
                        """
                        INSERT OR IGNORE INTO pending_store_deletions (store_uuid, created_at)
                        VALUES (?1, ?2);
                        """
                    )
                    defer { sqlite3_finalize(enqueueStmt) }
                    bindText(enqueueStmt, index: 1, value: uuid.uuidString)
                    bindText(enqueueStmt, index: 2, value: formatDate(Date()))
                    guard sqlite3_step(enqueueStmt) == SQLITE_DONE else {
                        throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                    }
                }

                let stmt = try prepare("DELETE FROM profiles WHERE id = ?1;")
                defer { sqlite3_finalize(stmt) }
                bindText(stmt, index: 1, value: id)
                guard sqlite3_step(stmt) == SQLITE_DONE else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
        }
    }

    public func rotateIdentityAtomic(
        profileId: String,
        newUuid: UUID = UUID(),
        newSeed: UInt32? = nil
    ) throws -> UUID {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }

        return try queue.sync {
            try withTransactionLocked {
                guard let existing = try getProfileLocked(id: profileId) else {
                    throw ProfileSQLiteError.profileNotFound(profileId)
                }
                let oldUuid = existing.dataStoreUuid
                let takenSeeds = try loadOtherSeedsLocked(excludingId: profileId)
                let resolvedSeed: UInt32
                if let requestedSeed = newSeed, requestedSeed != 0 {
                    resolvedSeed = requestedSeed
                } else {
                    resolvedSeed = ProfileValidation.generateUniqueSeed(takenSeeds: takenSeeds)
                }

                let now = Date()
                let rotated = NyxiumProfileRecord(
                    id: existing.id,
                    name: existing.name,
                    customNo: existing.customNo,
                    group: existing.group,
                    dataStoreUuid: newUuid,
                    fingerprintSeed: resolvedSeed,
                    locale: existing.locale,
                    desktopMode: existing.desktopMode,
                    proxy: existing.proxy,
                    policy: existing.policy,
                    createdAt: existing.createdAt,
                    updatedAt: now,
                    notes: existing.notes,
                    requireBiometricLock: existing.requireBiometricLock,
                    bookmarks: existing.bookmarks
                )

                let payloadString = try encodeProfileJSON(rotated)
                let updatedIso = formatDate(now)

                let updateStmt = try prepare(
                    """
                    UPDATE profiles
                    SET data_store_uuid = ?2,
                        fingerprint_seed = ?3,
                        json_payload = ?4,
                        updated_at = ?5
                    WHERE id = ?1;
                    """
                )
                defer { sqlite3_finalize(updateStmt) }
                bindText(updateStmt, index: 1, value: rotated.id)
                bindText(updateStmt, index: 2, value: rotated.dataStoreUuid.uuidString)
                sqlite3_bind_int64(updateStmt, 3, Int64(rotated.fingerprintSeed))
                bindText(updateStmt, index: 4, value: payloadString)
                bindText(updateStmt, index: 5, value: updatedIso)
                guard sqlite3_step(updateStmt) == SQLITE_DONE else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }

                let clearTabsStmt = try prepare("DELETE FROM profile_tabs WHERE profile_id = ?1;")
                defer { sqlite3_finalize(clearTabsStmt) }
                bindText(clearTabsStmt, index: 1, value: rotated.id)
                guard sqlite3_step(clearTabsStmt) == SQLITE_DONE else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }

                let enqueueStmt = try prepare(
                    """
                    INSERT OR IGNORE INTO pending_store_deletions (store_uuid, created_at)
                    VALUES (?1, ?2);
                    """
                )
                defer { sqlite3_finalize(enqueueStmt) }
                bindText(enqueueStmt, index: 1, value: oldUuid.uuidString)
                bindText(enqueueStmt, index: 2, value: updatedIso)
                guard sqlite3_step(enqueueStmt) == SQLITE_DONE else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }

                try insertEventLocked(
                    profileId: rotated.id,
                    eventType: "rotate_identity",
                    detail: "oldUuid=\(oldUuid.uuidString),newUuid=\(newUuid.uuidString),seed=\(resolvedSeed)",
                    createdAt: now
                )

                return oldUuid
            }
        }
    }

    public func listPendingStoreDeletions() throws -> [UUID] {
        try queue.sync {
            let stmt = try prepare(
                """
                SELECT store_uuid
                FROM pending_store_deletions
                ORDER BY created_at ASC, store_uuid ASC
                LIMIT 200;
                """
            )
            defer { sqlite3_finalize(stmt) }

            var uuids: [UUID] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    if let raw = columnString(stmt, index: 0), let uuid = UUID(uuidString: raw) {
                        uuids.append(uuid)
                    }
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return uuids
        }
    }

    public func markStoreDeletionCompleted(_ storeUuid: UUID) throws {
        try queue.sync {
            let stmt = try prepare("DELETE FROM pending_store_deletions WHERE store_uuid = ?1;")
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: storeUuid.uuidString)
            guard sqlite3_step(stmt) == SQLITE_DONE else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
    }

    public func saveTabs(profileId: String, tabs: [ProfileTabRecord]) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        try queue.sync {
            try withTransactionLocked {
                guard try profileExistsLocked(id: profileId) else {
                    throw ProfileSQLiteError.profileNotFound(profileId)
                }

                let deleteStmt = try prepare("DELETE FROM profile_tabs WHERE profile_id = ?1;")
                defer { sqlite3_finalize(deleteStmt) }
                bindText(deleteStmt, index: 1, value: profileId)
                guard sqlite3_step(deleteStmt) == SQLITE_DONE else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }

                let insertStmt = try prepare(
                    """
                    INSERT INTO profile_tabs (id, profile_id, url_string, title, position, interaction_state, updated_at)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7);
                    """
                )
                defer { sqlite3_finalize(insertStmt) }

                for (fallbackIndex, tab) in tabs.enumerated() {
                    sqlite3_reset(insertStmt)
                    sqlite3_clear_bindings(insertStmt)

                    bindText(insertStmt, index: 1, value: tab.id.uuidString)
                    bindText(insertStmt, index: 2, value: profileId)
                    bindText(insertStmt, index: 3, value: tab.urlString)
                    bindText(insertStmt, index: 4, value: tab.title)
                    sqlite3_bind_int(insertStmt, 5, Int32(tab.position >= 0 ? tab.position : fallbackIndex))

                    if let state = tab.interactionState {
                        if state.isEmpty {
                            _ = sqlite3_bind_zeroblob(insertStmt, 6, 0)
                        } else {
                            _ = state.withUnsafeBytes { rawBuf in
                                sqlite3_bind_blob(
                                    insertStmt,
                                    6,
                                    rawBuf.baseAddress,
                                    Int32(state.count),
                                    nyxiumSQLiteTransient
                                )
                            }
                        }
                    } else {
                        sqlite3_bind_null(insertStmt, 6)
                    }

                    bindText(insertStmt, index: 7, value: formatDate(tab.updatedAt))

                    guard sqlite3_step(insertStmt) == SQLITE_DONE else {
                        throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                    }
                }
            }
        }
    }

    public func loadTabs(profileId: String) throws -> [ProfileTabRecord] {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT id, profile_id, url_string, title, position, interaction_state, updated_at
                FROM profile_tabs
                WHERE profile_id = ?1
                ORDER BY position ASC, updated_at ASC
                LIMIT 200;
                """
            )
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)

            var tabs: [ProfileTabRecord] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    guard let idStr = columnString(stmt, index: 0),
                          let tabId = UUID(uuidString: idStr),
                          let rowProfileId = columnString(stmt, index: 1),
                          let urlString = columnString(stmt, index: 2),
                          let title = columnString(stmt, index: 3),
                          let updatedStr = columnString(stmt, index: 6) else {
                        continue
                    }
                    let position = Int(sqlite3_column_int(stmt, 4))
                    let interactionState = columnData(stmt, index: 5)
                    let updatedAt = parseDate(updatedStr) ?? Date()
                    tabs.append(
                        ProfileTabRecord(
                            id: tabId,
                            profileId: rowProfileId,
                            urlString: urlString,
                            title: title,
                            position: position,
                            interactionState: interactionState,
                            updatedAt: updatedAt
                        )
                    )
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return tabs
        }
    }

    public func seedDefaultProfileIfEmpty() throws -> NyxiumProfileRecord? {
        try queue.sync {
            try withTransactionLocked {
                let countStmt = try prepare("SELECT COUNT(*) FROM profiles;")
                defer { sqlite3_finalize(countStmt) }
                guard sqlite3_step(countStmt) == SQLITE_ROW else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
                let total = Int(sqlite3_column_int64(countStmt, 0))
                guard total == 0 else {
                    return nil
                }

                let defaultId = "nyxium_vn"
                let now = Date()
                let profile = NyxiumProfileRecord(
                    id: defaultId,
                    name: "Nyxium VN",
                    customNo: "1",
                    group: nil,
                    dataStoreUuid: UUID(),
                    fingerprintSeed: ProfileValidation.generateUniqueSeed(),
                    locale: "vi-VN",
                    desktopMode: false,
                    proxy: nil,
                    policy: .defaultDirect,
                    createdAt: now,
                    updatedAt: now
                )
                try upsertRowLocked(profile, eventType: "seed_default", eventDetail: "locale=vi-VN")
                return profile
            }
        }
    }

    public func listEvents(profileId: String, limit: Int? = nil) throws -> [ProfileEventRecord] {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        let appliedLimit = min(Self.maxPageLimit, max(1, limit ?? Self.defaultPageLimit))
        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT seq, profile_id, event_type, detail, created_at
                FROM profile_events
                WHERE profile_id = ?1
                ORDER BY seq DESC
                LIMIT ?2;
                """
            )
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            sqlite3_bind_int(stmt, 2, Int32(appliedLimit))

            var events: [ProfileEventRecord] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    let seq = sqlite3_column_int64(stmt, 0)
                    guard let pId = columnString(stmt, index: 1),
                          let eventType = columnString(stmt, index: 2),
                          let detail = columnString(stmt, index: 3),
                          let createdStr = columnString(stmt, index: 4) else {
                        continue
                    }
                    events.append(
                        ProfileEventRecord(
                            id: seq,
                            profileId: pId,
                            eventType: eventType,
                            detail: detail,
                            createdAt: parseDate(createdStr) ?? Date()
                        )
                    )
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return events
        }
    }

    // MARK: - v2 Bookmarks, UserScripts & Zapper Rules

    public func listBookmarks(
        profileId: String,
        limit: Int? = nil,
        offset: Int = 0
    ) throws -> [ProfileBookmark] {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        let appliedLimit = min(Self.maxPageLimit, max(1, limit ?? Self.defaultPageLimit))
        let appliedOffset = max(0, offset)

        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT id, title, url, created_at
                FROM profile_bookmarks
                WHERE profile_id = ?1
                ORDER BY created_at DESC, id ASC
                LIMIT ?2 OFFSET ?3;
                """
            )
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            sqlite3_bind_int(stmt, 2, Int32(appliedLimit))
            sqlite3_bind_int(stmt, 3, Int32(appliedOffset))

            var results: [ProfileBookmark] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    guard let idStr = columnString(stmt, index: 0),
                          let uuid = UUID(uuidString: idStr),
                          let title = columnString(stmt, index: 1),
                          let url = columnString(stmt, index: 2),
                          let createdStr = columnString(stmt, index: 3) else {
                        continue
                    }
                    results.append(
                        ProfileBookmark(
                            id: uuid,
                            title: title,
                            url: url,
                            createdAt: parseDate(createdStr) ?? Date()
                        )
                    )
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return results
        }
    }

    public func upsertBookmark(profileId: String, bookmark: ProfileBookmark) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        guard ProfileValidation.isValidBookmarkURL(bookmark.url) else {
            throw ProfileSQLiteError.invalidInput("URL bookmark chỉ chấp nhận http:// hoặc https:// hợp lệ.")
        }
        let normalized = ProfileBookmark(
            id: bookmark.id,
            title: bookmark.title,
            url: bookmark.url,
            createdAt: bookmark.createdAt
        )

        try queue.sync {
            try withTransactionLocked {
                guard try profileExistsLocked(id: profileId) else {
                    throw ProfileSQLiteError.profileNotFound(profileId)
                }
                try upsertBookmarkRowLocked(profileId: profileId, bookmark: normalized)
            }
        }
    }

    public func replaceBookmarks(profileId: String, bookmarks: [ProfileBookmark]) throws {
        try queue.sync {
            try withTransactionLocked {
                try replaceBookmarksLocked(profileId: profileId, bookmarks: bookmarks)
            }
        }
    }

    public func deleteBookmark(profileId: String, id: UUID) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        try queue.sync {
            let stmt = try prepare("DELETE FROM profile_bookmarks WHERE profile_id = ?1 AND id = ?2;")
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            bindText(stmt, index: 2, value: id.uuidString)
            guard sqlite3_step(stmt) == SQLITE_DONE else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
    }

    public func listUserScripts(
        profileId: String,
        limit: Int? = nil,
        offset: Int = 0
    ) throws -> [ProfileUserScript] {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        let appliedLimit = min(Self.maxPageLimit, max(1, limit ?? Self.defaultPageLimit))
        let appliedOffset = max(0, offset)

        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT id, profile_id, name, match_pattern, source, run_at, enabled, updated_at
                FROM profile_userscripts
                WHERE profile_id = ?1
                ORDER BY updated_at DESC, id ASC
                LIMIT ?2 OFFSET ?3;
                """
            )
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            sqlite3_bind_int(stmt, 2, Int32(appliedLimit))
            sqlite3_bind_int(stmt, 3, Int32(appliedOffset))

            var scripts: [ProfileUserScript] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    guard let id = columnString(stmt, index: 0),
                          let pId = columnString(stmt, index: 1),
                          let name = columnString(stmt, index: 2),
                          let pattern = columnString(stmt, index: 3),
                          let source = columnString(stmt, index: 4),
                          let runAtRaw = columnString(stmt, index: 5),
                          let updatedStr = columnString(stmt, index: 7) else {
                        continue
                    }
                    let runAt = UserScriptRunAt(rawValue: runAtRaw) ?? .documentEnd
                    let enabled = sqlite3_column_int(stmt, 6) != 0
                    scripts.append(
                        ProfileUserScript(
                            id: id,
                            profileId: pId,
                            name: name,
                            matchPattern: pattern,
                            source: source,
                            runAt: runAt,
                            enabled: enabled,
                            updatedAt: parseDate(updatedStr) ?? Date()
                        )
                    )
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return scripts
        }
    }

    public func upsertUserScript(_ script: ProfileUserScript) throws {
        try queue.sync {
            try withTransactionLocked {
                try upsertUserScriptLocked(script)
            }
        }
    }

    public func deleteUserScript(profileId: String, id: String) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        try queue.sync {
            let stmt = try prepare("DELETE FROM profile_userscripts WHERE profile_id = ?1 AND id = ?2;")
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            bindText(stmt, index: 2, value: id)
            guard sqlite3_step(stmt) == SQLITE_DONE else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
    }

    public func listZapperRules(
        profileId: String,
        limit: Int? = nil,
        offset: Int = 0
    ) throws -> [ZapperRule] {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        let appliedLimit = min(Self.maxPageLimit, max(1, limit ?? Self.defaultPageLimit))
        let appliedOffset = max(0, offset)

        return try queue.sync {
            let stmt = try prepare(
                """
                SELECT id, profile_id, host_pattern, selector, created_at
                FROM zapper_rules
                WHERE profile_id = ?1
                ORDER BY created_at DESC, id ASC
                LIMIT ?2 OFFSET ?3;
                """
            )
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            sqlite3_bind_int(stmt, 2, Int32(appliedLimit))
            sqlite3_bind_int(stmt, 3, Int32(appliedOffset))

            var rules: [ZapperRule] = []
            while true {
                let rc = sqlite3_step(stmt)
                if rc == SQLITE_ROW {
                    guard let id = columnString(stmt, index: 0),
                          let pId = columnString(stmt, index: 1),
                          let hostPattern = columnString(stmt, index: 2),
                          let selector = columnString(stmt, index: 3),
                          let createdStr = columnString(stmt, index: 4) else {
                        continue
                    }
                    rules.append(
                        ZapperRule(
                            id: id,
                            profileId: pId,
                            hostPattern: hostPattern,
                            selector: selector,
                            createdAt: parseDate(createdStr) ?? Date()
                        )
                    )
                } else if rc == SQLITE_DONE {
                    break
                } else {
                    throw ProfileSQLiteError.stepFailed(lastErrorMessage())
                }
            }
            return rules
        }
    }

    public func addZapperRule(_ rule: ZapperRule) throws {
        try queue.sync {
            try withTransactionLocked {
                try addZapperRuleLocked(rule)
            }
        }
    }

    public func deleteZapperRule(profileId: String, id: String) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        try queue.sync {
            let stmt = try prepare("DELETE FROM zapper_rules WHERE profile_id = ?1 AND id = ?2;")
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            bindText(stmt, index: 2, value: id)
            guard sqlite3_step(stmt) == SQLITE_DONE else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
    }

    public func clearZapperRules(profileId: String) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        try queue.sync {
            let stmt = try prepare("DELETE FROM zapper_rules WHERE profile_id = ?1;")
            defer { sqlite3_finalize(stmt) }
            bindText(stmt, index: 1, value: profileId)
            guard sqlite3_step(stmt) == SQLITE_DONE else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
    }

    internal func loadAllBookmarks(profileId: String) throws -> [ProfileBookmark] {
        try paginateAll(maxTotal: 100) { limit, offset in
            try listBookmarks(profileId: profileId, limit: limit, offset: offset)
        }
    }

    internal func loadAllUserScripts(profileId: String) throws -> [ProfileUserScript] {
        try paginateAll(maxTotal: 250) { limit, offset in
            try listUserScripts(profileId: profileId, limit: limit, offset: offset)
        }
    }

    internal func loadAllZapperRules(profileId: String) throws -> [ZapperRule] {
        try paginateAll(maxTotal: 500) { limit, offset in
            try listZapperRules(profileId: profileId, limit: limit, offset: offset)
        }
    }

    private func paginateAll<T>(
        maxTotal: Int,
        fetchPage: (Int, Int) throws -> [T]
    ) throws -> [T] {
        var collected: [T] = []
        var offset = 0
        let pageSize = Self.maxPageLimit
        while collected.count < maxTotal {
            let page = try fetchPage(pageSize, offset)
            if page.isEmpty { break }
            collected.append(contentsOf: page)
            if page.count < pageSize { break }
            offset += page.count
        }
        return collected.count > maxTotal ? Array(collected.prefix(maxTotal)) : collected
    }

    private func upsertBookmarkRowLocked(profileId: String, bookmark: ProfileBookmark) throws {
        let stmt = try prepare(
            """
            INSERT INTO profile_bookmarks (id, profile_id, title, url, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                url = excluded.url
            WHERE profile_bookmarks.profile_id = excluded.profile_id;
            """
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: bookmark.id.uuidString)
        bindText(stmt, index: 2, value: profileId)
        bindText(stmt, index: 3, value: bookmark.title)
        bindText(stmt, index: 4, value: bookmark.url)
        bindText(stmt, index: 5, value: formatDate(bookmark.createdAt))
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    private func upsertProfileLocked(_ profile: NyxiumProfileRecord) throws {
        try validateProfileForStorage(profile)

        if let conflict = try findCaseInsensitiveConflictLocked(profileId: profile.id) {
            throw ProfileSQLiteError.caseInsensitiveIdCollision(requested: profile.id, existing: conflict)
        }

        let existing = try getProfileLocked(id: profile.id)
        let preservedCreatedAt = existing?.createdAt ?? profile.createdAt
        let stored = NyxiumProfileRecord(
            id: profile.id,
            name: profile.name.trimmingCharacters(in: .whitespacesAndNewlines),
            customNo: profile.customNo,
            group: profile.group,
            dataStoreUuid: profile.dataStoreUuid,
            fingerprintSeed: profile.fingerprintSeed,
            locale: profile.locale,
            desktopMode: profile.desktopMode,
            proxy: profile.proxy,
            policy: profile.policy,
            createdAt: preservedCreatedAt,
            updatedAt: profile.updatedAt,
            notes: profile.notes,
            requireBiometricLock: profile.requireBiometricLock,
            bookmarks: profile.bookmarks
        )

        try upsertRowLocked(stored, eventType: "upsert", eventDetail: "seed=\(stored.fingerprintSeed)")
    }

    private func replaceBookmarksLocked(profileId: String, bookmarks: [ProfileBookmark]) throws {
        guard ProfileValidation.isValidProfileId(profileId) else {
            throw ProfileSQLiteError.invalidProfileId(profileId)
        }
        guard try profileExistsLocked(id: profileId) else {
            throw ProfileSQLiteError.profileNotFound(profileId)
        }
        let normalized = ProfileValidation.normalizeBookmarks(bookmarks)
        let delStmt = try prepare("DELETE FROM profile_bookmarks WHERE profile_id = ?1;")
        defer { sqlite3_finalize(delStmt) }
        bindText(delStmt, index: 1, value: profileId)
        guard sqlite3_step(delStmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
        for item in normalized {
            try upsertBookmarkRowLocked(profileId: profileId, bookmark: item)
        }
    }

    private func upsertUserScriptLocked(_ script: ProfileUserScript) throws {
        guard ProfileValidation.isValidProfileId(script.profileId) else {
            throw ProfileSQLiteError.invalidProfileId(script.profileId)
        }
        let cleanId = script.id.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanId.isEmpty, cleanId.count <= 128 else {
            throw ProfileSQLiteError.invalidInput("Mã UserScript không hợp lệ.")
        }
        let cleanName = script.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty else {
            throw ProfileSQLiteError.invalidInput("Tên UserScript không được để trống.")
        }
        guard script.source.utf8.count <= ProfileUserScript.maxSourceBytes else {
            throw ProfileSQLiteError.invalidInput("Mã UserScript vượt quá giới hạn 256 KiB.")
        }
        guard try profileExistsLocked(id: script.profileId) else {
            throw ProfileSQLiteError.profileNotFound(script.profileId)
        }
        let stmt = try prepare(
            """
            INSERT INTO profile_userscripts (id, profile_id, name, match_pattern, source, run_at, enabled, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                match_pattern = excluded.match_pattern,
                source = excluded.source,
                run_at = excluded.run_at,
                enabled = excluded.enabled,
                updated_at = excluded.updated_at
            WHERE profile_userscripts.profile_id = excluded.profile_id;
            """
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: cleanId)
        bindText(stmt, index: 2, value: script.profileId)
        bindText(stmt, index: 3, value: cleanName)
        bindText(stmt, index: 4, value: script.matchPattern)
        bindText(stmt, index: 5, value: script.source)
        bindText(stmt, index: 6, value: script.runAt.rawValue)
        sqlite3_bind_int(stmt, 7, script.enabled ? 1 : 0)
        bindText(stmt, index: 8, value: formatDate(script.updatedAt))
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    private func addZapperRuleLocked(_ rule: ZapperRule) throws {
        guard ProfileValidation.isValidProfileId(rule.profileId) else {
            throw ProfileSQLiteError.invalidProfileId(rule.profileId)
        }
        let cleanSelector = rule.selector.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanSelector.isEmpty, cleanSelector.count <= 1024 else {
            throw ProfileSQLiteError.invalidInput("CSS selector Zapper không hợp lệ.")
        }
        let cleanId = rule.id.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanId.isEmpty, cleanId.count <= 128 else {
            throw ProfileSQLiteError.invalidInput("Mã rule Zapper không hợp lệ.")
        }
        guard try profileExistsLocked(id: rule.profileId) else {
            throw ProfileSQLiteError.profileNotFound(rule.profileId)
        }
        let stmt = try prepare(
            """
            INSERT INTO zapper_rules (id, profile_id, host_pattern, selector, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET
                host_pattern = excluded.host_pattern,
                selector = excluded.selector
            WHERE zapper_rules.profile_id = excluded.profile_id;
            """
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: cleanId)
        bindText(stmt, index: 2, value: rule.profileId)
        bindText(stmt, index: 3, value: rule.hostPattern)
        bindText(stmt, index: 4, value: cleanSelector)
        bindText(stmt, index: 5, value: formatDate(rule.createdAt))
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    // MARK: - Private SQLite Helpers

    private func createSchemaLocked() throws {
        try executeRaw(
            """
            CREATE TABLE IF NOT EXISTS profiles (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                custom_no TEXT,
                group_name TEXT,
                data_store_uuid TEXT NOT NULL,
                fingerprint_seed INTEGER NOT NULL,
                json_payload TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_profiles_updated ON profiles(updated_at DESC, id ASC);

            CREATE TABLE IF NOT EXISTS profile_tabs (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                url_string TEXT NOT NULL,
                title TEXT NOT NULL,
                position INTEGER NOT NULL,
                interaction_state BLOB,
                updated_at TEXT NOT NULL,
                FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_profile_tabs_order ON profile_tabs(profile_id, position ASC, updated_at ASC);

            CREATE TABLE IF NOT EXISTS profile_events (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                profile_id TEXT NOT NULL,
                event_type TEXT NOT NULL,
                detail TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_profile_events_profile ON profile_events(profile_id, seq DESC);

            CREATE TABLE IF NOT EXISTS pending_store_deletions (
                store_uuid TEXT PRIMARY KEY,
                created_at TEXT NOT NULL
            );
            """
        )

        let currentVersion = try readUserVersionLocked()
        if currentVersion < 2 {
            try withTransactionLocked {
                try executeRaw(
                    """
                    CREATE TABLE IF NOT EXISTS zapper_rules (
                        id TEXT PRIMARY KEY,
                        profile_id TEXT NOT NULL,
                        host_pattern TEXT NOT NULL,
                        selector TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_zapper_rules_profile ON zapper_rules(profile_id, created_at DESC, id ASC);

                    CREATE TABLE IF NOT EXISTS profile_userscripts (
                        id TEXT PRIMARY KEY,
                        profile_id TEXT NOT NULL,
                        name TEXT NOT NULL,
                        match_pattern TEXT NOT NULL,
                        source TEXT NOT NULL,
                        run_at TEXT NOT NULL,
                        enabled INTEGER NOT NULL DEFAULT 1,
                        updated_at TEXT NOT NULL,
                        FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_profile_userscripts_profile ON profile_userscripts(profile_id, updated_at DESC, id ASC);

                    CREATE TABLE IF NOT EXISTS profile_bookmarks (
                        id TEXT PRIMARY KEY,
                        profile_id TEXT NOT NULL,
                        title TEXT NOT NULL,
                        url TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_profile_bookmarks_profile ON profile_bookmarks(profile_id, created_at DESC, id ASC);

                    PRAGMA user_version = 2;
                    """
                )
            }
        }
    }

    private func readUserVersionLocked() throws -> Int {
        let stmt = try prepare("PRAGMA user_version;")
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_ROW else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
        return Int(sqlite3_column_int(stmt, 0))
    }

    private func validateProfileForStorage(_ profile: NyxiumProfileRecord) throws {
        guard ProfileValidation.isValidProfileId(profile.id) else {
            throw ProfileSQLiteError.invalidProfileId(profile.id)
        }
        let trimmedName = profile.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            throw ProfileSQLiteError.invalidProfileId(profile.id)
        }
        if let rawCustom = profile.customNo, ProfileValidation.normalizeCustomNo(rawCustom) == nil {
            throw ProfileSQLiteError.invalidCustomNo(rawCustom)
        }
        if let proxy = profile.proxy {
            guard !proxy.host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, proxy.port > 0 else {
                throw ProfileSQLiteError.invalidProxyConfig("Host hoặc cổng proxy rỗng.")
            }
            if let rawRot = proxy.rotationURL,
               !rawRot.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                do {
                    _ = try ProxyStringParser.validateRotationURL(rawRot)
                } catch {
                    throw ProfileSQLiteError.invalidProxyConfig(error.localizedDescription)
                }
            }
        }
        if profile.policy.dohMode == .custom {
            do {
                _ = try DohWireResolver.endpointURL(
                    for: .custom,
                    customURL: profile.policy.dohCustomURL
                )
            } catch {
                throw ProfileSQLiteError.invalidDohCustomURL(profile.policy.dohCustomURL ?? "")
            }
        }
    }

    private func upsertRowLocked(
        _ profile: NyxiumProfileRecord,
        eventType: String,
        eventDetail: String
    ) throws {
        let payload = try encodeProfileJSON(profile)
        let updatedIso = formatDate(profile.updatedAt)

        let stmt = try prepare(
            """
            INSERT INTO profiles (id, name, custom_no, group_name, data_store_uuid, fingerprint_seed, json_payload, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                custom_no = excluded.custom_no,
                group_name = excluded.group_name,
                data_store_uuid = excluded.data_store_uuid,
                fingerprint_seed = excluded.fingerprint_seed,
                json_payload = excluded.json_payload,
                updated_at = excluded.updated_at;
            """
        )
        defer { sqlite3_finalize(stmt) }

        bindText(stmt, index: 1, value: profile.id)
        bindText(stmt, index: 2, value: profile.name)
        bindOptionalText(stmt, index: 3, value: profile.customNo)
        bindOptionalText(stmt, index: 4, value: profile.group)
        bindText(stmt, index: 5, value: profile.dataStoreUuid.uuidString)
        sqlite3_bind_int64(stmt, 6, Int64(profile.fingerprintSeed))
        bindText(stmt, index: 7, value: payload)
        bindText(stmt, index: 8, value: updatedIso)

        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }

        try insertEventLocked(
            profileId: profile.id,
            eventType: eventType,
            detail: eventDetail,
            createdAt: profile.updatedAt
        )
    }

    private func insertEventLocked(
        profileId: String,
        eventType: String,
        detail: String,
        createdAt: Date
    ) throws {
        let stmt = try prepare(
            """
            INSERT INTO profile_events (profile_id, event_type, detail, created_at)
            VALUES (?1, ?2, ?3, ?4);
            """
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: profileId)
        bindText(stmt, index: 2, value: eventType)
        bindText(stmt, index: 3, value: detail)
        bindText(stmt, index: 4, value: formatDate(createdAt))
        guard sqlite3_step(stmt) == SQLITE_DONE else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    private func getProfileLocked(id: String) throws -> NyxiumProfileRecord? {
        let stmt = try prepare("SELECT json_payload FROM profiles WHERE id = ?1 LIMIT 1;")
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: id)
        let rc = sqlite3_step(stmt)
        if rc == SQLITE_ROW {
            guard let jsonText = columnString(stmt, index: 0),
                  let data = jsonText.data(using: .utf8) else {
                return nil
            }
            return try decoder.decode(NyxiumProfileRecord.self, from: data)
        } else if rc == SQLITE_DONE {
            return nil
        } else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    private func profileExistsLocked(id: String) throws -> Bool {
        let stmt = try prepare("SELECT 1 FROM profiles WHERE id = ?1 LIMIT 1;")
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: id)
        let rc = sqlite3_step(stmt)
        if rc == SQLITE_ROW { return true }
        if rc == SQLITE_DONE { return false }
        throw ProfileSQLiteError.stepFailed(lastErrorMessage())
    }

    private func findCaseInsensitiveConflictLocked(profileId: String) throws -> String? {
        let stmt = try prepare(
            "SELECT id FROM profiles WHERE LOWER(id) = LOWER(?1) AND id != ?2 LIMIT 1;"
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: profileId)
        bindText(stmt, index: 2, value: profileId)
        let rc = sqlite3_step(stmt)
        if rc == SQLITE_ROW {
            return columnString(stmt, index: 0)
        } else if rc == SQLITE_DONE {
            return nil
        } else {
            throw ProfileSQLiteError.stepFailed(lastErrorMessage())
        }
    }

    private func loadOtherSeedsLocked(excludingId: String) throws -> Set<UInt32> {
        let stmt = try prepare(
            """
            SELECT fingerprint_seed
            FROM profiles
            WHERE id != ?1
            ORDER BY fingerprint_seed ASC
            LIMIT 1000;
            """
        )
        defer { sqlite3_finalize(stmt) }
        bindText(stmt, index: 1, value: excludingId)
        var seeds = Set<UInt32>()
        while true {
            let rc = sqlite3_step(stmt)
            if rc == SQLITE_ROW {
                let raw = sqlite3_column_int64(stmt, 0)
                if raw > 0 && raw <= Int64(UInt32.max) {
                    seeds.insert(UInt32(raw))
                }
            } else if rc == SQLITE_DONE {
                break
            } else {
                throw ProfileSQLiteError.stepFailed(lastErrorMessage())
            }
        }
        return seeds
    }

    private func encodeProfileJSON(_ profile: NyxiumProfileRecord) throws -> String {
        let data = try encoder.encode(profile)
        guard let str = String(data: data, encoding: .utf8) else {
            throw ProfileSQLiteError.encodingFailed("Chuyển đổi UTF-8 thất bại")
        }
        return str
    }

    private func withTransactionLocked<T>(_ body: () throws -> T) throws -> T {
        try executeRaw("BEGIN IMMEDIATE TRANSACTION;")
        do {
            let result = try body()
            try executeRaw("COMMIT TRANSACTION;")
            return result
        } catch {
            try? executeRaw("ROLLBACK TRANSACTION;")
            throw error
        }
    }

    private func executeRaw(_ sql: String) throws {
        guard let db else {
            throw ProfileSQLiteError.openFailed("Kết nối cơ sở dữ liệu đã đóng")
        }
        var errPtr: UnsafeMutablePointer<CChar>?
        let rc = sqlite3_exec(db, sql, nil, nil, &errPtr)
        if rc != SQLITE_OK {
            let msg = errPtr.map { String(cString: $0) } ?? lastErrorMessage()
            if let errPtr {
                sqlite3_free(errPtr)
            }
            throw ProfileSQLiteError.stepFailed(msg)
        }
    }

    private func prepare(_ sql: String) throws -> OpaquePointer {
        guard let db else {
            throw ProfileSQLiteError.openFailed("Kết nối cơ sở dữ liệu đã đóng")
        }
        var stmt: OpaquePointer?
        let rc = sqlite3_prepare_v2(db, sql, -1, &stmt, nil)
        guard rc == SQLITE_OK, let prepared = stmt else {
            throw ProfileSQLiteError.prepareFailed(lastErrorMessage())
        }
        return prepared
    }

    private func bindText(_ stmt: OpaquePointer, index: Int32, value: String) {
        _ = value.withCString { cStr in
            sqlite3_bind_text(stmt, index, cStr, -1, nyxiumSQLiteTransient)
        }
    }

    private func bindOptionalText(_ stmt: OpaquePointer, index: Int32, value: String?) {
        if let value {
            bindText(stmt, index: index, value: value)
        } else {
            sqlite3_bind_null(stmt, index)
        }
    }

    private func columnString(_ stmt: OpaquePointer, index: Int32) -> String? {
        guard sqlite3_column_type(stmt, index) != SQLITE_NULL,
              let ptr = sqlite3_column_text(stmt, index) else {
            return nil
        }
        return String(cString: ptr)
    }

    private func columnData(_ stmt: OpaquePointer, index: Int32) -> Data? {
        guard sqlite3_column_type(stmt, index) != SQLITE_NULL else {
            return nil
        }
        let byteCount = Int(sqlite3_column_bytes(stmt, index))
        guard byteCount > 0 else {
            return Data()
        }
        guard let blob = sqlite3_column_blob(stmt, index) else {
            return Data()
        }
        return Data(bytes: blob, count: byteCount)
    }

    private func formatDate(_ date: Date) -> String {
        isoFormatter.string(from: date)
    }

    private func parseDate(_ raw: String) -> Date? {
        isoFormatter.date(from: raw) ?? fallbackIsoFormatter.date(from: raw)
    }

    private func lastErrorMessage() -> String {
        guard let db else { return "Kết nối cơ sở dữ liệu đã đóng" }
        return String(cString: sqlite3_errmsg(db))
    }

    private static func excludeFromBackup(_ url: URL) {
        var mutable = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        do {
            try mutable.setResourceValues(values)
        } catch {
            logger.error("[ProfileSQLiteStore] Failed to set isExcludedFromBackup [target=\(url.lastPathComponent, privacy: .public)] | error=\(error.localizedDescription, privacy: .public)")
        }
    }
}
