import Foundation
import os

/// Thread-safe snapshot of Nyxium Shield configuration and live relay blocking telemetry.
public struct ShieldSnapshot: Sendable, Equatable {
    public let enabled: Bool
    public let level: AdBlockLevel
    public let customDomains: [String]
    public let blockedCount: Int
    public let recentBlockedHosts: [String]

    public init(
        enabled: Bool,
        level: AdBlockLevel,
        customDomains: [String],
        blockedCount: Int,
        recentBlockedHosts: [String]
    ) {
        self.enabled = enabled
        self.level = level
        self.customDomains = customDomains
        self.blockedCount = blockedCount
        self.recentBlockedHosts = recentBlockedHosts
    }
}

/// Lock-protected network domain filter matching desktop control_plane/src/network/adblock_filter.ts verbatim,
/// paired with WebKit cosmetic CSS rule-list generation.
public final class ShieldFilterEngine: @unchecked Sendable {
    /// Standard ad/popunder/redirect/VN domains mirrored verbatim from `adblock_filter.ts`.
    public static let standardAdDomains: [String] = [
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "google-analytics.com",
        "googletagmanager.com",
        "adservice.google.com",
        "pagead2.googlesyndication.com",
        "imasdk.googleapis.com",
        "ads.pubmatic.com",
        "pubmatic.com",
        "adnxs.com",
        "adsrvr.org",
        "criteo.com",
        "criteo.net",
        "taboola.com",
        "outbrain.com",
        "openx.net",
        "rubiconproject.com",
        "casalemedia.com",
        "advertising.com",
        "amazon-adsystem.com",
        "media.net",
        "adform.net",
        "adroll.com",
        "revcontent.com",
        "mgid.com",
        "teads.tv",
        "yieldmo.com",
        "sovrn.com",
        "lijit.com",
        "smartadserver.com",
        "bidswitch.net",
        "sharethrough.com",
        "triplelift.com",
        "33across.com",
        "indexww.com",
        "demdex.net",
        "krxd.net",
        "rlcdn.com",
        "bluekai.com",
        "agkn.com",
        "tapad.com",
        "contextweb.com",
        "sonobi.com",
        "gumgum.com",
        "spotxchange.com",
        "springserve.com",
        "connatix.com",
        "eclick.vn",
        "admicro.vn",
        "vcmedia.vn",
        "ants.vn",
        "ambientdigitalgroup.com",
        "novanet.vn",
        "adtimaserver.vn",
        "adtima.vn",
        "blueseed.tv",
        "cleverads.vn",
        "popads.net",
        "popcash.net",
        "popunder.net",
        "propellerads.com",
        "onclickalgo.com",
        "onclkds.com",
        "onclickmax.com",
        "onclickpredictiv.com",
        "monetag.com",
        "al5sm.com",
        "acscdn.com",
        "exoclick.com",
        "magsrv.com",
        "realsrv.com",
        "exosrv.com",
        "exdynsrv.com",
        "wpnsrv.com",
        "tsyndicate.com",
        "juicyads.com",
        "trafficjunky.net",
        "trafficjunky.com",
        "trafficstars.com",
        "trafficfactory.biz",
        "adsterra.com",
        "effectivegatecpm.com",
        "profitablecpmrate.com",
        "profitabledisplaynetwork.com",
        "highperformanceformat.com",
        "highcpmgate.com",
        "hilltopads.net",
        "hilltopads.com",
        "clickadu.com",
        "adcash.com",
        "galaksion.com",
        "richads.com",
        "richpush.co",
        "ero-advertising.com",
        "bidvertiser.com",
        "clickaine.com",
        "adxpansion.com",
        "adtng.com",
        "pushame.com",
        "pushengage.com",
        "pushground.com",
        "pushhouse.io",
        "evadav.com",
        "rollerads.com",
        "mondiad.com",
        "kadam.net",
        "zeropark.com",
        "plugrush.com",
        "syndication.exoclick.com",
        "a.realsrv.com",
        "syndication.realsrv.com",
        "a.magsrv.com",
        "pubfuture.com",
        "pubfuture-ad.com",
        "yadro.ru",
        "ads.yahoo.com",
        "ads.twitter.com",
        "ads-api.twitter.com",
        "ads.tiktok.com",
        "analytics.tiktok.com",
        "bat.bing.com",
        "ads.pinterest.com",
        "ct.pinterest.com",
        "ads.linkedin.com",
        "px.ads.linkedin.com",
        "tr.snapchat.com",
        "sc-static.net",
        "moatads.com",
        "scorecardresearch.com",
        "quantserve.com",
        "doubleverify.com",
        "adsafeprotected.com",
        "serving-sys.com",
        "admantx.com",
        "zemanta.com",
        "infolinks.com",
        "buysellads.com",
        "carbonads.com",
        "carbonads.net",
        "statcounter.com",
        "histats.com",
        "adrecover.com",
        "blockthrough.com",
        "btloader.com",
    ]

    /// Strict telemetry, session-replay, and aggressive tracker domains mirrored verbatim from `adblock_filter.ts`.
    public static let strictExtraDomains: [String] = [
        "hotjar.com",
        "static.hotjar.com",
        "fullstory.com",
        "rs.fullstory.com",
        "logrocket.com",
        "cdn.lr-ingest.io",
        "mouseflow.com",
        "crazyegg.com",
        "luckyorange.com",
        "clarity.ms",
        "mixpanel.com",
        "segment.io",
        "api.segment.io",
        "amplitude.com",
        "heap.io",
        "heapanalytics.com",
        "sentry.io",
        "browser.sentry-cdn.com",
        "bugsnag.com",
        "newrelic.com",
        "nr-data.net",
        "chartbeat.com",
        "smartlook.com",
        "sessioncam.com",
        "inspectlet.com",
        "kissmetrics.com",
        "optimizely.com",
        "vwo.com",
        "onesignal.com",
        "intercom.io",
        "branch.io",
        "app.link",
        "adjust.com",
        "appsflyer.com",
        "kochava.com",
        "braze.com",
        "clevertap.com",
    ]

    private struct EngineState: Sendable {
        var enabled: Bool
        var level: AdBlockLevel
        var customDomains: [String]
        var blockedSet: Set<String>
        var blockedCount: Int = 0
        var recentBlockedHosts: [String] = []
    }

    private static let maxRecentHosts = 25
    private let lock: OSAllocatedUnfairLock<EngineState>

    public init(
        enabled: Bool = true,
        level: AdBlockLevel = .standard,
        customDomains: [String] = []
    ) {
        let normalizedCustom = ProfileValidation.normalizeCustomDomains(customDomains)
        let blockedSet = Self.buildBlockedSet(enabled: enabled, level: level, customDomains: normalizedCustom)
        self.lock = OSAllocatedUnfairLock(
            initialState: EngineState(
                enabled: enabled,
                level: level,
                customDomains: normalizedCustom,
                blockedSet: blockedSet
            )
        )
    }

    public func update(enabled: Bool, level: AdBlockLevel, customDomains: [String]) {
        let normalizedCustom = ProfileValidation.normalizeCustomDomains(customDomains)
        let nextSet = Self.buildBlockedSet(enabled: enabled, level: level, customDomains: normalizedCustom)
        lock.withLock { state in
            state.enabled = enabled
            state.level = level
            state.customDomains = normalizedCustom
            state.blockedSet = nextSet
        }
    }

    public func shouldBlock(host: String) -> Bool {
        let normalizedHost = Self.normalizeLookupHost(host)
        guard !normalizedHost.isEmpty else { return false }

        return lock.withLock { state in
            guard state.enabled, !state.blockedSet.isEmpty else { return false }
            var current = normalizedHost[...]
            while !current.isEmpty {
                if state.blockedSet.contains(String(current)) {
                    return true
                }
                guard let dotIdx = current.firstIndex(of: ".") else {
                    break
                }
                let nextStart = current.index(after: dotIdx)
                current = current[nextStart...]
            }
            return false
        }
    }

    public func recordBlocked(host: String) {
        let cleaned = Self.normalizeLookupHost(host)
        let recordedHost = cleaned.isEmpty ? host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() : cleaned

        lock.withLock { state in
            state.blockedCount += 1
            state.recentBlockedHosts.insert(recordedHost, at: 0)
            if state.recentBlockedHosts.count > Self.maxRecentHosts {
                state.recentBlockedHosts.removeLast(state.recentBlockedHosts.count - Self.maxRecentHosts)
            }
        }
    }

    public func resetStats() {
        lock.withLock { state in
            state.blockedCount = 0
            state.recentBlockedHosts.removeAll()
        }
    }

    public func snapshot() -> ShieldSnapshot {
        lock.withLock { state in
            ShieldSnapshot(
                enabled: state.enabled,
                level: state.level,
                customDomains: state.customDomains,
                blockedCount: state.blockedCount,
                recentBlockedHosts: state.recentBlockedHosts
            )
        }
    }

    /// Generates Safari/WebKit Content Blocker JSON (`css-display-none`) for cosmetic ad-slot collapsing.
    /// Note: WKContentRuleListStore rejects empty `"[]"` compilations; callers should remove rules when `enabled == false`.
    public func compileCosmeticRuleListJSON() -> String {
        let (enabled, level) = lock.withLock { ($0.enabled, $0.level) }
        guard enabled else {
            return "[]"
        }

        var selectors = [
            "ins.adsbygoogle",
            ".adsbygoogle",
            "[id^=\"google_ads_\"]",
            "[id^=\"div-gpt-ad\"]",
            "[id^=\"google_ads_iframe\"]",
            "[data-ad-slot]",
            "[data-ad-client]",
            "[data-google-query-id]",
            ".ad-banner",
            ".ad-container",
            ".ad-slot",
            ".ad-wrapper",
            ".adsbox",
            ".sponsored-ad",
            ".OUTBRAIN",
            "[id^=\"taboola-\"]",
            ".taboola",
            ".banner-ads",
            ".ad-sticky",
            ".sticky-ad",
            ".floating-ad",
            ".interstitial-ad",
            ".popunder-overlay",
            ".ads-container",
            ".ad-overlay",
        ]

        if level == .strict {
            selectors.append(contentsOf: [
                ".mgbox",
                ".rc-wc",
                "[id^=\"rc-widget-\"]",
                ".native-ad-container",
                "[aria-label=\"Advertisement\"]",
                "[aria-label=\"Sponsored\"]",
                "[data-testid=\"ad-slot\"]",
                ".ad-unit",
            ])
        }

        let rules: [[String: Any]] = [
            [
                "trigger": [
                    "url-filter": ".*",
                ],
                "action": [
                    "type": "css-display-none",
                    "selector": selectors.joined(separator: ", "),
                ],
            ]
        ]

        guard let data = try? JSONSerialization.data(withJSONObject: rules, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return json
    }

    private static func buildBlockedSet(
        enabled: Bool,
        level: AdBlockLevel,
        customDomains: [String]
    ) -> Set<String> {
        guard enabled else { return [] }
        var set = Set<String>(standardAdDomains)
        if level == .strict {
            set.formUnion(strictExtraDomains)
        }
        set.formUnion(customDomains)
        return set
    }

    private static func normalizeLookupHost(_ raw: String) -> String {
        var cur = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if cur.hasPrefix("[") && cur.hasSuffix("]") && cur.count >= 2 {
            cur = String(cur.dropFirst().dropLast())
        }
        if let firstColon = cur.firstIndex(of: ":"),
           cur.lastIndex(of: ":") == firstColon {
            cur = String(cur[..<firstColon])
        }
        while cur.hasSuffix(".") {
            cur.removeLast()
        }
        return cur
    }
}
