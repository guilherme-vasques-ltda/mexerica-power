import SwiftUI

enum ProjectSection: String, CaseIterable {
    case overview, conversations, tasks, files, agents

    var title: LocalizedStringKey {
        switch self {
        case .overview: "home.filter.all"
        case .conversations: "Conversations"
        case .tasks: "Tasks"
        case .files: "Files"
        case .agents: "Agents"
        }
    }
}

struct ProjectSections: View {
    @Binding var selection: ProjectSection
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 14) {
                    ForEach(ProjectSection.allCases, id: \.self) { section in
                        let current = section == selection
                        Button {
                            withAnimation(reduced ? nil : .easeOut(duration: 0.17)) {
                                selection = section
                                proxy.scrollTo(section, anchor: .center)
                            }
                        } label: {
                            Text(section.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(current ? Theme.brandAccent : Theme.muted)
                                .frame(minWidth: 44, minHeight: 44)
                                .overlay(alignment: .bottom) {
                                    if current { Capsule().fill(Theme.brandAccent).frame(height: 2) }
                                }
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(current ? .isSelected : [])
                        .accessibilityIdentifier("projects.tab.\(section.rawValue)")
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .background(Theme.surface)
        }
    }
}

/// Expanding one source fetches only that session. TransferCard handles media,
/// expiring links, Quick Look and the standard share menu just as in chat.
struct ProjectDeliveries: View {
    let row: AgentConversation
    let team: String
    @Environment(AgentStore.self) private var store
    @State private var expanded = false
    @State private var groups: [TransferDownloadGroup]?
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            if expanded {
                VStack(alignment: .leading, spacing: 10) {
                    if failed {
                        Text("Could not load the files").foregroundStyle(Theme.muted)
                        Button("Try again") { attempt += 1 }
                    } else if let groups {
                        if groups.isEmpty {
                            Text(verbatim: BotFilesFormat.count(0)).foregroundStyle(Theme.muted)
                        }
                        ForEach(groups, id: \.groupId) { group in
                            TransferCard(groupIds: [group.groupId], fromUser: false,
                                         files: [group.groupId: group.readyFiles]) { id in
                                guard store.selectedTeam?.id == team else { throw CancellationError() }
                                return try await ChatSession.transferGroup(id, team: team, token: store.token)
                            }
                        }
                    } else {
                        ProgressView()
                    }
                }
                .task(id: attempt) { await load() }
            }
        } label: {
            Label { Text(row.displayTitle) } icon: { LucideIcon("folder", size: 18) }
                .frame(minHeight: 44)
        }
        .accessibilityIdentifier("projects.files.\(row.sessionId)")
    }

    private func load() async {
        guard store.selectedTeam?.id == team, row.teamId == nil || row.teamId == team else { return }
        failed = false
        groups = nil
        do {
            let ready = try await ChatSession.readyDownloads(session: row.sessionId, team: team, token: store.token)
            guard store.selectedTeam?.id == team, !Task.isCancelled else { return }
            groups = ready
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}

extension View {
    @ViewBuilder
    func projectPresentation<Content: View>(compact: Bool, route: Binding<MexericaProjectsRoute?>,
                                             onDismiss: @escaping () -> Void,
                                             @ViewBuilder content: @escaping (MexericaProjectsRoute) -> Content) -> some View {
        if compact {
            fullScreenCover(item: route, onDismiss: onDismiss, content: content)
        } else {
            sheet(item: route, onDismiss: onDismiss, content: content)
        }
    }
}
