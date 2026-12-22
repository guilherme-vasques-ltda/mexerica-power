import SwiftUI

/// The iPhone's bottom bar: Bots, Inbox, Tasks, Search and Areas, edge to edge on the raised
/// surface, with a line over it. Search opens over the tab it was called from.
struct MexericaHomeBar: View {
    let page: HomePage
    let inboxCount: Int
    let select: (HomePage) -> Void
    @Environment(MexericaHome.self) private var home

    private static let height: CGFloat = 56
    /// What a page leaves free at its bottom so its last row clears the bar.
    static let room: CGFloat = height + 8

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            item("bots", "Bots", page: .chats)
            item("inbox", "Inbox", short: "home.bar.inbox", page: .inbox, badge: inboxCount)
            item("tasks", "Tasks", page: .agent)
            item("search", "Search", selected: home.searchOpen) { home.searchOpen.toggle() }
            item("areas", "Areas", image: "plugins", page: .areas)
        }
        .padding(.horizontal, 4)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, minHeight: Self.height)
        .background(alignment: .top) {
            Theme.raised
                .overlay(alignment: .top) { Theme.separator.frame(height: 1) }
                .ignoresSafeArea(edges: .bottom)
        }
        // Five names share the width: past this size they would cut, and a long press shows them large.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    private func item(
        _ id: String,
        _ title: LocalizedStringKey,
        short: LocalizedStringKey? = nil,
        image: String? = nil,
        page target: HomePage,
        badge: Int = 0
    ) -> some View {
        item(id, title, short: short, image: image, selected: !home.searchOpen && page == target, badge: badge) {
            home.searchOpen = false
            select(target)
        }
    }

    private func item(
        _ id: String,
        _ title: LocalizedStringKey,
        short: LocalizedStringKey? = nil,
        image: String? = nil,
        selected: Bool,
        badge: Int = 0,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 3) {
                MexericaIcon(image ?? id, size: 23)
                    .overlay(alignment: .topTrailing) {
                        if badge > 0 {
                            Text(badge > 99 ? "99+" : "\(badge)")
                                .font(.caption2.weight(.semibold).monospacedDigit())
                                .foregroundStyle(Theme.textInverse)
                                .padding(.horizontal, 4)
                                .frame(minWidth: 17, minHeight: 17)
                                .background(Theme.attention, in: Capsule())
                                .offset(x: 11, y: -5)
                        }
                    }
                Text(short ?? title)
                    .font(.caption2.weight(selected ? .semibold : .medium))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .foregroundStyle(selected ? Theme.actionPrimary : Theme.muted)
            .padding(.horizontal, 2)
            .frame(maxWidth: .infinity, minHeight: Self.height)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.dock.\(id)")
        .accessibilityLabel(title)
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityShowsLargeContentViewer {
            Label { Text(title) } icon: { Image("mx-\(image ?? id)") }
        }
    }
}
