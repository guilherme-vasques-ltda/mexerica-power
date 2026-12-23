import SwiftUI

/// Tasks with "List | Agenda" over it when the server has the Agenda (MEP-413); without it, the list alone.
/// "Projects" sits over the list when the server keeps projects (MEP-500).
struct MexericaTasksPage<Content: View>: View {
    let openConversation: (String) -> Bool
    let openChat: (AgentPage.OpenChat) -> Void
    @ViewBuilder let list: Content
    @Environment(MexericaHome.self) private var home
    @Environment(AgentStore.self) private var store
    @State private var exit: MexericaProjectsExit?

    var body: some View {
        page
            .sheet(item: Binding(get: { home.projectsRoute }, set: { home.projectsRoute = $0 }), onDismiss: leaveProjects) { route in
                MexericaProjectsSheet(route: route) { exit = $0 }
                    .environment(home)
                    .environment(store)
                    .toggleStyle(SwitchColor())
            }
    }

    @ViewBuilder
    private var page: some View {
        if home.showsAgenda {
            VStack(spacing: 0) {
                MexericaSegments(selection: Binding(get: { home.tasksView }, set: { home.tasksView = $0 }),
                                 options: [(.list, Text("List")), (.agenda, Text("Agenda"))])
                    .padding(.horizontal, 16)
                    .padding(.top, 4)
                    .padding(.bottom, 8)
                if home.tasksView == .agenda {
                    MexericaAgendaView(openConversation: openConversation)
                } else {
                    projectsEntry
                    list
                }
            }
            .background(home.tasksView == .agenda ? Theme.canvas : Theme.surface)
        } else if home.projects.available {
            VStack(spacing: 0) {
                projectsEntry
                list
            }
            .background(Theme.surface)
        } else {
            list
        }
    }

    @ViewBuilder
    private var projectsEntry: some View {
        if home.projects.available {
            MexericaProjectsEntry(count: home.projects.projects.count) { home.projectsRoute = .list }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 8)
        }
    }

    private func leaveProjects() {
        guard let exit else { return }
        self.exit = nil
        switch exit {
        case .conversation(let id): _ = openConversation(id)
        case .newTask(let chat): openChat(chat)
        }
    }
}

/// Two or three equal choices in a sunken track, the chosen one raised.
struct MexericaSegments<Value: Hashable>: View {
    @Binding var selection: Value
    let options: [(Value, Text)]
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 44

    var body: some View {
        HStack(spacing: 4) {
            ForEach(options.indices, id: \.self) { i in
                let (value, title) = options[i]
                let selected = value == selection
                Button { withAnimation(.snappy) { selection = value } } label: {
                    title
                        .font(.body.weight(selected ? .medium : .regular))
                        .foregroundStyle(selected ? Theme.heading : Theme.muted)
                        .frame(maxWidth: .infinity, minHeight: height)
                        .background {
                            if selected {
                                RoundedRectangle(cornerRadius: 12).fill(Theme.raised)
                                    .shadow(color: .black.opacity(0.06), radius: 2, y: 1)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 15))
    }
}
