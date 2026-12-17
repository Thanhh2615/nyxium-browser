import SwiftUI
import UIKit

/// Clean distraction-free Reader Mode presentation sheet with adjustable native typography.
struct ReaderModeSheet: View {
    let article: ReaderArticle

    @Environment(\.dismiss) private var dismiss
    @State private var fontSize: CGFloat = 17
    @State private var useSerif: Bool = false
    @State private var copiedFeedback: Bool = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 8) {
                            if let site = article.siteName, !site.isEmpty {
                                Text(site)
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(NyxiumTheme.accent)
                            }

                            if article.siteName != nil {
                                Text("·")
                                    .font(NyxiumType.subtitle)
                                    .foregroundStyle(NyxiumTheme.faint)
                            }

                            Text("\(article.estimatedReadMinutes) phút đọc · \(article.wordCount) từ")
                                .font(NyxiumType.subtitle.monospacedDigit())
                                .foregroundStyle(NyxiumTheme.muted)
                        }

                        Text(article.title)
                            .font(.system(size: 24, weight: .bold, design: useSerif ? .serif : .default))
                            .foregroundStyle(NyxiumTheme.ink)
                            .fixedSize(horizontal: false, vertical: true)

                        if let byline = article.byline, !byline.isEmpty {
                            Text(byline)
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(NyxiumTheme.muted)
                        }
                    }

                    Rectangle()
                        .fill(NyxiumTheme.line)
                        .frame(height: 1)

                    ForEach(Array(article.paragraphs.enumerated()), id: \.offset) { _, paragraph in
                        Text(paragraph)
                            .font(.system(size: fontSize, design: useSerif ? .serif : .default))
                            .lineSpacing(7)
                            .foregroundStyle(NyxiumTheme.inkSoft)
                            .textSelection(.enabled)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 20)
            }
            .background(NyxiumTheme.bg)
            .navigationTitle("Chế độ Đọc")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Đóng") {
                        dismiss()
                    }
                }

                ToolbarItemGroup(placement: .topBarTrailing) {
                    Menu {
                        Button {
                            fontSize = max(14, fontSize - 2)
                        } label: {
                            Label("Cỡ chữ nhỏ hơn", systemImage: "textformat.size.smaller")
                        }
                        .disabled(fontSize <= 14)

                        Button {
                            fontSize = min(24, fontSize + 2)
                        } label: {
                            Label("Cỡ chữ lớn hơn", systemImage: "textformat.size.larger")
                        }
                        .disabled(fontSize >= 24)

                        Divider()

                        Button {
                            useSerif.toggle()
                        } label: {
                            Label(useSerif ? "Dùng phông Sans" : "Dùng phông Serif", systemImage: "textformat")
                        }
                    } label: {
                        Text("Aa")
                            .font(.system(size: 16, weight: .semibold))
                    }
                    .accessibilityLabel("Tùy chỉnh cỡ và phông chữ")

                    Button {
                        UIPasteboard.general.string = "\(article.title)\n\n\(article.textContent)"
                        NyxiumHaptics.notify(.success)
                        copiedFeedback = true
                    } label: {
                        Image(systemName: copiedFeedback ? "checkmark" : "doc.on.doc")
                    }
                    .accessibilityLabel("Sao chép nội dung bài viết")
                }
            }
        }
    }
}
