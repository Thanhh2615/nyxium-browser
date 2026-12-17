import SwiftUI
import UIKit

/// Per-profile UserScripts CRUD manager sub-sheet with native iOS inset grouped form controls.
struct ProfileUserScriptsSheet: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    let profileId: String

    @Environment(\.dismiss) private var dismiss
    @State private var scripts: [ProfileUserScript] = []
    @State private var draftName: String = ""
    @State private var draftPattern: String = "*://*/*"
    @State private var draftRunAt: UserScriptRunAt = .documentEnd
    @State private var draftSource: String = ""
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                if let errorMessage, !errorMessage.isEmpty {
                    Section {
                        Text(errorMessage)
                            .font(NyxiumType.subtitle.weight(.medium))
                            .foregroundStyle(NyxiumTheme.dangerInk)
                    }
                    .listRowBackground(NyxiumTheme.dangerSoft)
                }

                Section {
                    if scripts.isEmpty {
                        Text("Chưa có UserScript nào cho hồ sơ này.")
                            .font(NyxiumType.body)
                            .foregroundStyle(NyxiumTheme.muted)
                    } else {
                        ForEach(scripts) { script in
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(script.name)
                                        .font(NyxiumType.rowTitle)
                                        .foregroundStyle(NyxiumTheme.ink)
                                    Text("\(script.matchPattern) · \(script.runAt.rawValue)")
                                        .font(NyxiumType.subtitle.monospaced())
                                        .foregroundStyle(NyxiumTheme.muted)
                                        .lineLimit(1)
                                }
                                Spacer()
                                Toggle("", isOn: Binding(
                                    get: { script.enabled },
                                    set: { nextEnabled in
                                        var updated = script
                                        updated.enabled = nextEnabled
                                        updated.updatedAt = Date()
                                        Task {
                                            try? await coordinator.upsertUserScript(updated)
                                            reloadScripts()
                                        }
                                    }
                                ))
                                .labelsHidden()
                                Button(role: .destructive) {
                                    Task {
                                        try? await coordinator.deleteUserScript(profileId: profileId, id: script.id)
                                        reloadScripts()
                                    }
                                } label: {
                                    Image(systemName: "trash")
                                        .font(.system(size: 14))
                                }
                                .buttonStyle(.plain)
                                .foregroundStyle(NyxiumTheme.danger)
                            }
                        }
                    }
                } header: {
                    Text("Danh sách UserScripts")
                        .textCase(nil)
                        .font(NyxiumType.sectionHeader)
                        .foregroundStyle(NyxiumTheme.muted)
                }
                .listRowBackground(NyxiumTheme.surface)

                Section {
                    TextField("Tên script", text: $draftName)
                    TextField("Match pattern (vd: *://*.example.com/*)", text: $draftPattern)
                        .font(NyxiumType.subtitle.monospaced())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                    Picker("Thời điểm chạy", selection: $draftRunAt) {
                        ForEach(UserScriptRunAt.allCases, id: \.self) { timing in
                            Text(timing.displayNameVi).tag(timing)
                        }
                    }
                    TextEditor(text: $draftSource)
                        .font(NyxiumType.subtitle.monospaced())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .frame(minHeight: 116)
                        .padding(8)
                        .background(
                            NyxiumTheme.surfaceSunken,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                        )
                    Button("Lưu UserScript mới") {
                        Task { await addScript() }
                    }
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(NyxiumTheme.accent)
                } header: {
                    Text("Thêm UserScript")
                        .textCase(nil)
                        .font(NyxiumType.sectionHeader)
                        .foregroundStyle(NyxiumTheme.muted)
                }
                .listRowBackground(NyxiumTheme.surface)
            }
            .tint(NyxiumTheme.accent)
            .scrollContentBackground(.hidden)
            .background(NyxiumTheme.bg)
            .navigationTitle("UserScripts")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Đóng") {
                        dismiss()
                    }
                }
            }
            .onAppear {
                reloadScripts()
            }
        }
    }

    private func reloadScripts() {
        scripts = coordinator.listUserScripts(for: profileId)
    }

    private func addScript() async {
        errorMessage = nil
        let cleanName = draftName.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanSource = draftSource.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty, !cleanSource.isEmpty else {
            errorMessage = "Vui lòng nhập tên và mã JavaScript cho UserScript."
            return
        }
        let script = ProfileUserScript(
            profileId: profileId,
            name: cleanName,
            matchPattern: draftPattern,
            source: draftSource,
            runAt: draftRunAt,
            enabled: true
        )
        do {
            try await coordinator.upsertUserScript(script)
            draftName = ""
            draftSource = ""
            reloadScripts()
            NyxiumHaptics.notify(.success)
        } catch {
            errorMessage = error.localizedDescription
            NyxiumHaptics.notify(.error)
        }
    }
}

/// JSON and Netscape TXT Cookie Export/Import sub-sheet backed by `WKHTTPCookieStore`.
struct ProfileCookieBridgeSheet: View {
    @Bindable var coordinator: ProfileSessionCoordinator
    let profile: NyxiumProfileRecord

    @Environment(\.dismiss) private var dismiss
    @State private var format: CookieExportFormat = .json
    @State private var cookieText: String = ""
    @State private var statusMessage: String?
    @State private var isError: Bool = false
    @State private var isWorking: Bool = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Định dạng Cookie", selection: $format) {
                        ForEach(CookieExportFormat.allCases, id: \.self) { fmt in
                            Text(fmt.displayNameVi).tag(fmt)
                        }
                    }
                    .pickerStyle(.segmented)

                    TextEditor(text: $cookieText)
                        .font(NyxiumType.subtitle.monospaced())
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                        .frame(minHeight: 190)
                        .padding(8)
                        .background(
                            NyxiumTheme.surfaceSunken,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusSM, style: .continuous)
                        )

                    if let statusMessage, !statusMessage.isEmpty {
                        Text(statusMessage)
                            .font(NyxiumType.subtitle.weight(.medium))
                            .foregroundStyle(isError ? NyxiumTheme.dangerInk : NyxiumTheme.okInk)
                    }
                } header: {
                    Text("Kho Cookie · \(profile.name)")
                        .textCase(nil)
                        .font(NyxiumType.sectionHeader)
                        .foregroundStyle(NyxiumTheme.muted)
                }
                .listRowBackground(NyxiumTheme.surface)

                Section {
                    Button("Xuất Cookie") {
                        Task { await exportCookies() }
                    }
                    .foregroundStyle(NyxiumTheme.accent)
                    .disabled(isWorking)

                    Button("Nhập Cookie vào phiên") {
                        Task { await importCookies() }
                    }
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(NyxiumTheme.accent)
                    .disabled(isWorking || cookieText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    Button(cookieText.isEmpty ? "Dán từ Clipboard" : "Sao chép nội dung Cookie") {
                        if !cookieText.isEmpty {
                            UIPasteboard.general.string = cookieText
                            statusMessage = "Đã sao chép Cookie vào Clipboard"
                            isError = false
                        } else if let pasted = UIPasteboard.general.string {
                            cookieText = pasted
                        }
                    }
                    .foregroundStyle(NyxiumTheme.inkSoft)
                }
                .listRowBackground(NyxiumTheme.surface)
            }
            .tint(NyxiumTheme.accent)
            .scrollContentBackground(.hidden)
            .background(NyxiumTheme.bg)
            .navigationTitle("Xuất / Nhập Cookie")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Đóng") {
                        dismiss()
                    }
                }
            }
        }
    }

    private func exportCookies() async {
        isWorking = true
        defer { isWorking = false }
        do {
            let exported = try await coordinator.exportCookies(for: profile, format: format)
            cookieText = exported
            statusMessage = "Đã xuất Cookie (\(format.displayNameVi))."
            isError = false
            NyxiumHaptics.notify(.success)
        } catch {
            statusMessage = error.localizedDescription
            isError = true
            NyxiumHaptics.notify(.error)
        }
    }

    private func importCookies() async {
        isWorking = true
        defer { isWorking = false }
        do {
            let count = try await coordinator.importCookies(cookieText, format: format, for: profile)
            statusMessage = "Đã nạp \(count) Cookie vào kho phiên của hồ sơ."
            isError = false
            NyxiumHaptics.notify(.success)
        } catch {
            statusMessage = error.localizedDescription
            isError = true
            NyxiumHaptics.notify(.error)
        }
    }
}
