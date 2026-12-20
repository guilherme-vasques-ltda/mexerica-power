import SwiftUI

/// Choosing the skills of a pack to install, at the version shown (MEP-172).
struct SkillPackInstallStep: View {
    let preview: SkillPackPreview
    @Binding var selected: Set<String>
    let onInstall: (SkillPackInstallRequest) -> Void

    var body: some View {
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
                    if let text = preview.licenseText, !text.isEmpty {
                        DisclosureGroup("License text") {
                            Text(verbatim: text)
                                .font(.system(size: 11).monospaced())
                                .foregroundStyle(Theme.body)
                                .textSelection(.enabled)
                        }
                        .font(.system(size: 13))
                    }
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
                    let isOn = skill.problem == nil && selected.contains(skill.name)
                    VStack(alignment: .leading, spacing: 4) {
                        Toggle(isOn: Binding(get: { isOn }, set: { on in
                            selected = SkillPacks.toggled(selected, skill.name, on: on)
                        })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(skill.problem != nil && skill.name.hasPrefix("#")
                                     ? "\(String(localized: "Unavailable")) \(skill.name)" : skill.name)
                                    .font(.system(size: 15))
                                    .foregroundStyle(Theme.heading)
                                if skill.problem == nil, let description = skill.description, !description.isEmpty {
                                    Text(description)
                                        .font(.system(size: 12))
                                        .foregroundStyle(Theme.muted)
                                        .lineLimit(3)
                                }
                                if skill.problem == nil, !skill.executables.isEmpty {
                                    Text("Executable files: \(skill.executables.joined(separator: ", "))")
                                        .font(.system(size: 12))
                                        .foregroundStyle(Theme.attention)
                                }
                            }
                        }
                        .disabled(skill.problem != nil || (!isOn && selected.count >= SkillPacks.maxNames))
                        if let problem = skill.problem {
                            Text(SkillPacksAPI.reason(problem, otherwise: String(localized: "This skill can't be installed.")))
                                .font(.system(size: 12))
                                .foregroundStyle(Theme.heading)
                        }
                    }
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
                    if let request { onInstall(request) }
                } label: {
                    Text("Install \(request?.names.count ?? 0) skills").frame(maxWidth: .infinity)
                }
                .prominentButton()
                .disabled(request == nil)
            }
            .listRowBackground(Color.clear)
        }
    }
}
