import SwiftUI

/// Search, a tab of its own (MEP-413): Bots and Inbox questions matched on the device, ignoring
/// accents and case, and Tasks by title through the conversations listing's `search`. With nothing
/// typed it lists the searches kept on this device.
struct MexericaSearchPage: View {
    let inbox: OpenQuestions?
    let openBot: (AgentConversation) -> Void
    let openTask: (AgentConversation) -> Void
    let openQuestion: (BotQuestion) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @State private var query = ""
    @State private var filter: HomeSearch.Filter = .all
    @State private var tasks: [AgentConversation] = []
    @State private var tasksLoading = false
    @State private var recents = HomeSearch.Recents(UserDefaults.standard.stringArray(forKey: MexericaSearchPage.recentsKey) ?? [])
    @FocusState private var focused: Bool

    private static let recentsKey = "mexerica.search.recents"

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Text("Search")
                    .font(.largeTitle.weight(.bold))
                    .foregroundStyle(Theme.heading)
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                    .accessibilityAddTraits(.isHeader)
                field.padding(.horizontal, 16).padding(.top, 14)
                chips.padding(.top, 12)
                if HomeSearch.normalized(query).isEmpty {
                    recentList
                } else {
                    results
                }
            }
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.canvas)
        .task(id: "\(store.selectedTeam?.id ?? "")|\(HomeSearch.normalized(query))") { await searchTasks() }
    }

    private var field: some View {
        HStack(spacing: 10) {
            MexericaIcon("search", size: 22).foregroundStyle(Theme.muted)
            TextField("Search Bots, tasks and inbox", text: $query)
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
                ForEach(HomeSearch.Filter.allCases) { option in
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
        case .inbox: Text("Inbox")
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
        if !bots.isEmpty {
            groupTitle(Text("Bots"), count: bots.count)
            ForEach(bots, id: \.sessionId) { row in botRow(row) }
        }
        if !tasks.isEmpty {
            groupTitle(Text("Tasks"), count: tasks.count)
            ForEach(tasks, id: \.sessionId) { row in taskRow(row) }
        }
        if !questions.isEmpty {
            groupTitle(Text("Inbox"), count: questions.count)
            ForEach(questions) { question in questionRow(question) }
        }
        if bots.isEmpty, questions.isEmpty, tasks.isEmpty {
            if tasksLoading, filter.shows(.tasks) {
                ProgressView().tint(Theme.muted).frame(maxWidth: .infinity).padding(.top, 40)
            } else {
                VStack(spacing: 8) {
                    MexericaIcon("search", size: 28).foregroundStyle(Theme.muted)
                    Text("Nothing found").font(.headline).foregroundStyle(Theme.heading)
                    Text("No Bot, task or question with “\(HomeSearch.normalized(query))”")
                        .font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 32)
                .padding(.top, 48)
            }
        }
    }

    private func groupTitle(_ title: Text, count: Int?) -> some View {
        HStack {
            title
            Spacer()
            if let count { Text(count, format: .number) }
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

    /// The text with the match underlined and in the heading's colour.
    private func highlighted(_ text: String) -> Text {
        var attributed = AttributedString(text)
        let needle = HomeSearch.normalized(query)
        if !needle.isEmpty, let range = attributed.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) {
            attributed[range].underlineStyle = .single
            attributed[range].foregroundColor = Theme.heading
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
