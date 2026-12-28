import SwiftUI

private let bergaFace = "mexeriquinha-berga"

func waitingText(_ count: Int) -> String {
    count == 1
        ? String(localized: "1 request waiting for your decision")
        : String(localized: "\(count) requests waiting for your decision")
}

/// One tap opens the chat. Requests are a separate target so opening them never starts a conversation.
struct MexericaBergaRow: View {
    let berga: MexericaBergaStore
    var responding = false
    let open: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let activity = BergaStatus(berga: berga, responding: responding)
        HStack(spacing: 8) {
            Button(action: open) {
                ListRow(title: bergaName, busy: berga.opening) {
                    EmptyView()
                } avatar: {
                    Image(bergaFace).resizable().scaledToFit()
                } detail: {
                    activity
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                } accessory: {
                    EmptyView()
                }
            }
            .buttonStyle(.plain)
            .disabled(berga.opening)
            .accessibilityLabel(Text("Chat with Berga"))
            .accessibilityValue(Text(activity.summary))
            .accessibilityIdentifier("berga.row")
            if berga.waiting.hasDetails || berga.lastReadFailed { requests }
        }
    }

    private var requests: some View {
        let pending = berga.waiting.count
        return Button { berga.requestsOpen = true } label: {
            Group {
                if pending > 0 {
                    Text(pending > 99 ? "99+" : "\(pending)")
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(Theme.textInverse)
                        .padding(.horizontal, 7)
                        .frame(minWidth: 24, minHeight: 24)
                        .background(Theme.attention, in: Capsule())
                        .contentTransition(.numericText())
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: pending)
                } else {
                    Image(systemName: "list.bullet").foregroundStyle(Theme.muted)
                }
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pending > 0 ? Text(waitingText(pending)) : Text("Requests"))
        .accessibilityIdentifier(pending > 0 ? "berga.count" : "berga.orders")
    }
}

/// The same state in the Bots list and inside the conversation. The number in the
/// separate orange button always refers to decisions, never to running steps.
private struct BergaStatus: View {
    let berga: MexericaBergaStore
    let responding: Bool

    private var phase: BergaActivity.Phase { berga.phase(responding: responding) }

    var summary: String {
        let counts = berga.waiting.activity?.counts
        let running = counts?.running ?? 0
        let pending = counts?.pending ?? 0
        let state: String
        switch phase {
        case .loading: return String(localized: "Loading…")
        case .needsComputer: return String(localized: "Needs a computer to chat")
        case .responding: state = String(localized: "Answering…")
        case .working: state = String(localized: "\(running) working")
        case .starting: state = String(localized: "Starting")
        case .paused: state = String(localized: "Paused")
        case .waiting: return String(localized: "\(pending) waiting")
        case .idle: state = String(localized: "Idle")
        case .unknown:
            if !berga.lastReadFailed, berga.waiting.count > 0 { return waitingText(berga.waiting.count) }
            return String(localized: "Status to confirm")
        }
        if berga.lastReadFailed { return state }
        if pending > 0 { return state + " · " + String(localized: "\(pending) waiting") }
        if phase == .responding, running > 0 { return state + " · " + String(localized: "\(running) active") }
        return state
    }

    var body: some View {
        HStack(spacing: 6) {
            if phase == .working || phase == .responding || phase == .starting {
                TypingDots(size: 4, color: Theme.link).accessibilityHidden(true)
            }
            Text(summary).foregroundStyle(Theme.preview).monospacedDigit()
        }
    }
}

struct BergaChatActivity: View {
    let berga: MexericaBergaStore
    let responding: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let inspect = berga.waiting.hasDetails || berga.lastReadFailed
        Button { berga.requestsOpen = true } label: {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 3) {
                    BergaStatus(berga: berga, responding: responding)
                        .font(.subheadline.weight(.medium))
                    if !berga.lastReadFailed, let current = berga.waiting.activity?.current {
                        Text(verbatim: current.caption)
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
                Spacer(minLength: 0)
                if berga.waiting.count > 0 {
                    Text("Needs you: \(berga.waiting.count)")
                        .font(.footnote.weight(.medium)).foregroundStyle(Theme.attention)
                }
                if inspect { Image(systemName: "chevron.forward").font(.footnote).foregroundStyle(Theme.muted) }
            }
            .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
            .multilineTextAlignment(.leading)
            .padding(.vertical, 6)
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!inspect)
        .accessibilityHint(inspect ? Text("Delegated requests") : Text(""))
        .accessibilityIdentifier("berga.activity")
    }
}

struct BergaTotals: View {
    let counts: BergaActivity.Counts

    var body: some View {
        Section {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    total("Pending", counts.pending)
                    Spacer()
                    total("In progress", counts.running)
                    Spacer()
                    total("Completed", counts.completed)
                }
                VStack(alignment: .leading, spacing: 6) {
                    LabeledContent("Pending", value: counts.pending.formatted())
                    LabeledContent("In progress", value: counts.running.formatted())
                    LabeledContent("Completed", value: counts.completed.formatted())
                }
            }
            .accessibilityIdentifier("berga.totals")
            if counts.failed > 0 { LabeledContent("Failed", value: counts.failed.formatted()) }
            if counts.stopped > 0 { LabeledContent("Stopped", value: counts.stopped.formatted()) }
            if counts.uncertain > 0 { LabeledContent("Status to confirm", value: counts.uncertain.formatted()) }
        } header: {
            Text(verbatim: String(localized: "Steps") + " · " + String(localized: "Recent"))
        }
    }

    private func total(_ title: LocalizedStringKey, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(value.formatted()).font(.headline.monospacedDigit()).foregroundStyle(Theme.heading)
            Text(title).font(.footnote).foregroundStyle(Theme.muted)
        }
        .fixedSize()
        .accessibilityElement(children: .combine)
    }
}

struct BergaWorkRow: View {
    let work: BergaActivity.Work
    let berga: MexericaBergaStore
    let openSession: (String) -> Void

    var body: some View {
        if let request = berga.waiting.requests.first(where: { $0.id == work.id }) {
            BergaRequestCard(request: request, berga: berga, work: work, openSession: openSession)
        } else {
            DisclosureGroup {
                BergaSteps(work: work, openSession: openSession)
            } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(work.title.isEmpty ? String(localized: "Untitled") : work.title)
                        .font(.headline).foregroundStyle(Theme.heading)
                    let done = work.steps.count { $0.state == .done || $0.state == .ready }
                    Text(verbatim: String(localized: "Steps") + " · " + String(localized: "\(done) of \(work.steps.count)"))
                        .font(.footnote).foregroundStyle(Theme.muted)
                }
                .frame(minHeight: 44)
            }
            .accessibilityIdentifier("berga.request.\(work.id)")
        }
    }
}

struct BergaSteps: View {
    let work: BergaActivity.Work
    let openSession: (String) -> Void

    var body: some View {
        ForEach(work.steps) { step in
            if let id = step.sessionId {
                Button { openSession(id) } label: {
                    HStack {
                        label(step)
                        Image(systemName: "chevron.forward").foregroundStyle(Theme.muted).font(.footnote)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Open")
                .accessibilityIdentifier("berga.step.\(work.id).\(step.id)")
            } else {
                label(step)
            }
        }
    }

    private func label(_ step: BergaActivity.Step) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: step.caption)
                .font(.subheadline).foregroundStyle(Theme.heading)
                .multilineTextAlignment(.leading)
            HStack(spacing: 6) {
                if step.state == .starting || step.state == .running {
                    TypingDots(size: 4, color: Theme.link).accessibilityHidden(true)
                }
                Text(step.label).font(.footnote).foregroundStyle(Theme.preview)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }
}

private extension BergaActivity.Step {
    var caption: String {
        let name = title.isEmpty ? String(localized: "Untitled") : title
        return bot.map { $0 + " · " + name } ?? name
    }

    var label: LocalizedStringKey {
        switch state {
        case .pending: "Pending"
        case .starting: "Starting"
        case .running: "In progress"
        case .waiting: "Waiting"
        case .ready: "Ready to see"
        case .done: "Completed"
        case .blocked: "Needs attention"
        case .failed: "Failed"
        case .stopped, .skipped: "Stopped"
        case .paused: "Paused"
        case .unknown: "Status to confirm"
        }
    }
}
