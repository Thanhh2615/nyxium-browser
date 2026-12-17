import SwiftUI

/// Clean Safari-grade Tab Switcher Grid with a native profile group Menu in the top bar (zero horizontal strip scrolling).
struct TabSwitcherView: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    var onOpenRoster: () -> Void
    var onEditActiveProfile: () -> Void

    @Environment(\.dismiss) private var dismiss

    private let columns: [GridItem] = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12),
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    if coordinator.tabs.isEmpty {
                        emptyTabsState
                    } else {
                        LazyVGrid(columns: columns, spacing: 14) {
                            ForEach(coordinator.tabs) { tab in
                                tabCard(tab)
                            }
                        }
                        .padding(16)
                    }
                }
                .background(NyxiumTheme.bg)

                bottomBar
            }
            .background(NyxiumTheme.bg)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if let active = coordinator.activeProfile {
                        Button("Cài đặt") {
                            NyxiumHaptics.impact(.light)
                            onEditActiveProfile()
                        }
                        .accessibilityLabel("Cài đặt hồ sơ \(active.name)")
                    }
                }
                ToolbarItem(placement: .principal) {
                    Menu {
                        ForEach(coordinator.profiles) { profile in
                            let isActive = profile.id == coordinator.activeProfile?.id
                            Button {
                                guard !isActive else { return }
                                NyxiumHaptics.impact(.medium)
                                Task {
                                    await coordinator.switchProfile(to: profile.id)
                                }
                            } label: {
                                if isActive {
                                    Label(profile.name, systemImage: "checkmark")
                                } else {
                                    Text(profile.name)
                                }
                            }
                        }
                        Divider()
                        Button {
                            NyxiumHaptics.impact(.light)
                            onOpenRoster()
                        } label: {
                            Label("Quản lý hồ sơ...", systemImage: "person.2")
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(coordinator.activeProfile?.name ?? "Nyxium")
                                .font(NyxiumType.navTitle)
                                .foregroundStyle(NyxiumTheme.ink)
                                .lineLimit(1)
                            Image(systemName: "chevron.down")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(NyxiumTheme.muted)
                        }
                    }
                    .accessibilityLabel("Chọn nhóm tab hồ sơ")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Xong") {
                        NyxiumHaptics.impact(.light)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
        }
    }

    private func tabCard(_ tab: BrowserTabModel) -> some View {
        let isSelected = tab.id == coordinator.activeTabId
        let hostText = tabHostDisplay(tab)
        let titleText = tabTitleDisplay(tab, fallbackHost: hostText)

        return VStack(spacing: 0) {
            HStack(spacing: 6) {
                Text(titleText)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(NyxiumTheme.ink)
                    .lineLimit(1)

                Spacer()

                Button {
                    NyxiumHaptics.impact(.light)
                    coordinator.closeTab(tab.id)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(NyxiumTheme.muted)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Đóng tab")
            }
            .padding(.leading, 10)
            .padding(.trailing, 4)
            .padding(.vertical, 4)
            .background(NyxiumTheme.surface)

            ZStack {
                NyxiumTheme.surfaceSunken
                if let image = tab.snapshotImage {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                } else {
                    VStack(spacing: 8) {
                        Image(systemName: tab.urlString.lowercased() == "nyxium://start" ? "house" : (tab.desktopMode ? "desktopcomputer" : "globe"))
                            .font(.system(size: 22, weight: .light))
                            .foregroundStyle(NyxiumTheme.faint)
                        Text(hostText)
                            .font(NyxiumType.meta)
                            .foregroundStyle(NyxiumTheme.muted)
                            .lineLimit(1)
                            .padding(.horizontal, 10)
                    }
                }
            }
            .frame(height: 168)
            .clipped()
        }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(isSelected ? NyxiumTheme.accent : NyxiumTheme.line, lineWidth: isSelected ? 2 : 1)
        )
        .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .onTapGesture {
            NyxiumHaptics.impact(.light)
            coordinator.selectTab(tab.id)
            dismiss()
        }
    }

    private func tabHostDisplay(_ tab: BrowserTabModel) -> String {
        if tab.urlString.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "nyxium://start" {
            return "Trang mở đầu"
        }
        return URL(string: tab.urlString)?.host ?? (tab.urlString.isEmpty ? "Trang mới" : tab.urlString)
    }

    private func tabTitleDisplay(_ tab: BrowserTabModel, fallbackHost: String) -> String {
        let trimmed = tab.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? fallbackHost : trimmed
    }

    private var emptyTabsState: some View {
        VStack(spacing: 12) {
            Image(systemName: "square.on.square")
                .font(.system(size: 32, weight: .light))
                .foregroundStyle(NyxiumTheme.muted)
            Text("Chưa có tab nào trong hồ sơ này")
                .font(NyxiumType.rowTitle)
                .foregroundStyle(NyxiumTheme.ink)
            Button {
                NyxiumHaptics.impact(.light)
                coordinator.openNewTab()
                dismiss()
            } label: {
                Label("Tab mới", systemImage: "plus")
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
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 64)
    }

    private var bottomBar: some View {
        HStack {
            Button {
                NyxiumHaptics.impact(.light)
                coordinator.openNewTab()
                dismiss()
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 20, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(NyxiumTheme.accent)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Tạo tab mới")

            Spacer()

            Text("\(coordinator.tabs.count) tab")
                .font(.system(size: 14, weight: .medium).monospacedDigit())
                .foregroundStyle(NyxiumTheme.muted)

            Spacer()

            Button {
                NyxiumHaptics.impact(.light)
                onOpenRoster()
            } label: {
                Image(systemName: "person.2")
                    .font(.system(size: 18, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(NyxiumTheme.inkSoft)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Danh sách hồ sơ")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 4)
        .background(NyxiumTheme.surface)
        .overlay(alignment: .top) {
            Rectangle().fill(NyxiumTheme.line).frame(height: 1)
        }
    }
}
