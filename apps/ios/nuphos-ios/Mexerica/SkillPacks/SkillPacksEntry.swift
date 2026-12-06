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
