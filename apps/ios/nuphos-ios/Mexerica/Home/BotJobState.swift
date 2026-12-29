import Foundation

/// A delegated job can outlive the turn that announced it. Prefer the current
/// observation over the older activeRun on the list row.
enum BotJobState: Hashable, CaseIterable {
    case waiting, running, paused, unavailable, finished

    var priority: Int {
        switch self {
        case .waiting: 4
        case .running: 3
        case .paused: 2
        case .unavailable: 1
        case .finished: 0
        }
    }

    init(waiting: Bool, hasRun: Bool, native: Bool, observation: RuntimeObservation?, fresh: Bool) {
        if !fresh { self = .unavailable }
        else if waiting { self = .waiting }
        else if observation?.paused == true { self = .paused }
        else if observation?.turnActive == true || observation?.backgroundRunning == true { self = .running }
        else if observation == nil && hasRun { self = .running }
        else if native && observation?.unavailable != false { self = .unavailable }
        else { self = .finished }
    }
}

extension AgentStore {
    func jobState(_ row: AgentConversation) -> BotJobState {
        let team = row.teamId ?? selectedTeam?.id ?? ""
        let observation = observations.value(team: team, session: row.sessionId)
        // An explicit list of requests knows about snoozes. Earlier servers
        // sometimes send just the waiting runtime observation.
        let waiting = row.isWaiting || (row.inputRequests == nil && observation?.awaitsPerson == true)
        return BotJobState(waiting: waiting, hasRun: row.activeRun != nil, native: row.isNativeRuntime,
                           observation: observation, fresh: !jobStatusUnavailable && team == selectedTeam?.id)
    }
}
