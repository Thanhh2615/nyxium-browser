import SwiftUI

/// Primary full-bleed iOS native browser workspace with Safari-style bottom bar,
/// calm editorial Start Page, and rich native Bottom Sheet for page tools & privacy switches.
struct BrowserWorkspaceView: View {
    @Bindable var coordinator: ProfileSessionCoordinator

    @State private var urlDraft: String = ""
    @FocusState private var isAddressFocused: Bool
    @State private var isChromeCollapsed: Bool = false

    @State private var isFindInPageActive: Bool = false
    @State private var findQuery: String = ""
    @FocusState private var isFindFocused: Bool

    private enum PendingPostSheetAction {
        case roster
        case editProfile(NyxiumProfileRecord)
        case reader(ReaderArticle)
        case quickBurn
    }

    @State private var showPageToolsSheet: Bool = false
    @State private var showTabSwitcher: Bool = false
    @State private var showProfileRoster: Bool = false
    @State private var editingActiveProfile: NyxiumProfileRecord?
    @State private var pendingSheetAction: PendingPostSheetAction?
    @State private var readerArticle: ReaderArticle?
    @State private var confirmQuickBurn: Bool = false

    private var isShowingStartPage: Bool {
        guard let raw = coordinator.activeTab?.urlString.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() else {
            return false
        }
        return raw.isEmpty || raw == "about:blank" || raw == "nyxium://start"
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            NyxiumTheme.bg
                .ignoresSafeArea()

            VStack(spacing: 0) {
                topProgressBar

                ZStack {
                    if let blockedMessage = coordinator.relayBlockedErrorMessage {
                        relayBlockedView(message: blockedMessage)
                    } else if let profile = coordinator.activeProfile,
                              let tab = coordinator.activeTab,
                              coordinator.activeRelayPort != nil {
                        if isShowingStartPage {
                            NyxiumStartPageView(
                                coordinator: coordinator,
                                profile: profile,
                                onOpenRoster: { showProfileRoster = true },
                                onOpenPageTools: { showPageToolsSheet = true }
                            )
                        } else {
                            NyxiumWebViewContainer(
                                tab: tab,
                                profile: profile,
                                coordinator: coordinator,
                                activeWebViewID: tab.webView.map(ObjectIdentifier.init),
                                desktopMode: tab.desktopMode,
                                onScrollChromeCollapse: { collapsed in
                                    guard !isAddressFocused, !isFindInPageActive else { return }
                                    if isChromeCollapsed != collapsed {
                                        withAnimation(.easeInOut(duration: 0.2)) {
                                            isChromeCollapsed = collapsed
                                        }
                                    }
                                }
                            )
                        }
                    } else {
                        emptyWorkspaceView
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }

            VStack(spacing: 10) {
                if coordinator.isElementZapperActive {
                    zapperActiveBanner
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if let toast = coordinator.toastMessage, !toast.isEmpty {
                    toastBanner(message: toast, isError: coordinator.toastIsError)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if isFindInPageActive {
                    findInPageBar
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else if isChromeCollapsed && !isAddressFocused && !isShowingStartPage {
                    collapsedChromePill
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                } else {
                    bottomBrowserChrome
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
        }
        .onAppear {
            syncAddressDraftFromTab()
        }
        .onChange(of: coordinator.activeTabId) { _, _ in
            isChromeCollapsed = false
            isFindInPageActive = false
            syncAddressDraftFromTab()
        }
        .onChange(of: coordinator.activeTab?.urlString) { _, newURL in
            if !isAddressFocused, let newURL {
                urlDraft = (newURL == "nyxium://start") ? "" : newURL
            }
        }
        .sheet(isPresented: $showPageToolsSheet, onDismiss: presentPendingSheetAction) {
            PageToolsSheet(
                coordinator: coordinator,
                onDismissAction: { action in
                    pendingSheetAction = convertAction(action)
                    showPageToolsSheet = false
                },
                onActivateFindInPage: {
                    showPageToolsSheet = false
                    isChromeCollapsed = false
                    isFindInPageActive = true
                    isFindFocused = true
                }
            )
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .preferredColorScheme(coordinator.themeMode.colorScheme)
        }
        .fullScreenCover(isPresented: $showTabSwitcher, onDismiss: presentPendingSheetAction) {
            TabSwitcherView(
                coordinator: coordinator,
                onOpenRoster: {
                    pendingSheetAction = .roster
                    showTabSwitcher = false
                },
                onEditActiveProfile: {
                    if let active = coordinator.activeProfile {
                        pendingSheetAction = .editProfile(active)
                        showTabSwitcher = false
                    }
                }
            )
            .preferredColorScheme(coordinator.themeMode.colorScheme)
        }
        .sheet(isPresented: $showProfileRoster) {
            ProfileRosterSheet(coordinator: coordinator)
                .preferredColorScheme(coordinator.themeMode.colorScheme)
        }
        .sheet(item: $editingActiveProfile) { profile in
            ProfileEditorSheet(coordinator: coordinator, existingProfile: profile)
                .preferredColorScheme(coordinator.themeMode.colorScheme)
        }
        .sheet(item: $readerArticle) { article in
            ReaderModeSheet(article: article)
                .preferredColorScheme(coordinator.themeMode.colorScheme)
        }
        .alert("Dọn nhanh phiên (Quick Burn)", isPresented: $confirmQuickBurn) {
            Button("Hủy", role: .cancel) {}
            Button("Dọn ngay", role: .destructive) {
                Task {
                    do {
                        try await coordinator.quickBurnActiveProfile()
                        NyxiumHaptics.notify(.success)
                    } catch {
                        coordinator.showToast(error.localizedDescription, isError: true)
                        NyxiumHaptics.notify(.error)
                    }
                }
            }
        } message: {
            Text("Xóa toàn bộ Cookie, Cache, LocalStorage và đặt lại các tab của hồ sơ hiện tại. Mã hồ sơ, Proxy và mật khẩu Keychain vẫn được giữ nguyên.")
        }
    }

    @ViewBuilder
    private var topProgressBar: some View {
        if let tab = coordinator.activeTab, tab.isLoading, !isShowingStartPage {
            GeometryReader { proxy in
                let progress = max(0.06, min(1.0, tab.estimatedProgress))
                ZStack(alignment: .leading) {
                    Rectangle()
                        .fill(NyxiumTheme.lineSoft)
                    Rectangle()
                        .fill(NyxiumTheme.accent)
                        .frame(width: proxy.size.width * progress)
                        .animation(.easeOut(duration: 0.18), value: progress)
                }
            }
            .frame(height: 2)
        } else {
            Color.clear.frame(height: 0)
        }
    }

    private func presentPendingSheetAction() {
        guard let pending = pendingSheetAction else { return }
        pendingSheetAction = nil
        switch pending {
        case .roster:
            showProfileRoster = true
        case .editProfile(let profile):
            editingActiveProfile = profile
        case .reader(let article):
            readerArticle = article
        case .quickBurn:
            confirmQuickBurn = true
        }
    }

    private func relayBlockedView(message: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "exclamationmark.shield")
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(NyxiumTheme.danger)
                .padding(.bottom, 4)

            Text("Kết nối bị khóa an toàn")
                .font(NyxiumType.screenTitle)
                .foregroundStyle(NyxiumTheme.ink)

            Text(message)
                .font(NyxiumType.body)
                .foregroundStyle(NyxiumTheme.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 300)

            VStack(spacing: 10) {
                Button {
                    NyxiumHaptics.impact(.medium)
                    Task {
                        await coordinator.retryActiveRelay()
                    }
                } label: {
                    Text("Thử khởi chạy lại Relay")
                        .font(.system(size: 15, weight: .semibold))
                        .frame(maxWidth: 240)
                        .frame(height: 46)
                        .background(
                            NyxiumTheme.accentFill,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(Color.white)
                }
                .buttonStyle(.plain)

                Button {
                    NyxiumHaptics.impact(.light)
                    showProfileRoster = true
                } label: {
                    Text("Đổi hồ sơ")
                        .font(.system(size: 15, weight: .medium))
                        .frame(maxWidth: 240)
                        .frame(height: 44)
                        .background(
                            NyxiumTheme.ctl,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(NyxiumTheme.ink)
                }
                .buttonStyle(.plain)
            }
            .padding(.top, 8)
        }
        .padding(28)
    }

    private var emptyWorkspaceView: some View {
        VStack(spacing: 14) {
            Image(systemName: "shield.lefthalf.filled")
                .font(.system(size: 34, weight: .light))
                .foregroundStyle(NyxiumTheme.muted)

            Text("Nyxium Browser")
                .font(NyxiumType.screenTitle)
                .foregroundStyle(NyxiumTheme.ink)

            Text(coordinator.activeProfile.map { "Hồ sơ đang chọn: \($0.name)" } ?? "Đang khởi tạo phiên cô lập...")
                .font(NyxiumType.body)
                .foregroundStyle(NyxiumTheme.muted)

            if coordinator.activeProfile != nil, coordinator.activeRelayPort != nil {
                Button {
                    NyxiumHaptics.impact(.light)
                    coordinator.openNewTab()
                } label: {
                    Label("Mở tab mới", systemImage: "plus")
                        .font(.system(size: 15, weight: .semibold))
                        .padding(.horizontal, 20)
                        .frame(height: 46)
                        .background(
                            NyxiumTheme.accentFill,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(Color.white)
                }
                .buttonStyle(.plain)
                .padding(.top, 4)
            }
        }
        .padding(28)
    }

    private var zapperActiveBanner: some View {
        HStack(spacing: 10) {
            Image(systemName: "wand.and.stars")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(NyxiumTheme.accentInk)
            Text("Chạm vào phần tử trên trang để ẩn")
                .font(NyxiumType.subtitle)
                .foregroundStyle(NyxiumTheme.ink)
                .lineLimit(1)
            Spacer()
            Button("Xong") {
                NyxiumHaptics.impact(.light)
                Task {
                    await coordinator.setElementZapperActive(false)
                }
            }
            .font(.system(size: 14, weight: .semibold))
            .padding(.horizontal, 12)
            .frame(height: 32)
            .background(
                NyxiumTheme.surface,
                in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
            )
            .foregroundStyle(NyxiumTheme.accent)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(
            NyxiumTheme.accentSoft,
            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
        )
        .padding(.horizontal, 16)
    }

    private func toastBanner(message: String, isError: Bool) -> some View {
        HStack(spacing: 8) {
            Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .font(.system(size: 14, weight: .medium))
            Text(message)
                .font(.system(size: 13.5, weight: .medium))
                .lineLimit(2)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(
            isError ? NyxiumTheme.dangerSoft : NyxiumTheme.okSoft,
            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
        )
        .foregroundStyle(isError ? NyxiumTheme.dangerInk : NyxiumTheme.okInk)
        .padding(.horizontal, 16)
    }

    private var findInPageBar: some View {
        HStack(spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(NyxiumTheme.muted)

                TextField("Tìm trên trang", text: $findQuery)
                    .focused($isFindFocused)
                    .font(NyxiumType.body)
                    .foregroundStyle(NyxiumTheme.ink)
                    .submitLabel(.search)
                    .onSubmit {
                        Task {
                            _ = await coordinator.findOnActivePage(findQuery)
                        }
                    }

                if !findQuery.isEmpty {
                    Button {
                        findQuery = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 15))
                            .foregroundStyle(NyxiumTheme.muted)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 44)
            .background(
                NyxiumTheme.ctl,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )

            Button {
                NyxiumHaptics.impact(.light)
                Task {
                    let matched = await coordinator.findOnActivePage(findQuery)
                    if !matched && !findQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        coordinator.showToast("Không tìm thấy từ khóa trên trang")
                    }
                }
            } label: {
                Text("Tìm")
                    .font(.system(size: 15, weight: .medium))
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(
                        NyxiumTheme.ctl,
                        in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                    )
                    .foregroundStyle(NyxiumTheme.ink)
            }
            .buttonStyle(.plain)

            Button("Xong") {
                isFindFocused = false
                isFindInPageActive = false
            }
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(NyxiumTheme.accent)
            .frame(height: 44)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(
            NyxiumTheme.surface
                .ignoresSafeArea(edges: .bottom)
        )
        .overlay(alignment: .top) {
            Rectangle()
                .fill(NyxiumTheme.line)
                .frame(height: 1)
        }
    }

    private var collapsedChromePill: some View {
        Button {
            NyxiumHaptics.impact(.light)
            withAnimation(.easeOut(duration: 0.2)) {
                isChromeCollapsed = false
            }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: coordinator.activeTab?.urlString.lowercased().hasPrefix("https://") == true ? "lock.fill" : "globe")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(NyxiumTheme.muted)
                Text(displayHostLabel)
                    .font(.system(size: 13.5, weight: .medium))
                    .foregroundStyle(NyxiumTheme.ink)
                    .lineLimit(1)
            }
            .padding(.horizontal, 16)
            .frame(height: 36)
            .background(
                NyxiumTheme.surface,
                in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
            )
            .shadow(color: Color.black.opacity(0.16), radius: 10, x: 0, y: 4)
        }
        .buttonStyle(.plain)
        .padding(.bottom, 8)
    }

    private var bottomBrowserChrome: some View {
        VStack(spacing: 6) {
            // Row 1: Calm full-width borderless Address Bar
            HStack(spacing: 10) {
                addressBar

                if isAddressFocused {
                    Button("Hủy") {
                        isAddressFocused = false
                        syncAddressDraftFromTab()
                    }
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(NyxiumTheme.accent)
                    .frame(height: 44)
                }
            }

            // Row 2: 5 airy borderless 44x44 native iOS toolbar targets
            if !isAddressFocused {
                actionToolbarRow
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 10)
        .padding(.bottom, 4)
        .background(
            NyxiumTheme.surface
                .ignoresSafeArea(edges: .bottom)
        )
        .overlay(alignment: .top) {
            Rectangle()
                .fill(NyxiumTheme.line)
                .frame(height: 1)
        }
    }

    private var addressBar: some View {
        HStack(spacing: 8) {
            Button {
                NyxiumHaptics.impact(.light)
                showPageToolsSheet = true
            } label: {
                securityStatusIcon
                    .frame(width: 30, height: 32)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Thông tin trang và bảo vệ")

            TextField("Tìm kiếm hoặc nhập trang web", text: $urlDraft)
                .focused($isAddressFocused)
                .font(NyxiumType.body)
                .foregroundStyle(NyxiumTheme.ink)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .submitLabel(.go)
                .onSubmit {
                    submitAddress()
                }
                .onChange(of: isAddressFocused) { _, focused in
                    if focused {
                        let current = coordinator.activeTab?.urlString ?? ""
                        urlDraft = (current == "nyxium://start") ? "" : current
                    } else {
                        syncAddressDraftFromTab()
                    }
                }

            if isAddressFocused && !urlDraft.isEmpty {
                Button {
                    urlDraft = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(NyxiumTheme.muted)
                        .frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Xóa địa chỉ")
            } else if !isAddressFocused && !isShowingStartPage {
                Button {
                    NyxiumHaptics.impact(.light)
                    coordinator.reloadOrStopActiveTab()
                } label: {
                    Image(systemName: (coordinator.activeTab?.isLoading ?? false) ? "xmark" : "arrow.clockwise")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(NyxiumTheme.inkSoft)
                        .frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel((coordinator.activeTab?.isLoading ?? false) ? "Dừng tải" : "Tải lại trang")
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 44)
        .background(
            NyxiumTheme.ctl,
            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(isAddressFocused ? NyxiumTheme.accent : Color.clear, lineWidth: 1.5)
        )
    }

    private var actionToolbarRow: some View {
        let canGoBack = coordinator.activeTab?.canGoBack ?? false
        let canGoForward = coordinator.activeTab?.canGoForward ?? false
        let isProxied = coordinator.activeProfile?.proxy != nil

        return HStack(spacing: 0) {
            Button {
                NyxiumHaptics.impact(.light)
                coordinator.goBackActiveTab()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 19, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(canGoBack ? NyxiumTheme.ink : NyxiumTheme.faint.opacity(0.45))
            }
            .disabled(!canGoBack)
            .accessibilityLabel("Quay lại")

            Spacer(minLength: 4)

            Button {
                NyxiumHaptics.impact(.light)
                coordinator.goForwardActiveTab()
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 19, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(canGoForward ? NyxiumTheme.ink : NyxiumTheme.faint.opacity(0.45))
            }
            .disabled(!canGoForward)
            .accessibilityLabel("Tiến tới")

            Spacer(minLength: 4)

            Button {
                NyxiumHaptics.impact(.light)
                showPageToolsSheet = true
            } label: {
                Image(systemName: coordinator.isElementZapperActive ? "wand.and.stars" : "ellipsis.circle")
                    .font(.system(size: 20, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(coordinator.isElementZapperActive ? NyxiumTheme.accent : NyxiumTheme.ink)
            }
            .disabled(coordinator.activeRelayPort == nil || coordinator.relayBlockedErrorMessage != nil)
            .accessibilityLabel("Menu công cụ trang và bảo vệ")

            Spacer(minLength: 4)

            Button {
                NyxiumHaptics.impact(.light)
                Task {
                    if let activeTab = coordinator.activeTab {
                        await coordinator.updateTabSnapshot(activeTab)
                    }
                    showTabSwitcher = true
                }
            } label: {
                ZStack {
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .stroke(NyxiumTheme.ink, lineWidth: 1.6)
                        .frame(width: 21, height: 21)
                    Text("\(max(1, coordinator.tabs.count))")
                        .font(.system(size: 12, weight: .semibold).monospacedDigit())
                        .foregroundStyle(NyxiumTheme.ink)
                }
                .frame(width: 44, height: 44)
            }
            .contextMenu {
                Button {
                    coordinator.openNewTab()
                } label: {
                    Label("Tab mới", systemImage: "plus")
                }
                if let activeTab = coordinator.activeTab {
                    Button(role: .destructive) {
                        coordinator.closeTab(activeTab.id)
                    } label: {
                        Label("Đóng tab hiện tại", systemImage: "xmark")
                    }
                }
            }
            .accessibilityLabel("Chuyển tab")

            Spacer(minLength: 4)

            Button {
                NyxiumHaptics.impact(.light)
                showProfileRoster = true
            } label: {
                ZStack {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(isProxied ? NyxiumTheme.accentSoft : NyxiumTheme.ctl)
                        .frame(width: 28, height: 28)
                    NyxiumFoxMarkShape()
                        .fill(isProxied ? NyxiumTheme.accent : NyxiumTheme.inkSoft)
                        .frame(width: 14, height: 14)
                }
                .frame(width: 44, height: 44)
            }
            .contextMenu {
                if let profile = coordinator.activeProfile {
                    Button {
                        editingActiveProfile = profile
                    } label: {
                        Label("Cài đặt hồ sơ này", systemImage: "slider.horizontal.3")
                    }
                }
                Button {
                    showProfileRoster = true
                } label: {
                    Label("Danh sách hồ sơ", systemImage: "person.2")
                }
                Button {
                    coordinator.openStartPageInActiveTab()
                } label: {
                    Label("Mở Trang mở đầu", systemImage: "house")
                }
            }
            .accessibilityLabel("Hồ sơ trình duyệt")
        }
    }

    @ViewBuilder
    private var securityStatusIcon: some View {
        let lower = (coordinator.activeTab?.urlString ?? "").lowercased()
        let shieldOn = coordinator.activeProfile?.policy.adBlockEnabled ?? false
        if isShowingStartPage {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(NyxiumTheme.muted)
        } else if lower.hasPrefix("https://") {
            Image(systemName: shieldOn ? "shield.fill" : "lock.fill")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(NyxiumTheme.ok)
        } else if lower.hasPrefix("http://") {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(NyxiumTheme.warn)
        } else {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(NyxiumTheme.muted)
        }
    }

    private var displayHostLabel: String {
        guard let urlStr = coordinator.activeTab?.urlString,
              let url = URL(string: urlStr),
              let host = url.host,
              !host.isEmpty else {
            return coordinator.activeProfile?.name ?? "Nyxium"
        }
        return host
    }

    private func syncAddressDraftFromTab() {
        let raw = coordinator.activeTab?.urlString ?? ""
        urlDraft = (raw == "nyxium://start") ? "" : raw
    }

    private func submitAddress() {
        let trimmed = urlDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        isAddressFocused = false
        guard !trimmed.isEmpty else {
            syncAddressDraftFromTab()
            return
        }
        NyxiumHaptics.impact(.light)
        coordinator.navigateActiveTab(input: trimmed)
    }
}

/// Calm Editorial native Start Page rendered inside Nyxium for new/start tabs.
private struct NyxiumStartPageView: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    let profile: NyxiumProfileRecord
    var onOpenRoster: () -> Void
    var onOpenPageTools: () -> Void

    private struct FavoriteTile: Identifiable {
        let id: String
        let title: String
        let url: String
        let iconName: String
        let isBookmark: Bool
    }

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 12), count: 4)

    private var favoriteTiles: [FavoriteTile] {
        var result: [FavoriteTile] = coordinator.listBookmarks(for: profile.id).prefix(4).map { bm in
            FavoriteTile(
                id: "bm-\(bm.id.uuidString)",
                title: bm.title,
                url: bm.url,
                iconName: "bookmark.fill",
                isBookmark: true
            )
        }
        let defaults: [(String, String, String)] = [
            ("Google", "https://www.google.com", "magnifyingglass"),
            ("DuckDuckGo", "https://duckduckgo.com", "globe"),
            ("BrowserLeaks", "https://browserleaks.com/ip", "network"),
            ("Iphey", "https://iphey.com", "checkmark.shield"),
        ]
        for (title, url, icon) in defaults where result.count < 8 {
            if !result.contains(where: { $0.url.caseInsensitiveCompare(url) == .orderedSame }) {
                result.append(
                    FavoriteTile(id: url, title: title, url: url, iconName: icon, isBookmark: false)
                )
            }
        }
        return result
    }

    private var routeSummary: String {
        if let proxy = profile.proxy {
            return "\(proxy.proxyProtocol.displayName) · \(proxy.host):\(proxy.port)"
        }
        if profile.policy.dohMode != .off {
            return "Trực tiếp · DoH \(profile.policy.dohMode.shortLabelVi)" + (profile.policy.tlsFragmentEnabled ? " · SNI" : "")
        }
        if profile.policy.tlsFragmentEnabled {
            return "Trực tiếp · Phân mảnh SNI"
        }
        return "Kết nối trực tiếp · \(profile.locale)"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Button {
                    NyxiumHaptics.impact(.light)
                    onOpenRoster()
                } label: {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(profile.name)
                            .font(NyxiumType.displayTitle)
                            .foregroundStyle(NyxiumTheme.ink)
                            .lineLimit(2)

                        HStack(spacing: 6) {
                            Text(routeSummary)
                                .font(NyxiumType.subtitle)
                                .foregroundStyle(NyxiumTheme.muted)
                                .lineLimit(1)
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(NyxiumTheme.faint)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Yêu thích")
                        .font(NyxiumType.sectionHeader)
                        .foregroundStyle(NyxiumTheme.muted)

                    LazyVGrid(columns: columns, spacing: 14) {
                        ForEach(favoriteTiles) { item in
                            Button {
                                NyxiumHaptics.impact(.light)
                                coordinator.navigateActiveTab(input: item.url)
                            } label: {
                                VStack(spacing: 7) {
                                    ZStack {
                                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                                            .fill(NyxiumTheme.surface)
                                            .aspectRatio(1, contentMode: .fit)
                                            .frame(maxWidth: 72)
                                        Image(systemName: item.iconName)
                                            .font(.system(size: 22, weight: .medium))
                                            .foregroundStyle(item.isBookmark ? NyxiumTheme.accent : NyxiumTheme.inkSoft)
                                    }
                                    Text(item.title)
                                        .font(.system(size: 12, weight: .medium))
                                        .foregroundStyle(NyxiumTheme.inkSoft)
                                        .lineLimit(1)
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text("Quyền riêng tư & Kết nối")
                        .font(NyxiumType.sectionHeader)
                        .foregroundStyle(NyxiumTheme.muted)

                    Button {
                        NyxiumHaptics.impact(.light)
                        onOpenPageTools()
                    } label: {
                        VStack(spacing: 0) {
                            HStack(spacing: 12) {
                                Image(systemName: profile.policy.adBlockEnabled ? "shield.fill" : "shield.slash")
                                    .font(.system(size: 17, weight: .medium))
                                    .foregroundStyle(profile.policy.adBlockEnabled ? NyxiumTheme.ok : NyxiumTheme.muted)
                                    .frame(width: 24)
                                Text("Nyxium Shield")
                                    .font(NyxiumType.rowTitle)
                                    .foregroundStyle(NyxiumTheme.ink)
                                Spacer()
                                Text(
                                    profile.policy.adBlockEnabled
                                        ? (coordinator.activeBlockedCount > 0 ? "Đã chặn \(coordinator.activeBlockedCount)" : profile.policy.adBlockLevel.shortLabelVi)
                                        : "Đang tắt"
                                )
                                .font(NyxiumType.subtitle.monospacedDigit())
                                .foregroundStyle(profile.policy.adBlockEnabled ? NyxiumTheme.okInk : NyxiumTheme.muted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 14)

                            Rectangle()
                                .fill(NyxiumTheme.line)
                                .frame(height: 1)
                                .padding(.leading, 52)

                            HStack(spacing: 12) {
                                Image(systemName: profile.proxy != nil ? "network" : "lock.shield")
                                    .font(.system(size: 17, weight: .medium))
                                    .foregroundStyle(NyxiumTheme.accent)
                                    .frame(width: 24)
                                Text("Định danh & DNS")
                                    .font(NyxiumType.rowTitle)
                                    .foregroundStyle(NyxiumTheme.ink)
                                Spacer()
                                Text(profile.policy.dohMode == .off ? "Hệ thống" : "DoH \(profile.policy.dohMode.shortLabelVi)")
                                    .font(NyxiumType.subtitle)
                                    .foregroundStyle(NyxiumTheme.muted)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 14)
                        }
                        .background(
                            NyxiumTheme.surface,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 20)
            .padding(.bottom, 132)
        }
        .background(NyxiumTheme.bg)
    }
}

/// Rich Chrome/Safari-grade native Bottom Sheet accessed from the toolbar `•••` button or security icon.
private struct PageToolsSheet: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    var onDismissAction: (PageToolsDismissAction) -> Void
    var onActivateFindInPage: () -> Void

    enum PageToolsDismissAction {
        case roster
        case editProfile(NyxiumProfileRecord)
        case reader(ReaderArticle)
        case quickBurn
    }

    @Environment(\.dismiss) private var dismiss

    private var policy: ProfilePolicyConfig {
        coordinator.activeProfile?.policy ?? .defaultDirect
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    // Top 4 Quick Actions Grid (pure native iOS bottom sheet tiles)
                    HStack(spacing: 8) {
                        quickTile(title: "Tab mới", icon: "plus", tint: NyxiumTheme.ink) {
                            NyxiumHaptics.impact(.light)
                            coordinator.openNewTab()
                            dismiss()
                        }
                        quickTile(title: "Tải lại", icon: "arrow.clockwise", tint: NyxiumTheme.ink) {
                            NyxiumHaptics.impact(.light)
                            coordinator.reloadOrStopActiveTab()
                            dismiss()
                        }
                        quickTile(title: "Lưu trang", icon: "bookmark", tint: NyxiumTheme.ink) {
                            saveBookmarkAndDismiss()
                        }
                        quickTile(title: "Dọn nhanh", icon: "flame", tint: NyxiumTheme.danger) {
                            NyxiumHaptics.impact(.medium)
                            onDismissAction(.quickBurn)
                        }
                    }

                    // Section 1: Protection & Connection Controls (native switches, zero cramped boxes)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Bảo vệ & Kết nối")
                            .font(NyxiumType.sectionHeader)
                            .foregroundStyle(NyxiumTheme.muted)
                            .padding(.horizontal, 4)

                        VStack(spacing: 0) {
                            HStack(spacing: 12) {
                                Image(systemName: policy.adBlockEnabled ? "shield.fill" : "shield.slash")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(policy.adBlockEnabled ? NyxiumTheme.ok : NyxiumTheme.muted)
                                    .frame(width: 24)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Nyxium Shield")
                                        .font(NyxiumType.rowTitle)
                                        .foregroundStyle(NyxiumTheme.ink)
                                    Text(
                                        policy.adBlockEnabled && coordinator.activeBlockedCount > 0
                                            ? "Đã chặn \(coordinator.activeBlockedCount) phần tử theo dõi"
                                            : "Chặn quảng cáo & tracker ở tầng Relay"
                                    )
                                    .font(NyxiumType.subtitle)
                                    .foregroundStyle(NyxiumTheme.muted)
                                }
                                Spacer()
                                Toggle("", isOn: Binding(
                                    get: { policy.adBlockEnabled },
                                    set: { next in
                                        NyxiumHaptics.impact(.light)
                                        Task {
                                            await coordinator.hotToggleShield(
                                                enabled: next,
                                                level: policy.adBlockLevel,
                                                customDomains: policy.adBlockCustomDomains
                                            )
                                        }
                                    }
                                ))
                                .labelsHidden()
                                .tint(NyxiumTheme.ok)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)

                            if policy.adBlockEnabled {
                                Picker("Mức lọc Shield", selection: Binding(
                                    get: { policy.adBlockLevel },
                                    set: { nextLevel in
                                        NyxiumHaptics.impact(.light)
                                        Task {
                                            await coordinator.hotToggleShield(
                                                enabled: true,
                                                level: nextLevel,
                                                customDomains: policy.adBlockCustomDomains
                                            )
                                        }
                                    }
                                )) {
                                    Text("Standard").tag(AdBlockLevel.standard)
                                    Text("Strict").tag(AdBlockLevel.strict)
                                }
                                .pickerStyle(.segmented)
                                .padding(.horizontal, 16)
                                .padding(.bottom, 12)
                            }

                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            HStack(spacing: 12) {
                                Image(systemName: "globe")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(policy.dohMode == .off ? NyxiumTheme.muted : NyxiumTheme.accent)
                                    .frame(width: 24)
                                Text("DNS mã hóa (DoH)")
                                    .font(NyxiumType.rowTitle)
                                    .foregroundStyle(NyxiumTheme.ink)
                                Spacer()
                                Picker("DNS mã hóa", selection: Binding(
                                    get: { policy.dohMode },
                                    set: { nextDoh in
                                        NyxiumHaptics.impact(.light)
                                        Task {
                                            await coordinator.hotToggleIspBypass(
                                                dohMode: nextDoh,
                                                customURL: policy.dohCustomURL,
                                                tlsFragmentEnabled: policy.tlsFragmentEnabled,
                                                tlsFragmentSize: policy.tlsFragmentSize
                                            )
                                        }
                                    }
                                )) {
                                    Text("Tắt").tag(DohMode.off)
                                    Text("1.1.1.1").tag(DohMode.cloudflare)
                                    Text("8.8.8.8").tag(DohMode.google)
                                    Text("9.9.9.9").tag(DohMode.quad9)
                                    if policy.dohMode == .custom {
                                        Text("Tùy chỉnh").tag(DohMode.custom)
                                    }
                                }
                                .pickerStyle(.menu)
                                .tint(NyxiumTheme.accent)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)

                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            HStack(spacing: 12) {
                                Image(systemName: "bolt.shield")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(policy.tlsFragmentEnabled ? NyxiumTheme.accent : NyxiumTheme.muted)
                                    .frame(width: 24)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Phân mảnh TLS SNI")
                                        .font(NyxiumType.rowTitle)
                                        .foregroundStyle(NyxiumTheme.ink)
                                    Text("Vượt chặn DPI khi kết nối trực tiếp")
                                        .font(NyxiumType.subtitle)
                                        .foregroundStyle(NyxiumTheme.muted)
                                }
                                Spacer()
                                Toggle("", isOn: Binding(
                                    get: { policy.tlsFragmentEnabled },
                                    set: { nextSni in
                                        NyxiumHaptics.impact(.light)
                                        Task {
                                            await coordinator.hotToggleIspBypass(
                                                dohMode: policy.dohMode,
                                                customURL: policy.dohCustomURL,
                                                tlsFragmentEnabled: nextSni,
                                                tlsFragmentSize: policy.tlsFragmentSize
                                            )
                                        }
                                    }
                                ))
                                .labelsHidden()
                                .tint(NyxiumTheme.accent)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)

                            if let activeProfile = coordinator.activeProfile {
                                Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                                Button {
                                    NyxiumHaptics.impact(.light)
                                    onDismissAction(.editProfile(activeProfile))
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: "slider.horizontal.3")
                                            .font(.system(size: 18, weight: .medium))
                                            .foregroundStyle(NyxiumTheme.inkSoft)
                                            .frame(width: 24)
                                        Text("Cài đặt hồ sơ & Proxy")
                                            .font(NyxiumType.rowTitle)
                                            .foregroundStyle(NyxiumTheme.ink)
                                        Spacer()
                                        Text(activeProfile.proxy?.proxyProtocol.displayName ?? "Trực tiếp")
                                            .font(NyxiumType.subtitle)
                                            .foregroundStyle(NyxiumTheme.muted)
                                        Image(systemName: "chevron.right")
                                            .font(.system(size: 13, weight: .medium))
                                            .foregroundStyle(NyxiumTheme.faint)
                                    }
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 14)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .background(
                            NyxiumTheme.surface,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous)
                        )
                    }

                    // Section 2: Page & Browser Actions
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Công cụ trang")
                            .font(NyxiumType.sectionHeader)
                            .foregroundStyle(NyxiumTheme.muted)
                            .padding(.horizontal, 4)

                        VStack(spacing: 0) {
                            menuRow(title: "Trang mở đầu (Start Page)", icon: "house") {
                                NyxiumHaptics.impact(.light)
                                coordinator.openStartPageInActiveTab()
                                dismiss()
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(title: "Chế độ Đọc (Reader)", icon: "doc.plaintext") {
                                NyxiumHaptics.impact(.light)
                                Task {
                                    if let article = await coordinator.extractActiveReaderArticle() {
                                        onDismissAction(.reader(article))
                                    } else {
                                        coordinator.showToast("Trang này chưa có đủ nội dung bài viết cho Chế độ Đọc.", isError: true)
                                        dismiss()
                                    }
                                }
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(title: "Tìm trên trang", icon: "doc.text.magnifyingglass") {
                                NyxiumHaptics.impact(.light)
                                onActivateFindInPage()
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(
                                title: coordinator.isElementZapperActive ? "Tắt Xóa phần tử (Zapper)" : "Xóa phần tử trên trang (Zapper)",
                                icon: "wand.and.stars",
                                trailingText: coordinator.isElementZapperActive ? "Đang bật" : nil
                            ) {
                                NyxiumHaptics.impact(.medium)
                                let nextState = !coordinator.isElementZapperActive
                                Task {
                                    await coordinator.setElementZapperActive(nextState)
                                    dismiss()
                                }
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(
                                title: (coordinator.activeTab?.desktopMode ?? false) ? "Chuyển giao diện Di động" : "Yêu cầu trang Desktop",
                                icon: (coordinator.activeTab?.desktopMode ?? false) ? "iphone" : "desktopcomputer"
                            ) {
                                NyxiumHaptics.impact(.light)
                                coordinator.toggleDesktopModeForActiveTab()
                                dismiss()
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(title: "Sao chép liên kết sạch", icon: "link") {
                                NyxiumHaptics.impact(.light)
                                _ = coordinator.copyCleanActiveLink()
                                dismiss()
                            }
                            Rectangle().fill(NyxiumTheme.line).frame(height: 1).padding(.leading, 52)

                            menuRow(title: "Quản lý hồ sơ & QR", icon: "person.2") {
                                NyxiumHaptics.impact(.light)
                                onDismissAction(.roster)
                            }
                        }
                        .background(
                            NyxiumTheme.surface,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusLG, style: .continuous)
                        )
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)
                .padding(.bottom, 28)
            }
            .background(NyxiumTheme.bg)
            .navigationTitle(coordinator.activeProfile?.name ?? "Công cụ Nyxium")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Xong") {
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
        }
    }

    private func quickTile(title: String, icon: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: icon)
                    .font(.system(size: 19, weight: .medium))
                    .foregroundStyle(tint)
                Text(title)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(NyxiumTheme.inkSoft)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .padding(.horizontal, 4)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 68)
            .background(
                NyxiumTheme.surface,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
        }
        .buttonStyle(.plain)
    }

    private func menuRow(
        title: String,
        icon: String,
        trailingText: String? = nil,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 18, weight: .medium))
                    .foregroundStyle(NyxiumTheme.inkSoft)
                    .frame(width: 24)
                Text(title)
                    .font(NyxiumType.rowTitle)
                    .foregroundStyle(NyxiumTheme.ink)
                Spacer()
                if let trailingText {
                    Text(trailingText)
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.accent)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
        }
        .buttonStyle(.plain)
    }

    private func saveBookmarkAndDismiss() {
        guard let profile = coordinator.activeProfile,
              let rawUrl = coordinator.activeTab?.urlString,
              ProfileValidation.isValidBookmarkURL(rawUrl) else {
            coordinator.showToast("Chỉ có thể lưu trang web http:// hoặc https:// vào Bookmark.", isError: true)
            dismiss()
            return
        }
        let title = coordinator.activeTab?.title ?? "Bookmark"
        let bm = ProfileBookmark(title: title, url: rawUrl)
        Task {
            do {
                try await coordinator.upsertBookmark(profileId: profile.id, bookmark: bm)
                coordinator.showToast("Đã lưu vào Bookmark")
                NyxiumHaptics.notify(.success)
            } catch {
                coordinator.showToast(error.localizedDescription, isError: true)
            }
            dismiss()
        }
    }
}

/// Native UIKit bridge wiring `PageToolsSheet` dismiss callback action cleanly.
private typealias PageToolsDismissAction = PageToolsSheet.PageToolsDismissAction

private extension BrowserWorkspaceView {
    func convertAction(_ action: PageToolsSheet.PageToolsDismissAction) -> PendingPostSheetAction {
        switch action {
        case .roster: return .roster
        case .editProfile(let p): return .editProfile(p)
        case .reader(let a): return .reader(a)
        case .quickBurn: return .quickBurn
        }
    }
}

/// Crisp geometric Nyxium Fox brand mark rendered inside the Profile Switcher icon.
private struct NyxiumFoxMarkShape: Shape {
    func path(in rect: CGRect) -> Path {
        let w = rect.width
        let h = rect.height
        var path = Path()
        path.move(to: CGPoint(x: w * 0.14, y: h * 0.08))
        path.addLine(to: CGPoint(x: w * 0.36, y: h * 0.30))
        path.addLine(to: CGPoint(x: w * 0.64, y: h * 0.30))
        path.addLine(to: CGPoint(x: w * 0.86, y: h * 0.08))
        path.addLine(to: CGPoint(x: w * 0.94, y: h * 0.56))
        path.addLine(to: CGPoint(x: w * 0.50, y: h * 0.94))
        path.addLine(to: CGPoint(x: w * 0.06, y: h * 0.56))
        path.closeSubpath()
        return path
    }
}
