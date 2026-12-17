import SwiftUI
import UIKit

/// Native iOS adaptive Obsidian / Alabaster / Steel-Blue palette matching Safari iOS depth & Control Center semantics.
public enum NyxiumTheme {
    public static let bg = adaptive(light: 0xF2F2F7, dark: 0x0B0B0E)
    public static let surface = adaptive(light: 0xFFFFFF, dark: 0x151519)
    public static let surfaceSunken = adaptive(light: 0xEBEBF0, dark: 0x111115)
    public static let surfaceHover = adaptive(light: 0xE5E5EA, dark: 0x1E1E24)
    public static let surfaceActive = adaptive(light: 0xDCDCE2, dark: 0x26262E)
    public static let ctl = adaptive(light: 0xECECF1, dark: 0x1D1D23)
    public static let ctlHover = adaptive(light: 0xE2E2E8, dark: 0x26262E)

    public static let ink = adaptive(light: 0x111216, dark: 0xF2F2F7)
    public static let inkSoft = adaptive(light: 0x3A3A44, dark: 0xC7C7D1)
    public static let muted = adaptive(light: 0x636673, dark: 0x8E8E99)
    public static let faint = adaptive(light: 0x868996, dark: 0x6E6E7A)

    public static let accent = adaptive(light: 0x2F5399, dark: 0x5B85D6)
    public static let accentFill = adaptive(light: 0x2F5399, dark: 0x315499)
    public static let accentSoft = adaptive(light: 0xEDF2FB, dark: 0x151F34)
    public static let accentLine = adaptive(light: 0xBFD0EE, dark: 0x283F6B)
    public static let accentInk = adaptive(light: 0x233F75, dark: 0xB2CAF7)

    public static let ok = adaptive(light: 0x15803D, dark: 0x34D399)
    public static let okSoft = adaptive(light: 0xEDF9F1, dark: 0x0C2219)
    public static let okLine = adaptive(light: 0xB4E4C4, dark: 0x1D4D3A)
    public static let okInk = adaptive(light: 0x116832, dark: 0x6EE7B7)

    public static let warn = adaptive(light: 0xB45309, dark: 0xFBBF24)
    public static let warnSoft = adaptive(light: 0xFEF7EB, dark: 0x241B0C)
    public static let warnLine = adaptive(light: 0xF3D6A2, dark: 0x523B16)
    public static let warnInk = adaptive(light: 0x92400E, dark: 0xFCD34D)

    public static let danger = adaptive(light: 0xDC2626, dark: 0xF0584D)
    public static let dangerSoft = adaptive(light: 0xFEF2F2, dark: 0x261314)
    public static let dangerLine = adaptive(light: 0xF7C5C5, dark: 0x542528)
    public static let dangerInk = adaptive(light: 0xB91C1C, dark: 0xFCA5A5)

    public static let line = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1.0, alpha: 0.07)
            : UIColor(red: 17.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 0.09)
    })

    public static let lineSoft = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1.0, alpha: 0.045)
            : UIColor(red: 17.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 0.055)
    })

    public static let ctlBorder = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1.0, alpha: 0.09)
            : UIColor(red: 17.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 0.11)
    })

    public static let lineStrong = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1.0, alpha: 0.15)
            : UIColor(red: 17.0 / 255.0, green: 18.0 / 255.0, blue: 22.0 / 255.0, alpha: 0.18)
    })

    public static let radiusXS: CGFloat = 6
    public static let radiusSM: CGFloat = 10
    public static let radiusMD: CGFloat = 12
    public static let radiusLG: CGFloat = 16
    public static let radiusSheet: CGFloat = 24

    private static func adaptive(light: UInt32, dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark ? uiColor(hex: dark) : uiColor(hex: light)
        })
    }

    private static func uiColor(hex: UInt32) -> UIColor {
        let r = CGFloat((hex >> 16) & 0xFF) / 255.0
        let g = CGFloat((hex >> 8) & 0xFF) / 255.0
        let b = CGFloat(hex & 0xFF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    }
}

/// Optical iOS SF Pro type scale enforcing a minimum 12pt size and crisp hierarchy.
public enum NyxiumType {
    public static let displayTitle = Font.system(size: 28, weight: .semibold)
    public static let screenTitle = Font.system(size: 20, weight: .semibold)
    public static let navTitle = Font.system(size: 17, weight: .semibold)
    public static let rowTitle = Font.system(size: 16, weight: .medium)
    public static let body = Font.system(size: 15, weight: .regular)
    public static let control = Font.system(size: 14, weight: .medium)
    public static let sectionHeader = Font.system(size: 13, weight: .medium)
    public static let subtitle = Font.system(size: 13, weight: .regular)
    public static let meta = Font.system(size: 12, weight: .regular)
    public static let monoMeta = Font.system(size: 12, weight: .medium, design: .monospaced)
}

/// Lightweight main-actor tactile feedback helpers for browser controls.
@MainActor
public enum NyxiumHaptics {
    public static func impact(_ style: UIImpactFeedbackGenerator.FeedbackStyle = .light) {
        let generator = UIImpactFeedbackGenerator(style: style)
        generator.prepare()
        generator.impactOccurred()
    }

    public static func notify(_ type: UINotificationFeedbackGenerator.FeedbackType) {
        let generator = UINotificationFeedbackGenerator()
        generator.prepare()
        generator.notificationOccurred(type)
    }
}

public extension AppThemeMode {
    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    var labelVi: String {
        switch self {
        case .system: return "Tự động"
        case .light: return "Sáng"
        case .dark: return "Tối"
        }
    }
}

public extension DohMode {
    var shortLabelVi: String {
        switch self {
        case .off: return "Tắt"
        case .cloudflare: return "1.1.1.1"
        case .google: return "8.8.8.8"
        case .quad9: return "9.9.9.9"
        case .custom: return "Tùy chỉnh"
        }
    }

    var displayNameVi: String {
        switch self {
        case .off: return "Tắt (DNS hệ thống)"
        case .cloudflare: return "Cloudflare (1.1.1.1)"
        case .google: return "Google (8.8.8.8)"
        case .quad9: return "Quad9 (9.9.9.9)"
        case .custom: return "Tùy chỉnh HTTPS DoH"
        }
    }
}

public extension AdBlockLevel {
    var displayNameVi: String {
        switch self {
        case .standard: return "Standard (Quảng cáo & Popunder)"
        case .strict: return "Strict (+ Telemetry & Replay)"
        }
    }

    var shortLabelVi: String {
        switch self {
        case .standard: return "Standard"
        case .strict: return "Strict"
        }
    }
}

public extension PopupMode {
    var displayNameVi: String {
        switch self {
        case .block: return "Chặn cửa sổ bật lên"
        case .allow: return "Mở trong tab mới"
        }
    }
}
