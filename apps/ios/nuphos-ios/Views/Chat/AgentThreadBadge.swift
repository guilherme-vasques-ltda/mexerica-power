// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Scoped to this transcript: repeated references share one read per refresh.
@Observable @MainActor
final class ReferencedAgents {
    struct Target: Equatable {
        let title: String?
        let runtime: String?
        let hasObservation: Bool
        let active: Bool
        let last: ChatMessage?
    }
    var details: [String: Target] = [:]
    var unavailable: Set<String> = []
    private var reading: Set<String> = []
    private var lastRead: [String: TimeInterval] = [:]

    func read(id: String, team: String, token: String) async {
        let key = "\(team)/\(id)"
        let now = ProcessInfo.processInfo.systemUptime
        guard !reading.contains(key), now - (lastRead[key] ?? -.infinity) >= 4 else { return }
        reading.insert(key)
        defer { reading.remove(key) }
        do {
            let detail = try await NuphosAPI.conversationDetail(token: token, teamId: team, sessionId: id, tail: 1, displayed: false)
            guard !Task.isCancelled else { return }
            let target = Target(title: detail.title, runtime: detail.agentRuntime, hasObservation: detail.runtimeState != nil,
                                active: detail.activeRun != nil, last: detail.messages.last)
            if details[key] != target { details[key] = target }
            if unavailable.contains(key) { unavailable.remove(key) }
            RuntimeObservations.forAccount(token).receive(detail.runtimeState, team: team, session: id, observedAt: now)
        } catch {
            guard !Task.isCancelled else { return }
            details[key] = nil
            unavailable.insert(key)
        }
        lastRead[key] = ProcessInfo.processInfo.systemUptime
    }
}

struct AgentThreadBadge: View {
    let reference: ThreadReference
    let teamId: String
    let agents: ReferencedAgents
    let onLink: (URL) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase

    private var key: String { "\(teamId)/\(reference.id)" }
    private var detail: ReferencedAgents.Target? { agents.details[key] }
    private var observation: RuntimeObservation? { store.observations.value(team: teamId, session: reference.id) }

    private var status: ThreadProgress {
        guard let detail else { return agents.unavailable.contains(key) ? .job(.unavailable) : .loading }
        let row = store.historyById[reference.id].flatMap { ($0.teamId ?? teamId) == teamId ? $0 : nil }
        let runtime = detail.hasObservation ? observation : nil
        let waiting = row?.isWaiting == true || (row?.inputRequests == nil && runtime?.awaitsPerson == true)
        let job = BotJobState(waiting: waiting, hasRun: detail.active, native: detail.runtime != "nuphos",
                              observation: runtime, fresh: true)
        return .target(job, last: detail.last)
    }

    var body: some View {
        let progress = status
        Button {
            if let url = SessionLink.url(teamId: teamId, sessionId: reference.id) { onLink(url) }
        } label: {
            ThreadLabel(title: detail?.title ?? reference.title, progress: progress,
                        context: progress == .job(.running) ? observation?.ownWords : nil) {
                AgentAvatar(agentId: reference.id, runtime: detail?.runtime, size: 30)
            }
        }
        .buttonStyle(.plain)
        .disabled(agents.unavailable.contains(key))
        .accessibilityIdentifier("chat.thread.\(reference.id)")
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                await agents.read(id: reference.id, team: teamId, token: store.token)
                // Idle targets can restart; keep visible observations within their freshness window.
                do { try await Task.sleep(for: .seconds(5)) } catch { return }
            }
        }
    }
}

/// No link until a real receipt arrives. Approvals stay in the normal tool row.
struct ThreadDeliveryRow: View {
    let part: ChatPart.ToolPart
    let live: Bool
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            ThreadLabel(title: part.input?["title"]?.stringValue, progress: .delivery(part, live: live), context: nil) {
                Image(systemName: "arrow.turn.up.right").foregroundStyle(Theme.muted).frame(width: 30)
            }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("chat.thread.delivery")
    }
}

private struct ThreadLabel<Icon: View>: View {
    let title: String?
    let progress: ThreadProgress
    let context: String?
    @ViewBuilder let icon: () -> Icon
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 10) {
            icon().accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: title.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Task"))
                    .font(Theme.Text.secondary.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(1)
                HStack(spacing: 5) {
                    switch progress {
                    case .job(let job):
                        BotJobMark(state: job).accessibilityHidden(true)
                        Text(job.title).foregroundStyle(job.color).layoutPriority(1)
                    case .failed: Text("Failed").foregroundStyle(Theme.danger)
                    case .stopped: Text("Stopped").foregroundStyle(Theme.muted)
                    case .pending: Text("Pending").foregroundStyle(Theme.muted)
                    case .loading, .starting, .sending:
                        if !reduceMotion { ProgressView().controlSize(.mini).tint(Theme.link).accessibilityHidden(true) }
                        if progress == .starting { Text("Starting…") }
                        else if progress == .sending { Text("Sending…") }
                        else { Text("Loading…") }
                    }
                    if let context, !context.isEmpty {
                        Text(verbatim: "· " + context).foregroundStyle(Theme.muted)
                    }
                }
                .font(Theme.Text.label)
                .lineLimit(1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: progress)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
