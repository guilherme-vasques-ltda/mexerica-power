import SwiftUI

/// The dot reflects other conversations. Opening the picker never marks them as read.
struct BotSwitcherButton: View {
    let current: String
    let open: () -> Void
    @Environment(AgentStore.self) private var store

    private var unread: Bool {
        guard let team = store.selectedTeam?.id else { return false }
        return store.botsList.contains {
            ($0.isBot || $0.botId != nil) && $0.sessionId != current
                && store.unread.contains(team: team, session: $0.sessionId)
        }
    }

    var body: some View {
        let marked = unread
        Button(action: open) {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 3) {
                    Capsule().frame(width: marked ? 10 : 14, height: 2)
                    if marked { Circle().fill(Theme.brandAccent).frame(width: 6, height: 6) }
                }
                Capsule().frame(width: 19, height: 2)
            }
            .foregroundStyle(Theme.heading)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Bots")
        .accessibilityValue(marked ? Text("Unread") : Text(""))
        .accessibilityIdentifier("bot.switch")
    }
}

/// Direct chats only. Reuse the same sections, favorites and job states as the Bots list.
struct BotSwitcher: View {
    let user: NuphosUser
    let current: String
    let close: () -> Void
    let select: (String) -> Void
    let berga: () -> Void
    let openTask: (AgentConversation) -> Void
    let profile: () -> Void
    let connectors: () -> Void
    let inboxCount: Int
    let selectPage: (HomePage) -> Void
    let automations: () -> Void

    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @State private var query = ""
    @State private var searching = false
    @FocusState private var focused: Bool
    @State private var scope = MexericaBarTab.bots

    private var projectsEnabled: Bool {
        home.projects.available && home.projects.teamId == store.selectedTeam?.id
    }

    @State private var folded = Set<String>()

    var body: some View {
        QuickPanel(edge: .leading, close: close) {
            VStack(spacing: 0) {
                scopes
                if searching { search }
                switch scope {
                case .bots:
                    if home.berga.enabled, matches(bergaName) { bergaRow }
                    list
                case .projects: projects
                default: tasks
                }
                if current == home.berga.chatId, !searching {
                    MexericaHomeBar(page: .berga, inboxCount: inboxCount, select: selectPage, automations: automations)
                        .padding(.top, 4)
                }
                Divider()
                footer
            }
        }
        .onChange(of: projectsEnabled) { _, available in
            if !available && scope == .projects { scope = .bots }
        }
        .buttonStyle(.plain)
        .foregroundStyle(Theme.heading)
    }

    private var scopes: some View {
        HStack(spacing: 2) {
            Button {
                searching.toggle()
                if !searching { query = "" }
            } label: {
                MexericaIcon("search", size: 17)
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("Search")
            .accessibilityIdentifier("bot.switch.find")
            Spacer(minLength: 4)
            tab(.bots)
            if projectsEnabled { tab(.projects) }
            tab(.tasks)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
    }

    private func tab(_ value: MexericaBarTab) -> some View {
        Button {
            guard scope != value else { return }
            query = ""
            scope = value
        } label: {
            MexericaIcon(value.icon, size: 20)
                .foregroundStyle(scope == value ? Theme.brandAccent : Theme.muted)
                .frame(maxWidth: .infinity, minHeight: 34)
                .background(scope == value ? Theme.brandAccent.opacity(0.10) : Color.clear, in: Capsule())
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(value.title)
        .accessibilityIdentifier("bot.switch.scope." + value.rawValue)
        .accessibilityAddTraits(scope == value ? .isSelected : [])
    }

    private var projects: some View {
        let rows = projectsEnabled ? home.projects.projects.filter { matches($0.name) } : []
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 2) {
                if rows.isEmpty { empty("No projects yet") }
                ForEach(rows) { project in
                    Button {
                        close()
                        if projectsEnabled, home.projects.project(project.id) != nil {
                            home.projectsRoute = .project(project.id)
                        }
                    } label: {
                        HStack(spacing: 10) {
                            MexericaIcon(MexericaBarTab.projects.icon, size: 17).foregroundStyle(Theme.brandAccent)
                            Text(verbatim: project.name).lineLimit(2)
                        }.modifier(Selection(active: false))
                    }
                    .accessibilityIdentifier("bot.switch.project." + project.id)
                }
            }
            .padding(.horizontal, 8)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var tasks: some View {
        let rows = store.work.filter {
            !$0.isProject && $0.sessionId != home.berga.chatId &&
                ($0.teamId == nil || $0.teamId == store.selectedTeam?.id) && matches($0.displayTitle)
        }
        let groups = Dictionary(grouping: rows, by: store.jobState)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 2) {
                if rows.isEmpty { empty("No tasks yet") }
                ForEach(BotJobState.allCases, id: \.self) { state in
                    if let jobs = groups[state] {
                        Text(state.title).font(.footnote.weight(.medium)).foregroundStyle(Theme.muted)
                            .padding(.horizontal, 10).padding(.top, 10)
                        ForEach(jobs) { job in
                            Button { close(); openTask(job) } label: {
                                HStack(spacing: 10) {
                                    BotJobMark(state: state).accessibilityHidden(true)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(verbatim: job.displayTitle).font(.subheadline.weight(.medium)).lineLimit(2)
                                        if let owner = store.workOwner(of: job) {
                                            Text(verbatim: owner.displayTitle).font(.caption).foregroundStyle(Theme.muted).lineLimit(1)
                                        }
                                    }
                                }.modifier(Selection(active: false))
                            }
                            .accessibilityIdentifier("bot.switch.job." + job.sessionId)
                        }
                    }
                }
            }
            .padding(.horizontal, 8)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    @ViewBuilder private func empty(_ label: LocalizedStringKey) -> some View {
        if query.isEmpty {
            Text(label).font(.subheadline).foregroundStyle(Theme.muted).padding()
        } else {
            ContentUnavailableView.search(text: query)
        }
    }

    private var search: some View {
        HStack(spacing: 4) {
            HStack(spacing: 8) {
                MexericaIcon("search", size: 15).foregroundStyle(Theme.muted)
                TextField("Search", text: $query)
                    .font(.subheadline)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .focused($focused)
                    .onAppear { focused = true }
                    .accessibilityIdentifier("bot.switch.search")
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 36)
            .background(Theme.hairline, in: Capsule())
            Button { query = ""; searching = false } label: {
                Image(systemName: "xmark").font(.subheadline)
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("Close")
            .accessibilityIdentifier("bot.switch.close")
        }
        .padding(.leading, 14)
        .padding(.trailing, 4)
        .padding(.vertical, 6)
    }

    private func matches(_ name: String) -> Bool {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return term.isEmpty || name.localizedStandardContains(term)
    }

    private var bergaRow: some View {
        let active = home.berga.chatId == current
        return Button {
            close()
            if !active { berga() }
        } label: {
            HStack(spacing: 10) {
                Image("mexeriquinha-berga").resizable().scaledToFit().frame(width: 30, height: 30)
                Text(verbatim: bergaName).font(.body.weight(.semibold))
                Spacer()
                if home.berga.opening { ProgressView().controlSize(.small) }
                else if home.berga.waiting.count > 0 {
                    Text(home.berga.waiting.count, format: .number)
                        .font(.caption.weight(.medium)).foregroundStyle(Theme.brandAccent)
                }
            }.modifier(Selection(active: active))
        }
        .disabled(home.berga.opening)
        .accessibilityIdentifier("bot.switch.berga")
        .accessibilityAddTraits(active ? .isSelected : [])
        .padding(.horizontal, 8)
    }

    private var list: some View {
        let rows = store.botsList.filter { row in
            (row.isBot || row.botId != nil) && row.sessionId != home.berga.chatId
                && (row.teamId == nil || row.teamId == store.selectedTeam?.id) && matches(store.title(of: row))
        }
        let pins = rows.filter { store.isPinned($0) }
        let others = rows.filter { !store.isPinned($0) }
        let groups = BotSections.group(others, in: home.showsSections ? home.sections : [],
                                       id: \.sessionId, isTopLevel: { _ in true })
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 1) {
                section("pins", String(localized: "Pinned"), pins)
                ForEach(groups.sections.indices, id: \.self) { index in
                    let group = groups.sections[index]
                    section("section." + group.section.id, group.section.name, group.rows)
                }
                section("other", String(localized: "My Bots"), groups.loose)
                if rows.isEmpty, !query.isEmpty, !home.berga.enabled || !matches(bergaName) {
                    ContentUnavailableView.search(text: query)
                }
            }
            .padding(.horizontal, 8)
            .padding(.bottom, 8)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    @ViewBuilder private func section(_ id: String, _ title: String, _ rows: [AgentConversation]) -> some View {
        if !rows.isEmpty {
            let hidden = query.isEmpty && folded.contains(id)
            Button {
                if hidden { folded.remove(id) } else { folded.insert(id) }
            } label: {
                HStack(spacing: 5) {
                    Text(verbatim: title).font(.footnote.weight(.medium))
                    if query.isEmpty {
                        Image(systemName: hidden ? "chevron.forward" : "chevron.down").font(.caption2)
                    }
                }
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 10)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .disabled(!query.isEmpty)
            if !hidden { ForEach(rows) { row in bot(row) } }
        }
    }

    private func bot(_ row: AgentConversation) -> some View {
        let active = current == row.sessionId
        let title = store.title(of: row)
        let state = store.pinState(row)
        return Button {
            close()
            if !active { select(row.sessionId) }
        } label: {
            HStack(spacing: 10) {
                MexericaBotFace(row: row, title: title, size: 26).accessibilityHidden(true)
                Text(verbatim: title).font(.body.weight(.medium)).lineLimit(1)
                Spacer(minLength: 4)
                switch state {
                case .unread: Circle().fill(Theme.brandAccent).frame(width: 7, height: 7).accessibilityLabel("Unread")
                case .running: BotJobMark(state: .running).accessibilityLabel("Running")
                case .waiting: Image(systemName: "questionmark.circle").foregroundStyle(Theme.brandAccent).accessibilityLabel("Needs your input")
                case .read: EmptyView()
                }
            }.modifier(Selection(active: active))
        }
        .accessibilityIdentifier("bot.switch.chat.\(row.sessionId)")
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private var footer: some View {
        HStack(spacing: 8) {
            Button { close(); profile() } label: {
                HStack(spacing: 8) {
                    AvatarView(user: user, size: 26).accessibilityHidden(true)
                    Text(user.displayName).font(.subheadline.weight(.medium)).lineLimit(1)
                }
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .accessibilityHint("Account")
            .accessibilityIdentifier("bot.switch.profile")
            BotConnectorsButton(compact: true) { close(); connectors() }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
    }

    private struct Selection: ViewModifier {
        let active: Bool
        func body(content: Content) -> some View {
            content
                .padding(.horizontal, 10)
                .frame(maxWidth: .infinity, minHeight: 46, alignment: .leading)
                .background(active ? Theme.hairline : Color.clear, in: RoundedRectangle(cornerRadius: 13))
                .contentShape(Rectangle())
        }
    }
}
