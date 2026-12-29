import SwiftUI

/// A topic is a chat session of its own. Keep its actual source channel so
/// returning to Main never picks another 1:1 channel for the same Agent.
struct TopicRoute {
    let main: ChannelSession
    let botId: String
    let name: String
    let title: String
}

struct AgentTopicButton: View {
    let main: ChannelSession
    let current: String
    let token: String
    let choose: (AgentTopic?, Int) -> Void
    @State private var topics: [AgentTopic]?
    @State private var showing = false
    @State private var selection: Int?
    @State private var error: LocalizedStringKey?
    @State private var loading = false
    @State private var creating = false
    @State private var query = ""

    private var bot: String? {
        guard main.loaded, !main.readOnly, let bot = main.botId, let viewer = main.viewerId,
              main.agents.contains(where: { $0.sessionId == bot && $0.ownerId == viewer }) else { return nil }
        return bot
    }

    var body: some View {
        ZStack {
            if let topics, bot != nil {
                Button {
                    query = ""
                    selection = nil
                    showing = true
                } label: {
                    Image(systemName: "square.on.square")
                        .font(.system(size: 18, weight: .medium))
                        .overlay(alignment: .bottomLeading) {
                            Text(verbatim: topics.count >= 99 ? "99+" : String(topics.count + 1))
                                .font(.system(size: 10, weight: .semibold).monospacedDigit())
                                .padding(1)
                                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 3))
                                .offset(x: -1, y: 1)
                        }
                        .foregroundStyle(Theme.brandAccent)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Topics")
                .accessibilityValue(Text(topics.count + 1, format: .number))
                .accessibilityIdentifier("agent.topics")
                .sheet(isPresented: $showing, onDismiss: openSelection) {
                    sheet
                        .presentationDetents([.height(332), .large])
                        .presentationDragIndicator(.visible)
                        .interactiveDismissDisabled(creating)
                        .task { await refresh() }
                }
            }
        }
        .task(id: bot) {
            topics = nil
            showing = false
            await refresh()
        }
    }

    private var sheet: some View {
        VStack(spacing: 4) {
            HStack(spacing: 8) {
                Text("Topics").font(.headline)
                Spacer()
                if loading { ProgressView().controlSize(.small) }
                Button { showing = false } label: {
                    Image(systemName: "xmark").font(.subheadline.weight(.medium))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .disabled(creating)
                .accessibilityLabel("Close")
            }
            HStack(spacing: 7) {
                Image(systemName: "magnifyingglass").foregroundStyle(Theme.muted)
                TextField("Search topics", text: $query)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .submitLabel(.search)
                    .accessibilityIdentifier("agent.topics.search")
                if !query.isEmpty {
                    Button { query = "" } label: {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.muted)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Clear search")
                }
            }
            .padding(.leading, 12)
            .frame(minHeight: 44)
            .background(Theme.sunken, in: Capsule())
            if let error {
                Button { Task { await refresh() } } label: {
                    HStack {
                        Text(error).foregroundStyle(Theme.muted)
                        Text("Try again").foregroundStyle(Theme.brandAccent)
                    }.font(.footnote)
                }
            }
            rows
                .disabled(creating || loading)
            Divider()
            Button {
                guard !creating, !loading else { return }
                creating = true
                Task { await create() }
            } label: {
                HStack {
                    if creating { ProgressView().controlSize(.small) }
                    Label("New topic", systemImage: "plus").font(.subheadline.weight(.semibold))
                }
                .frame(maxWidth: .infinity, minHeight: 44)
                .foregroundStyle(Theme.brandAccent)
                .contentShape(Rectangle())
            }
            .accessibilityIdentifier("agent.topics.new")
            .disabled(creating || loading)
        }
        .buttonStyle(.plain)
        .font(.subheadline)
        .foregroundStyle(Theme.heading)
        .tint(Theme.brandAccent)
        .padding(.top, 12).padding(.horizontal, 16)
    }

    private var rows: some View {
        let all = topics ?? []
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let mainTitle = String(localized: "Main")
        let includeMain = term.isEmpty || mainTitle.localizedStandardContains(term)
        let indices = all.indices.filter { term.isEmpty || all[$0].label(number: $0 + 1).localizedStandardContains(term) }
        return VStack(spacing: 0) {
            if includeMain { row(nil, title: mainTitle, number: 0) }
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(indices, id: \.self) { i in
                        row(all[i], title: all[i].label(number: i + 1), number: i + 1)
                    }
                    if !includeMain && indices.isEmpty { Text("No matches").foregroundStyle(Theme.muted).padding() }
                }
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }

    private func row(_ item: AgentTopic?, title: String, number: Int) -> some View {
        let active = current == (item?.sessionId ?? main.channelId)
        return Button {
            if !active { selection = number }
            showing = false
        } label: {
            HStack(spacing: 9) {
                Image(systemName: item == nil ? "pin.fill" : "bubble.left")
                    .foregroundStyle(item == nil ? Theme.brandAccent : Theme.muted)
                Text(verbatim: title).fontWeight(active ? .semibold : .regular).lineLimit(1)
                Spacer(minLength: 2)
                if item?.needsAnswer == true {
                    Image(systemName: "questionmark.circle.fill").foregroundStyle(Theme.brandAccent)
                        .accessibilityLabel("Needs your input")
                }
                if active {
                    Image(systemName: "checkmark").foregroundStyle(Theme.brandAccent).accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 10)
            .frame(minHeight: 44)
            .background(active ? Theme.sunken : Color.clear, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier("agent.topic." + (item?.sessionId ?? "main"))
    }

    private func openSelection() {
        guard let selection, bot != nil else { return }
        if selection == 0 { choose(nil, 0) }
        else if let topics, topics.indices.contains(selection - 1) {
            choose(topics[selection - 1], selection)
        }
    }

    private func refresh() async {
        guard let bot, !loading, !creating else { return }
        loading = true
        defer { loading = false }
        do {
            let result = try await AgentTopicsAPI.list(token: token, teamId: main.teamId, botId: bot)
            guard !Task.isCancelled, self.bot == bot else { return }
            error = nil
            topics = result
        } catch {
            if !Task.isCancelled { self.error = "Couldn’t load topics." }
        }
    }

    private func create() async {
        defer { creating = false }
        guard let bot else { return }
        do {
            let new = try await AgentTopicsAPI.create(token: token, teamId: main.teamId, botId: bot)
            guard showing, self.bot == bot, !Task.isCancelled else { return }
            topics?.append(new)
            selection = topics?.count
            showing = false
        } catch {
            self.error = "Couldn’t create the topic."
        }
    }
}

extension AgentTopic {
    func label(number: Int) -> String {
        title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? String(localized: "Topic \(number)") : title
    }
}
