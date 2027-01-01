import Foundation

/// How long the lists, and what an open chat shows beside its posts, wait before they are read
/// again. While the server says what changes, a quiet account is read only now and then; a change
/// is read at once, and closely for a while after it.
/// Without that stream, or while something runs, the lists are read as often as ever.
@MainActor
final class ListChanges {
    static let quick: Duration = .seconds(3)
    static let slow: Duration = .seconds(10)
    /// For what an agent is doing: read 12 s ago or more, it shows as reconnecting.
    static let runtime: Duration = .seconds(8)
    static let warm: Duration = .seconds(15)

    private(set) var connected = false
    private var changedAt = ContinuousClock.now
    /// Several reads may wait at once.
    private var rests: [UUID: Task<Void, Never>] = [:]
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
        for rest in rests.values { rest.cancel() }
    }

    /// Also called by a chat, which follows the stream itself.
    func heard(_ change: ChannelSession.TeamChange) {
        switch change {
        case .up: connected = true
        case .down: connected = false
        case .changed: break
        }
        touch()
    }

    func pause(quick: Duration = ListChanges.quick, slow: Duration = ListChanges.slow, busy: () -> Bool) async {
        try? await Task.sleep(for: quick)
        guard !Task.isCancelled, connected, !busy(), ContinuousClock.now - changedAt >= Self.warm else { return }
        let rest = Task { _ = try? await Task.sleep(for: slow - quick) }
        let id = UUID()
        rests[id] = rest
        await withTaskCancellationHandler { await rest.value } onCancel: { rest.cancel() }
        rests[id] = nil
    }
}
