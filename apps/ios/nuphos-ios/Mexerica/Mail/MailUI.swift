import SwiftUI

extension MailAPI {
    /// The signed-in person's E-mail on the server their session belongs to.
    init(token: String, teamId: String) {
        self.init(origin: NuphosAPI.baseURL(for: token), token: token, teamId: teamId, headers: [
            "x-atlas-client": AgentChatAPI.clientVersion,
            "x-mexerica-legal-consent": "1",
            "Accept-Language": NuphosAPI.requestLanguageTag,
        ])
    }
}

enum MailDates {
    private static var locale: Locale { Locale(identifier: Bundle.main.preferredLocalizations.first ?? "en") }

    /// The time for today, the day and month this year, the full date before that.
    static func short(_ value: String, now: Date = .now) -> String {
        guard let at = MailRules.date(value) else { return "" }
        let clock = ClockPreference.shared
        if clock.deviceCalendar.isDate(at, inSameDayAs: now) { return clock.label(at) }
        let day = Date.FormatStyle(locale: locale, timeZone: clock.deviceTimeZone).month(.abbreviated).day()
        return clock.deviceCalendar.isDate(at, equalTo: now, toGranularity: .year) ? day.format(at) : day.year().format(at)
    }

    static func long(_ value: String) -> String {
        guard let at = MailRules.date(value) else { return "" }
        let clock = ClockPreference.shared
        let day = Date.FormatStyle(locale: locale, timeZone: clock.deviceTimeZone).month(.wide).day().year()
        return "\(day.format(at)), \(clock.label(at))"
    }
}

/// One hue per account, only to tell accounts apart; the address is always written beside it.
struct MailAccountDot: View {
    let color: String
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Circle().fill(hue).frame(width: 8, height: 8).accessibilityHidden(true)
    }

    private var hue: Color {
        let dark = scheme == .dark
        return switch color {
        case "orange": Theme.actionPrimary
        case "green": Theme.success
        case "blue": Color(hex: dark ? 0x7C9CCB : 0x2F4F7F)
        case "purple": Color(hex: dark ? 0xB79AE0 : 0x6B3FA0)
        case "pink": Color(hex: dark ? 0xEA8FBD : 0xAD2E6B)
        case "yellow": Color(hex: dark ? 0xE3C34A : 0x8A6A00)
        default: Theme.muted
        }
    }
}

struct MailAddress: View {
    let account: MailAccount

    var body: some View {
        HStack(spacing: 6) {
            MailAccountDot(color: account.color)
            Text(verbatim: account.address).font(Theme.Text.caption).foregroundStyle(Theme.muted).lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A sentence with, at most, the one thing to do about it.
struct MailNote: View {
    let text: String
    var attention = false
    var action: String?
    var identifier = "mail-note"
    var run: () -> Void = {}

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: text)
                .font(Theme.Text.secondary)
                .foregroundStyle(attention ? Theme.attention : Theme.body)
                .fixedSize(horizontal: false, vertical: true)
            if let action {
                Button(action: run) {
                    Text(verbatim: action).font(Theme.Text.secondary.weight(.semibold)).foregroundStyle(Theme.link)
                        .frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier(identifier)
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 12)
        .padding(.bottom, action == nil ? 12 : 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// The middle of a page with nothing to list: loading, nothing here, or a failure and its way out.
struct MailBlank: View {
    var text: String?
    var retry: (() -> Void)?
    var busy = false

    var body: some View {
        VStack(spacing: 14) {
            if let text {
                Text(verbatim: text).font(.subheadline).foregroundStyle(Theme.body).multilineTextAlignment(.center)
            } else {
                ProgressView().accessibilityLabel(MailText.s("loading"))
            }
            if let retry {
                Button(action: retry) { busy ? Text(verbatim: MailText.s("loading")) : Text("Try again") }
                    .prominentButton().disabled(busy).accessibilityIdentifier("mail-retry")
            }
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.canvas)
    }
}

struct MailLabel: View {
    let text: String
    let icon: String

    init(_ text: String, _ icon: String) {
        self.text = text
        self.icon = icon
    }

    var body: some View {
        Label { Text(verbatim: text) } icon: { LucideIcon(icon, size: 18) }
    }
}
