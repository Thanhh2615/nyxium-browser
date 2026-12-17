import Foundation
import Observation
import UIKit
import WebKit

/// Observable per-tab browser state scoped to a single Nyxium profile.
@MainActor
@Observable
public final class BrowserTabModel: Identifiable {
    public let id: UUID
    public var profileId: String
    public var urlString: String
    public var title: String
    public var isLoading: Bool
    public var estimatedProgress: Double
    public var canGoBack: Bool
    public var canGoForward: Bool
    public var desktopMode: Bool
    public var snapshotImage: UIImage?
    public var interactionStateData: Data?
    public var needsDeferredReloadAfterRebind: Bool = false
    public weak var webView: WKWebView?
    public var updatedAt: Date

    public init(
        id: UUID = UUID(),
        profileId: String,
        urlString: String = "https://www.google.com",
        title: String = "Trang mới",
        isLoading: Bool = false,
        estimatedProgress: Double = 0.0,
        canGoBack: Bool = false,
        canGoForward: Bool = false,
        desktopMode: Bool = false,
        snapshotImage: UIImage? = nil,
        interactionStateData: Data? = nil,
        webView: WKWebView? = nil,
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.profileId = profileId
        self.urlString = urlString
        self.title = title
        self.isLoading = isLoading
        self.estimatedProgress = estimatedProgress
        self.canGoBack = canGoBack
        self.canGoForward = canGoForward
        self.desktopMode = desktopMode
        self.snapshotImage = snapshotImage
        self.interactionStateData = interactionStateData
        self.webView = webView
        self.updatedAt = updatedAt
    }
}
