#if os(iOS)
import ActivityKit
import SwiftUI

/// The call under way in the car: who it is with and for how long, never what is said or asked.
nonisolated struct CallActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable, Sendable {
        /// When the call went live, nil while it connects.
        var since: Date?
        /// How many things wait for the person's answer.
        var waiting = 0
    }

    let name: String
    /// The app icon the person picked, as in `TurnActivityAttributes`.
    let icon: String?
}

/// The card on the CarPlay Dashboard, Apple Watch and the Lock Screen.
struct CallCard: View {
    let call: CallActivityAttributes
    let state: CallActivityAttributes.ContentState
    /// The car and the watch show the small one.
    let small: Bool

    var body: some View {
        HStack(spacing: small ? 8 : 12) {
            TurnCardMark(size: small ? 28 : 40, icon: call.icon)
            VStack(alignment: .leading, spacing: 2) {
                // In the car the iPhone is locked and the name has to stay; on its own Lock Screen it may be hidden.
                Text(verbatim: call.name).font(small ? .subheadline.weight(.semibold) : .headline).lineLimit(1).privacySensitive(!small)
                if state.waiting > 0 {
                    Text("\(state.waiting) needs you").font(.caption.weight(.medium)).foregroundStyle(.orange).lineLimit(1)
                }
                CallTime(since: state.since).font(small ? .caption : .subheadline).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.white)
        .padding(small ? 8 : 16)
        .environment(\.colorScheme, .dark)
    }
}

/// The call's own clock, which the system moves by itself.
struct CallTime: View {
    let since: Date?

    var body: some View {
        if let since {
            Text(since, style: .timer).monospacedDigit().lineLimit(1)
        } else {
            Image(systemName: "phone.fill")
        }
    }
}
#endif
