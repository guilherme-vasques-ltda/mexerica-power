import Foundation

/// The chat's side of the Mexerica message queue (MEP-162). Off unless the
/// server announces it: then a send during a turn waits in the queue, and
/// steering is the explicit "Send now" on a queued message.
extension ChatSession {
    /// A send while a turn runs steers it, unless the server runs the queue first.
    var steersOnSend: Bool { canSteer && !mexericaQueue.queueFirst }

    /// This person's waiting messages as the strip shows them, a reorder on its way included.
    var queuedInOrder: [AgentChatAPI.QueuedMessage] { mexericaQueue.arranged(serverQueued) }

    var canReorderQueue: Bool { mexericaQueue.capabilities.queueReorder && !readOnly && serverQueued.count > 1 }

    /// Moves a waiting message to `target`'s place; the server answers the order it keeps.
    func moveQueued(_ id: String, to target: String) async {
        var ids = queuedInOrder.map(\.id)
        guard canReorderQueue, id != target, let from = ids.firstIndex(of: id), let to = ids.firstIndex(of: target) else { return }
        ids.remove(at: from)
        ids.insert(id, at: to)
        await mexericaQueue.reorder(ids)
        await refreshQueue()
    }

    /// One place up (-1) or down (+1), for VoiceOver.
    func moveQueued(_ id: String, by offset: Int) async {
        let ids = queuedInOrder.map(\.id)
        guard let index = ids.firstIndex(of: id), ids.indices.contains(index + offset) else { return }
        await moveQueued(id, to: ids[index + offset])
    }

    /// Steers a waiting message only when the app holds all of it.
    func sendNow(_ id: String) async {
        guard let item = serverQueued.first(where: { $0.id == id }), mexericaQueue.canSendNow(item) else { return }
        await steerQueued(id)
    }
}
