// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI
import WidgetKit
#if canImport(UIKit)
import UIKit
#endif

/// The Live Activity's Lock Screen card. It shows only state and counts,
/// never a conversation's title or content; the widget links the card to the
/// conversation list.
struct TurnCard: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                TurnCardMark(size: 16, icon: card.icon)
                Text("Mexerica").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
            }
            TurnCardHeadline(card: card).font(.headline)
        }
        .foregroundStyle(.white)
        .padding(16)
        // The card is always black, so its grays are the dark ones.
        .environment(\.colorScheme, .dark)
    }
}

/// The expanded Dynamic Island: state and counts only, as on the Lock Screen.
struct TurnIslandExpanded: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        TurnCardHeadline(card: card)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.bottom, 4)
    }
}

/// "1 needs you · 2 running", "2 running", or "Done".
struct TurnCardHeadline: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        let running = card.active - card.needsYou

        if card.needsYou > 0 && running > 0 {
            HStack(spacing: 0) {
                Text("\(card.needsYou) needs you").foregroundStyle(.orange)
                Text(" · \(running) running").foregroundStyle(.secondary)
            }
        } else if card.needsYou > 0 {
            Text("\(card.needsYou) needs you").foregroundStyle(.orange)
        } else if running > 0 {
            Text("\(running) running")
        } else if card.finished {
            Text("Done").foregroundStyle(.green)
        } else {
            Text("Mexerica").foregroundStyle(.secondary)
        }
    }
}

/// The card on Apple Watch's Smart Stack and other small places: the
/// running count, without titles.
struct TurnSmallCard: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                TurnCardMark(size: 14, icon: card.icon)
                Text("Mexerica").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            }
            TurnCardHeadline(card: card).font(.caption.weight(.medium)).lineLimit(1)
        }
        .foregroundStyle(.white)
        .padding(8)
        .environment(\.colorScheme, .dark)
    }
}

/// The app icon the person picked, cut to a circle, or the Mexerica mark
/// when the card does not name one this build has. Both are full-color
/// pictures: in an accented rendering, such as Apple Watch's Smart Stack, the
/// system would otherwise fill their opaque pixels with one tint and show a
/// gray square (#5464).
struct TurnCardMark: View {
    let size: CGFloat
    let icon: String?

    var body: some View {
        if let asset = Self.asset(icon) {
            Image(asset).resizable().widgetAccentedRenderingMode(.fullColor)
                .scaledToFit().clipShape(Circle()).frame(width: size, height: size)
        } else {
            Image("NuphosMark").resizable().widgetAccentedRenderingMode(.fullColor)
                .scaledToFit().frame(width: size, height: size)
        }
    }

    /// The widget's copy of the icon; nil for an icon from a newer app.
    static func asset(_ icon: String?) -> String? {
        guard let icon else { return nil }
        let name = "LiveActivityIcon-\(icon)"
        #if canImport(UIKit)
        return UIImage(named: name) == nil ? nil : name
        #else
        return name
        #endif
    }
}

/// "2 running", or nothing: the rows below show their own status, so a check
/// here would repeat a finished row's check right under it.
struct TurnCardStatus: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        if card.active > 0 {
            Text("\(card.active) running").foregroundStyle(.secondary)
        }
    }
}

/// The running count alone, for the Dynamic Island; orange while a
/// conversation waits for the person, since the island never expands for it.
struct TurnCardCount: View {
    let card: TurnActivityAttributes.ContentState

    var body: some View {
        if card.active > 0 {
            Text("\(card.active)")
                .font(.caption.monospacedDigit().weight(.semibold))
                .foregroundStyle(card.needsYou > 0 ? .orange : .primary)
        } else if card.finished {
            TurnPhaseIcon(phase: .done)
        }
    }
}

struct TurnPhaseIcon: View {
    let phase: TurnActivityAttributes.Phase

    var body: some View {
        Image(systemName: phase.symbol).foregroundStyle(phase.tint)
    }
}

extension TurnActivityAttributes.Phase {
    var title: LocalizedStringKey {
        switch self {
        case .running: "Running"
        case .approval: "Needs approval"
        case .done: "Done"
        case .stopped: "Stopped"
        case .unavailable: "Unavailable"
        }
    }

    /// Fits the expanded island's capsule.
    var shortTitle: LocalizedStringKey {
        switch self {
        case .approval: "Review"
        case .unavailable: "Offline"
        default: title
        }
    }

    var symbol: String {
        switch self {
        case .running: "circle.dotted"
        case .approval: "hand.raised.fill"
        case .done: "checkmark.circle.fill"
        case .stopped: "stop.circle.fill"
        case .unavailable: "wifi.slash"
        }
    }

    var tint: Color {
        switch self {
        case .running: .secondary
        case .approval: .orange
        case .done: .green
        case .stopped: .secondary
        case .unavailable: .secondary
        }
    }
}
