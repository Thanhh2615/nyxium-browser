import SwiftUI

/// Native SwiftUI Profile Roster Sheet with full-width segmented filters (zero horizontal scroll) and crisp 2-line rows.
struct ProfileRosterSheet: View {
    private enum RosterSegment: String, CaseIterable, Identifiable {
        case all
        case ispBypass
        case shield

        var id: String { rawValue }
    }

    @Bindable var coordinator: ProfileSessionCoordinator
    @Environment(\.dismiss) private var dismiss

    @State private var searchText: String = ""
    @State private var selectedSegment: RosterSegment = .all
    @State private var selectedGroup: String? = nil

    @State private var showCreateSheet: Bool = false
    @State private var showQrImportSheet: Bool = false
    @State private var editingProfile: NyxiumProfileRecord?
    @State private var confirmDeleteProfile: NyxiumProfileRecord?
    @State private var confirmIdentityProfile: NyxiumProfileRecord?

    private var duplicateProxyKeys: Set<String> {
        coordinator.duplicateProxyHostPorts()
    }

    private var distinctGroups: [String] {
        let raw = coordinator.profiles.compactMap { $0.group?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        return Array(Set(raw)).sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
    }

    private var filteredProfiles: [NyxiumProfileRecord] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        return coordinator.profiles.filter { profile in
            switch selectedSegment {
            case .all:
                break
            case .ispBypass:
                let on = profile.policy.dohMode != .off || profile.policy.tlsFragmentEnabled
                if !on { return false }
            case .shield:
                if !profile.policy.adBlockEnabled { return false }
            }

            if let selectedGroup {
                let pg = profile.group?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if pg != selectedGroup { return false }
            }

            if query.isEmpty { return true }

            let haystack = [
                profile.name,
                profile.id,
                profile.customNo ?? "",
                profile.group ?? "",
                profile.proxy?.host ?? "",
                profile.locale,
            ].joined(separator: " ").lowercased()
            return haystack.contains(query)
        }
        .sorted { lhs, rhs in
            let lhsNo = Int(lhs.customNo ?? "") ?? Int.max
            let rhsNo = Int(rhs.customNo ?? "") ?? Int.max
            if lhsNo != rhsNo { return lhsNo < rhsNo }
            let nameCmp = lhs.name.localizedCaseInsensitiveCompare(rhs.name)
            if nameCmp != .orderedSame { return nameCmp == .orderedAscending }
            return lhs.id < rhs.id
        }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                filterStrip

                if filteredProfiles.isEmpty {
                    emptyStateView
                } else {
                    List {
                        ForEach(filteredProfiles) { profile in
                            let isActive = profile.id == coordinator.activeProfile?.id
                            profileRow(profile)
                                .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
                                .listRowSeparatorTint(NyxiumTheme.lineSoft)
                                .listRowBackground(isActive ? NyxiumTheme.surfaceHover : NyxiumTheme.surface)
                                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                    Button {
                                        NyxiumHaptics.impact(.medium)
                                        Task {
                                            await coordinator.switchProfile(to: profile.id)
                                            dismiss()
                                        }
                                    } label: {
                                        Label("Mở", systemImage: "play.fill")
                                    }
                                    .tint(NyxiumTheme.accent)

                                    Button {
                                        editingProfile = profile
                                    } label: {
                                        Label("Sửa", systemImage: "slider.horizontal.3")
                                    }
                                    .tint(NyxiumTheme.muted)
                                }
                                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                                    Button(role: .destructive) {
                                        confirmDeleteProfile = profile
                                    } label: {
                                        Label("Xóa", systemImage: "trash")
                                    }

                                    Button {
                                        confirmIdentityProfile = profile
                                    } label: {
                                        Label("Danh tính mới", systemImage: "arrow.triangle.2.circlepath")
                                    }
                                    .tint(NyxiumTheme.accent)
                                }
                                .contextMenu {
                                    Button {
                                        Task {
                                            await coordinator.switchProfile(to: profile.id)
                                            dismiss()
                                        }
                                    } label: {
                                        Label("Chuyển sang hồ sơ này", systemImage: "play.fill")
                                    }

                                    Button {
                                        editingProfile = profile
                                    } label: {
                                        Label("Chỉnh sửa hồ sơ", systemImage: "slider.horizontal.3")
                                    }

                                    Button {
                                        confirmIdentityProfile = profile
                                    } label: {
                                        Label("Đổi danh tính mới", systemImage: "arrow.triangle.2.circlepath")
                                    }

                                    Divider()

                                    Button(role: .destructive) {
                                        confirmDeleteProfile = profile
                                    } label: {
                                        Label("Xóa hồ sơ", systemImage: "trash")
                                    }
                                }
                        }
                    }
                    .listStyle(.plain)
                    .scrollContentBackground(.hidden)
                    .background(NyxiumTheme.bg)
                }

                rosterFooterBar
            }
            .background(NyxiumTheme.bg)
            .searchable(text: $searchText, prompt: "Tìm hồ sơ hoặc proxy")
            .navigationTitle("Hồ sơ")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Đóng") {
                        dismiss()
                    }
                }

                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        NyxiumHaptics.impact(.light)
                        showQrImportSheet = true
                    } label: {
                        Image(systemName: "qrcode.viewfinder")
                    }
                    .accessibilityLabel("Nhập từ QR hoặc tệp .nyxpack")

                    Button {
                        NyxiumHaptics.impact(.light)
                        showCreateSheet = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .fontWeight(.semibold)
                    .accessibilityLabel("Tạo hồ sơ mới")
                }
            }
            .sheet(isPresented: $showQrImportSheet) {
                QrScannerSheet(coordinator: coordinator)
                    .preferredColorScheme(coordinator.themeMode.colorScheme)
            }
            .sheet(isPresented: $showCreateSheet) {
                ProfileEditorSheet(coordinator: coordinator, existingProfile: nil)
                    .preferredColorScheme(coordinator.themeMode.colorScheme)
            }
            .sheet(item: $editingProfile) { profile in
                ProfileEditorSheet(coordinator: coordinator, existingProfile: profile)
                    .preferredColorScheme(coordinator.themeMode.colorScheme)
            }
            .alert(
                "Đổi danh tính mới",
                isPresented: Binding(
                    get: { confirmIdentityProfile != nil },
                    set: { if !$0 { confirmIdentityProfile = nil } }
                ),
                presenting: confirmIdentityProfile
            ) { profile in
                Button("Hủy", role: .cancel) { confirmIdentityProfile = nil }
                Button("Đổi danh tính") {
                    Task {
                        do {
                            try await coordinator.performNewIdentity(for: profile.id)
                            NyxiumHaptics.notify(.success)
                        } catch {
                            coordinator.showToast(error.localizedDescription, isError: true)
                            NyxiumHaptics.notify(.error)
                        }
                        confirmIdentityProfile = nil
                    }
                }
            } message: { profile in
                Text("Xóa Cookie, LocalStorage và Cache của \"\(profile.name)\", đồng thời cấp kho dữ liệu và danh tính mới.")
            }
            .alert(
                "Xóa hồ sơ",
                isPresented: Binding(
                    get: { confirmDeleteProfile != nil },
                    set: { if !$0 { confirmDeleteProfile = nil } }
                ),
                presenting: confirmDeleteProfile
            ) { profile in
                Button("Hủy", role: .cancel) { confirmDeleteProfile = nil }
                Button("Xóa vĩnh viễn", role: .destructive) {
                    Task {
                        do {
                            try await coordinator.deleteProfile(id: profile.id)
                            NyxiumHaptics.notify(.success)
                        } catch {
                            coordinator.showToast(error.localizedDescription, isError: true)
                            NyxiumHaptics.notify(.error)
                        }
                        confirmDeleteProfile = nil
                    }
                }
            } message: { profile in
                Text("Bạn có chắc muốn xóa hồ sơ \"\(profile.name)\"? Toàn bộ dữ liệu duyệt và mật khẩu Keychain của hồ sơ này sẽ bị xóa.")
            }
        }
    }

    private var filterStrip: some View {
        let ispCount = coordinator.profiles.filter { $0.policy.dohMode != .off || $0.policy.tlsFragmentEnabled }.count
        let shieldCount = coordinator.profiles.filter { $0.policy.adBlockEnabled }.count

        return VStack(spacing: 8) {
            Picker("Bộ lọc hồ sơ", selection: $selectedSegment) {
                Text("Tất cả (\(coordinator.profiles.count))").tag(RosterSegment.all)
                Text("Vượt chặn (\(ispCount))").tag(RosterSegment.ispBypass)
                Text("Shield (\(shieldCount))").tag(RosterSegment.shield)
            }
            .pickerStyle(.segmented)

            if !distinctGroups.isEmpty {
                HStack {
                    Text("Nhóm")
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.muted)
                    Spacer()
                    Menu {
                        Button {
                            selectedGroup = nil
                        } label: {
                            if selectedGroup == nil {
                                Label("Tất cả nhóm", systemImage: "checkmark")
                            } else {
                                Text("Tất cả nhóm")
                            }
                        }
                        ForEach(distinctGroups, id: \.self) { groupName in
                            Button {
                                selectedGroup = groupName
                            } label: {
                                if selectedGroup == groupName {
                                    Label(groupName, systemImage: "checkmark")
                                } else {
                                    Text(groupName)
                                }
                            }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(selectedGroup ?? "Tất cả")
                                .font(.system(size: 13.5, weight: .medium))
                            Image(systemName: "chevron.up.chevron.down")
                                .font(.system(size: 12, weight: .medium))
                        }
                        .foregroundStyle(NyxiumTheme.accent)
                        .padding(.vertical, 4)
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(NyxiumTheme.surface)
        .overlay(alignment: .bottom) {
            Rectangle().fill(NyxiumTheme.line).frame(height: 1)
        }
    }

    private func profileRow(_ profile: NyxiumProfileRecord) -> some View {
        let isActive = profile.id == coordinator.activeProfile?.id
        let isDupProxy = profile.proxy.map { duplicateProxyKeys.contains(ProfileSessionCoordinator.proxyHostPortKey(for: $0)) } ?? false

        return HStack(spacing: 12) {
            Button {
                NyxiumHaptics.impact(.light)
                Task {
                    if !isActive {
                        await coordinator.switchProfile(to: profile.id)
                    }
                    dismiss()
                }
            } label: {
                HStack(spacing: 12) {
                    ZStack {
                        RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                            .fill(isActive ? NyxiumTheme.accentSoft : NyxiumTheme.ctl)
                            .frame(width: 40, height: 40)
                        Text(monogramText(for: profile))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(isActive ? NyxiumTheme.accentInk : NyxiumTheme.inkSoft)
                            .frame(width: 40, height: 40)
                    }

                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(profile.name)
                                .font(NyxiumType.rowTitle)
                                .foregroundStyle(NyxiumTheme.ink)
                                .lineLimit(1)

                            if profile.requireBiometricLock {
                                Image(systemName: "lock.fill")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(NyxiumTheme.accent)
                                    .accessibilityLabel("Khóa Face ID")
                            }
                        }

                        Text(summaryLine(for: profile))
                            .font(NyxiumType.subtitle)
                            .foregroundStyle(NyxiumTheme.muted)
                            .lineLimit(1)

                        if isDupProxy {
                            Text("Trùng IP với hồ sơ khác")
                                .font(NyxiumType.subtitle)
                                .foregroundStyle(NyxiumTheme.warnInk)
                                .lineLimit(1)
                        }
                    }

                    Spacer(minLength: 4)

                    if isActive {
                        Image(systemName: "checkmark")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(NyxiumTheme.accent)
                            .accessibilityLabel("Đang sử dụng")
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Button {
                NyxiumHaptics.impact(.light)
                editingProfile = profile
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(NyxiumTheme.muted)
                    .frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Chỉnh sửa hồ sơ \(profile.name)")
        }
        .padding(.leading, 16)
        .padding(.trailing, 8)
        .padding(.vertical, 10)
    }

    private func monogramText(for profile: NyxiumProfileRecord) -> String {
        if let no = profile.customNo, !no.isEmpty {
            return no
        }
        let first = profile.name.trimmingCharacters(in: .whitespacesAndNewlines).first
        return first.map { String($0).uppercased() } ?? "N"
    }

    private func summaryLine(for profile: NyxiumProfileRecord) -> String {
        var parts: [String] = []
        if let proxy = profile.proxy {
            parts.append("\(proxy.proxyProtocol.displayName) \(proxy.host):\(proxy.port)")
        } else {
            parts.append("Trực tiếp")
        }
        if profile.policy.adBlockEnabled {
            parts.append("Shield \(profile.policy.adBlockLevel.shortLabelVi)")
        }
        if profile.policy.dohMode != .off {
            parts.append("DoH \(profile.policy.dohMode.shortLabelVi)")
        } else if profile.policy.tlsFragmentEnabled {
            parts.append("SNI")
        }
        return parts.joined(separator: " · ")
    }

    private var rosterFooterBar: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                Button {
                    NyxiumHaptics.impact(.light)
                    let next = !coordinator.appBiometricLockEnabled
                    if next && !coordinator.canEvaluateBiometrics {
                        coordinator.showToast("Cần thiết lập Face ID hoặc mật mã iPhone trước khi bật khóa.", isError: true)
                        NyxiumHaptics.notify(.error)
                        return
                    }
                    _ = coordinator.setAppBiometricLockEnabled(next)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: coordinator.appBiometricLockEnabled ? "faceid" : "lock.open")
                            .font(.system(size: 14, weight: .medium))
                        Text(coordinator.appBiometricLockEnabled ? "Đã khóa app" : "Khóa Face ID")
                            .font(.system(size: 13.5, weight: .medium))
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 38)
                    .background(
                        coordinator.appBiometricLockEnabled ? NyxiumTheme.accentSoft : NyxiumTheme.ctl,
                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                    )
                    .foregroundStyle(coordinator.appBiometricLockEnabled ? NyxiumTheme.accentInk : NyxiumTheme.ink)
                }
                .buttonStyle(.plain)

                Button {
                    NyxiumHaptics.impact(.light)
                    showQrImportSheet = true
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "qrcode.viewfinder")
                            .font(.system(size: 14, weight: .medium))
                        Text("Nhập QR")
                            .font(.system(size: 13.5, weight: .medium))
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 38)
                    .background(
                        NyxiumTheme.ctl,
                        in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                    )
                    .foregroundStyle(NyxiumTheme.ink)
                }
                .buttonStyle(.plain)
            }

            Picker("Giao diện", selection: $coordinator.themeMode) {
                ForEach(AppThemeMode.allCases, id: \.self) { mode in
                    Text(mode.labelVi).tag(mode)
                }
            }
            .pickerStyle(.segmented)
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 12)
        .background(NyxiumTheme.surface)
        .overlay(alignment: .top) {
            Rectangle().fill(NyxiumTheme.line).frame(height: 1)
        }
    }

    private var emptyStateView: some View {
        VStack(spacing: 12) {
            Spacer()
            Image(systemName: "magnifyingglass")
                .font(.system(size: 30, weight: .light))
                .foregroundStyle(NyxiumTheme.muted)

            Text("Không tìm thấy hồ sơ")
                .font(NyxiumType.screenTitle)
                .foregroundStyle(NyxiumTheme.ink)

            Text("Thử xóa từ khóa tìm kiếm hoặc tạo hồ sơ trình duyệt cô lập mới.")
                .font(NyxiumType.body)
                .multilineTextAlignment(.center)
                .foregroundStyle(NyxiumTheme.muted)
                .padding(.horizontal, 32)

            HStack(spacing: 10) {
                if !searchText.isEmpty || selectedSegment != .all || selectedGroup != nil {
                    Button {
                        searchText = ""
                        selectedSegment = .all
                        selectedGroup = nil
                    } label: {
                        Text("Xóa bộ lọc")
                            .font(.system(size: 15, weight: .medium))
                            .padding(.horizontal, 16)
                            .frame(height: 44)
                            .background(
                                NyxiumTheme.ctl,
                                in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                            )
                            .foregroundStyle(NyxiumTheme.ink)
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    showCreateSheet = true
                } label: {
                    Label("Tạo hồ sơ", systemImage: "plus")
                        .font(.system(size: 15, weight: .semibold))
                        .padding(.horizontal, 18)
                        .frame(height: 44)
                        .background(
                            NyxiumTheme.accentFill,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(Color.white)
                }
                .buttonStyle(.plain)
            }
            .padding(.top, 4)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(NyxiumTheme.bg)
    }
}
