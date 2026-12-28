import SwiftUI

/// The first iPhone tab. The inbox, the team's tasks and Berga's requests have
/// different scopes. Each counter takes you back to the list that supplied it.
struct BergaHomePage: View {
    let berga: MexericaBergaStore
    let inboxCount: Int
    let open: (String) -> Void
    let select: (HomePage) -> Void
    var question: BotQuestion? = nil
    var openQuestion: ((BotQuestion) -> Void)? = nil
    var compose: (() -> Void)? = nil
    var inboxLoaded = true

    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var refreshing = false

    private var activity: BergaStatus { BergaStatus(berga: berga, responding: false) }
    private var waiting: BergaWaiting { berga.waiting }
    private var step: BergaActivity.Step? { berga.lastReadFailed ? nil : waiting.activity?.current }
    private var decisions: Int { berga.lastReadFailed ? 0 : waiting.count }
    private var phase: BergaActivity.Phase { berga.phase(responding: false) }
    private var requestID: String { decisions > 0 ? "berga.count" : "berga.orders" }
    private var reviewingRequest: Bool {
        !waiting.proposals.isEmpty || (question == nil && !waiting.attention.isEmpty)
    }

    var body: some View {
        let jobs = Jobs(store: store, excluding: berga.chatId)
        GeometryReader { space in
            ScrollView {
                VStack(spacing: 0) {
                    Spacer(minLength: 12)
                    avatar
                    spotlight(jobs)
                        .padding(.top, 22)
                        .multilineTextAlignment(.center)
                    Spacer(minLength: 22)
                    if let step, decisions > 0 || question != nil || phase == .responding {
                        currentStep(step)
                        Divider()
                    }
                    counters(jobs)
                    write
                }
                .frame(maxWidth: 560, minHeight: space.size.height)
                .padding(.horizontal, 18)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .refreshable { await refresh() }
        }
        .background(Theme.surface)
        .buttonStyle(.plain)
    }

    private var avatar: some View {
        Button { open("") } label: {
            VStack(spacing: 4) {
                Image("mexeriquinha-berga")
                    .resizable().scaledToFit().frame(width: 52, height: 52)
                    .overlay {
                        if berga.opening { ProgressView().background(.regularMaterial, in: Circle()) }
                    }
                Text(verbatim: bergaName).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
            }
            .padding(.horizontal, 10)
            .contentShape(Rectangle())
        }
        .disabled(!berga.enabled || berga.opening)
        .accessibilityLabel("Chat with Berga")
        .accessibilityValue(Text(activity.summary))
        .accessibilityIdentifier("berga.row")
    }

    @ViewBuilder private func spotlight(_ jobs: Jobs) -> some View {
        VStack(spacing: 8) {
            if berga.lastReadFailed || (berga.checked && !berga.enabled) {
                headline(berga.lastReadFailed ? String(localized: "Couldn't load Control Tower.")
                                             : String(localized: "Berga is not available now."))
                Button { Task { await refresh() } } label: {
                    action("Try again", loading: refreshing)
                }
                .disabled(refreshing)
                .accessibilityIdentifier("berga.home.retry")
                if waiting.hasDetails { requestLink }
            } else if !berga.checked || phase == .loading {
                ProgressView("Loading…")
            } else if let proposal = waiting.proposals.first {
                let title = proposal.handoff ? String(localized: "Pass to \(proposal.name)") : proposal.name
                headline(title.isEmpty ? String(localized: "New specialist") : title, proposal.role)
                requests { action("Review") }
            } else if let question {
                headline(question.request.question, question.bot?.displayTitle ?? question.title)
                Button {
                    if let openQuestion { openQuestion(question) } else { select(.inbox) }
                } label: { action("Review") }
                .accessibilityIdentifier("berga.home.review")
                if step == nil, waiting.hasDetails { requestLink }
            } else if let item = waiting.attention.first {
                headline(item.title.isEmpty ? String(localized: "Needs you") : item.title, waitingText(decisions))
                requests { action("Review") }
            } else if phase == .responding {
                headline(String(localized: "Answering…"))
                TypingDots(size: 5, color: Theme.link).accessibilityHidden(true)
                if step == nil, waiting.hasDetails { requestLink }
            } else if let step {
                headline(step.title.isEmpty ? activity.summary : step.title, context(for: step))
                requests { progress(step) }
            } else {
                summary(jobs)
                if waiting.hasDetails { requestLink }
            }
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func summary(_ jobs: Jobs) -> some View {
        if phase == .needsComputer {
            headline(String(localized: "Berga needs a computer"))
        } else if inboxCount > 0 {
            headline(String(localized: "Needs you"), String(localized: "\(inboxCount) waiting for you"))
        } else if let job = jobs.current {
            headline(job.displayTitle, store.workOwner(of: job)?.displayTitle ?? String(localized: "Working now"))
        } else if let pending = waiting.activity?.counts?.pending, pending > 0 {
            headline(String(localized: "\(pending) waiting"))
        } else if jobs.pending > 0 {
            headline(String(localized: "\(jobs.pending) waiting"))
        } else if phase == .unknown || waiting.hasMore || jobs.uncertain || !inboxLoaded {
            headline(String(localized: "Status to confirm"))
        } else {
            headline(String(localized: "All caught up"), String(localized: "What do you need today?"))
        }
    }

    private func headline(_ title: String, _ detail: String? = nil) -> some View {
        VStack(spacing: 6) {
            Text(verbatim: title).font(.title2.bold()).foregroundStyle(Theme.heading)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 3)
                .accessibilityAddTraits(.isHeader)
            if let detail, !detail.isEmpty {
                Text(verbatim: detail).font(.body).foregroundStyle(Theme.muted)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private var requestLink: some View {
        requests {
            HStack(spacing: 8) {
                if decisions > 0 {
                    Text(waitingText(decisions)).foregroundStyle(Theme.link)
                } else {
                    if !berga.lastReadFailed, let done = waiting.activity?.counts?.completed, done > 0 {
                        Image(systemName: "checkmark.circle").foregroundStyle(Theme.success)
                    }
                    Text("Requests")
                }
                arrow
            }
            .font(.subheadline).foregroundStyle(Theme.muted)
            .frame(minHeight: 44).contentShape(Rectangle())
        }
    }

    private func requests<Label: View>(@ViewBuilder label: () -> Label) -> some View {
        Button { berga.requestsOpen = true } label: { label() }
            .accessibilityLabel(Text(verbatim: step?.caption ?? String(localized: "Delegated requests")))
            .accessibilityValue(Text(verbatim: decisions > 0 ? waitingText(decisions) : activity.summary))
            .accessibilityHint("Delegated requests")
            .accessibilityIdentifier(requestID)
    }

    private func action(_ title: LocalizedStringKey, loading: Bool = false) -> some View {
        HStack(spacing: 8) {
            if loading { ProgressView().controlSize(.small) }
            Text(title)
            arrow
        }
        .font(.subheadline.weight(.medium)).foregroundStyle(Theme.link)
        .frame(minHeight: 44).contentShape(Rectangle())
    }

    private var arrow: some View {
        Image(systemName: "chevron.forward").font(.caption.weight(.medium)).accessibilityHidden(true)
    }

    private func progress(_ step: BergaActivity.Step) -> some View {
        HStack(spacing: 7) {
            if step.state == .running || step.state == .starting {
                BotJobMark(state: .running)
            }
            Text(step.label)
            if step.total > 1 { Text("\(step.id + 1) of \(step.total)").monospacedDigit() }
            arrow
        }
        .font(.subheadline).foregroundStyle(Theme.link)
        .frame(minHeight: 44).contentShape(Rectangle())
    }

    private func job(for step: BergaActivity.Step) -> AgentConversation? {
        guard let id = step.sessionId, let job = store.historyById[id],
              job.teamId == nil || job.teamId == store.selectedTeam?.id else { return nil }
        return job
    }

    private func context(for step: BergaActivity.Step) -> String {
        let job = job(for: step)
        let owner = job.flatMap { store.workOwner(of: $0) }
        let project = home.projects.teamId == store.selectedTeam?.id
            ? home.projects.project(job?.mexericaProjectId ?? owner?.mexericaProjectId) : nil
        return [step.bot ?? owner?.displayTitle, project?.name].compactMap { $0 }.joined(separator: " · ")
    }

    private func currentStep(_ step: BergaActivity.Step) -> some View {
        let detail = context(for: step)
        let owner = job(for: step).flatMap { store.workOwner(of: $0) }
        return Button { berga.requestsOpen = true } label: {
            HStack(spacing: 10) {
                if let owner {
                    AgentAvatar(agentId: owner.sessionId, runtime: owner.agentRuntime, size: 32, showBadge: false)
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 4) {
                    if !detail.isEmpty {
                        Text(verbatim: detail).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
                    }
                    HStack(spacing: 5) {
                        if step.state == .running || step.state == .starting { BotJobMark(state: .running) }
                        Text(verbatim: step.title.isEmpty ? activity.summary : step.title).font(.footnote)
                    }
                }
                .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                .multilineTextAlignment(.leading)
                Spacer(minLength: 4)
                if step.total > 1 { Text("\(step.id + 1) of \(step.total)").font(.footnote.monospacedDigit()) }
                arrow
            }
            .foregroundStyle(Theme.muted)
            .frame(minHeight: 48)
            .padding(.vertical, 5)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(verbatim: step.caption))
        .accessibilityValue(Text("\(step.id + 1) of \(step.total)"))
        .accessibilityHint("Delegated requests")
        .accessibilityIdentifier(reviewingRequest ? "berga.home.current" : requestID)
    }

    private func counters(_ jobs: Jobs) -> some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 20))
        return layout {
            Button { select(.inbox) } label: {
                HStack(spacing: 7) {
                    MexericaIcon("inbox", size: 17).foregroundStyle(Theme.heading)
                    if inboxCount > 0 { Text("\(inboxCount) waiting for you") } else { Text("Inbox") }
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityHint("Inbox")
            .accessibilityIdentifier("berga.home.inbox")
            Button {
                home.tasksView = .list
                home.unreadTasks = false
                select(.agent)
            } label: {
                HStack(spacing: 7) {
                    MexericaIcon("tasks", size: 17).foregroundStyle(Theme.heading)
                    if jobs.running > 0 { Text("\(jobs.running) active") }
                    else if jobs.pending > 0 { Text("\(jobs.pending) waiting") }
                    else if !jobs.uncertain, jobs.finished > 0 {
                        Text(jobs.finished, format: .number)
                        Text("Finished")
                    } else { Text("Tasks") }
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityHint("Tasks")
            .accessibilityIdentifier("berga.home.tasks")
        }
        .font(.footnote).foregroundStyle(Theme.muted).monospacedDigit()
        .contentTransition(.numericText())
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: inboxCount)
    }

    private var write: some View {
        Button {
            if let compose { compose() } else { open("") }
        } label: {
            HStack(spacing: 12) {
                MexericaIcon("pencil", size: 18).foregroundStyle(Theme.heading)
                Text("Chat with Berga").font(.body)
                Spacer(minLength: 0)
                arrow
            }
            .foregroundStyle(Theme.muted)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(minHeight: 48)
            .background(Theme.raised, in: Capsule())
            .overlay(Capsule().strokeBorder(Theme.outline))
            .shadow(color: Theme.hairline, radius: 4, y: 1)
            .contentShape(Capsule())
        }
        .disabled(!berga.enabled || berga.opening)
        .accessibilityIdentifier("berga.home.chat")
    }

    private func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        await berga.refresh()
    }

    private struct Jobs {
        var current: AgentConversation?
        var running = 0, pending = 0, finished = 0
        var uncertain = false

        @MainActor init(store: AgentStore, excluding chatId: String?) {
            guard store.phase == .loaded, !store.jobStatusUnavailable, store.search.isEmpty else {
                uncertain = true
                return
            }
            for job in store.work where !job.isProject && job.sessionId != chatId {
                switch store.jobState(job) {
                case .running:
                    running += 1
                    if current == nil { current = job }
                case .paused, .waiting: pending += 1
                case .finished: finished += 1
                case .unavailable: uncertain = true
                }
            }
        }
    }
}
