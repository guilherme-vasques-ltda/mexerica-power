import SwiftUI

/// How the tasks list is grouped, kept on this device.
enum WorkGrouping: String {
    case status, project
    static let key = "mexerica.work.grouping"
}

extension AgentStore {
    /// A folder on a task also allows grouping, even on a server without projects.
    func canGroupWork(in home: MexericaHome?) -> Bool {
        if let home, home.projects.available, !home.projects.projects.isEmpty { return true }
        return conversations.contains { $0.workspace?.path != nil }
    }

    /// Keep all the person's tasks. A Bot's completed family stays on its Bot and project pages.
    var work: [AgentConversation] {
        let owners = botOwners
        var visible: Set<String> = []
        for row in conversations where !row.isBot && !row.isChannel {
            guard owners[row.sessionId] == nil || jobState(row) != .finished else { continue }
            var next: AgentConversation? = row
            // An active subtask still needs its parent for context.
            while let job = next, !job.isBot, !job.isChannel, visible.insert(job.sessionId).inserted {
                next = job.parentSessionId.flatMap { historyById[$0] }
            }
        }
        return conversations.filter { visible.contains($0.sessionId) }
    }

    /// The Bot a task works for, when a Bot started it.
    func workOwner(of row: AgentConversation) -> AgentConversation? {
        botOwners[row.sessionId].flatMap { historyById[$0] ?? botsById[$0] }
    }

    /// By status: each task with the threads it opened, the newest family first.
    var workByStatus: [NestedConversation] {
        ConversationNesting.nest(work, folded: foldedRows, attention: { _ in false })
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
        if grouping == .project, store.canGroupWork(in: home) { byProject } else { byStatus }
    }

    @ViewBuilder
    private var byStatus: some View {
        let families = BotSections.families(store.workByStatus, isTopLevel: { $0.depth == 0 })
        let states = families.map { family in
            family.flatMap { [$0.conversation] + $0.hidden }
                .map(store.jobState)
                .max { $0.priority < $1.priority } ?? .finished
        }
        // One section: a header of its own per state would add the list's gap over each.
        Section {
            ForEach([BotJobState.running, .waiting, .paused, .unavailable, .finished], id: \.self) { state in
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
                } else if state == .running && !states.contains(.unavailable) && !states.contains(.waiting) {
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
        let work = ProjectWork(store.conversations, state: store.jobState)
        let sorted = projects
        let rows = work.preview(projects: Set(sorted.map(\.id)), owners: store.botOwners) {
            store.unread.contains(team: $0.teamId ?? store.selectedTeam?.id ?? "", session: $0.sessionId)
        }
        let grouped = ConversationNesting.withProjects(rows, projects: sorted.map { ($0.id, $0.name) })
        let nested = ConversationNesting.nest(grouped, folded: store.foldedRows)
        let families = BotSections.families(nested, isTopLevel: { $0.depth == 0 })
        return Section {
            ForEach(families, id: \.[0].id) { family in
                if family[0].conversation.isProject {
                    WorkProjectRow(item: family[0], counts: work.totals(for: family))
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

/// Names open project pages. Folded rows still show the full totals.
struct WorkProjectRow: View {
    let item: NestedConversation
    let counts: [BotJobState: Int]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store

    private var project: MexericaProject? {
        home?.projects.project(String(item.id.dropFirst(ConversationNesting.projectPrefix.count)))
    }

    var body: some View {
        let pinned = project.map { MexericaProjectOrder.shared.isPinned($0.id, team: home?.projects.teamId ?? "") } ?? false
        HStack(spacing: 0) {
            Button {
                if let project { home?.projectsRoute = .project(project.id) }
                else { toggle() }
            } label: {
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
                        if counts.isEmpty {
                            Text("No tasks yet").font(.footnote).foregroundStyle(Theme.muted)
                        } else {
                            ProjectWorkCounts(counts: counts)
                        }
                    }
                    Spacer(minLength: 4)
                    if project == nil, item.hasChildren { disclosure }
                }
                .padding(.leading, ListRowMetrics.gutter)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("work.\(item.id)")
            if project != nil, item.hasChildren {
                Button(action: toggle) { disclosure }
                    .buttonStyle(.plain)
                    .accessibilityLabel(store.isFolded(item.id) ? "Show sub-tasks" : "Hide sub-tasks")
                    .accessibilityIdentifier("work.fold.\(item.id)")
            }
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

    private var disclosure: some View {
        LucideIcon(store.isFolded(item.id) ? "chevron-down" : "chevron-up", size: 16)
            .foregroundStyle(Theme.muted)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
    }

    private func toggle() {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.18)) { store.toggleFolded(item.id) }
    }

    @ViewBuilder
    private func actions(_ project: MexericaProject, pinned: Bool) -> some View {
        Button { home?.projectsRoute = .project(project.id) } label: { Label("Open project", image: "lucide-folder") }
        Button { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.18)) { MexericaProjectOrder.shared.togglePin(project.id, team: home?.projects.teamId ?? "") } } label: {
            Label(pinned ? "Unpin" : "Pin", image: pinned ? "lucide-pin-off" : "lucide-pin")
        }
        Button { home?.projectsRoute = .arrange } label: { Label("Sort and pin projects", image: "lucide-list-ordered") }
    }
}
