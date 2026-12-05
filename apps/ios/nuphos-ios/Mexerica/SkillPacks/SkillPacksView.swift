import SwiftUI

extension View {
    /// Skill packs on the Mexerica Plugins page: a row on top that opens them, shown only when the server announces them.
    func mexericaSkillPacks(team: Team?) -> some View {
        safeAreaInset(edge: .top, spacing: 0) { SkillPacksEntry(team: team) }
    }
}

private struct SkillPacksEntry: View {
    @Environment(AgentStore.self) private var store
    let team: Team?

    @State private var available = false
    @State private var open = false

    var body: some View {
        Group {
            if available, let team {
                Button { open = true } label: {
                    HStack(spacing: 12) {
                        LucideIcon("package")
                            .foregroundStyle(Theme.heading)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Skill packs")
                                .font(.system(size: 15))
                                .foregroundStyle(Theme.heading)
                            Text("Install skill packs from official sources")
                                .font(.system(size: 12))
                                .foregroundStyle(Theme.muted)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(Theme.muted)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .sheet(isPresented: $open) {
                    SkillPacksSheet(token: store.token, teamId: team.id,
                                    canEditTeam: team.isAdministrator || team.role == "EDITOR")
                }
            }
        }
        .task(id: team?.id) {
            available = false
            guard let id = team?.id else { return }
            available = await SkillPacksAPI.available(token: store.token, teamId: id)
        }
    }
}

private struct SkillPacksSheet: View {
    @Environment(\.dismiss) private var dismiss
    let token: String
    let teamId: String
    let canEditTeam: Bool

    private enum Step {
        case list
        case install(SkillPackPreview, selected: Set<String>)
        case update(SkillPack, SkillPackUpdateCheck, selected: Set<String>)
    }

    @State private var scope: SkillPackScope
    @State private var packs: [SkillPack]?
    @State private var step = Step.list
    @State private var busy = false
    @State private var notice: String?
    @State private var failure: (title: String, message: String)?
    @State private var removing: SkillPack?

    init(token: String, teamId: String, canEditTeam: Bool) {
        self.token = token
        self.teamId = teamId
        self.canEditTeam = canEditTeam
        _scope = State(initialValue: canEditTeam ? .team : .personal)
    }

    private static var locale: String { Bundle.main.preferredLocalizations.first ?? "en" }

    var body: some View {
        NavigationStack {
            content
                .scrollContentBackground(.hidden)
                .background(Theme.canvas)
                .navigationTitle("Skill packs")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if case .list = step {
                        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                    } else {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Back") { step = .list }.disabled(busy)
                        }
                    }
                }
                .disabled(busy)
                .overlay { if busy { ProgressView().tint(Theme.muted) } }
                .alert(failure?.title ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                    Button("OK") { failure = nil }
                } message: {
                    Text(failure?.message ?? "")
                }
                .confirmationDialog(
                    Text("Remove the skills of \(removing?.title ?? "")?"),
                    isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                    titleVisibility: .visible,
                    presenting: removing
                ) { pack in
                    Button("Remove", role: .destructive) { remove(pack) }
                } message: { pack in
                    Text("\(pack.installed.count) installed skills will be deleted.")
                }
        }
        .task(id: scope) {
            packs = nil
            await load()
        }
    }

    @ViewBuilder
    private var content: some View {
        switch step {
        case .list: list
        case .install(let preview, let selected): install(preview, selected: selected)
        case .update(let pack, let check, let selected): update(pack, check, selected: selected)
        }
    }

    // MARK: List

    private var list: some View {
        List {
            Section {
                if canEditTeam {
                    Picker("Skills for", selection: $scope) {
                        Text("Team").tag(SkillPackScope.team)
                        Text("Personal").tag(SkillPackScope.personal)
                    }
                    .pickerStyle(.segmented)
                }
                Text("Skills are downloaded from the official repository when you install them, at the version shown. Nothing runs during the install.")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
                if let notice {
                    Text(notice)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.success)
                }
            }
            .listRowBackground(Color.clear)

            if let packs {
                if packs.isEmpty {
                    Text("No skill packs are offered on this server.")
                        .font(.system(size: 14))
                        .foregroundStyle(Theme.muted)
                        .listRowBackground(Theme.surface)
                }
                ForEach(packs) { pack in
                    Section { row(pack) }
                        .listRowBackground(Theme.surface)
                }
            } else if !busy {
                ProgressView().tint(Theme.muted).frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .refreshable { await load() }
    }

    private func row(_ pack: SkillPack) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(pack.title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Theme.heading)
            Text("\(pack.repo) · by \(pack.publisher) · \(pack.license) license")
                .font(.system(size: 12))
                .foregroundStyle(Theme.muted)
            Text(pack.description(locale: Self.locale))
                .font(.system(size: 14))
                .foregroundStyle(Theme.body)
            Group {
                if let version = pack.installedVersion {
                    Text("\(pack.installed.count) installed · version \(version)")
                } else {
                    Text("Not installed")
                }
            }
            .font(.system(size: 12))
            .foregroundStyle(Theme.muted)
            if pack.pendingUpdates > 0 {
                Text("Update available for \(pack.pendingUpdates) skills")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.attention)
            }
            HStack(spacing: 8) {
                Button("Choose skills") { preview(pack) }
                if !pack.installed.isEmpty {
                    Button("Check for updates") { checkUpdates(pack) }
                    if pack.canRemove {
                        Button("Remove", role: .destructive) { removing = pack }
                    }
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .padding(.top, 4)
        }
        .padding(.vertical, 4)
    }

    // MARK: Install

    private func install(_ preview: SkillPackPreview, selected: Set<String>) -> some View {
        let chosenScripts = preview.skills.contains { selected.contains($0.name) && !$0.executables.isEmpty }
        let request = SkillPacks.installRequest(preview, selected: selected)
        return List {
            Section {
                Text("\(preview.pack.repo) at version \(String(preview.commitSha.prefix(7)))")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(Theme.heading)
                Text("License: \(preview.licenseSpdx)")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.body)
                if !preview.licenseMatches {
                    Text("The license in the source no longer matches \(preview.licenseSpdx). Review it before installing.")
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.attention)
                }
                if preview.truncated {
                    Text("This pack has more skills than can be shown here.")
                        .font(.system(size: 12))
                        .foregroundStyle(Theme.muted)
                }
            }
            .listRowBackground(Theme.surface)

            Section("Choose skills") {
                ForEach(preview.skills) { skill in
                    let isOn = selected.contains(skill.name)
                    Toggle(isOn: Binding(get: { isOn }, set: { on in
                        var next = selected
                        if on { next.insert(skill.name) } else { next.remove(skill.name) }
                        step = .install(preview, selected: next)
                    })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(skill.name)
                                .font(.system(size: 15))
                                .foregroundStyle(Theme.heading)
                            if let description = skill.description, !description.isEmpty {
                                Text(description)
                                    .font(.system(size: 12))
                                    .foregroundStyle(Theme.muted)
                                    .lineLimit(3)
                            }
                            if let problem = skill.problem {
                                Text(problem.isEmpty ? String(localized: "This skill can't be installed.") : PluginsCopy.errorMessage(problem))
                                    .font(.system(size: 12))
                                    .foregroundStyle(Theme.attention)
                            }
                            if !skill.executables.isEmpty {
                                Text("Executable files: \(skill.executables.joined(separator: ", "))")
                                    .font(.system(size: 12))
                                    .foregroundStyle(Theme.attention)
                            }
                        }
                    }
                    .disabled(skill.problem != nil || (!isOn && selected.count >= SkillPacks.maxNames))
                }
            }
            .listRowBackground(Theme.surface)

            Section {
                if chosenScripts {
                    Text("Some chosen skills include scripts that can run later in a conversation. Nothing runs during the install.")
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.attention)
                }
                Button {
                    if let request { install(preview, request) }
                } label: {
                    Text("Install \(request?.names.count ?? 0) skills").frame(maxWidth: .infinity)
                }
                .prominentButton()
                .disabled(request == nil)
            }
            .listRowBackground(Color.clear)
        }
    }

    // MARK: Update

    private func update(_ pack: SkillPack, _ check: SkillPackUpdateCheck, selected: Set<String>) -> some View {
        let updates = check.updates
        let request = SkillPacks.updateRequest(check, selected: selected)
        return List {
            if !updates.contains(where: \.updatable) {
                Text("Everything is up to date")
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.muted)
                    .listRowBackground(Theme.surface)
            }
            Section(pack.title) {
                ForEach(updates) { update in
                    let isOn = selected.contains(update.name)
                    Toggle(isOn: Binding(get: { isOn }, set: { on in
                        var next = selected
                        if on { next.insert(update.name) } else { next.remove(update.name) }
                        step = .update(pack, check, selected: next)
                    })) {
                        updateDetail(update)
                    }
                    .disabled(!update.updatable)
                }
            }
            .listRowBackground(Theme.surface)

            Section {
                Button {
                    if let request { apply(pack, request) }
                } label: {
                    Text("Update \(request?.names.count ?? 0) skills").frame(maxWidth: .infinity)
                }
                .prominentButton()
                .disabled(request == nil)
            }
            .listRowBackground(Color.clear)
        }
    }

    private func updateDetail(_ update: SkillPackUpdate) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(update.name)
                .font(.system(size: 15))
                .foregroundStyle(Theme.heading)
            if let latest = update.latestCommit, update.status == .updateAvailable {
                Text(verbatim: "\(update.installedCommit.prefix(7)) → \(latest.prefix(7))")
                    .font(.system(size: 12).monospaced())
                    .foregroundStyle(Theme.muted)
            }
            Group {
                switch update.status {
                case .upToDate: Text("Up to date")
                case .sourceMissing: Text("Source folder no longer exists")
                case .updateAvailable:
                    Text("\(update.added.count) added, \(update.changed.count) changed, \(update.removed.count) removed")
                }
            }
            .font(.system(size: 12))
            .foregroundStyle(Theme.body)
            if update.status == .updateAvailable {
                ForEach([(update.added, "+"), (update.changed, "~"), (update.removed, "−")], id: \.1) { files, mark in
                    if !files.isEmpty {
                        Text(verbatim: "\(mark) \(files.joined(separator: ", "))")
                            .font(.system(size: 11).monospaced())
                            .foregroundStyle(Theme.muted)
                            .lineLimit(4)
                    }
                }
            }
            if let problem = update.problem {
                Text(problem.isEmpty ? String(localized: "This skill can't be updated.") : PluginsCopy.errorMessage(problem))
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.attention)
            }
            if !update.executables.isEmpty {
                Text("New or changed scripts: \(update.executables.joined(separator: ", "))")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.attention)
            }
            if update.edited && update.updatable {
                Text("Edited here; updating replaces the edits")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.attention)
            }
        }
    }

    // MARK: Actions

    private func load() async {
        do {
            packs = try await SkillPacksAPI.packs(token: token, teamId: teamId, scope: scope)
        } catch {
            packs = packs ?? []
            failure = (String(localized: "Couldn't load skill packs"), error.localizedDescription)
        }
    }

    private func run(_ title: String, _ action: @escaping () async throws -> Void) {
        busy = true
        notice = nil
        Task {
            defer { busy = false }
            do {
                try await action()
            } catch SkillPacksAPI.Failure.busy {
                failure = (title, SkillPacksAPI.Failure.busy.localizedDescription)
                step = .list
                await load()
            } catch {
                failure = (title, error.localizedDescription)
            }
        }
    }

    private func preview(_ pack: SkillPack) {
        let scope = scope
        run(String(localized: "Couldn't read the skill pack")) {
            let preview = try await SkillPacksAPI.preview(token: token, teamId: teamId, scope: scope, packId: pack.id)
            step = .install(preview, selected: preview.defaultSelection)
        }
    }

    private func install(_ preview: SkillPackPreview, _ request: SkillPackInstallRequest) {
        let scope = scope
        run(String(localized: "Couldn't install the skills")) {
            do {
                let installed = try await SkillPacksAPI.install(token: token, teamId: teamId, scope: scope, packId: preview.pack.id, request: request)
                notice = String(localized: "Installed \(installed.count) skills")
                step = .list
                await load()
            } catch SkillPacksAPI.Failure.reviewAgain {
                let fresh = try await SkillPacksAPI.preview(token: token, teamId: teamId, scope: scope, packId: preview.pack.id)
                let installable = Set(fresh.skills.filter { $0.problem == nil }.map(\.name))
                step = .install(fresh, selected: Set(request.names).intersection(installable))
                throw SkillPacksAPI.Failure.reviewAgain
            }
        }
    }

    private func checkUpdates(_ pack: SkillPack) {
        let scope = scope
        run(String(localized: "Couldn't check for updates")) {
            let check = try await SkillPacksAPI.updates(token: token, teamId: teamId, scope: scope, packId: pack.id)
            step = .update(pack, check, selected: Set(check.updates.filter { $0.updatable && !$0.edited }.map(\.name)))
        }
    }

    private func apply(_ pack: SkillPack, _ request: SkillPackUpdateRequest) {
        let scope = scope
        run(String(localized: "Couldn't update the skills")) {
            do {
                let updated = try await SkillPacksAPI.update(token: token, teamId: teamId, scope: scope, packId: pack.id, request: request)
                notice = String(localized: "Updated \(updated.count) skills")
                step = .list
                await load()
            } catch SkillPacksAPI.Failure.reviewAgain {
                let check = try await SkillPacksAPI.updates(token: token, teamId: teamId, scope: scope, packId: pack.id)
                let updatable = Set(check.updates.filter(\.updatable).map(\.name))
                step = .update(pack, check, selected: Set(request.names).intersection(updatable))
                throw SkillPacksAPI.Failure.reviewAgain
            }
        }
    }

    private func remove(_ pack: SkillPack) {
        let scope = scope
        run(String(localized: "Couldn't remove the skills")) {
            let removed = try await SkillPacksAPI.remove(token: token, teamId: teamId, scope: scope, packId: pack.id)
            notice = String(localized: "Removed \(removed.count) skills")
            await load()
        }
    }
}
