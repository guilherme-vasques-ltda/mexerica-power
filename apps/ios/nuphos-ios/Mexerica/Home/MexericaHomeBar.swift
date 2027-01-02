import SwiftUI

/// The tabs stay in place as sheets open. Only a drop or an explicit move changes the order.
struct MexericaHomeBar: View {
    let page: HomePage
    let inboxCount: Int
    let select: (HomePage) -> Void
    let automations: () -> Void
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var embedded = false
    var inProjects = false
    var projectList: (() -> Void)? = nil
    var bar = MexericaBarOrder()
    @Namespace private var space
    @State private var frames: [MexericaBarTab: CGRect] = [:]
    @GestureState private var drag: Drag?
    @State private var editing = false

    private struct Drag {
        var tab: MexericaBarTab
        var offset: CGFloat
        var target: MexericaBarTab?
    }

    private static let height: CGFloat = 44
    /// What a page leaves free at its bottom so its last row clears the bar.
    static let room: CGFloat = height + 10

    var body: some View {
        let order = bar.visible
        let selected: MexericaBarTab = inProjects ? (order.contains(.projects) ? .projects : .areas)
            : order.first { $0.page == page } ?? .areas
        let activity = HomeActivity(store: store, home: home)
        let inboxTab: MexericaBarTab? = order.contains(.inbox) ? .inbox : (page == .berga ? nil : .berga)
        let width = CGFloat(order.count) * 50 + 8
        Group {
            if embedded && order.count > 4 {
                ScrollView(.horizontal) {
                    HStack(spacing: 0) {
                        ForEach(order, id: \.self) { tab in
                            button(tab, selected: selected == tab, activity: status(tab, activity, inboxTab))
                                .frame(width: 52)
                                .contextMenu { customize(tab); positions(for: tab, in: order) }
                                .accessibilityActions { customize(tab); positions(for: tab, in: order) }
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .frame(height: Self.height)
                .clipShape(Capsule())
            } else {
                movableTabs(order, selected: selected, inboxTab: inboxTab, activity: activity)
            }
        }
        .coordinateSpace(name: space)
        .animation(reduceMotion ? nil : .snappy(duration: 0.2), value: selected)
        .sensoryFeedback(.selection, trigger: drag?.target) { _, to in to != nil }
        .padding(.horizontal, 4)
        .frame(maxWidth: width)
        .background {
            Group {
                if #available(iOS 26, *) {
                    Capsule().fill(.clear).glassEffect(.regular, in: Capsule())
                } else {
                    Capsule().fill(.regularMaterial)
                        .overlay(Capsule().strokeBorder(Theme.outline, lineWidth: 0.5))
                }
            }
            .shadow(color: Theme.heading.opacity(0.06), radius: 6, y: 2)
        }
        .padding(.horizontal, embedded ? 2 : 10)
        .padding(.bottom, 4)
        .frame(maxWidth: .infinity)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .sheet(isPresented: $editing) { MexericaBarEditor() }
    }

    private func movableTabs(_ order: [MexericaBarTab], selected: MexericaBarTab, inboxTab: MexericaBarTab?, activity: HomeActivity) -> some View {
        HStack(alignment: .top, spacing: 0) {
            ForEach(order, id: \.self) { tab in
                button(tab, selected: !home.searchOpen && selected == tab, activity: status(tab, activity, inboxTab))
                    .background {
                        if drag?.target == tab {
                            Capsule().strokeBorder(Theme.actionPrimary, lineWidth: 1).padding(.vertical, 3)
                        }
                    }
                    .opacity(drag?.target == tab ? 0.35 : 1)
                    .offset(x: drag?.tab == tab ? drag?.offset ?? 0 : 0)
                    .zIndex(drag?.tab == tab ? 1 : 0)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(space)) } action: { frames[tab] = $0 }
                    .highPriorityGesture(move(tab, in: order))
                    .accessibilityActions {
                        customize(tab)
                        positions(for: tab, in: order)
                    }
            }
        }
    }

    // Keep the gesture inside the bar. The system drag interaction competes
    // with the long-press menu and can open it before the finger starts moving.
    private func move(_ tab: MexericaBarTab, in order: [MexericaBarTab]) -> some Gesture {
        func destination(at point: CGPoint) -> MexericaBarTab? {
            order.first { $0 != tab && frames[$0]?.contains(point) == true }
        }

        return DragGesture(minimumDistance: 10, coordinateSpace: .named(space))
            .updating($drag) { value, state, _ in
                state = Drag(tab: tab, offset: value.translation.width, target: destination(at: value.location))
            }
            .onEnded { value in
                if let target = destination(at: value.location) { bar.move(tab, to: target) }
            }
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
        if tab == .projects, home.projects.available {
            if inProjects { projectList?() } else { home.projectsRoute = .list }
        }
        if tab == .automations, home.showsAgenda { automations() }
    }

    private func status(_ tab: MexericaBarTab, _ activity: HomeActivity, _ inbox: MexericaBarTab?) -> BarActivity {
        if tab == inbox { return BarActivity(waiting: inboxCount) }
        switch tab {
        case .bots: return activity.conversations
        case .projects: return activity.projects
        case .tasks: return activity.tasks
        default: return BarActivity()
        }
    }

    private func button(_ tab: MexericaBarTab, selected: Bool, activity: BarActivity) -> some View {
        Button { open(tab) } label: {
            LiveBarIcon(tab: tab, activity: activity, selected: selected)
            .padding(.horizontal, 2)
            .frame(maxWidth: .infinity, minHeight: Self.height)
            .background {
                if selected {
                    Capsule().fill(Theme.hairline)
                        .frame(width: 40, height: 31)
                        .matchedGeometryEffect(id: "selected", in: space)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home.dock.\(tab.rawValue)")
        .accessibilityLabel(tab.title)
        .accessibilityValue(Text(verbatim: activity.description))
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityShowsLargeContentViewer {
            Label { tab.title } icon: { tab.barSymbol(size: 26) }
        }
    }
}
