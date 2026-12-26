// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

struct TeamSelectionLabel: View {
    let team: Team

    var body: some View {
        HStack(spacing: 12) {
            TeamAvatar(team: team, size: 28)
            Text(team.name)
                .font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 36)
    }
}

/// Team identity is shown both in the toolbar and in the switcher.
struct TeamAvatar: View {
    let team: Team
    var size: CGFloat = 24
    /// The placeholder's background.
    var tint: Color = Theme.surface
    /// A thin ring around the image, for an avatar shown on a card.
    var ringed = false

    var body: some View {
        RemoteImage(url: team.avatarUrl.flatMap(URL.init(string:))) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            ZStack {
                tint
                Text(String(team.name.prefix(2)).uppercased())
                    .font(.system(size: size * 0.4, weight: .semibold))
                    .foregroundStyle(Theme.body)
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.25))
        .overlay { if ringed { RoundedRectangle(cornerRadius: size * 0.25).strokeBorder(Theme.hairline, lineWidth: 1) } }
        .accessibilityHidden(true)
    }
}

/// Compact content for a native popover: no nested inset List or navigation bar.
struct TeamSwitcherPopover: View {
    let store: AgentStore
    @Environment(\.dismiss) private var dismiss
    @State private var showCreate = false
    @State private var showMembers = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(store.teams) { team in
                    Button {
                        store.select(team: team)
                        dismiss()
                    } label: {
                        HStack(spacing: 12) {
                            TeamSelectionLabel(team: team)
                            if store.selectedTeam?.id == team.id {
                                LucideIcon("check")
                            }
                        }
                        .padding(.horizontal, 8)
                        .frame(minHeight: 52)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("team-option-\(team.id)")
                    .accessibilityAddTraits(store.selectedTeam?.id == team.id ? .isSelected : [])
                    Divider().padding(.leading, 48)
                }
                Button { showCreate = true } label: {
                    HStack(spacing: 12) {
                        LucideIcon("plus").frame(width: 28, height: 28)
                        Text("Set up a team").font(.body.weight(.medium))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                        .frame(minHeight: 52)
                        .padding(.horizontal, 8)
                }
                .buttonStyle(.plain)
                if store.selectedTeam != nil {
                    Divider().padding(.leading, 48)
                    Button { showMembers = true } label: {
                        HStack(spacing: 12) {
                            LucideIcon("users").frame(width: 28, height: 28)
                            Text("Team members").font(.body.weight(.medium))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                            .frame(minHeight: 52)
                            .padding(.horizontal, 8)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("team-members")
                }
            }
            .padding(.vertical, 6)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 12)
        .padding(.vertical, 20)
        .accessibilityIdentifier("team-switcher")
        .sheet(isPresented: $showCreate) {
            NavigationStack {
                WorkspaceSetupSheet(onComplete: { _ in showCreate = false; dismiss() }, onCancel: { showCreate = false })
                    .environment(store)
            }
        }
        .sheet(isPresented: $showMembers, onDismiss: { Task { await store.loadTeams() } }) {
            if let team = store.selectedTeam { TeamMembersSheet(store: store, team: team) }
        }
    }
}
