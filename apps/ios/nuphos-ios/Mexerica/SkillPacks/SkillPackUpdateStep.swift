import SwiftUI

/// The updates of an installed pack, to apply at the commits shown (MEP-172). A skill edited here is never updated.
struct SkillPackUpdateStep: View {
    let pack: SkillPack
    let check: SkillPackUpdateCheck
    @Binding var selected: Set<String>
    let onApply: (SkillPackUpdateRequest) -> Void

    var body: some View {
        let updates = check.updates
        let request = SkillPacks.updateRequest(check, selected: selected)
        return List {
            if check.allUpToDate {
                Text("Everything is up to date")
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.muted)
                    .listRowBackground(Theme.surface)
            }
            Section(pack.title) {
                ForEach(updates) { update in
                    let isOn = update.updatable && selected.contains(update.name)
                    VStack(alignment: .leading, spacing: 4) {
                        Toggle(isOn: Binding(get: { isOn }, set: { selected = SkillPacks.toggled(selected, update.name, on: $0) })) {
                            updateDetail(update)
                        }
                        .disabled(!update.updatable || (!isOn && selected.count >= SkillPacks.maxNames))
                        if let problem = update.problem {
                            Text(SkillPacksAPI.reason(problem, updating: true, otherwise: String(localized: "This skill can't be updated.")))
                                .font(.system(size: 12))
                                .foregroundStyle(Theme.heading)
                        }
                    }
                }
            }
            .listRowBackground(Theme.surface)

            Section {
                Button {
                    if let request { onApply(request) }
                } label: {
                    if let request {
                        Text("Update \(request.names.count) skills").frame(maxWidth: .infinity)
                    } else {
                        Text("Update").frame(maxWidth: .infinity)
                    }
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
            if update.problem == nil {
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
            }
            if update.problem == nil, update.status == .updateAvailable {
                ForEach([(update.added, "+"), (update.changed, "~"), (update.removed, "−")], id: \.1) { files, mark in
                    if !files.isEmpty {
                        Text(verbatim: "\(mark) \(files.joined(separator: ", "))")
                            .font(.system(size: 11).monospaced())
                            .foregroundStyle(Theme.muted)
                            .lineLimit(4)
                    }
                }
            }
            if update.problem == nil, !update.executables.isEmpty {
                Text("New or changed scripts: \(update.executables.joined(separator: ", "))")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.attention)
            }
            if update.edited {
                Text("Edited here; the pack no longer updates it")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.attention)
            }
        }
    }
}
