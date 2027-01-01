// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import ActivityKit
import SwiftUI
import WidgetKit

@main
struct NuphosWidgets: WidgetBundle {
    init() { ResponseCache.memoryOnly() }

    var body: some Widget {
        TurnActivityWidget()
        CallActivityWidget()
        BotWidget()
        BotsWidget()
        BotStatusWidget()
        BotCarWidget()
    }
}

/// One card for every running conversation (`TurnCard`). A tap anywhere opens the
/// conversation list.
struct TurnActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TurnActivityAttributes.self) { context in
            TurnActivityContent(card: context.state)
                .activityBackgroundTint(.black)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(SessionLink.conversations)
        } dynamicIsland: { context in
            // Nothing sits in the trailing region: it runs into the island's
            // rounded corner and clipped the status there.
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    TurnCardMark(size: 22, icon: context.state.icon).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    TurnIslandExpanded(card: context.state)
                }
            } compactLeading: {
                TurnCardMark(size: 18, icon: context.state.icon)
            } compactTrailing: {
                TurnCardCount(card: context.state)
            } minimal: {
                TurnCardCount(card: context.state)
            }
            .keylineTint(context.state.needsYou > 0 ? .orange : nil)
            .widgetURL(SessionLink.conversations)
        }
        // Without its own small layout, Apple Watch draws the compact Dynamic
        // Island views instead (#5464).
        .supplementalActivityFamilies([.small, .medium])
    }
}

/// The call under way in the car. It names no link: in the car a tap opens the app there, back at the call.
struct CallActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallActivityAttributes.self) { context in
            CallActivityContent(call: context.attributes, state: context.state)
                .activityBackgroundTint(.black)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    CallCard(call: context.attributes, state: context.state, small: false)
                }
            } compactLeading: {
                TurnCardMark(size: 18, icon: context.attributes.icon)
            } compactTrailing: {
                CallTime(since: context.state.since).font(.caption).frame(maxWidth: 44)
            } minimal: {
                TurnCardMark(size: 18, icon: context.attributes.icon)
            }
            .keylineTint(context.state.waiting > 0 ? .orange : nil)
        }
        .supplementalActivityFamilies([.small])
    }
}

private struct CallActivityContent: View {
    let call: CallActivityAttributes
    let state: CallActivityAttributes.ContentState
    @Environment(\.activityFamily) private var family

    var body: some View { CallCard(call: call, state: state, small: family == .small) }
}

/// The Lock Screen card, or its small version on Apple Watch.
private struct TurnActivityContent: View {
    let card: TurnActivityAttributes.ContentState
    @Environment(\.activityFamily) private var family

    var body: some View {
        switch family {
        case .small: TurnSmallCard(card: card)
        default: TurnCard(card: card)
        }
    }
}
