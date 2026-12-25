import SwiftUI

/// Search, a tab of its own (MEP-413): Bots and Inbox questions matched on the device, ignoring
/// accents and case, Tasks by title through the conversations listing's `search`, and messages through
/// the server's own search, which only looks where the person can read (MEP-1743). With nothing typed
/// it lists the searches kept on this device.
struct MexericaSearchPage: View {
    let inbox: OpenQuestions?
    let openBot: (AgentConversation) -> Void
    let openTask: (AgentConversation) -> Void
    let openMessage: (MessageHit) -> Void
    let openQuestion: (BotQuestion) -> Void
    let openProject: (String) -> Void
    let openArea: (MexericaAccountSheet.Destination) -> Void
    let askBerga: (String) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @State private var query = ""
    @State private var filter: HomeSearch.Filter = .all
    @State private var tasks: [AgentConversation] = []
    @State private var tasksLoading = false
    @State private var recents = HomeSearch.Recents(UserDefaults.standard.stringArray(forKey: MexericaSearchPage.recentsKey) ?? [])
    @State private var messages: MessageSearchState?
    @State private var retry = 0
    @FocusState private var focused: Bool

    private static let recentsKey = "mexerica.search.recents"

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                field.padding(.horizontal, 16).padding(.top, 14)
                chips.padding(.top, 12)
                if HomeSearch.normalized(query).isEmpty {
                    recentList
                } else {
                    results
                    indexingNote
                }
            }
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.canvas)
        .task(id: "\(store.selectedTeam?.id ?? "")|\(HomeSearch.normalized(query))") { await searchTasks() }
        .task(id: "\(store.selectedTeam?.id ?? "")|\(filter.shows(.messages))|\(retry)|\(HomeSearch.normalized(query))") { await searchMessages() }
        .onChange(of: searchesMessages) { _, on in if !on, filter == .messages { filter = .all } }
    }

    private var searchesMessages: Bool { messages?.available ?? true }

    private func searchMessages() async {
        let state = messages ?? {
            let token = store.token
            let made = MessageSearchState { try await MessageSearchAPI.search(token: token, teamId: $0, text: $1, cursor: $2) }
            messages = made
            return made
        }()
        guard filter.shows(.messages) else { return }
        await state.search(query, team: store.selectedTeam?.id) { try? await Task.sleep(for: .milliseconds(300)) }
    }

    private var field: some View {
        HStack(spacing: 10) {
            MexericaIcon("search", size: 22).foregroundStyle(Theme.muted)
            TextField(searchesMessages ? "Search Bots, tasks and messages" : "Search Bots, tasks and inbox", text: $query)
                .font(.body)
                .focused($focused)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .onSubmit { keep(query) }
            if !query.isEmpty {
                Button { query = "" } label: {
                    MexericaIcon("x", size: 18).foregroundStyle(Theme.muted).frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 50)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 16))
    }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(HomeSearch.Filter.allCases.filter { ($0 != .messages || searchesMessages) && ($0 != .projects || home.projects.available) }) { option in
                    MexericaChip(title: label(option), selected: filter == option) { filter = option }
                }
            }
            .padding(.horizontal, 16)
        }
    }

    private func label(_ filter: HomeSearch.Filter) -> Text {
        switch filter {
        case .all: Text("All")
        case .bots: Text("Bots")
        case .tasks: Text("Tasks")
        case .projects: Text("Projects")
        case .inbox: Text("Inbox")
        case .messages: Text("Messages")
        }
    }

    @ViewBuilder
    private var recentList: some View {
        if !recents.items.isEmpty {
            groupTitle(Text("Recent searches"), count: nil)
            ForEach(recents.items, id: \.self) { item in
                HStack(spacing: 12) {
                    Button { query = item } label: {
                        HStack(spacing: 14) {
                            MexericaIcon("clock", size: 20).foregroundStyle(Theme.muted)
                            Text(item).font(.body).foregroundStyle(Theme.heading).lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .frame(minHeight: 48)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    Button { recents.remove(item); save() } label: {
                        MexericaIcon("x", size: 16).foregroundStyle(Theme.muted).frame(width: 36, height: 36)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Remove \(item)"))
                }
                .padding(.horizontal, 20)
            }
        }
        let latest = store.botsList.prefix(4)
        if !latest.isEmpty {
            groupTitle(Text("Recent conversations"), count: nil)
            ForEach(latest, id: \.sessionId) { row in botRow(row) }
        }
    }

    private var projects: [MexericaProject] {
        guard home.projects.available else { return [] }
        return home.projects.projects.filter { project in HomeSearch.matches(query, [project.name] + project.repos.map(\.fullName)) }
    }

    /// The areas of the app, found by the name each shows in Areas.
    private var areas: [(icon: String, title: String, destination: MexericaAccountSheet.Destination)] {
        var all: [(icon: String, title: String, destination: MexericaAccountSheet.Destination)] = []
        if store.selectedTeam != nil {
            if home.showsMail { all.append(("mail", String(localized: "mail.title"), .mail)) }
            if home.showsDrive { all.append(("drive", String(localized: "Drive"), .drive)) }
            all += [("notes", String(localized: "Notes"), .notes), ("people", String(localized: "People"), .people),
                    ("tower", String(localized: "Control Tower"), .tower)]
            if home.showsAgenda {
                all += [("repeat", String(localized: "Automations"), .automations), ("calendar", String(localized: "Automations agenda"), .agenda)]
            }
            all += [("plugins", String(localized: "Mexerica Plugins"), .plugins), ("mcp", "MCP", .mcp)]
        }
        all += [("computer", String(localized: "Computers & runtimes"), .runtimes), ("vault", String(localized: "Vault"), .vault),
                ("settings", String(localized: "Settings"), .settings)]
        return all.filter { HomeSearch.matches(query, [$0.title]) }
    }

    private var bots: [AgentConversation] {
        store.botsList.filter { row in
            HomeSearch.matches(query, [store.title(of: row), row.previewLine, home.section(of: row.sessionId)?.name])
        }
    }

    private var questions: [BotQuestion] {
        (inbox?.waiting ?? []).filter { HomeSearch.matches(query, [$0.title, $0.request.question]) }
    }

    @ViewBuilder
    private var results: some View {
        let bots = filter.shows(.bots) ? bots : []
        let questions = filter.shows(.inbox) ? questions : []
        let tasks = filter.shows(.tasks) ? tasks : []
        let projects = filter.shows(.projects) ? projects : []
        let areas = filter == .all ? areas : []
        if !bots.isEmpty {
            groupTitle(Text("Bots"), count: bots.count)
            ForEach(bots, id: \.sessionId) { row in botRow(row) }
        }
        if !tasks.isEmpty {
            groupTitle(Text("Tasks"), count: tasks.count)
            ForEach(tasks, id: \.sessionId) { row in taskRow(row) }
        }
        if !projects.isEmpty {
            groupTitle(Text("Projects"), count: projects.count)
            ForEach(projects) { project in
                plainRow("folder", project.name, detail: project.repos.map(\.fullName).joined(separator: " · ")) { openProject(project.id) }
            }
        }
        if !areas.isEmpty {
            groupTitle(Text("Areas"), count: nil)
            ForEach(areas, id: \.destination) { area in
                plainRow(area.icon, area.title, detail: "") { openArea(area.destination) }
            }
        }
        if !questions.isEmpty {
            groupTitle(Text("Inbox"), count: questions.count)
            ForEach(questions) { question in questionRow(question) }
        }
        if showsMessages { messageGroup }
        if bots.isEmpty, questions.isEmpty, tasks.isEmpty, projects.isEmpty, areas.isEmpty, !showsMessages {
            if tasksLoading, filter.shows(.tasks) {
                ProgressView().tint(Theme.muted).frame(maxWidth: .infinity).padding(.top, 40)
            } else {
                VStack(spacing: 8) {
                    MexericaIcon("search", size: 28).foregroundStyle(Theme.muted)
                    Text("Nothing found").font(.headline).foregroundStyle(Theme.heading)
                    Group {
                        if searchesMessages { Text("No Bot, task, question or message with “\(HomeSearch.normalized(query))”") }
                        else { Text("No Bot, task or question with “\(HomeSearch.normalized(query))”") }
                    }
                        .font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    if home.berga.enabled {
                        Button("Ask Berga") {
                            home.searchOpen = false
                            askBerga(String(localized: "Find this for me: \(HomeSearch.normalized(query))"))
                        }
                        .prominentButton()
                        .padding(.top, 8)
                        .accessibilityIdentifier("search.berga")
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 32)
                .padding(.top, 48)
            }
        }
    }

    /// Anything to say about messages: looking, failed, or found.
    private var showsMessages: Bool {
        guard filter.shows(.messages), let messages, messages.available else { return false }
        return messages.phase == .searching || messages.phase == .failed || !messages.hits.isEmpty
    }

    @ViewBuilder
    private var messageGroup: some View {
        if let messages {
            groupTitle(Text("Messages"), count: messages.phase == .found ? messages.hits.count : nil, more: messages.hasMore)
            switch messages.phase {
            case .idle: EmptyView()
            case .searching: ProgressView().tint(Theme.muted).frame(maxWidth: .infinity, minHeight: 48)
            case .failed: retryRow { retry += 1 }
            case .found:
                ForEach(messages.hits) { hit in messageRow(hit) }
                if messages.moreFailed {
                    retryRow { Task { await messages.more() } }
                } else if messages.hasMore {
                    Button { Task { await messages.more() } } label: {
                        Text(messages.loadingMore ? "Loading…" : "Load more")
                            .font(.subheadline.weight(.medium)).foregroundStyle(Theme.heading)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(messages.loadingMore)
                }
            }
        }
    }

    @ViewBuilder
    private var indexingNote: some View {
        if filter.shows(.messages), let messages, messages.available, messages.indexing {
            Text("Older messages are still being added to search.")
                .font(.footnote).foregroundStyle(Theme.muted)
                .padding(.horizontal, 20).padding(.top, 16)
        }
    }

    private func retryRow(_ action: @escaping () -> Void) -> some View {
        HStack(spacing: 8) {
            Text("Couldn’t search messages. Check your connection.")
                .font(.subheadline).foregroundStyle(Theme.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: action) {
                Text("Try again").font(.subheadline.weight(.medium)).foregroundStyle(Theme.heading).frame(minHeight: 44)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 20)
    }

    private func messageRow(_ hit: MessageHit) -> some View {
        var words = AttributedString(hit.snippet)
        for match in hit.matches {
            guard let range = Range(match, in: words) else { continue }
            words[range].foregroundColor = Theme.link
            words[range].font = .subheadline.weight(.semibold)
        }
        let file = hit.fileName.flatMap { hit.snippet.contains($0) ? nil : "\($0) · " } ?? ""
        let lead = AttributedString((hit.senderName.map { "\($0): " } ?? "") + file)
        return resultRow(action: { keep(query); openMessage(hit) }) {
            if hit.isBot {
                AgentAvatar(agentId: hit.sessionId, runtime: nil, size: 40)
            } else {
                MexericaIcon("chat", size: 22)
                    .foregroundStyle(Theme.heading)
                    .frame(width: 40, height: 40)
                    .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline, lineWidth: 0.5))
            }
        } title: {
            hit.conversationTitle.isEmpty ? Text("Conversation") : Text(hit.conversationTitle)
        } detail: {
            Text(lead + words)
        } trailing: {
            if let sent = hit.createdAt.flatMap({ AutomationCalendar.date($0) }) { Text(HistoryTime.stamp(sent)) }
        }
        .accessibilityIdentifier("search-message")
    }

    private func groupTitle(_ title: Text, count: Int?, more: Bool = false) -> some View {
        HStack {
            title
            Spacer()
            if let count { Text("\(count.formatted())\(more ? "+" : "")" as String) }
        }
        .font(.subheadline)
        .foregroundStyle(Theme.muted)
        .padding(.horizontal, 20)
        .padding(.top, 22)
        .padding(.bottom, 6)
        .accessibilityAddTraits(.isHeader)
    }

    private func botRow(_ row: AgentConversation) -> some View {
        let name = store.title(of: row)
        let section = home.section(of: row.sessionId)?.name
        let preview = HomeSearch.snippet(row.previewLine ?? "", query: query)
        return resultRow(action: { keep(query); openBot(row) }) {
            MexericaBotFace(row: row, title: name, size: 40)
        } title: {
            highlighted(name)
        } detail: {
            Text("\(Text(section.map { preview.text.isEmpty ? $0 : "\($0) · " } ?? ""))\(highlighted(preview.text))")
        } trailing: {
            EmptyView()
        }
    }

    private func taskRow(_ row: AgentConversation) -> some View {
        resultRow(action: { keep(query); openTask(row) }) {
            MexericaIcon("tasks", size: 22)
                .foregroundStyle(Theme.heading)
                .frame(width: 40, height: 40)
                .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline, lineWidth: 0.5))
        } title: {
            highlighted(row.displayTitle)
        } detail: {
            Text(row.previewLine ?? "")
        } trailing: {
            Text(HistoryTime.stamp(row.lastActiveAt))
        }
    }

    private func plainRow(_ icon: String, _ name: String, detail: String, action: @escaping () -> Void) -> some View {
        Button { keep(query); action() } label: {
            HStack(spacing: 14) {
                Group { if icon == "folder" { LucideIcon("folder", size: 20) } else { MexericaIcon(icon, size: 22) } }
                    .foregroundStyle(Theme.heading)
                    .frame(width: 40, height: 40)
                    .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline, lineWidth: 0.5))
                VStack(alignment: .leading, spacing: 2) {
                    highlighted(name).font(.headline.weight(.regular)).foregroundStyle(Theme.heading).lineLimit(1)
                    if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1) }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func questionRow(_ question: BotQuestion) -> some View {
        let text = HomeSearch.snippet(question.request.question, query: query)
        return resultRow(action: { keep(query); openQuestion(question) }) {
            MexericaIcon("inbox", size: 22)
                .foregroundStyle(Theme.heading)
                .frame(width: 40, height: 40)
                .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline, lineWidth: 0.5))
        } title: {
            highlighted(question.title)
        } detail: {
            highlighted(text.text)
        } trailing: {
            if let asked = question.request.askedAt.flatMap({ AutomationCalendar.date($0) }) { Text(HistoryTime.stamp(asked)) }
        }
    }

    private func resultRow<Icon: View, Trailing: View>(
        action: @escaping () -> Void, @ViewBuilder icon: () -> Icon, @ViewBuilder title: () -> Text,
        @ViewBuilder detail: () -> Text, @ViewBuilder trailing: () -> Trailing
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                icon()
                VStack(alignment: .leading, spacing: 2) {
                    title().font(.headline.weight(.regular)).foregroundStyle(Theme.heading).lineLimit(1)
                    detail().font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                trailing().font(.footnote.monospacedDigit()).foregroundStyle(Theme.stamp)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    /// The text with the match in the link colour.
    private func highlighted(_ text: String) -> Text {
        var attributed = AttributedString(text)
        let needle = HomeSearch.normalized(query)
        if !needle.isEmpty, let range = attributed.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) {
            attributed[range].foregroundColor = Theme.link
            attributed[range].font = .body.weight(.semibold)
        }
        return Text(attributed)
    }

    private func keep(_ query: String) {
        recents.add(query)
        save()
    }

    private func save() {
        UserDefaults.standard.set(recents.items, forKey: Self.recentsKey)
    }

    private func searchTasks() async {
        let needle = HomeSearch.normalized(query)
        guard !needle.isEmpty, let team = store.selectedTeam?.id else {
            tasks = []
            tasksLoading = false
            return
        }
        tasksLoading = true
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        let page = try? await NuphosAPI.conversations(token: store.token, teamId: team, limit: 20, search: needle)
        guard !Task.isCancelled else { return }
        tasks = (page?.conversations ?? []).filter { !$0.isBot && !$0.isChannel }
        tasksLoading = false
    }
}
