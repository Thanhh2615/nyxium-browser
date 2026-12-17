import SwiftUI

/// Native SwiftUI Inset-Grouped Form for creating and editing Nyxium profiles,
/// Keychain proxy credentials, SSRF probing, IP rotation, Nyxium Shield, ISP Bypass, and bookmarks.
struct ProfileEditorSheet: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    let existingProfile: NyxiumProfileRecord?

    @Environment(\.dismiss) private var dismiss

    // Profile Identity & Behavior
    @State private var name: String = ""
    @State private var profileId: String = ""
    @State private var customNo: String = ""
    @State private var group: String = "Default"
    @State private var locale: String = "vi-VN"
    @State private var desktopMode: Bool = false
    @State private var webrtcRelayGuardEnabled: Bool = false
    @State private var requireBiometricLock: Bool = false
    @State private var notes: String = ""
    @State private var bookmarks: [ProfileBookmark] = []
    @State private var newBookmarkTitle: String = ""
    @State private var newBookmarkUrl: String = ""

    // Proxy & Keychain
    @State private var rawProxyPaste: String = ""
    @State private var useProxy: Bool = false
    @State private var proxyProtocol: ProxyProtocol = .socks5
    @State private var proxyHost: String = ""
    @State private var proxyPort: String = "1080"
    @State private var proxyUsername: String = ""
    @State private var proxyPassword: String = ""
    @State private var clearSavedPassword: Bool = false
    @State private var rotationURL: String = ""

    // Shield, Privacy & ISP Bypass
    @State private var adBlockEnabled: Bool = true
    @State private var adBlockLevel: AdBlockLevel = .standard
    @State private var customDomainsText: String = ""
    @State private var stripTrackingParams: Bool = true
    @State private var cnameUncloakEnabled: Bool = true
    @State private var blockCookieBanners: Bool = true
    @State private var httpsOnlyMode: Bool = false
    @State private var dohMode: DohMode = .off
    @State private var dohCustomURL: String = ""
    @State private var tlsFragmentEnabled: Bool = false
    @State private var tlsFragmentSize: Int = 2
    @State private var popupMode: PopupMode = .block

    // Sub-sheets & Counts
    @State private var showUserScriptsSheet: Bool = false
    @State private var showCookieBridgeSheet: Bool = false
    @State private var zapperRuleCount: Int = 0
    @State private var userScriptCount: Int = 0

    // Probes, Rotation, Identity & Errors
    @State private var isProbingProxy: Bool = false
    @State private var proxyProbeFeedback: String?
    @State private var proxyProbeSuccess: Bool = false
    @State private var isRotatingIP: Bool = false
    @State private var isSaving: Bool = false
    @State private var validationError: String?
    @State private var keychainEntitlementGuidance: String?
    @State private var showNewIdentityConfirm: Bool = false
    @State private var currentSeedDisplay: UInt32 = 1
    @State private var currentStoreUuidDisplay: UUID = UUID()

    private let supportedLocales = [
        ("vi-VN", "Việt Nam (vi-VN)"),
        ("en-US", "Hoa Kỳ (en-US)"),
        ("en-GB", "Anh Quốc (en-GB)"),
        ("en-SG", "Singapore (en-SG)"),
        ("ja-JP", "Nhật Bản (ja-JP)"),
        ("ko-KR", "Hàn Quốc (ko-KR)"),
        ("de-DE", "Đức (de-DE)"),
        ("fr-FR", "Pháp (fr-FR)"),
        ("en-AU", "Úc (en-AU)"),
        ("en-CA", "Canada (en-CA)"),
    ]

    private var isEditing: Bool { existingProfile != nil }

    var body: some View {
        NavigationStack {
            Form {
                if let guidance = keychainEntitlementGuidance {
                    keychainEntitlementWarningSection(guidance)
                }

                if let errorMsg = validationError {
                    Section {
                        Label(errorMsg, systemImage: "exclamationmark.triangle.fill")
                            .font(NyxiumType.subtitle.weight(.medium))
                            .foregroundStyle(NyxiumTheme.dangerInk)
                    }
                    .listRowBackground(NyxiumTheme.dangerSoft)
                }

                profileSection
                proxySection
                shieldAndIspSection
                notesAndBookmarksSection

                if let existing = existingProfile {
                    scriptsZapperAndCookiesSection(existing)
                    technicalIdentitySection(existing)
                }
            }
            .tint(NyxiumTheme.accent)
            .scrollContentBackground(.hidden)
            .background(NyxiumTheme.bg)
            .navigationTitle(isEditing ? "Cài đặt hồ sơ" : "Hồ sơ mới")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Hủy") {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(isEditing ? "Lưu" : "Tạo") {
                        Task { await saveProfile() }
                    }
                    .fontWeight(.semibold)
                    .disabled(isSaving)
                }
            }
            .onAppear {
                loadInitialValues()
            }
            .sheet(isPresented: $showUserScriptsSheet, onDismiss: refreshAuxiliaryCounts) {
                if let existing = existingProfile {
                    ProfileUserScriptsSheet(coordinator: coordinator, profileId: existing.id)
                        .preferredColorScheme(coordinator.themeMode.colorScheme)
                }
            }
            .sheet(isPresented: $showCookieBridgeSheet) {
                if let existing = existingProfile {
                    ProfileCookieBridgeSheet(coordinator: coordinator, profile: existing)
                        .preferredColorScheme(coordinator.themeMode.colorScheme)
                }
            }
            .alert("Đổi danh tính mới", isPresented: $showNewIdentityConfirm) {
                Button("Hủy", role: .cancel) {}
                Button("Đổi danh tính") {
                    Task { await triggerNewIdentity() }
                }
            } message: {
                Text("Xóa toàn bộ Cookie, LocalStorage và Cache của hồ sơ này, đồng thời cấp kho dữ liệu và Fingerprint Seed mới.")
            }
        }
    }

    private func keychainEntitlementWarningSection(_ message: String) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 6) {
                Label("Lỗi Keychain -34018", systemImage: "key.fill")
                    .font(NyxiumType.rowTitle)
                    .foregroundStyle(NyxiumTheme.warnInk)
                Text(message)
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(NyxiumTheme.inkSoft)
                Text("TrollStore cần gói Nyxium-iOS-TrollStore.tipa đã fakesign ldid. AltStore, SideStore hoặc Sideloadly dùng chứng chỉ ký cá nhân hợp lệ.")
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(NyxiumTheme.muted)
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(NyxiumTheme.warnSoft)
    }

    private var profileSection: some View {
        Section {
            TextField("Tên hồ sơ", text: $name)
                .font(NyxiumType.rowTitle)
                .textInputAutocapitalization(.words)

            HStack {
                Text("Nhóm")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                TextField("Default", text: $group)
                    .multilineTextAlignment(.trailing)
                    .foregroundStyle(NyxiumTheme.muted)
            }

            HStack {
                Text("Số thứ tự")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                TextField("1", text: $customNo)
                    .keyboardType(.numberPad)
                    .font(NyxiumType.rowTitle.monospacedDigit())
                    .multilineTextAlignment(.trailing)
                    .foregroundStyle(NyxiumTheme.muted)
                    .frame(maxWidth: 110)
            }

            if !isEditing {
                HStack {
                    Text("Profile ID")
                        .foregroundStyle(NyxiumTheme.ink)
                    Spacer()
                    TextField("profile_id", text: $profileId)
                        .font(NyxiumType.subtitle.monospaced())
                        .multilineTextAlignment(.trailing)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .foregroundStyle(NyxiumTheme.muted)
                    Button {
                        NyxiumHaptics.impact(.light)
                        let taken = Set(coordinator.profiles.map(\.id))
                        profileId = ProfileValidation.generateSafeProfileId(takenIds: taken)
                    } label: {
                        Image(systemName: "arrow.triangle.2.circlepath")
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(NyxiumTheme.accent)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Tạo lại Profile ID")
                }
            }

            Picker("Ngôn ngữ & Vùng", selection: $locale) {
                ForEach(supportedLocales, id: \.0) { code, title in
                    Text(title).tag(code)
                }
            }

            Toggle("Mặc định mở Desktop Safari", isOn: $desktopMode)

            Toggle(isOn: $webrtcRelayGuardEnabled) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bảo vệ WebRTC (Relay Only)")
                    Text("Ngăn rò rỉ IP LAN qua WebRTC; tự bật khi gắn Proxy.")
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.muted)
                }
            }

            Toggle(
                isOn: Binding(
                    get: { requireBiometricLock },
                    set: { next in
                        if next && !coordinator.canEvaluateBiometrics {
                            requireBiometricLock = false
                            validationError = "Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa."
                        } else {
                            requireBiometricLock = next
                        }
                    }
                )
            ) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Khóa Face ID cho hồ sơ này")
                    Text(
                        coordinator.canEvaluateBiometrics
                            ? "Yêu cầu Face ID hoặc mật mã khi mở hồ sơ."
                            : "Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa."
                    )
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(coordinator.canEvaluateBiometrics ? NyxiumTheme.muted : NyxiumTheme.warnInk)
                }
            }
            .disabled(!coordinator.canEvaluateBiometrics && !requireBiometricLock)
        } header: {
            Text("Hồ sơ")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private var proxySection: some View {
        Section {
            Picker("Chế độ mạng", selection: Binding(
                get: { useProxy ? proxyProtocol.rawValue : "direct" },
                set: { newValue in
                    if newValue == "direct" {
                        useProxy = false
                        proxyProbeFeedback = nil
                    } else if let proto = ProxyProtocol(rawValue: newValue) {
                        let wasDirect = !useProxy
                        useProxy = true
                        proxyProtocol = proto
                        if wasDirect {
                            webrtcRelayGuardEnabled = true
                        }
                    }
                }
            )) {
                Text("Trực tiếp (Direct)").tag("direct")
                Text("HTTP Proxy").tag(ProxyProtocol.http.rawValue)
                Text("HTTPS Proxy").tag(ProxyProtocol.https.rawValue)
                Text("SOCKS5 Proxy").tag(ProxyProtocol.socks5.rawValue)
            }

            TextField("Dán chuỗi proxy (socks5://user:pass@host:port)", text: $rawProxyPaste)
                .font(NyxiumType.subtitle.monospaced())
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)

            if !rawProxyPaste.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Button("Tách chuỗi Proxy") {
                    parsePastedProxy()
                }
                .foregroundStyle(NyxiumTheme.accent)
            }

            if useProxy {
                TextField("Host / IP", text: $proxyHost)
                    .font(NyxiumType.body.monospaced())
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)

                TextField("Port (1–65535)", text: $proxyPort)
                    .font(NyxiumType.body.monospacedDigit())
                    .keyboardType(.numberPad)

                TextField("Username (tùy chọn)", text: $proxyUsername)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)

                SecureField("Password (lưu trong Keychain)", text: $proxyPassword)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .onChange(of: proxyPassword) { _, newValue in
                        if !newValue.isEmpty {
                            clearSavedPassword = false
                        }
                    }

                if isEditing {
                    Toggle("Xóa mật khẩu proxy đã lưu", isOn: $clearSavedPassword)
                }

                TextField("Rotation URL (chỉ https://, tùy chọn)", text: $rotationURL)
                    .font(NyxiumType.subtitle.monospaced())
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)

                Button {
                    Task { await probeProxyConnection() }
                } label: {
                    HStack {
                        Text(isProbingProxy ? "Đang kiểm tra kết nối..." : "Kiểm tra kết nối Proxy")
                        Spacer()
                        if isProbingProxy {
                            ProgressView().controlSize(.small)
                        }
                    }
                    .foregroundStyle(NyxiumTheme.accent)
                }
                .disabled(isProbingProxy)

                if !rotationURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Button {
                        Task { await rotateProxyIP() }
                    } label: {
                        HStack {
                            Text(isRotatingIP ? "Đang xoay IP..." : "Xoay IP ngay")
                            Spacer()
                            if isRotatingIP {
                                ProgressView().controlSize(.small)
                            }
                        }
                        .foregroundStyle(NyxiumTheme.accent)
                    }
                    .disabled(isRotatingIP)
                }

                if let feedback = proxyProbeFeedback {
                    Text(feedback)
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(proxyProbeSuccess ? NyxiumTheme.okInk : NyxiumTheme.dangerInk)
                }
            }
        } header: {
            Text("Proxy")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        } footer: {
            if useProxy {
                Text("Mật khẩu proxy được lưu an toàn trong iOS Keychain (ThisDeviceOnly).")
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(NyxiumTheme.muted)
            }
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private var shieldAndIspSection: some View {
        Section {
            Toggle(isOn: $adBlockEnabled) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bật Nyxium Shield")
                    Text("Chặn quảng cáo & tracker ở tầng Relay.")
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.muted)
                }
            }

            if adBlockEnabled {
                Picker("Mức độ lọc", selection: $adBlockLevel) {
                    ForEach(AdBlockLevel.allCases, id: \.self) { level in
                        Text(level.displayNameVi).tag(level)
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("Tên miền chặn thêm (tối đa 200)")
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.muted)
                    TextEditor(text: $customDomainsText)
                        .font(NyxiumType.subtitle.monospaced())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .frame(minHeight: 74)
                        .padding(8)
                        .background(
                            NyxiumTheme.surfaceSunken,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                        )
                }
                .padding(.vertical, 4)
            }

            Picker("Secure DNS (DoH)", selection: $dohMode) {
                ForEach(DohMode.allCases, id: \.self) { mode in
                    Text(mode.displayNameVi).tag(mode)
                }
            }

            if dohMode == .custom {
                TextField("Custom DoH URL (https://...)", text: $dohCustomURL)
                    .font(NyxiumType.subtitle.monospaced())
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
            }

            Toggle(isOn: $tlsFragmentEnabled) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Phân mảnh TLS ClientHello SNI")
                    Text("Tách 3 mảnh nhịp 4ms khi chạy trực tiếp để vượt DPI.")
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.muted)
                }
            }

            if tlsFragmentEnabled {
                Stepper("Kích thước mảnh đầu: \(tlsFragmentSize)B", value: $tlsFragmentSize, in: 1...64)
            }

            Picker("Cửa sổ bật lên (Popup)", selection: $popupMode) {
                ForEach(PopupMode.allCases, id: \.self) { mode in
                    Text(mode.displayNameVi).tag(mode)
                }
            }

            Toggle("Cắt tham số theo dõi URL", isOn: $stripTrackingParams)
            Toggle("Chặn CNAME Cloaking", isOn: $cnameUncloakEnabled)
            Toggle("Ẩn banner Cookie", isOn: $blockCookieBanners)
            Toggle("Ép HTTPS-Only", isOn: $httpsOnlyMode)
        } header: {
            Text("Shield & Vượt chặn")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private var notesAndBookmarksSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text("Ghi chú hồ sơ")
                    .font(NyxiumType.subtitle)
                    .foregroundStyle(NyxiumTheme.muted)
                TextEditor(text: $notes)
                    .font(NyxiumType.body)
                    .frame(minHeight: 72)
                    .padding(8)
                    .background(
                        NyxiumTheme.surfaceSunken,
                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                    )
            }
            .padding(.vertical, 4)

            ForEach(bookmarks) { bm in
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(bm.title)
                            .font(NyxiumType.rowTitle)
                            .foregroundStyle(NyxiumTheme.ink)
                            .lineLimit(1)
                        Text(bm.url)
                            .font(NyxiumType.subtitle.monospaced())
                            .foregroundStyle(NyxiumTheme.muted)
                            .lineLimit(1)
                    }
                    Spacer()
                    Button(role: .destructive) {
                        bookmarks.removeAll { $0.id == bm.id }
                    } label: {
                        Image(systemName: "trash")
                            .font(.system(size: 14))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(NyxiumTheme.danger)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                TextField("Tiêu đề Bookmark mới", text: $newBookmarkTitle)
                    .font(NyxiumType.body)
                TextField("https://example.com", text: $newBookmarkUrl)
                    .font(NyxiumType.subtitle.monospaced())
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
            }

            Button("Thêm Bookmark") {
                addDraftBookmark()
            }
            .foregroundStyle(NyxiumTheme.accent)
            .disabled(newBookmarkUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } header: {
            Text("Ghi chú & Bookmark")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private func scriptsZapperAndCookiesSection(_ profile: NyxiumProfileRecord) -> some View {
        Section {
            Button {
                showUserScriptsSheet = true
            } label: {
                HStack {
                    Label("UserScripts tùy chỉnh", systemImage: "chevron.left.forwardslash.chevron.right")
                        .foregroundStyle(NyxiumTheme.ink)
                    Spacer()
                    Text("\(userScriptCount)")
                        .font(NyxiumType.subtitle.monospacedDigit())
                        .foregroundStyle(NyxiumTheme.muted)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(NyxiumTheme.faint)
                }
            }

            HStack {
                Label("Luật Element Zapper", systemImage: "wand.and.stars")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                Text("\(zapperRuleCount) luật")
                    .font(NyxiumType.subtitle.monospacedDigit())
                    .foregroundStyle(NyxiumTheme.muted)
            }

            if zapperRuleCount > 0 {
                Button("Dọn toàn bộ luật Zapper", role: .destructive) {
                    Task {
                        try? await coordinator.clearZapperRules(for: profile.id)
                        refreshAuxiliaryCounts()
                        coordinator.showToast("Đã xóa toàn bộ luật Zapper của hồ sơ")
                    }
                }
            }

            Button {
                showCookieBridgeSheet = true
            } label: {
                HStack {
                    Label("Xuất / Nhập Cookie", systemImage: "tray.and.arrow.up.and.arrow.down")
                        .foregroundStyle(NyxiumTheme.ink)
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(NyxiumTheme.faint)
                }
            }
        } header: {
            Text("Mở rộng & Dữ liệu phiên")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private func technicalIdentitySection(_ profile: NyxiumProfileRecord) -> some View {
        Section {
            HStack {
                Text("Profile ID")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                Text(profile.id)
                    .font(NyxiumType.subtitle.monospaced())
                    .foregroundStyle(NyxiumTheme.muted)
            }

            HStack {
                Text("Fingerprint Seed")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                Text("#\(currentSeedDisplay)")
                    .font(NyxiumType.subtitle.monospacedDigit())
                    .foregroundStyle(NyxiumTheme.muted)
            }

            HStack {
                Text("DataStore UUID")
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                Text("\(currentStoreUuidDisplay.uuidString.prefix(12))…")
                    .font(NyxiumType.subtitle.monospaced())
                    .foregroundStyle(NyxiumTheme.muted)
            }

            Button("Đổi danh tính mới (New Identity)") {
                NyxiumHaptics.impact(.medium)
                showNewIdentityConfirm = true
            }
            .foregroundStyle(NyxiumTheme.accent)
        } header: {
            Text("Thông tin kỹ thuật & Danh tính")
                .textCase(nil)
                .font(NyxiumType.sectionHeader)
                .foregroundStyle(NyxiumTheme.muted)
        }
        .listRowBackground(NyxiumTheme.surface)
    }

    private func loadInitialValues() {
        if let profile = existingProfile {
            name = profile.name
            profileId = profile.id
            customNo = profile.customNo ?? ""
            group = profile.group ?? ""
            locale = profile.locale
            desktopMode = profile.desktopMode
            webrtcRelayGuardEnabled = profile.policy.webrtcRelayGuardEnabled
            requireBiometricLock = profile.requireBiometricLock
            notes = profile.notes ?? ""
            bookmarks = coordinator.listBookmarks(for: profile.id)
            currentSeedDisplay = profile.fingerprintSeed
            currentStoreUuidDisplay = profile.dataStoreUuid

            if let proxy = profile.proxy {
                useProxy = true
                proxyProtocol = proxy.proxyProtocol
                proxyHost = proxy.host
                proxyPort = String(proxy.port)
                proxyUsername = proxy.username ?? ""
                rotationURL = proxy.rotationURL ?? ""
            } else {
                useProxy = false
            }
            proxyPassword = ""
            clearSavedPassword = false

            adBlockEnabled = profile.policy.adBlockEnabled
            adBlockLevel = profile.policy.adBlockLevel
            customDomainsText = profile.policy.adBlockCustomDomains.joined(separator: "\n")
            stripTrackingParams = profile.policy.stripTrackingParams
            cnameUncloakEnabled = profile.policy.cnameUncloakEnabled
            blockCookieBanners = profile.policy.blockCookieBanners
            httpsOnlyMode = profile.policy.httpsOnlyMode
            dohMode = profile.policy.dohMode
            dohCustomURL = profile.policy.dohCustomURL ?? ""
            tlsFragmentEnabled = profile.policy.tlsFragmentEnabled
            tlsFragmentSize = ProfilePolicyConfig.clampFragmentSize(profile.policy.tlsFragmentSize)
            popupMode = profile.policy.popupMode
            refreshAuxiliaryCounts()
        } else {
            let takenIds = Set(coordinator.profiles.map(\.id))
            let generatedId = ProfileValidation.generateSafeProfileId(takenIds: takenIds)
            let nextNo = (coordinator.profiles.compactMap { Int($0.customNo ?? "") }.max() ?? coordinator.profiles.count) + 1
            profileId = generatedId
            customNo = String(nextNo)
            name = "Hồ sơ #\(nextNo)"
            group = "Default"
            locale = "vi-VN"
            desktopMode = false
            webrtcRelayGuardEnabled = false
            requireBiometricLock = false
            notes = ""
            bookmarks = []
            useProxy = false
            adBlockEnabled = true
            adBlockLevel = .standard
            stripTrackingParams = true
            cnameUncloakEnabled = true
            blockCookieBanners = true
            httpsOnlyMode = false
            dohMode = .off
            tlsFragmentEnabled = false
            tlsFragmentSize = 2
            popupMode = .block
        }
    }

    private func refreshAuxiliaryCounts() {
        guard let existing = existingProfile else { return }
        zapperRuleCount = coordinator.listZapperRules(for: existing.id).count
        userScriptCount = coordinator.listUserScripts(for: existing.id).count
    }

    private func addDraftBookmark() {
        validationError = nil
        let cleanUrl = newBookmarkUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard ProfileValidation.isValidBookmarkURL(cleanUrl) else {
            validationError = "URL Bookmark chỉ chấp nhận http:// hoặc https:// hợp lệ."
            return
        }
        let item = ProfileBookmark(title: newBookmarkTitle, url: cleanUrl)
        bookmarks.insert(item, at: 0)
        bookmarks = ProfileValidation.normalizeBookmarks(bookmarks)
        newBookmarkTitle = ""
        newBookmarkUrl = ""
        NyxiumHaptics.impact(.light)
    }

    private func parsePastedProxy() {
        validationError = nil
        proxyProbeFeedback = nil
        do {
            let parsed = try ProxyStringParser.parse(rawProxyPaste)
            let wasDirect = !useProxy
            useProxy = true
            proxyProtocol = parsed.config.proxyProtocol
            proxyHost = parsed.config.host
            proxyPort = String(parsed.config.port)
            proxyUsername = parsed.config.username ?? ""
            proxyPassword = parsed.password ?? ""
            clearSavedPassword = false
            if wasDirect {
                webrtcRelayGuardEnabled = true
            }
            proxyProbeSuccess = true
            proxyProbeFeedback = "Đã tách: \(parsed.config.redactedSummary)"
            NyxiumHaptics.notify(.success)
        } catch {
            proxyProbeSuccess = false
            proxyProbeFeedback = error.localizedDescription
            NyxiumHaptics.notify(.error)
        }
    }

    private func probeProxyConnection() async {
        validationError = nil
        let cleanHost = proxyHost.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanHost.isEmpty else {
            proxyProbeSuccess = false
            proxyProbeFeedback = "Vui lòng nhập Host / IP proxy."
            return
        }
        guard let portNum = UInt16(proxyPort.trimmingCharacters(in: .whitespacesAndNewlines)), portNum >= 1 else {
            proxyProbeSuccess = false
            proxyProbeFeedback = "Cổng proxy không hợp lệ (1–65535)."
            return
        }

        if NyxiumCoreBridge.isLocalhostDomain(cleanHost) || NyxiumCoreBridge.isForbiddenIP(cleanHost) {
            proxyProbeSuccess = false
            proxyProbeFeedback = "SSRF Guard: Chặn địa chỉ nội bộ '\(cleanHost)'."
            NyxiumHaptics.notify(.error)
            return
        }

        isProbingProxy = true
        let result = await ProxyProbeService.checkTCPReachability(host: cleanHost, port: portNum, timeoutSeconds: 5.0)
        isProbingProxy = false

        proxyProbeSuccess = result.reachable
        if result.reachable {
            let ms = result.latencyMs ?? 1
            proxyProbeFeedback = "OK · SSRF an toàn · TCP \(ms)ms"
            NyxiumHaptics.notify(.success)
        } else {
            proxyProbeFeedback = "Lỗi · \(result.error ?? "Không kết nối được")"
            NyxiumHaptics.notify(.error)
        }
    }

    private func rotateProxyIP() async {
        validationError = nil
        isRotatingIP = true
        defer { isRotatingIP = false }

        do {
            let status = try await ProxyProbeService.triggerRotation(urlString: rotationURL)
            proxyProbeSuccess = true
            proxyProbeFeedback = "Xoay IP thành công (HTTP \(status))"
            NyxiumHaptics.notify(.success)
        } catch {
            proxyProbeSuccess = false
            proxyProbeFeedback = error.localizedDescription
            NyxiumHaptics.notify(.error)
        }
    }

    private func triggerNewIdentity() async {
        guard let existing = existingProfile else { return }
        do {
            try await coordinator.performNewIdentity(for: existing.id)
            if let refreshed = coordinator.profiles.first(where: { $0.id == existing.id }) {
                currentSeedDisplay = refreshed.fingerprintSeed
                currentStoreUuidDisplay = refreshed.dataStoreUuid
            }
            NyxiumHaptics.notify(.success)
        } catch {
            validationError = error.localizedDescription
            NyxiumHaptics.notify(.error)
        }
    }

    private func saveProfile() async {
        validationError = nil
        keychainEntitlementGuidance = nil

        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            validationError = "Tên hồ sơ không được để trống."
            return
        }

        let finalId = existingProfile?.id ?? profileId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard ProfileValidation.isValidProfileId(finalId) else {
            validationError = "Profile ID chỉ cho phép chữ, số, '_', '-' (1–128 ký tự)."
            return
        }

        if requireBiometricLock
            && !coordinator.canEvaluateBiometrics
            && !(existingProfile?.requireBiometricLock ?? false) {
            validationError = "Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa."
            return
        }

        guard let proxyResult = buildValidatedProxyConfig(),
              let policy = buildValidatedPolicy() else {
            return
        }

        let latestExisting = coordinator.profiles.first(where: { $0.id == finalId }) ?? existingProfile
        let takenSeeds = Set(coordinator.profiles.map(\.fingerprintSeed))
        let record = NyxiumProfileRecord(
            id: finalId,
            name: trimmedName,
            customNo: ProfileValidation.normalizeCustomNo(customNo),
            group: group.trimmingCharacters(in: .whitespacesAndNewlines),
            dataStoreUuid: isEditing ? currentStoreUuidDisplay : UUID(),
            fingerprintSeed: isEditing ? currentSeedDisplay : ProfileValidation.generateUniqueSeed(takenSeeds: takenSeeds),
            locale: locale,
            desktopMode: desktopMode,
            proxy: proxyResult.config,
            policy: policy,
            createdAt: latestExisting?.createdAt ?? Date(),
            updatedAt: Date(),
            notes: notes,
            requireBiometricLock: requireBiometricLock,
            bookmarks: bookmarks
        )

        let passwordToSave = proxyPassword.isEmpty ? nil : proxyPassword

        isSaving = true
        defer { isSaving = false }

        do {
            if isEditing {
                try await coordinator.updateProfile(
                    record,
                    proxyPassword: passwordToSave,
                    clearPassword: clearSavedPassword
                )
            } else {
                try await coordinator.createProfile(record, proxyPassword: passwordToSave)
            }
            NyxiumHaptics.notify(.success)
            dismiss()
        } catch let kcError as KeychainStoreError where kcError == .missingEntitlement {
            keychainEntitlementGuidance = kcError.localizedDescription
            NyxiumHaptics.notify(.error)
        } catch {
            let desc = error.localizedDescription
            if desc.contains("-34018") {
                keychainEntitlementGuidance = desc
            } else {
                validationError = desc
            }
            NyxiumHaptics.notify(.error)
        }
    }

    private struct ValidatedProxyBox {
        let config: ProfileProxyConfig?
    }

    private func buildValidatedProxyConfig() -> ValidatedProxyBox? {
        guard useProxy else {
            return ValidatedProxyBox(config: nil)
        }

        let cleanHost = proxyHost.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanHost.isEmpty,
              !cleanHost.contains("/"),
              !cleanHost.contains("\\"),
              !cleanHost.contains("@") else {
            validationError = "Host / IP proxy không hợp lệ."
            return nil
        }

        if NyxiumCoreBridge.isLocalhostDomain(cleanHost) || NyxiumCoreBridge.isForbiddenIP(cleanHost) {
            validationError = "Địa chỉ proxy '\(cleanHost)' bị chặn bởi SSRF Guard."
            return nil
        }

        guard let parsedPort = UInt16(proxyPort.trimmingCharacters(in: .whitespacesAndNewlines)), parsedPort >= 1 else {
            validationError = "Port proxy phải nằm trong khoảng 1–65535."
            return nil
        }

        let trimmedRot = rotationURL.trimmingCharacters(in: .whitespacesAndNewlines)
        var validatedRot: String?
        if !trimmedRot.isEmpty {
            do {
                validatedRot = try ProxyStringParser.validateRotationURL(trimmedRot)
            } catch {
                validationError = error.localizedDescription
                return nil
            }
        }

        let trimmedUser = proxyUsername.trimmingCharacters(in: .whitespacesAndNewlines)
        let config = ProfileProxyConfig(
            proxyProtocol: proxyProtocol,
            host: cleanHost,
            port: parsedPort,
            username: trimmedUser.isEmpty ? nil : trimmedUser,
            rotationURL: validatedRot
        )
        return ValidatedProxyBox(config: config)
    }

    private func buildValidatedPolicy() -> ProfilePolicyConfig? {
        var validatedDohCustomURL: String?
        if dohMode == .custom {
            do {
                validatedDohCustomURL = try DohWireResolver.endpointURL(
                    for: .custom,
                    customURL: dohCustomURL
                )?.absoluteString
            } catch {
                validationError = error.localizedDescription
                return nil
            }
        }

        let customDomains = ProfileValidation.normalizeCustomDomains(fromText: customDomainsText)
        return ProfilePolicyConfig(
            adBlockEnabled: adBlockEnabled,
            adBlockLevel: adBlockLevel,
            adBlockCustomDomains: customDomains,
            dohMode: dohMode,
            dohCustomURL: validatedDohCustomURL,
            tlsFragmentEnabled: tlsFragmentEnabled,
            tlsFragmentSize: ProfilePolicyConfig.clampFragmentSize(tlsFragmentSize),
            webrtcRelayGuardEnabled: webrtcRelayGuardEnabled,
            popupMode: popupMode,
            stripTrackingParams: stripTrackingParams,
            cnameUncloakEnabled: cnameUncloakEnabled,
            blockCookieBanners: blockCookieBanners,
            httpsOnlyMode: httpsOnlyMode
        )
    }
}
