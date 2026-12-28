import SwiftUI

/// The tabs stay in place as sheets open. Only a drop or an explicit move changes the order.
struct MexericaHomeBar: View {
    let page: HomePage
    let inboxCount: Int
    let select: (HomePage) -> Void
    let automations: () -> Void
    @Environment(MexericaHome.self) private var home
    var bar = MexericaBarOrder()
    @State private var dragPrefix = UUID().uuidString + ":"
    @State private var target: MexericaBarTab?
    @State private var editing = false

    private static let height: CGFloat = 50
    /// What a page leaves free at its bottom so its last row clears the bar.
    static let room: CGFloat = height + 8

    var body: some View {
        let order = bar.visible
        let selected = order.first { $0.page == page } ?? .areas
        let inboxTab: MexericaBarTab? = order.contains(.inbox) ? .inbox : (page == .berga ? nil : .berga)
        let width: CGFloat = switch order.count {
        case 2: 208
        case 3: 280
        case 4: 400
        default: 560
        }
        HStack(alignment: .top, spacing: 0) {
            ForEach(order, id: \.self) { tab in
                button(tab, selected: !home.searchOpen && selected == tab, badge: tab == inboxTab ? inboxCount : 0)
                    .background {
                        if target == tab {
                            Capsule().strokeBorder(Theme.actionPrimary, lineWidth: 1.5).padding(.vertical, 3)
                        }
                    }
                    .draggable(dragPrefix + tab.rawValue)
                    .dropDestination(for: String.self) { values, _ in
                        target = nil
                        guard values.count == 1, let value = values.first, value.hasPrefix(dragPrefix),
                              let source = MexericaBarTab(rawValue: String(value.dropFirst(dragPrefix.count))),
                              source != tab, order.contains(source) else { return false }
                        bar.move(source, to: tab)
                        return true
                    } isTargeted: { over in
                        if over { target = tab } else if target == tab { target = nil }
                    }
                    .contextMenu {
                        customize(tab)
                        Menu("Move to") { positions(for: tab, in: order) }
                    }
                    .accessibilityActions {
                        customize(tab)
                        positions(for: tab, in: order)
                    }
            }
        }
        .padding(.horizontal, 4)
        .frame(maxWidth: width)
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
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .sheet(isPresented: $editing) { MexericaBarEditor() }
    }

    @ViewBuilder
    private func customize(_ tab: MexericaBarTab) -> some View {
        if tab.optional { MexericaBarPin(tab: tab) }
        Button { editing = true } label: { Label("Shortcuts", image: "mx-move") }
            .accessibilityIdentifier("home.dock.customize")
    }

    private func positions(for tab: MexericaBarTab, in order: [MexericaBarTab]) -> some View {
        ForEach(order.indices, id: \.self) { index in
            if order[index] != tab {
                let position = String(localized: "\(index + 1) of \(order.count)")
                Button { bar.move(tab, to: order[index]) } label: {
                    Text(verbatim: String(localized: "Move to") + " " + position)
                }
            }
        }
    }

    private func open(_ tab: MexericaBarTab) {
        home.searchOpen = false
        if tab == .tasks { home.tasksView = .list }
        if let page = tab.page { select(page) }
        if tab == .projects, home.projects.available { home.projectsRoute = .list }
        if tab == .automations, home.showsAgenda { automations() }
    }

    private func button(_ tab: MexericaBarTab, selected: Bool, badge: Int) -> some View {
        Button { open(tab) } label: {
            VStack(spacing: 3) {
                MexericaIcon(tab.icon, size: 19)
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
                (tab == .inbox ? Text("home.bar.inbox") : tab.title)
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
        .accessibilityIdentifier("home.dock.\(tab.rawValue)")
        .accessibilityLabel(tab.title)
        .accessibilityValue(badge > 0 ? Text("\(badge) waiting") : Text(""))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityShowsLargeContentViewer {
            Label { tab.title } icon: { Image("mx-\(tab.icon)") }
        }
    }
}
