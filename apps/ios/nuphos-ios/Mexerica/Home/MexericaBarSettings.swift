import SwiftUI

enum MexericaBarTab: String, CaseIterable {
    case berga, bots, areas, you, tasks, inbox, projects, automations

    static let base: [Self] = [.berga, .bots, .areas, .you]
    static let limit = 2
    var optional: Bool { !Self.base.contains(self) }

    static func restore(_ saved: String) -> [Self] {
        let ids = saved.components(separatedBy: ",")
        // Migrate the old five-button bar without changing the order of its remaining buttons.
        if ids.count == 5, Set(ids) == ["bots", "areas", "tasks", "inbox", "search"] {
            return [.berga] + ids.compactMap(Self.init(rawValue:)) + [.you]
        }
        var tabs = ids.compactMap(Self.init(rawValue:))
        guard tabs.count == ids.count, tabs.count == Set(tabs).count else { return base }
        if !tabs.contains(.you) { tabs.append(.you) }
        guard tabs.count <= base.count + limit, Set(base).isSubset(of: tabs) else { return base }
        return tabs
    }

    var page: HomePage? {
        switch self {
        case .berga: .berga
        case .bots: .chats
        case .areas: .areas
        case .you: .you
        case .tasks: .agent
        case .inbox: .inbox
        case .projects, .automations: nil
        }
    }

    @ViewBuilder
    func barSymbol(size: CGFloat = 16) -> some View {
        if self == .berga {
            Image("mexeriquinha-berga")
                .renderingMode(.original)
                .resizable().scaledToFit()
                .frame(width: size + 6, height: size + 6)
                .accessibilityHidden(true)
        } else {
            MexericaIcon(self == .bots ? "chat" : icon, size: size)
        }
    }

    var icon: String {
        switch self {
        case .areas: "plugins"
        case .automations: "repeat"
        default: rawValue
        }
    }

    var title: Text {
        switch self {
        case .berga: Text(verbatim: bergaName)
        case .bots: Text("Conversations")
        case .you: Text("You")
        case .areas: Text("Areas")
        case .tasks: Text("Tasks")
        case .inbox: Text("Inbox")
        case .projects: Text("Projects")
        case .automations: Text("Automations")
        }
    }
}

/// One device preference, shared by the bar, the area menus and the editor.
/// Opening a team with fewer features never rewrites the stored order.
@MainActor
struct MexericaBarOrder: DynamicProperty {
    @Environment(MexericaHome.self) private var home
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("mexerica.home.bar.order") private var saved = ""

    private var all: [MexericaBarTab] { MexericaBarTab.restore(saved) }
    var visible: [MexericaBarTab] { all.filter { available($0) } }
    var pinned: [MexericaBarTab] { visible.filter(\.optional) }

    func available(_ tab: MexericaBarTab) -> Bool {
        switch tab {
        case .berga: home.berga.enabled
        case .projects: home.projects.available
        case .automations: home.showsAgenda
        default: true
        }
    }

    func move(_ tab: MexericaBarTab, to destination: MexericaBarTab) {
        var next = all
        guard tab != destination, available(tab), available(destination),
              let from = next.firstIndex(of: tab), let to = next.firstIndex(of: destination) else { return }
        next.remove(at: from)
        next.insert(tab, at: to)
        save(next)
    }

    func toggle(_ tab: MexericaBarTab) {
        guard tab.optional, available(tab) else { return }
        var next = all
        if let index = next.firstIndex(of: tab) {
            next.remove(at: index)
        } else {
            guard pinned.count < MexericaBarTab.limit else { return }
            // An unavailable shortcut only gives up its slot on an explicit replacement.
            if next.filter(\.optional).count == MexericaBarTab.limit,
               let hidden = next.firstIndex(where: { $0.optional && !available($0) }) {
                next.remove(at: hidden)
            }
            next.insert(tab, at: next.firstIndex(of: .areas) ?? next.endIndex)
        }
        save(next)
    }

    private func save(_ order: [MexericaBarTab]) {
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
            saved = order.map(\.rawValue).joined(separator: ",")
        }
    }
}

struct MexericaBarPin: View {
    let tab: MexericaBarTab
    var bar = MexericaBarOrder()

    var body: some View {
        if tab.optional, bar.available(tab) {
            let pinned = bar.pinned.contains(tab)
            let title: LocalizedStringKey = pinned ? "Unpin" : "Pin"
            Button { bar.toggle(tab) } label: {
                Label(title, systemImage: pinned ? "pin.slash" : "pin")
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .disabled(!pinned && bar.pinned.count >= MexericaBarTab.limit)
            .accessibilityHint(tab.title)
            .accessibilityIdentifier("home.dock.\(pinned ? "unpin" : "pin").\(tab.rawValue)")
        }
    }
}

struct MexericaBarSettings: View {
    @State private var editing = false

    var body: some View {
        Button { editing = true } label: {
            HStack(spacing: 12) {
                MexericaIcon("move", size: 18)
                Text("Shortcuts").font(Theme.Text.body)
                Spacer()
                Image(systemName: "chevron.forward")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.muted)
            }
            .foregroundStyle(Theme.heading)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier("home.dock.settings")
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
        .sheet(isPresented: $editing) { MexericaBarEditor() }
    }
}

struct MexericaBarEditor: View {
    @Environment(\.dismiss) private var dismiss
    private var bar = MexericaBarOrder()

    var body: some View {
        let visible = bar.visible
        NavigationStack {
            List {
                Section("Pinned") {
                    ForEach(visible, id: \.self) { tab in
                        row(tab)
                    }
                    .onMove { source, destination in
                        guard let from = source.first else { return }
                        bar.move(visible[from], to: visible[destination > from ? destination - 1 : destination])
                    }
                }
                Section {
                    ForEach(MexericaBarTab.allCases, id: \.self) { tab in
                        if tab.optional, bar.available(tab), !visible.contains(tab) {
                            row(tab)
                        }
                    }
                } header: {
                    HStack {
                        Text("Favorites")
                        Spacer()
                        Text("\(bar.pinned.count) of \(MexericaBarTab.limit)").monospacedDigit()
                    }
                }
            }
            .environment(\.editMode, .constant(.active))
            .navigationTitle("Shortcuts")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.accessibilityIdentifier("home.dock.done")
                }
            }
        }
    }

    private func row(_ tab: MexericaBarTab) -> some View {
        HStack(spacing: 10) {
            tab.barSymbol()
            tab.title
            Spacer()
            if tab.optional { MexericaBarPin(tab: tab).buttonStyle(.borderless).labelStyle(.iconOnly) }
        }
        .font(Theme.Text.body)
        .frame(minHeight: 44)
    }
}
