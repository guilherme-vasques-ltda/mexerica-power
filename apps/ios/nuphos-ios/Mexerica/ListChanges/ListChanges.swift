import Foundation

/// How long the lists wait before they are read again. While the server says what changes, a quiet
/// account is read only now and then; a change is read at once, and closely for a while after it.
/// Without that stream, or while something runs, the lists are read as often as ever.
@MainActor
final class ListChanges {
    static let quick: Duration = .seconds(3)
    static let slow: Duration = .seconds(10)
    static let warm: Duration = .seconds(15)

    private(set) var connected = false
    private var changedAt = ContinuousClock.now
    private var rest: Task<Void, Never>?
    private var following: (key: String, task: Task<Void, Never>)?

    deinit { following?.task.cancel() }

    /// Follows one team at a time; asked again for the same one, it goes on.
    func follow(token: String, teamId: String) {
        let key = "\(token)/\(teamId)"
        guard following?.key != key else { return }
        stop()
        // Two missed 5 s heartbeats: on a dead stream a change would wait for the slow read.
        let task = Task { [weak self] in
            await ChannelSession.followChanges(token: token, teamId: teamId, idleTimeout: .seconds(8)) { change in
                guard !Task.isCancelled else { return }
                self?.heard(change)
            }
        }
        following = (key, task)
    }

    func stop() {
        following?.task.cancel()
        following = nil
        connected = false
    }

    /// Something may have changed, here or while the app was away.
    func touch() {
        changedAt = .now
        rest?.cancel()
    }

    private func heard(_ change: ChannelSession.TeamChange) {
        switch change {
        case .up: connected = true
        case .down: connected = false
        case .changed: break
        }
        touch()
    }

    func pause(busy: () -> Bool) async {
        try? await Task.sleep(for: Self.quick)
        guard !Task.isCancelled, connected, !busy(), ContinuousClock.now - changedAt >= Self.warm else { return }
        let rest = Task { _ = try? await Task.sleep(for: Self.slow - Self.quick) }
        self.rest = rest
        await withTaskCancellationHandler { await rest.value } onCancel: { rest.cancel() }
        self.rest = nil
    }
}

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
