import SwiftUI

/// New project, or a project's edit by someone who may: name, repositories with their branch,
/// instructions and who sees it, and Delete with a confirmation. Checked before it is sent, as the
/// server checks it.
struct MexericaProjectEditor: View {
    let project: MexericaProject?
    let saved: (MexericaProject) -> Void
    var deleted: () -> Void = {}
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft = MexericaProjectDraft()
    /// The project the form was filled from. `project` can be read again meanwhile, as on coming back to the app.
    @State private var opened: MexericaProject?
    @State private var clash: MexericaProject?
    @State private var members: [TeamMember] = []
    @State private var saving = false
    @State private var failure: String?
    @State private var confirmDelete = false
    @State private var showProblem = false
    @State private var leaving = false

    private var problem: MexericaProjectDraft.Problem? { draft.problem }
    private var changed: Bool { draft.differs(from: opened?.draft ?? MexericaProjectDraft()) }

    var body: some View {
        NavigationStack {
            Form {
                Section("Project name") {
                    TextField("E.g.: Store", text: $draft.name)
                        .onChange(of: draft.name) { _, value in
                            if value.count > MexericaProjectDraft.maxName { draft.name = String(value.prefix(MexericaProjectDraft.maxName)) }
                        }
                        .accessibilityIdentifier("projects.name")
                }
                Section {
                    ForEach($draft.repos, id: \.fullName) { $repo in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(repo.fullName).font(.body).foregroundStyle(Theme.heading)
                            HStack(spacing: 6) {
                                LucideIcon("git-pull-request", size: 12).foregroundStyle(Theme.muted)
                                TextField("Branch", text: $repo.branch)
                                    .font(.footnote.monospaced())
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                            }
                            if !MexericaProjectRules.isBranchName(repo.branch.trimmingCharacters(in: .whitespaces)) {
                                Text("Check the branch names.").font(.caption).foregroundStyle(Theme.attention)
                            }
                        }
                    }
                    .onDelete { draft.repos.remove(atOffsets: $0) }
                    if draft.repos.count < MexericaProjectDraft.maxRepos {
                        NavigationLink {
                            MexericaRepoPicker(taken: Set(draft.repos.map { $0.fullName.lowercased() })) { repo in
                                draft.repos.append(.init(fullName: repo.fullName, branch: repo.defaultBranch ?? "main"))
                            }
                        } label: {
                            Label { Text("Link a GitHub repository") } icon: { LucideIcon("plus") }
                                .foregroundStyle(Theme.heading)
                        }
                        .accessibilityIdentifier("projects.addRepo")
                    }
                } header: {
                    Text("GitHub repositories")
                }
                Section("Project instructions") {
                    TextEditor(text: $draft.instructions)
                        .frame(minHeight: 110)
                        .onChange(of: draft.instructions) { _, value in
                            if value.count > MexericaProjectDraft.maxInstructions {
                                draft.instructions = String(value.prefix(MexericaProjectDraft.maxInstructions))
                            }
                        }
                }
                Section {
                    Picker("Who sees it", selection: $draft.visibility) {
                        ForEach(MexericaProject.Visibility.allCases, id: \.self) { visibility in
                            MexericaVisibilityIcon.title(visibility).tag(visibility)
                        }
                    }
                    if draft.visibility == .members {
                        if others.isEmpty {
                            Text("No one else in the team yet.").foregroundStyle(Theme.muted)
                        }
                        ForEach(others) { member in
                            Toggle(member.displayName, isOn: Binding(
                                get: { draft.memberIds.contains(member.id) },
                                set: { on in
                                    if on { draft.memberIds.append(member.id) } else { draft.memberIds.removeAll { $0 == member.id } }
                                }))
                        }
                    }
                } header: {
                    Text("Who sees it")
                } footer: {
                    if draft.visibility != .team {
                        Text("Bots other people talk to can only join projects the whole team sees.")
                    }
                }
                if showProblem, let problem {
                    Section { message(problem).foregroundStyle(Theme.attention) }
                }
                if let project, project.canEdit {
                    Section {
                        Button(role: .destructive) { confirmDelete = true } label: {
                            Label { Text("Delete project") } icon: { LucideIcon("trash-2") }
                        }
                        .accessibilityIdentifier("projects.delete")
                        .confirmationDialog(Text("Delete project"), isPresented: $confirmDelete, titleVisibility: .visible) {
                            Button("Delete project", role: .destructive) { remove() }
                            Button("Cancel", role: .cancel) {}
                        } message: {
                            Text("If the project has its own Bot, that Bot and the tasks it opened are archived, even if still running. Other tasks and Bots stay, without the project. The repositories on GitHub are not touched.")
                                + Text(verbatim: " ") + Text("Workflow runs still open are cancelled.")
                        }
                    }
                }
            }
            .navigationTitle(project == nil ? Text("New project") : Text("Edit project"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { if changed { leaving = true } else { dismiss() } }.disabled(saving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if saving {
                        ProgressView()
                    } else {
                        Button(project == nil ? String(localized: "Create project") : String(localized: "Save")) { save() }
                            .accessibilityIdentifier("projects.save")
                    }
                }
            }
            .alert(Text(failure ?? ""), isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("OK", role: .cancel) {}
            }
            .alert("Someone changed this at the same time. Try again.", isPresented: Binding(get: { clash != nil }, set: { if !$0 { clash = nil } }), presenting: clash) { latest in
                Button("Save my version") {
                    guard let opened, let mine = draft.over(latest.draft, from: opened.draft, mine: true) else { return }
                    fill(from: latest)
                    draft = mine
                    save()
                }
                Button("Load latest version", role: .destructive) { fill(from: latest) }
                Button("Keep editing", role: .cancel) {}
            }
        }
        .asksBeforeDiscarding(changed, busy: saving, leaving: $leaving) { dismiss() }
        .onAppear {
            if let project { fill(from: project) }
            home.writingInProjects = true
        }
        .onDisappear { home.writingInProjects = false }
        .task {
            members = (try? await NuphosAPI.teamMembers(token: store.token, teamId: home.projects.teamId, includeRemoved: false)) ?? []
        }
    }

    private var others: [TeamMember] { members.filter { $0.id != store.userId } }

    private func message(_ problem: MexericaProjectDraft.Problem) -> Text {
        switch problem {
        case .noName: Text("Give the project a name")
        case .nameTooLong: Text("Use up to 80 characters")
        case .tooManyRepos: Text("Use up to 20 repositories")
        case .badRepo(let name), .duplicateRepo(let name): Text("Check the repository \(name)")
        case .badBranch: Text("Check the branch names.")
        case .instructionsTooLong: Text("Use up to 8,000 characters")
        case .noMembers: Text("Choose who sees it")
        case .tooManyMembers: Text("Choose up to 100 people")
        }
    }

    private func fill(from project: MexericaProject) {
        opened = project
        draft = project.draft
    }

    private func save() {
        guard problem == nil else { showProblem = true; return }
        saving = true
        Task {
            defer { saving = false }
            do {
                let result = try await home.projects.save(draft, over: opened)
                home.toast = .init(text: project == nil ? String(localized: "Project created") : String(localized: "Project saved"), undo: nil)
                dismiss()
                saved(result)
            } catch let error as MexericaProjectsStore.Clash {
                clash = error.latest
            } catch {
                failure = String(localized: "Could not save the project: \(error.localizedDescription)")
            }
        }
    }

    private func remove() {
        guard let project else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                try await home.projects.delete(project)
                deleted()
                await store.reload(afterChange: true)
                dismiss()
            } catch {
                failure = String(localized: "Could not delete the project: \(error.localizedDescription)")
            }
        }
    }
}

/// The team's GitHub repositories not yet in the project, to add one.
struct MexericaRepoPicker: View {
    let taken: Set<String>
    let pick: (MexericaGitHubRepo) -> Void
    @Environment(MexericaHome.self) private var home
    @Environment(\.dismiss) private var dismiss
    @State private var repos: [MexericaGitHubRepo]?
    @State private var failure: String?
    @State private var search = ""

    private var shown: [MexericaGitHubRepo] {
        (repos ?? []).filter {
            !taken.contains($0.fullName.lowercased()) && (search.isEmpty || $0.fullName.localizedCaseInsensitiveContains(search))
        }
    }

    var body: some View {
        List {
            if repos == nil, failure == nil {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Loading repositories…").foregroundStyle(Theme.muted)
                }
            } else if let failure {
                Text(failure).foregroundStyle(Theme.attention)
            } else if shown.isEmpty {
                Text("No more repositories. Connect GitHub in Settings to see more.").foregroundStyle(Theme.muted)
            }
            ForEach(shown) { repo in
                Button {
                    pick(repo)
                    dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(repo.fullName).foregroundStyle(Theme.heading)
                        if let branch = repo.defaultBranch {
                            Text(branch).font(.footnote.monospaced()).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
        }
        .searchable(text: $search)
        .navigationTitle("GitHub repositories")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            do { repos = try await home.projects.repositories() } catch {
                failure = error.localizedDescription
            }
        }
    }
}
