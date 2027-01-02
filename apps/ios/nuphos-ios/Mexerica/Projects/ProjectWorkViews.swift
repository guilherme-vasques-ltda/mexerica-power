import SwiftUI

/// The same totals on the project picker, in its folder and above the full history.
struct ProjectWorkCounts: View {
    let counts: [BotJobState: Int]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { labels }.fixedSize(horizontal: true, vertical: false)
            VStack(alignment: .leading, spacing: 4) { labels }
        }
        .font(.footnote)
        .foregroundStyle(Theme.muted)
        .contentTransition(.numericText())
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: counts)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var labels: some View {
        if let count = counts[.running] {
            Text("\(count) working").foregroundStyle(Theme.link)
        }
        if let count = counts[.waiting] {
            Text("\(count) waiting").foregroundStyle(Theme.attention)
        }
        ForEach([BotJobState.paused, .unavailable, .finished], id: \.self) { state in
            if let count = counts[state] {
                HStack(spacing: 4) {
                    Text(state.title)
                    Text(verbatim: String(count)).monospacedDigit()
                }
            }
        }
    }
}

/// Only a real job opens a job conversation. A Bot in this project opens its chat.
struct ProjectWorkSection: View {
    let project: String
    var section = ProjectSection.overview
    var query = ""
    let openBot: (String) -> Void
    let openJob: (AgentConversation) -> Void
    @Environment(AgentStore.self) private var store

    var body: some View {
        let work = ProjectWork(store.conversations, state: store.jobState)
        let allJobs = work.rows(in: project)
        // A Bot can send work here even when it has no default project of its own.
        let owners = Set(allJobs.compactMap { store.botOwners[$0.id] })
        let allBots = MexericaProjectRows.rows(
            in: project, from: [store.conversations, store.bots], id: \.sessionId,
            project: { bot in
                guard bot.isBot else { return nil }
                return owners.contains(bot.sessionId) ? project : bot.mexericaProjectId
            }, date: \.lastActiveAt)
        let activeQuery = HomeSearch.normalized(query)
        let jobs = allJobs.filter { item in
            activeQuery.isEmpty || HomeSearch.matches(activeQuery, [item.conversation.displayTitle,
                item.conversation.previewLine, store.workOwner(of: item.conversation).map { store.title(of: $0) }])
        }
        let bots = allBots.filter { row in
            activeQuery.isEmpty || HomeSearch.matches(activeQuery, [store.title(of: row), row.writtenRole])
        }
        let channels = store.channels.filter { row in
            row.mexericaProjectId == project && (activeQuery.isEmpty || HomeSearch.matches(activeQuery, [row.displayTitle, row.previewLine]))
        }
        Section(section == .overview ? "Tasks and Bots" : section.title) {
            switch store.phase {
            case .idle, .loading:
                ProgressView("Loading tasks…").tint(Theme.muted)
            case .failed:
                Text("Couldn't load tasks").foregroundStyle(Theme.muted)
                Button("Try again") { Task { await store.reload() } }
            case .loaded:
                if store.jobStatusUnavailable {
                    Text("Couldn't load tasks").foregroundStyle(Theme.muted)
                    Button("Try again") { Task { await store.reload() } }
                } else if (section == .agents ? bots.isEmpty :
                           section == .conversations ? jobs.isEmpty && channels.isEmpty :
                           section == .overview ? jobs.isEmpty && bots.isEmpty && channels.isEmpty : jobs.isEmpty) {
                    if !activeQuery.isEmpty { Text("No matches").foregroundStyle(Theme.muted) }
                    else { Text("Nothing in this project yet.").foregroundStyle(Theme.muted) }
                }
                if section == .files, let team = store.selectedTeam?.id {
                    ForEach(jobs) { job in
                        ProjectDeliveries(row: job.conversation, team: team)
                            .id([team, job.id])
                    }
                }
                if section == .overview || section == .tasks, let counts = work.counts[project] {
                    ProjectWorkCounts(counts: counts)
                        .accessibilityIdentifier("projects.counts.\(project)")
                }
                if section == .overview || section == .conversations {
                    ForEach(channels) { channel in
                        Button { openBot(channel.sessionId) } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "bubble.left").foregroundStyle(Theme.brandAccent)
                                Text(channel.displayTitle).foregroundStyle(Theme.heading)
                            }
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("projects.channel.\(channel.sessionId)")
                    }
                }
                if section == .overview || section == .agents {
                    ForEach(bots) { bot in
                        Button { openBot(bot.sessionId) } label: {
                            HStack(spacing: 12) {
                                AgentAvatar(agentId: bot.sessionId, runtime: bot.agentRuntime, size: 32, showBadge: false,
                                            avatarBackground: bot.avatarBackground)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(store.title(of: bot)).font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                                    let status = store.jobState(bot)
                                    if status == .running || status == .waiting || status == .paused {
                                        Text(status.title).font(.footnote).foregroundStyle(status.color)
                                    }
                                }
                                Spacer(minLength: 4)
                                Text("Bot").font(.footnote).foregroundStyle(Theme.muted)
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("projects.bot.\(bot.sessionId)")
                    }
                }
                if section == .conversations {
                    ForEach(jobs) { job in
                        Button { openJob(job.conversation) } label: {
                            HStack(spacing: 10) {
                                Image(systemName: job.depth == 0 ? "bubble.left" : "arrow.turn.down.right")
                                    .foregroundStyle(Theme.brandAccent)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(job.conversation.displayTitle).foregroundStyle(Theme.heading)
                                    if let line = job.conversation.previewLine {
                                        Text(line).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                                    }
                                }
                            }
                            .padding(.leading, CGFloat(min(job.depth, 2)) * 12)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("projects.chat.\(job.id)")
                    }
                }
                if section == .overview || section == .tasks {
                ForEach(jobs) { job in
                    if let state = work.states[job.id] {
                        Button { openJob(job.conversation) } label: {
                            ProjectJobRow(item: job, state: state)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("projects.job.\(job.id)")
                    }
                }
                }
            }
        }
    }
}

private struct ProjectJobRow: View {
    let item: NestedConversation
    let state: BotJobState
    @Environment(AgentStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 12) {
            if item.depth > 0 {
                LucideIcon("corner-down-right", size: 14)
                    .foregroundStyle(Theme.muted)
                    .accessibilityLabel("Sub-tasks")
            }
            BotJobMark(state: state).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.conversation.displayTitle)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { metadata }.fixedSize(horizontal: true, vertical: false)
                    VStack(alignment: .leading, spacing: 2) { metadata }
                }
                .font(.footnote)
            }
        }
        .padding(.leading, CGFloat(min(item.depth, 2)) * 12)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: state)
    }

    @ViewBuilder
    private var metadata: some View {
        Text(state.title).foregroundStyle(state.color)
        if let bot = store.workOwner(of: item.conversation) {
            Text(store.title(of: bot)).foregroundStyle(Theme.muted)
        }
    }
}
