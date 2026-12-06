import SwiftUI

struct SkillPacksSheet: View {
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
    @State private var reads = SkillPackReads()

    init(token: String, teamId: String, canEditTeam: Bool) {
        self.token = token
        self.teamId = teamId
        self.canEditTeam = canEditTeam
        _scope = State(initialValue: .team)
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
            removing = nil
            await load()
        }
    }

    @ViewBuilder
    private var content: some View {
        switch step {
        case .list: list
        case .install(let preview, let selected):
            SkillPackInstallStep(preview: preview, selected: Binding(get: { selected }, set: { step = .install(preview, selected: $0) }),
                                 onInstall: { install(preview, $0) })
        case .update(let pack, let check, let selected):
            SkillPackUpdateStep(pack: pack, check: check, selected: Binding(get: { selected }, set: { step = .update(pack, check, selected: $0) }),
                                onApply: { apply(pack, $0) })
        }
    }

    // MARK: List

    private var list: some View {
        List {
            Section {
                Picker("Skills for", selection: $scope) {
                    Text("Team").tag(SkillPackScope.team)
                    Text("Personal").tag(SkillPackScope.personal)
                }
                .pickerStyle(.segmented)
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
                // A team viewer sees the team's packs; acting on them is for editors, and removing also as the server allows.
                if SkillPacks.canManage(scope, canEditTeam: canEditTeam) {
                    Button("Choose skills") { preview(pack) }
                    if !pack.installed.isEmpty {
                        Button("Check for updates") { checkUpdates(pack) }
                        if pack.canRemove {
                            Button("Remove", role: .destructive) { removing = pack }
                        }
                    }
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .padding(.top, 4)
        }
        .padding(.vertical, 4)
    }

    // MARK: Actions

    /// Only the newest read of the scope on screen lands: an older answer, or one for the other scope, is dropped.
    private func load() async {
        let read = reads.begin(scope)
        do {
            let fresh = try await SkillPacksAPI.packs(token: token, teamId: teamId, scope: read.scope)
            guard reads.isCurrent(read, scope: scope) else { return }
            packs = fresh
        } catch {
            guard reads.isCurrent(read, scope: scope) else { return }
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
                // A write with no answer may still finish on the server: back to the list, read again.
                // Offline, nothing was sent: the review and its choices stay.
                if let error = error as? URLError, error.code != .notConnectedToInternet {
                    step = .list
                    await load()
                }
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
            step = .update(pack, check, selected: Set(check.updates.filter(\.updatable).prefix(SkillPacks.maxNames).map(\.name)))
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
