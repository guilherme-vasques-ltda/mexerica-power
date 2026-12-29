import SwiftUI

/// The Bots list grouped into the viewer's Sessions (MEP-413), inside the Bots page's `List`: each
/// Session with its Bots, then "My Bots". A Bot is dragged onto a Session (its name or one of its
/// Bots) or onto "My Bots"; "Move to" in its menu does the same without dragging. On a server
/// without Sessions, and while searching, the rows list as before. By status, they list as working,
/// ready to see and the rest, which nobody arranges by hand.
struct BotSectionsList<Row: View>: View {
    let rows: [NestedConversation]
    let title: (AgentConversation) -> String
    var searching = false
    var filtered = false
    @ViewBuilder let row: (NestedConversation) -> Row
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store
    @AppStorage(BotGrouping.key) private var grouping = BotGrouping.section

    private struct Group: Identifiable {
        let section: BotSection
        let rows: [NestedConversation]
        var id: String { section.id }
        var count: Int { rows.filter { $0.depth == 0 }.count }
    }

    var body: some View {
        if let home, home.showsSections, !searching {
            if grouping == .status { byStatus } else { grouped(home) }
        } else {
            Section {
                ForEach(rows) { item in row(item) }
            }
        }
    }

    /// Each Bot under its own state, with the threads it opened after it.
    @ViewBuilder
    private var byStatus: some View {
        let groups = BotSections.families(rows, isTopLevel: { $0.depth == 0 })
        let states = groups.map { store.activity(of: $0[0].conversation) }
        ForEach(BotActivity.allCases, id: \.self) { state in
            let members = zip(groups, states).filter { $0.1 == state }.flatMap { $0.0 }
            if !members.isEmpty {
                Section {
                    ForEach(members) { item in row(item) }
                } header: {
                    Text(state.title)
                        .font(.body.weight(.medium))
                        .foregroundStyle(Theme.heading)
                        .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                        .textCase(nil)
                }
            }
        }
    }

    @ViewBuilder
    private func grouped(_ home: MexericaHome) -> some View {
        let split = BotSections.group(rows, in: home.sections, id: \.id, isTopLevel: { $0.depth == 0 })
        let groups = split.sections.map { Group(section: $0.section, rows: $0.rows) }
        if !filtered, !home.hintDismissed, !home.sections.isEmpty {
            Section { hint(home) }
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        ForEach(groups.filter { !filtered || !$0.rows.isEmpty }) { group in
            Section {
                if !group.section.collapsed {
                    if group.rows.isEmpty {
                        emptyZone(group.section, home)
                    } else {
                        ForEach(group.rows) { item in
                            draggable(item, sessionIds: group.section.sessionIds, into: group.section.id, home)
                        }
                    }
                }
            } header: {
                header(group, home)
            }
        }
        Section {
            if home.sections.isEmpty || !home.looseCollapsed {
                ForEach(split.loose) { item in draggable(item, sessionIds: [], into: nil, home) }
            }
        } header: {
            if !home.sections.isEmpty, !filtered || !split.loose.isEmpty { looseHeader(split.loose.filter { $0.depth == 0 }.count, home) }
        }
    }

    private func draggable(_ item: NestedConversation, sessionIds: [String], into sectionId: String?, _ home: MexericaHome) -> some View {
        row(item)
            .draggable(item.id) {
                HStack(spacing: 12) {
                    MexericaBotFace(row: item.conversation, title: title(item.conversation), size: 36)
                    Text(title(item.conversation)).font(.headline).foregroundStyle(Theme.heading).lineLimit(1)
                }
                .padding(12)
                .background(Theme.raised, in: RoundedRectangle(cornerRadius: 16))
            }
            .dropDestination(for: String.self) { ids, _ in
                drop(ids, into: sectionId, at: sessionIds.firstIndex(of: item.id), home)
            } isTargeted: { over in
                target(over, key: "row:\(item.id)", sectionId: sectionId, home)
            }
    }

    private func drop(_ ids: [String], into sectionId: String?, at index: Int?, _ home: MexericaHome) -> Bool {
        home.dropTargets = [:]
        guard let id = ids.first, let dragged = rows.first(where: { $0.id == id && $0.depth == 0 }) else { return false }
        home.move(id, title: title(dragged.conversation), to: sectionId, at: index)
        return true
    }

    private func target(_ over: Bool, key: String, sectionId: String?, _ home: MexericaHome) {
        if over {
            home.dropTargets[key] = sectionId.flatMap { id in home.sections.first { $0.id == id }?.name }
                ?? String(localized: "My Bots")
        } else {
            home.dropTargets[key] = nil
        }
    }

    private func hint(_ home: MexericaHome) -> some View {
        HStack(alignment: .top, spacing: 12) {
            MexericaIcon("hand", size: 22).foregroundStyle(Theme.heading)
            Text("Hold a Bot and drag it to a Session. Tap a Session's name to open or close it")
                .font(.subheadline)
                .foregroundStyle(Theme.body)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            Button { withAnimation { home.hintDismissed = true } } label: {
                MexericaIcon("x", size: 18).foregroundStyle(Theme.muted).frame(width: 32, height: 32)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close")
        }
        .padding(14)
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.outline, lineWidth: 0.5))
    }

    private func header(_ group: Group, _ home: MexericaHome) -> some View {
        let section = group.section
        return HStack(spacing: 8) {
            Button { withAnimation(.snappy) { home.toggle(section) } } label: {
                HStack(spacing: 10) {
                    MexericaIcon(section.collapsed ? "chev-r" : "chev-d", size: 16)
                    Text(section.name).font(.body.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(1)
                    Text(group.count, format: .number).font(.subheadline).foregroundStyle(Theme.muted)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(section.name))
            .accessibilityValue(section.collapsed ? Text("Closed, \(group.count) Bots") : Text("Open, \(group.count) Bots"))
            .accessibilityHint("Opens or closes the Session")
            Menu {
                Button { home.sheet = .rename(section) } label: { Label("Rename", image: "mx-pencil") }
                Button { withAnimation(.snappy) { home.toggle(section) } } label: {
                    Label(section.collapsed ? "Open" : "Close", image: section.collapsed ? "mx-chev-r" : "mx-chev-d")
                }
                Divider()
                Button(role: .destructive) { home.sheet = .delete(section) } label: { Label("Delete Session", image: "mx-trash") }
            } label: {
                MexericaIcon("more", size: 20).foregroundStyle(Theme.muted).frame(width: 44, height: 44)
            }
            .accessibilityLabel("Session options")
        }
        .foregroundStyle(Theme.muted)
        .padding(.leading, 4)
        .padding(.trailing, -8)
        .textCase(nil)
        .background(home.dropTargets.keys.contains("head:\(section.id)") ? Theme.sunken : Color.clear, in: RoundedRectangle(cornerRadius: 10))
        .dropDestination(for: String.self) { ids, _ in
            drop(ids, into: section.id, at: nil, home)
        } isTargeted: { over in
            target(over, key: "head:\(section.id)", sectionId: section.id, home)
        }
    }

    private func looseHeader(_ count: Int, _ home: MexericaHome) -> some View {
        Button { withAnimation(.snappy) { home.looseCollapsed.toggle() } } label: {
            HStack(spacing: 10) {
                MexericaIcon(home.looseCollapsed ? "chev-r" : "chev-d", size: 16)
                Text("My Bots").font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                Text(count, format: .number).font(.subheadline).foregroundStyle(Theme.muted)
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(Theme.muted)
        .padding(.leading, 4)
        .textCase(nil)
        .background(home.dropTargets.keys.contains("head:loose") ? Theme.sunken : Color.clear, in: RoundedRectangle(cornerRadius: 10))
        .dropDestination(for: String.self) { ids, _ in
            drop(ids, into: nil, at: nil, home)
        } isTargeted: { over in
            target(over, key: "head:loose", sectionId: nil, home)
        }
    }

    private func emptyZone(_ section: BotSection, _ home: MexericaHome) -> some View {
        Text("Drag Bots here")
            .font(.subheadline)
            .foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(home.dropTargets.keys.contains("zone:\(section.id)") ? Theme.sunken : Color.clear,
                        in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.outline, style: StrokeStyle(lineWidth: 1, dash: [4, 4])))
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .dropDestination(for: String.self) { ids, _ in
                drop(ids, into: section.id, at: nil, home)
            } isTargeted: { over in
                target(over, key: "zone:\(section.id)", sectionId: section.id, home)
            }
    }
}

/// "Move to" in a Bot's menu: each Session, "My Bots" and a new Session with the Bot in it.
struct BotSectionsMoveMenu: View {
    let sessionId: String
    let title: String
    @Environment(MexericaHome.self) private var home: MexericaHome?

    var body: some View {
        if let home, home.showsSections {
            let current = home.section(of: sessionId)?.id
            Menu {
                ForEach(home.sections) { section in
                    Button { home.move(sessionId, title: title, to: section.id) } label: {
                        Label { Text(section.name) } icon: { Image(current == section.id ? "mx-check" : "mx-session") }
                    }
                }
                Button { home.move(sessionId, title: title, to: nil) } label: {
                    Label { Text("My Bots") } icon: { Image(current == nil ? "mx-check" : "mx-loose") }
                }
                if home.sections.count < BotSections.maxSections {
                    Divider()
                    Button { home.sheet = .create(withSessionId: sessionId) } label: {
                        Label("New Session…", image: "mx-session-add")
                    }
                }
            } label: {
                Label("Move to", image: "mx-move")
            }
        }
    }
}
