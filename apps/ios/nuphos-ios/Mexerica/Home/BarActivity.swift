import SwiftUI

/// Each destination reflects its own list. A blocked job and a running job may
/// coexist. Never infer "caught up" from an unavailable or stale snapshot.
struct BarActivity: Equatable {
    var waiting = 0
    var running = 0
    var paused = false
    var unknown = false

    mutating func include(_ state: BotJobState) {
        switch state {
        case .waiting: waiting += 1
        case .running: running += 1
        case .paused: paused = true
        case .unavailable: unknown = true
        case .finished: break
        }
    }

    var symbol: String? {
        if waiting > 0 { return "exclamationmark.circle.fill" }
        if unknown { return "questionmark.diamond.fill" }
        if paused { return "pause.circle.fill" }
        return nil
    }

    var description: String {
        var items: [String] = []
        if waiting > 0 { items.append(String(localized: "\(waiting) waiting")) }
        if running > 0 { items.append(String(localized: "\(running) working")) }
        if paused { items.append(String(localized: "Paused")) }
        if unknown { items.append(String(localized: "Status to confirm")) }
        return items.joined(separator: ", ")
    }
}

struct HomeActivity {
    var conversations = BarActivity()
    var projects = BarActivity()
    var tasks = BarActivity()

    @MainActor init(store: AgentStore, home: MexericaHome) {
        guard let team = store.selectedTeam?.id else { return }
        let rows = store.conversations.filter { $0.teamId == nil || $0.teamId == team }
        let owners = store.botOwners
        let work = ProjectWork(rows, state: store.jobState)
        let visible = Set(home.projects.teamId == team ? home.projects.projects.map(\.id) : [])
        for job in work.jobs {
            guard let state = work.states[job.sessionId] else { continue }
            tasks.include(state)
            if owners[job.sessionId] != nil { conversations.include(state) }
            if let project = job.mexericaProjectId, visible.contains(project) { projects.include(state) }
        }
        var seen = Set<String>()
        for source in [store.channels, store.bots, rows] {
            for row in source where row.isBot || row.isChannel {
                guard row.teamId == nil || row.teamId == team, seen.insert(row.sessionId).inserted else { continue }
                conversations.include(store.jobState(row))
            }
        }
    }
}

struct LiveBarIcon: View {
    let tab: MexericaBarTab
    let activity: BarActivity
    let selected: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scene
    @Environment(\.layoutDirection) private var direction

    var body: some View {
        tab.barSymbol(size: 18)
            .foregroundStyle(activity.running > 0 ? Theme.link : selected ? Theme.brandAccent : Theme.muted)
            .overlay(alignment: .topTrailing) {
                if let symbol = activity.symbol {
                    Image(systemName: symbol)
                        .font(.system(size: 11, weight: .bold))
                        .symbolRenderingMode(.palette)
                        .foregroundStyle(Theme.surface, activity.waiting > 0 ? Theme.attention : Theme.muted)
                        .background(Theme.surface, in: Circle())
                        .offset(x: direction == .rightToLeft ? -6 : 6, y: -4)
                } else if selected && activity.running == 0 && tab != .berga && tab != .you {
                    Image(systemName: "leaf.fill")
                        .font(.system(size: 7)).foregroundStyle(Theme.success)
                        .offset(x: direction == .rightToLeft ? -4 : 4, y: -4)
                }
            }
            .overlay(alignment: .bottom) {
                if activity.running > 0 {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.link)
                        .symbolEffect(.variableColor.iterative, options: .repeating,
                                      isActive: !reduceMotion && scene == .active)
                        .offset(y: 10)
                }
            }
            .accessibilityHidden(true)
    }
}
