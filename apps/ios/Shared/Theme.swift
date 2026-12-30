// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// Palette that follows the system appearance. Every color here has a light
/// and a dark value; views never force a color scheme.
enum Theme {
    // Mirrors DESIGN.md: the neutral light every platform shares, and iOS's own dark, Grafite (§3.2):
    // the main action is near white and orange stays on small signals.
    static let canvas = adaptive(light: 0xF4F5F6, dark: 0x0E0F11)
    static let surface = adaptive(light: 0xFFFFFF, dark: 0x151618)
    static let sunken = adaptive(light: 0xEEEFF1, dark: 0x2A2C30)
    /// Cards that ask for an action, as the composer: lifted by a ring, not a tint.
    static let raised = adaptive(light: 0xFFFFFF, dark: 0x1F2124)
    static let heading = adaptive(light: 0x242424, dark: 0xF2F3F5)
    static let body = adaptive(light: 0x494B4E, dark: 0xB4B7BD)
    static let muted = adaptive(light: 0x5E6064, dark: 0xA0A3AA)
    static let link = adaptive(light: 0x9A4805, dark: 0xF0A35E)
    /// Mexerica brand action color (`action.primary` in DESIGN.md).
    static let actionPrimary = adaptive(light: 0xB4530A, dark: 0xF2F3F5)
    /// Orange for selected navigation icons and speech levels, including in Grafite.
    static let brandAccent = adaptive(light: 0xB4530A, dark: 0xF0A35E)
    /// Accessible text on `actionPrimary` and `danger` (`text.inverse` in DESIGN.md).
    static let textInverse = adaptive(light: 0xFFF8EE, dark: 0x151618)
    static let success = adaptive(light: 0x3A7023, dark: 0x8CC56E)
    static let warning = adaptive(light: 0xA04606, dark: 0xF5A623)
    static let danger = adaptive(light: 0xB91C1C, dark: 0xF06757)
    static let attention = adaptive(light: 0xB83A0A, dark: 0xF0A35E)
    /// Behind a row's swipe button, whose icon and word are white (`text.tertiary` light, `surface.hover` dark).
    static let swipeAction = adaptive(light: 0x5E6064, dark: 0x34363B)
    /// The Bot widget's card: `sunken`/`raised`, aligned with Grafite in dark.
    static let widgetCard = adaptive(light: 0xEEEFF1, dark: 0x1F2124)
    /// A Bot widget's speech bubble: always a step lighter than the card under it.
    static let widgetBubble = adaptive(light: 0xFFFFFF, dark: 0x34363B)
    /// A schedule set aside: amber, apart from what waits on someone (#6602).
    static let paused = warning
    static let unread = heading
    static let badge = attention

    // Compatibility names keep existing controls on the shared palette.
    static let chatCanvas = surface
    static let bubble = sunken
    static let brand = actionPrimary
    static let brandText = link
    static let selected = sunken
    static let control = sunken
    static let faint = muted
    static let outline = heading.opacity(0.12)
    static let hairline = heading.opacity(0.08)
    static let separator = heading.opacity(0.08)
    /// A Bots or Tasks row's preview, and its time and chevron (AA >= 4.5:1 in light and dark).
    static let preview = body
    static let stamp = muted

    /// The disc behind a Bot's character; none, unset or a tint this build doesn't know is white.
    static func avatarBackground(_ name: String?) -> Color { Color(hex: BotAvatars.backgroundHex(name)) }

    enum Space {
        static let small: CGFloat = 8
        static let medium: CGFloat = 12
        static let large: CGFloat = 16
        static let page: CGFloat = 20
    }
    enum Radius {
        static let button: CGFloat = 10
        static let card: CGFloat = 14
    }

    private static func adaptive(
        light: UInt32, dark: UInt32
    ) -> Color {
        #if canImport(UIKit)
        return Color(UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(hex: dark)
                : UIColor(hex: light)
        })
        #elseif canImport(AppKit)
        return Color(NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            return isDark ? NSColor(hex: dark) : NSColor(hex: light)
        })
        #else
        return Color(hex: light)
        #endif
    }
}

extension View {
    /// A card that asks for an action (a question, a secret, a plan, a
    /// connection): the raised surface and its ring, per the design system.
    /// Passive fills inside the transcript (bubbles, chips) are `Theme.sunken`.
    func raisedCard(cornerRadius: CGFloat = 14) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        return background(Theme.raised, in: shape)
            .overlay(shape.strokeBorder(Theme.hairline, lineWidth: 1))
            .shadow(color: .black.opacity(0.06), radius: 3, y: 1)
    }

    /// The filled call-to-action. The app tints with `Theme.heading`, which
    /// is white in the dark — the color `.borderedProminent` draws its label
    /// in — so the fill takes the brand instead.
    func prominentButton() -> some View {
        buttonStyle(DesignPrimaryButtonStyle())
    }

    /// Liquid Glass on iOS 26 and later; a material in the same shape before.
    @ViewBuilder
    func glass(interactive: Bool = false, in shape: some Shape) -> some View {
        if #available(iOS 26, *) {
            glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            background(.regularMaterial, in: shape)
        }
    }

    /// The glass call-to-action on iOS 26; the bordered one before it.
    @ViewBuilder
    func glassProminentButton() -> some View {
        if #available(iOS 26, *) {
            buttonStyle(.glassProminent)
        } else {
            buttonStyle(.borderedProminent)
        }
    }
}

extension Theme {
    /// Chat typography. Semantic text styles, so the whole scale follows
    /// Dynamic Type; sizes in the comments are the default (Large) ones.
    enum Text {
        /// Message prose — assistant answers and user bubbles. 16pt.
        static let body = Font.callout
        /// Supporting prose: thinking, plan steps, tool titles. 13pt.
        static let secondary = Font.footnote
        /// Activity and status lines. 13pt.
        static let label = Font.footnote
        /// Badges, timestamps and counters. 12pt.
        static let caption = Font.caption
        /// Chevrons and other glyphs set beside caption text. 11pt.
        static let micro = Font.caption2

        static func mono(_ style: Font.TextStyle) -> Font { .system(style, design: .monospaced) }

        /// Extra leading under each line of prose. CJK sets tighter than
        /// Latin at the same size and needs the room; it matches what the
        /// Markdown renderer puts between its own lines.
        static let leading: CGFloat = 4

        #if canImport(UIKit)
        /// The Markdown renderer is themed with `UIFont`s; these resolve the
        /// same styles at the reader's current text size.
        static func uiFont(_ style: UIFont.TextStyle, weight: UIFont.Weight = .regular) -> UIFont {
            let scaled = UIFont.preferredFont(forTextStyle: style)
            guard weight != .regular else { return scaled }
            return .systemFont(ofSize: scaled.pointSize, weight: weight)
        }

        static func italicUIFont(_ style: UIFont.TextStyle) -> UIFont {
            let scaled = UIFont.preferredFont(forTextStyle: style)
            guard let descriptor = scaled.fontDescriptor.withSymbolicTraits(.traitItalic) else { return scaled }
            return UIFont(descriptor: descriptor, size: scaled.pointSize)
        }

        static func monoUIFont(_ style: UIFont.TextStyle) -> UIFont {
            .monospacedSystemFont(ofSize: UIFont.preferredFont(forTextStyle: style).pointSize, weight: .regular)
        }
        #endif
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

#if canImport(UIKit)
private extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}
#elseif canImport(AppKit)
private extension NSColor {
    convenience init(hex: UInt32) {
        self.init(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}
#endif

extension View {
    /// Centers the content in a column no wider than comfortable reading,
    /// for wide windows. Narrower windows are unaffected.
    func readableWidth() -> some View {
        frame(maxWidth: 720).frame(maxWidth: .infinity)
    }
}

/// Shared filled action: `actionPrimary`, 10pt corners and a stable native touch target.
struct DesignPrimaryButtonStyle: ButtonStyle {
    var minimumHeight: CGFloat = 48
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.callout.weight(.medium))
            .padding(.horizontal, 16)
            .frame(minHeight: minimumHeight)
            .foregroundStyle(enabled ? Theme.textInverse : Theme.muted)
            .background(enabled ? Theme.actionPrimary : Theme.sunken, in: RoundedRectangle(cornerRadius: 10))
            .scaleEffect(configuration.isPressed && enabled ? 0.97 : 1)
    }
}

/// The quieter answer beside the filled one: the sunken fill, the heading's ink.
struct DesignSecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.callout.weight(.medium))
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .foregroundStyle(enabled ? Theme.heading : Theme.muted)
            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
            .scaleEffect(configuration.isPressed && enabled ? 0.97 : 1)
    }
}

struct SetupEmptyState: View {
    let title: LocalizedStringKey
    let message: LocalizedStringKey
    let actionTitle: LocalizedStringKey
    let action: () -> Void
    var body: some View {
        VStack(spacing: 16) {
            Image("NuphosMark").resizable().scaledToFit().frame(width: 40, height: 40).accessibilityHidden(true)
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
            Text(message).font(.callout).foregroundStyle(Theme.body).multilineTextAlignment(.center)
            Button(actionTitle, action: action).prominentButton().padding(.top, 4)
        }
        .padding(24).frame(maxWidth: 400).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// An empty Bots, Tasks or Inbox page: the tab's icon, a title and a line on what shows up here,
/// on the page's canvas, so the three tabs read the same when there is nothing in them.
struct PageEmptyState<Actions: View>: View {
    /// An asset name, such as the tab's own icon.
    let image: String
    let title: LocalizedStringKey
    let message: LocalizedStringKey
    var identifier = "page.empty"
    @ViewBuilder var actions: () -> Actions

    var body: some View {
        VStack(spacing: 16) {
            Image(image)
                .resizable().scaledToFit().frame(width: 32, height: 32)
                .foregroundStyle(Theme.muted)
                .accessibilityHidden(true)
            Text(title)
                .font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
                .multilineTextAlignment(.center)
            Text(message)
                .font(.callout).foregroundStyle(Theme.body).multilineTextAlignment(.center)
            actions()
        }
        .padding(24).frame(maxWidth: 400)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(identifier)
    }
}

extension PageEmptyState where Actions == EmptyView {
    init(image: String, title: LocalizedStringKey, message: LocalizedStringKey, identifier: String = "page.empty") {
        self.init(image: image, title: title, message: message, identifier: identifier) { EmptyView() }
    }
}
