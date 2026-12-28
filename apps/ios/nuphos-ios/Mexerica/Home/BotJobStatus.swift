import SwiftUI

extension BotJobState {
    var title: LocalizedStringKey {
        switch self {
        case .waiting: "Waiting for you"
        case .running: "Working now"
        case .paused: "Paused"
        case .unavailable: "Status to confirm"
        case .finished: "Completed"
        }
    }

    var symbol: String {
        switch self {
        case .waiting: "questionmark.circle"
        case .running: "arrow.triangle.2.circlepath"
        case .paused: "pause.circle"
        case .unavailable: "questionmark.diamond"
        case .finished: "checkmark.circle"
        }
    }

    var color: Color {
        switch self {
        case .waiting: Theme.attention
        case .running: Theme.link
        case .paused, .unavailable: Theme.muted
        case .finished: Theme.success
        }
    }
}

/// One count per job, including nested jobs. The Bot itself isn't an extra job.
struct BotWorkSnapshot {
    var jobs: [AgentConversation] = []
    var counts: [BotJobState: Int] = [:]
    var firstActive: AgentConversation?
    var running: Int { counts[.running, default: 0] }
    var waiting: Int { counts[.waiting, default: 0] }

    init(botId: String?, store: AgentStore) {
        guard let botId else { return }
        jobs = store.jobs(forBot: botId)
        var priority = 0
        for job in jobs {
            let state = store.jobState(job)
            counts[state, default: 0] += 1
            if state.priority > priority {
                priority = state.priority
                firstActive = job
            }
        }
    }

    var activity: String? {
        if waiting > 0, running > 0 {
            return String(localized: "\(waiting) waiting for you") + " · " + String(localized: "\(running) working")
        }
        if waiting > 0 { return String(localized: "\(waiting) waiting for you") }
        if running > 0 { return String(localized: "\(running) working") }
        if counts[.paused, default: 0] > 0 { return String(localized: "Paused") }
        return nil
    }
}

/// Use words as well as color. Progress moves only while the server reports work.
struct BotJobMark: View {
    let state: BotJobState
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        Group {
            if state == .running && !reduceMotion {
                ProgressView().controlSize(.small).tint(state.color)
            } else {
                Image(systemName: state.symbol).foregroundStyle(state.color)
            }
        }
        .frame(width: 20, height: 20)
        .accessibilityLabel(Text(state.title))
    }
}
