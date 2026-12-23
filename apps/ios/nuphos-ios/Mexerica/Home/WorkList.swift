import SwiftUI

/// How the tasks list is grouped, kept on this device.
enum WorkGrouping: String {
    case status, project
    static let key = "mexerica.work.grouping"
}

/// Where a task stands, for its group and for the counts beside a project.
enum WorkStatus: CaseIterable {
    case running, waiting, finished

    init(_ indicator: ConversationIndicator) {
        switch indicator {
        case .waiting: self = .waiting
        case .turn, .background: self = .running
        case .unread, .none: self = .finished
        }
    }

    var title: LocalizedStringKey {
        switch self {
        case .running: "Working now"
        case .waiting: "Waiting for you"
        case .finished: "Finished"
        }
    }
}

extension AgentStore {
    func workStatus(of row: AgentConversation) -> WorkStatus {
        WorkStatus(indicator(for: row, team: row.teamId ?? selectedTeam?.id ?? ""))
    }

    /// The person's tasks and, while they run or wait, the ones a Bot started: those last leave with
    /// their work and stay on their Bot's page.
    var work: [AgentConversation] {
        let owners = botOwners
        return conversations
            .filter { !$0.isBot && !$0.isChannel && (owners[$0.sessionId] == nil || workStatus(of: $0) != .finished) }
            .sorted { $0.lastActiveAt > $1.lastActiveAt }
    }

    /// The Bot a task works for, when a Bot started it.
    func workOwner(of row: AgentConversation) -> AgentConversation? {
        botOwners[row.sessionId].flatMap { id in bots.first { $0.sessionId == id } }
    }

    /// By status: each task with the threads it opened, the newest family first.
    var workByStatus: [NestedConversation] {
        ConversationNesting.nest(work, folded: foldedRows, attention: { _ in false })
    }

    /// By project: a row for each project, in the person's order, with its tasks under it. A project
    /// lists what runs or waits and its last few finished tasks; its own page has them all.
    func workByProject(_ projects: [MexericaProject]) -> [NestedConversation] {
        let rows = ConversationNesting.recent(work, limit: 3, group: \.mexericaProjectId) {
            self.indicator(for: $0, team: $0.teamId ?? self.selectedTeam?.id ?? "") != .none
        }
        return ConversationNesting.nest(ConversationNesting.withProjects(rows, projects: projects.map { ($0.id, $0.name) }), folded: foldedRows)
    }
}

/// The tasks list by status or by project, inside the page's `List`.
struct WorkList<Row: View>: View {
    @ViewBuilder let row: (NestedConversation) -> Row
    @AppStorage(WorkGrouping.key) private var grouping = WorkGrouping.status
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store

    private var projects: [MexericaProject] {
        guard let home, home.projects.available else { return [] }
        return MexericaProjectOrder.shared.arrange(home.projects.projects, team: home.projects.teamId, id: \.id)
    }

    var body: some View {
        // A task in a folder is grouped too, on a server with no projects.
        let canGroup = !projects.isEmpty || store.conversations.contains { $0.workspace?.path != nil }
        Section {
            MexericaGroupHeader(title: "Your tasks", menu: "Group tasks", identifier: "work.grouping", selection: $grouping,
                                options: canGroup ? [(.status, "By status"), (.project, "By project")] : [])
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
        }
        if grouping == .project, canGroup { byProject } else { byStatus }
    }

    @ViewBuilder
    private var byStatus: some View {
        let families = BotSections.families(store.workByStatus, isTopLevel: { $0.depth == 0 })
        let states = families.map { family in
            WorkStatus(family.flatMap { [$0.conversation] + $0.hidden }
                .map { store.indicator(for: $0, team: $0.teamId ?? store.selectedTeam?.id ?? "") }
                .max { $0.urgency < $1.urgency } ?? .none)
        }
        // One section: a header of its own per state would add the list's gap over each.
        Section {
            ForEach(WorkStatus.allCases, id: \.self) { state in
                let members = zip(families, states).filter { $0.1 == state }.flatMap { $0.0 }
                if !members.isEmpty {
                    Text(state.title)
                        .font(.body.weight(.medium))
                        .foregroundStyle(Theme.heading)
                        .accessibilityAddTraits(.isHeader)
                        .frame(maxWidth: .infinity, minHeight: 32, alignment: .bottomLeading)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 4, leading: 20, bottom: 0, trailing: 16))
                        .listRowSeparator(.hidden)
                    ForEach(members) { item in row(item) }
                } else if state == .running {
                    Text("Nothing running now")
                        .font(.subheadline)
                        .foregroundStyle(Theme.muted)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 16))
                        .listRowSeparator(.hidden)
                }
            }
        }
    }

    private var byProject: some View {
        let families = BotSections.families(store.workByProject(projects), isTopLevel: { $0.depth == 0 })
        return Section {
            ForEach(families, id: \.[0].id) { family in
                if family[0].conversation.isProject {
                    WorkProjectRow(item: family[0], tasks: family.dropFirst().flatMap { [$0.conversation] + $0.hidden } + family[0].hidden)
                    ForEach(family.dropFirst()) { item in row(item) }
                } else {
                    ForEach(family) { item in row(item) }
                }
            }
            if projects.count > 1 {
                Button { home?.projectsRoute = .arrange } label: {
                    Label { Text("Sort and pin projects") } icon: { LucideIcon("list-ordered", size: 17) }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.body)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 8, leading: ListRowMetrics.gutter, bottom: 0, trailing: 16))
                .listRowSeparator(.hidden)
                .accessibilityIdentifier("work.arrange")
            }
        }
    }
}

/// A project over its tasks: tap to fold them. Beside its name, how many run and how many wait.
struct WorkProjectRow: View {
    let item: NestedConversation
    let tasks: [AgentConversation]
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store

    private var project: MexericaProject? {
        home?.projects.project(String(item.id.dropFirst(ConversationNesting.projectPrefix.count)))
    }

    var body: some View {
        let states = tasks.map { store.workStatus(of: $0) }
        let running = states.filter { $0 == .running }.count, waiting = states.filter { $0 == .waiting }.count
        let pinned = project.map { MexericaProjectOrder.shared.isPinned($0.id, team: home?.projects.teamId ?? "") } ?? false
        HStack(spacing: 0) {
            Button { withAnimation(.snappy) { store.toggleFolded(item.id) } } label: {
                HStack(spacing: 13) {
                    LucideIcon(item.id == ConversationNesting.noProject ? "circle-dashed" : "folder", size: 18)
                        .foregroundStyle(Theme.heading)
                        .frame(width: ListRowMetrics.avatar, height: ListRowMetrics.avatar)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 11))
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(item.conversation.title).font(.headline).foregroundStyle(Theme.heading).lineLimit(1)
                            if pinned { LucideIcon("pin", size: 13).foregroundStyle(Theme.muted).accessibilityLabel("Pinned") }
                        }
                        counts(running: running, waiting: waiting)
                    }
                    Spacer(minLength: 4)
                    if item.hasChildren {
                        LucideIcon(store.isFolded(item.id) ? "chevron-down" : "chevron-up", size: 16).foregroundStyle(Theme.muted)
                    }
                }
                .padding(.leading, ListRowMetrics.gutter)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(store.isFolded(item.id) ? Text("Closed") : Text("Open"))
            .accessibilityIdentifier("work.\(item.id)")
            if let project {
                Menu { actions(project, pinned: pinned) } label: {
                    MexericaIcon("more", size: 20).foregroundStyle(Theme.muted).frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Project options")
                .accessibilityIdentifier("work.options.\(project.id)")
            }
        }
        .background(alignment: .leading) {
            ThreadTree(trail: [], expanded: item.hasChildren && !store.isFolded(item.id))
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 4))
        .listRowSeparator(.hidden)
    }

    @ViewBuilder
    private func counts(running: Int, waiting: Int) -> some View {
        HStack(spacing: 10) {
            if running > 0 {
                Text("\(running) working")
            }
            if waiting > 0 {
                Text("\(waiting) waiting").foregroundStyle(Theme.attention)
            }
            if running == 0, waiting == 0 { Text("Nothing running now") }
        }
        .font(.footnote)
        .foregroundStyle(Theme.muted)
        .lineLimit(1)
    }

    @ViewBuilder
    private func actions(_ project: MexericaProject, pinned: Bool) -> some View {
        Button { home?.projectsRoute = .project(project.id) } label: { Label("Open project", image: "lucide-folder") }
        Button { withAnimation(.snappy) { MexericaProjectOrder.shared.togglePin(project.id, team: home?.projects.teamId ?? "") } } label: {
            Label(pinned ? "Unpin" : "Pin", image: pinned ? "lucide-pin-off" : "lucide-pin")
        }
        Button { home?.projectsRoute = .arrange } label: { Label("Sort and pin projects", image: "lucide-list-ordered") }
    }
}
