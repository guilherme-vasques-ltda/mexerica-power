import Foundation

extension AgentStore {
    /// Something here moves on without the server announcing each step.
    var listsBusy: Bool {
        if jobStatusUnavailable || phase != .loaded { return true }
        // The poll also waits for a computer still on its way.
        if RuntimeInstance.defaultPick(runtimes) == nil,
           !agentDevicesLoaded || agentDevices.contains(where: { ["creating", "connecting", "running"].contains($0.box?.state) }) { return true }
        let team = selectedTeam?.id ?? ""
        return [conversations, bots, channels].joined().contains { row in
            let observation = observations.value(team: row.teamId ?? team, session: row.sessionId)
            return observation?.executing == true || observation?.backgroundRunning == true
                || (observation == nil && row.activeRun != nil)
        }
    }
}
