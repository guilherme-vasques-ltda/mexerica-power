import SwiftUI

/// "Projects" at the top of Tasks (MEP-500): the team's projects, each opening its page. Shown only
/// when the server announces projects.
struct MexericaProjectsEntry: View {
    let count: Int
    let action: () -> Void
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 48

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                LucideIcon("folder", size: 17).foregroundStyle(Theme.heading)
                Text("Projects").font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                Spacer(minLength: 8)
                if count > 0 {
                    Text("\(count)").font(Theme.Text.label.weight(.medium)).foregroundStyle(Theme.muted)
                }
                LucideIcon("chevron-right", size: 14).foregroundStyle(Theme.muted)
            }
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: height)
            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 14))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("projects.entry")
    }
}

/// What the projects sheet asks the home to do once it is gone.
enum MexericaProjectsExit {
    case tab(HomePage)
    case automations
    case bot(String)
    case newTask(AgentPage.OpenChat)
}

/// Where the projects sheet opens: the list, the list being arranged, or one project's page.
enum MexericaProjectsRoute: Hashable, Identifiable {
    case list, arrange, project(String)
    var id: Self { self }
}

/// The team's projects, a project's page and its editor, in one sheet over Tasks.
struct MexericaProjectsSheet: View {
    let exit: (MexericaProjectsExit) -> Void
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var path: [String]
    @State private var arranging: EditMode
    @State private var creating = false
    @State private var query = ""
    @State private var typing = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    var inboxCount: Int
    let showBar: Bool

    init(route: MexericaProjectsRoute = .list, inboxCount: Int = 0, showBar: Bool = false, exit: @escaping (MexericaProjectsExit) -> Void) {
        self.exit = exit
        self.inboxCount = inboxCount
        self.showBar = showBar
        if case .project(let id) = route { _path = State(initialValue: [id]) } else { _path = State(initialValue: []) }
        _arranging = State(initialValue: route == .arrange ? .active : .inactive)
    }

    private var projects: MexericaProjectsStore { home.projects }
    private var order: MexericaProjectOrder { .shared }
    private var arranged: [MexericaProject] { order.arrange(projects.projects, team: projects.teamId, id: \.id) }

    var body: some View {
        let counts = ProjectWork(store.conversations, state: store.jobState).counts
        let listed = arranged.filter { project in
            arranging.isEditing || HomeSearch.normalized(query).isEmpty ||
                HomeSearch.matches(query, [project.name, project.folder] + project.repos.map(\.fullName))
        }
        NavigationStack(path: $path) {
            List {
                if projects.projects.isEmpty {
                    VStack(spacing: 8) {
                        LucideIcon("folder", size: 28).foregroundStyle(Theme.muted)
                        Text("No projects yet").font(.headline).foregroundStyle(Theme.heading)
                        Text("A project keeps GitHub repositories, instructions and the tasks and Bots that work on them together.")
                            .font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 32)
                    .listRowBackground(Color.clear)
                } else {
                    if listed.isEmpty { Text("No matches").foregroundStyle(Theme.muted) }
                    ForEach(listed) { project in
                        NavigationLink(value: project.id) {
                            HStack(spacing: 8) {
                                MexericaProjectRow(project: project, counts: counts[project.id])
                                pin(project)
                            }
                        }
                    }
                    .onMove { from, to in
                        var ids = arranged.map(\.id)
                        ids.move(fromOffsets: from, toOffset: to)
                        order.place(ids, team: projects.teamId)
                    }
                }
            }
            .toolbarBackground(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .top, spacing: 0) { if showBar { HomeOrchard() } }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 5) {
                    if !arranging.isEditing {
                        BotListSearch(query: $query, scope: .projects, id: "projects.search", onFocus: { typing = $0 })
                            .padding(.horizontal, 16)
                    }
                    if showBar, !typing {
                        MexericaHomeBar(page: .areas, inboxCount: inboxCount,
                                        select: { leave(.tab($0)) },
                                        automations: { leave(.automations) }, inProjects: true)
                    }
                }
                .padding(.top, 6)
                .background(Theme.surface)
            }
            .environment(\.editMode, $arranging)
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Projects")
            .navigationBarTitleDisplayMode(.inline)
            .refreshable {
                await projects.reload()
                await store.reload()
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { LucideIcon("x") }.accessibilityLabel("Close")
                }
                if projects.projects.count > 1 {
                    ToolbarItem(placement: .primaryAction) {
                        Button(arranging.isEditing ? "Done" : "Sort") {
                            withAnimation(reduced ? nil : .snappy(duration: 0.2)) { arranging = arranging.isEditing ? .inactive : .active }
                        }
                        .accessibilityIdentifier("projects.sort")
                    }
                }
                if !arranging.isEditing {
                    ToolbarItem(placement: .primaryAction) {
                        Button { creating = true } label: { LucideIcon("plus") }
                            .accessibilityLabel("New project")
                            .accessibilityIdentifier("projects.new")
                    }
                }
            }
            .navigationDestination(for: String.self) { id in
                MexericaProjectDetail(projectId: id, exit: leave, deleted: { path = [] }, barCount: showBar ? inboxCount : nil)
            }
            .sheet(isPresented: $creating) {
                MexericaProjectEditor(project: nil) { saved in path = [saved.id] }
                    .environment(home)
                    .environment(store)
            }
        }
        .task { await projects.reload() }
    }

    /// A pin that is set always shows; one to set shows while arranging.
    @ViewBuilder
    private func pin(_ project: MexericaProject) -> some View {
        let pinned = order.isPinned(project.id, team: projects.teamId)
        if pinned || arranging.isEditing {
            Button { withAnimation(reduced ? nil : .snappy) { order.togglePin(project.id, team: projects.teamId) } } label: {
                LucideIcon("pin", size: 17)
                    .foregroundStyle(pinned ? Theme.heading : Theme.muted.opacity(0.6))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(pinned ? "Unpin" : "Pin")
            .accessibilityIdentifier("projects.pin.\(project.id)")
        }
    }

    private func leave(_ exit: MexericaProjectsExit) {
        self.exit(exit)
        dismiss()
    }
}

struct MexericaProjectRow: View {
    let project: MexericaProject
    let counts: [BotJobState: Int]?

    var body: some View {
        HStack(spacing: 12) {
            LucideIcon("folder", size: 18).foregroundStyle(Theme.heading)
                .frame(width: 34, height: 34)
                .background(Theme.sunken, in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(project.name).font(.headline).foregroundStyle(Theme.heading).lineLimit(1)
                if let counts {
                    ProjectWorkCounts(counts: counts)
                } else {
                    Text(summary).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            MexericaVisibilityIcon(visibility: project.visibility)
        }
        .padding(.vertical, 4)
    }

    private var summary: String {
        let repos = project.repos.count == 1
            ? String(localized: "1 repository")
            : String(localized: "\(project.repos.count) repositories")
        return [repos, project.repos.first?.fullName].compactMap(\.self).joined(separator: " · ")
    }
}

struct MexericaVisibilityIcon: View {
    let visibility: MexericaProject.Visibility

    var body: some View {
        LucideIcon(visibility == .team ? "users" : visibility == .private ? "lock" : "user-round", size: 15)
            .foregroundStyle(Theme.muted)
            .accessibilityLabel(MexericaVisibilityIcon.title(visibility))
    }

    static func title(_ visibility: MexericaProject.Visibility) -> Text {
        switch visibility {
        case .team: Text("Everyone in the team")
        case .private: Text("Only me")
        case .members: Text("People I choose")
        }
    }
}

/// A project's page: its repositories and branches, instructions, who sees it, and its tasks and Bots.
struct MexericaProjectDetail: View {
    let projectId: String
    let exit: (MexericaProjectsExit) -> Void
    /// The person deleted it here: back to the list.
    let deleted: () -> Void
    let barCount: Int?
    @State private var typing = false
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @State private var editing = false
    @State private var members: [TeamMember] = []
    @State private var selectedJob: ChatSession?
    @State private var section = ProjectSection.overview
    @State private var queries: [ProjectSection: String] = [:]

    var body: some View {
        if let project = home.projects.project(projectId) {
            content(project)
        } else {
            Text("This project is no longer available.")
                .foregroundStyle(Theme.muted)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func content(_ project: MexericaProject) -> some View {
        List {
            if section == .overview || section == .tasks {
                Section {
                    NavigationLink {
                        MexericaProjectNewTask(project: project, exit: exit)
                    } label: {
                        Label { Text("New task in this project") } icon: { LucideIcon("plus") }
                            .font(.body.weight(.medium))
                            .foregroundStyle(Theme.heading)
                    }
                    .accessibilityIdentifier("projects.newTask")
                }
            }
            ProjectWorkSection(project: project.id, section: section, query: queries[section, default: ""], openBot: { exit(.bot($0)) }, openJob: { row in
                selectedJob = store.session(for: row)
            })
            if section == .overview {
                Section {
                    if project.repos.isEmpty {
                        Text("No repositories").foregroundStyle(Theme.muted)
                    }
                    ForEach(project.repos, id: \.self) { repo in
                        MexericaRepoLine(repo: repo)
                    }
                } header: {
                    Text("GitHub repositories")
                } footer: {
                    Text("Tasks clone them into \(project.folder) on the computer they run on.")
                }
                Section("Project instructions") {
                    if project.instructions.isEmpty {
                        Text("No instructions").foregroundStyle(Theme.muted)
                    } else {
                        Text(project.instructions).font(.callout).foregroundStyle(Theme.body).textSelection(.enabled)
                    }
                }
                Section("Who sees it") {
                    Label { MexericaVisibilityIcon.title(project.visibility) } icon: { MexericaVisibilityIcon(visibility: project.visibility) }
                    if project.visibility == .members {
                        ForEach(project.memberIds, id: \.self) { id in
                            Text(members.first { $0.id == id }?.displayName ?? String(localized: "User"))
                                .foregroundStyle(Theme.body)
                        }
                    }
                }
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                if barCount != nil { HomeOrchard() }
                ProjectSections(selection: $section)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 5) {
                BotListSearch(query: Binding(get: { queries[section, default: ""] }, set: { queries[section] = $0 }),
                          scope: section == .tasks ? .tasks : section == .conversations ? .bots : .areas,
                          id: "projects.detail.search", onFocus: { typing = $0 })
                    .padding(.horizontal, 16)
                if let barCount, !typing {
                    MexericaHomeBar(page: .areas, inboxCount: barCount, select: { exit(.tab($0)) },
                                    automations: { exit(.automations) }, inProjects: true, projectList: deleted)
                }
            }
            .padding(.top, 6)
            .background(Theme.surface)
        }
        .toolbarBackground(.hidden, for: .navigationBar)
        .navigationTitle(project.name)
        .navigationBarTitleDisplayMode(.inline)
        // Finished subtasks may be absent from the home list. Push here so Back returns to the project.
        .navigationDestination(isPresented: Binding(get: { selectedJob != nil }, set: { if !$0 { selectedJob = nil } })) {
            if let selectedJob {
                ConversationView(session: selectedJob, sourcePage: "project")
                    .readWhileShown(selectedJob)
            }
        }
        .refreshable { await store.reload() }
        .toolbar {
            if project.canEdit {
                ToolbarItem(placement: .primaryAction) {
                    Button("Edit") { editing = true }.accessibilityIdentifier("projects.edit")
                }
            }
        }
        .sheet(isPresented: $editing) {
            MexericaProjectEditor(project: project, saved: { _ in }, deleted: deleted)
                .environment(home)
                .environment(store)
        }
        .task(id: project.visibility == .members) {
            guard project.visibility == .members, members.isEmpty else { return }
            members = (try? await NuphosAPI.teamMembers(token: store.token, teamId: home.projects.teamId, includeRemoved: false)) ?? []
        }
    }
}

struct MexericaRepoLine: View {
    let repo: MexericaProject.Repo

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(repo.fullName).font(.body).foregroundStyle(Theme.heading).lineLimit(1)
            HStack(spacing: 4) {
                LucideIcon("git-pull-request", size: 12)
                Text(repo.branch).font(.footnote.monospaced())
            }
            .foregroundStyle(Theme.muted)
        }
    }
}

/// The new-task composer for one project: the first message carries the project's id, and the
/// agent clones its repositories on the computer it runs on.
struct MexericaProjectNewTask: View {
    let project: MexericaProject
    let exit: (MexericaProjectsExit) -> Void
    @Environment(MexericaHome.self) private var home

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 10) {
                    LucideIcon("folder", size: 28).foregroundStyle(Theme.heading)
                    Text("New task in \(project.name)").font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
                        .multilineTextAlignment(.center)
                    ForEach(project.repos, id: \.self) { repo in
                        Text(verbatim: "\(repo.fullName) · \(repo.branch)").font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
                .padding(24)
                .frame(maxWidth: .infinity)
            }
            .defaultScrollAnchor(.center, for: .alignment)
            .frame(maxHeight: .infinity)
            NewChatComposer(autoFocus: true, openChat: Binding(get: { nil }, set: { chat in
                guard let chat else { return }
                chat.session?.mexericaProjectId = project.id
                exit(.newTask(chat))
            }))
            .readableWidth()
        }
        .background(Theme.chatCanvas)
        .navigationTitle("New Task")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { home.writingInProjects = true }
        .onDisappear { home.writingInProjects = false }
    }
}

/// The project's name on a task's or a Bot's row, when it is in one.
struct MexericaProjectTag: View {
    let projectId: String?
    @Environment(MexericaHome.self) private var home: MexericaHome?

    var body: some View {
        if let project = home?.projects.project(projectId) {
            HStack(spacing: 3) {
                LucideIcon("folder", size: 10)
                Text(project.name).lineLimit(1)
            }
            .font(.caption2.weight(.medium))
            .foregroundStyle(Theme.muted)
            .padding(.horizontal, 6)
            .frame(height: 18)
            .background(Capsule().fill(Theme.muted.opacity(0.12)))
            .frame(maxWidth: 120, alignment: .trailing)
            .accessibilityLabel(Text("Project \(project.name)"))
        }
    }
}

/// "Project" in a Bot's menu: each project the person sees and "No project". The server's reason
/// shows when it refuses, as for a Bot other people use moved into a project not the whole team sees.
struct MexericaBotProjectMenu: View {
    let bot: AgentConversation
    let title: String
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(AgentStore.self) private var store

    var body: some View {
        if let home, home.projects.movesBots, !home.projects.projects.isEmpty {
            let current = bot.mexericaProjectId
            Menu {
                ForEach(home.projects.projects) { project in
                    Button { move(to: project, home) } label: {
                        Label(project.name, image: current == project.id ? "lucide-check" : "lucide-folder")
                    }
                }
                Button { move(to: nil, home) } label: {
                    Label("No project", image: current == nil ? "lucide-check" : "lucide-circle-dashed")
                }
            } label: {
                Label("Project", image: "lucide-folder")
            }
        }
    }

    private func move(to project: MexericaProject?, _ home: MexericaHome) {
        guard project?.id != bot.mexericaProjectId else { return }
        let sessionId = bot.sessionId
        let place = project?.name ?? String(localized: "No project")
        Task {
            do {
                try await home.projects.moveBot(sessionId, to: project?.id)
                await store.reload(afterChange: true)
                home.toast = .init(text: String(localized: "\(title) moved to \(place)"), undo: nil)
            } catch {
                home.toast = .init(text: MexericaBotProjectMenu.failure(error), undo: nil)
            }
        }
    }

    static func failure(_ error: Error) -> String {
        if let conflict = error as? AgentChatAPI.Conflict, case .other(let code, _, _) = conflict, code == "project_bot_shared" {
            return String(localized: "Bots other people talk to can only join projects the whole team sees.")
        }
        return String(localized: "Could not move the Bot: \(error.localizedDescription)")
    }
}
