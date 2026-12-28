import SwiftUI

/// Search opens over the current tab. Keep the five labels visible with a full-size touch target.
struct MexericaHomeBar: View {
    let page: HomePage
    let inboxCount: Int
    let select: (HomePage) -> Void
    @Environment(MexericaHome.self) private var home
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("mexerica.home.bar.order") private var savedOrder = ""
    @State private var dragPrefix = UUID().uuidString + ":"
    @State private var target: Tab?

    private enum Tab: String, CaseIterable {
        case bots, tasks, inbox, search, areas

        static func restored(_ saved: String) -> [Self] {
            let ids = saved.components(separatedBy: ",")
            guard ids.count == allCases.count, Set(ids) == Set(allCases.map(\.rawValue)) else { return allCases }
            return ids.compactMap(Self.init(rawValue:))
        }
    }

    private static let height: CGFloat = 50
    /// What a page leaves free at its bottom so its last row clears the bar.
    static let room: CGFloat = height + 8

    var body: some View {
        let order = Tab.restored(savedOrder)
        HStack(alignment: .top, spacing: 0) {
            ForEach(order, id: \.self) { tab in
                button(tab)
                    .background {
                        if target == tab {
                            Capsule().strokeBorder(Theme.actionPrimary, lineWidth: 1.5).padding(.vertical, 3)
                        }
                    }
                    .draggable(dragPrefix + tab.rawValue)
                    .dropDestination(for: String.self) { values, _ in
                        target = nil
                        guard values.count == 1, let value = values.first, value.hasPrefix(dragPrefix),
                              let source = Tab(rawValue: String(value.dropFirst(dragPrefix.count))),
                              source != tab, let index = order.firstIndex(of: tab) else { return false }
                        move(source, to: index)
                        return true
                    } isTargeted: { over in
                        if over { target = tab } else if target == tab { target = nil }
                    }
                    .contextMenu { positions(for: tab, in: order) }
                    .accessibilityActions { positions(for: tab, in: order) }
            }
        }
        .padding(.horizontal, 4)
        .frame(maxWidth: 560)
        .background {
            if #available(iOS 26, *) {
                Capsule().fill(.clear).glassEffect(.regular, in: Capsule())
            } else {
                Capsule().fill(.regularMaterial)
                    .overlay(Capsule().strokeBorder(Theme.outline, lineWidth: 0.5))
            }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 4)
        .frame(maxWidth: .infinity)
        // Five names share the width: past this size they would cut, and a long press shows them large.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    @ViewBuilder
    private func button(_ tab: Tab) -> some View {
        switch tab {
        case .bots: item(tab.rawValue, "Bots", page: .chats)
        case .inbox: item(tab.rawValue, "Inbox", short: "home.bar.inbox", page: .inbox, badge: inboxCount)
        case .tasks: item(tab.rawValue, "Tasks", page: .agent)
        case .search: item(tab.rawValue, "Search", selected: home.searchOpen) { home.searchOpen.toggle() }
        case .areas: item(tab.rawValue, "Areas", image: "plugins", page: .areas)
        }
    }

    private func positions(for tab: Tab, in order: [Tab]) -> some View {
        ForEach(order.indices, id: \.self) { index in
            if order[index] != tab {
                let position = String(localized: "\(index + 1) of \(order.count)")
                Button { move(tab, to: index) } label: {
                    Text(verbatim: String(localized: "Move to") + " " + position)
                }
            }
        }
    }

    /// Keep the page identity independent of its position, including when Search moves.
    private func move(_ tab: Tab, to index: Int) {
        var order = Tab.restored(savedOrder)
        guard let from = order.firstIndex(of: tab), from != index else { return }
        order.remove(at: from)
        order.insert(tab, at: index)
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
            savedOrder = order.map(\.rawValue).joined(separator: ",")
        }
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
                MexericaIcon(image ?? id, size: 19)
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
            .background {
                if selected { Capsule().fill(Theme.actionPrimary.opacity(0.09)).padding(.vertical, 3) }
            }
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
