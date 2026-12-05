import Foundation

/// The chat's side of the Mexerica message queue (MEP-162). Off unless the
/// server announces it: then a send during a turn waits in the queue, and
/// steering is the explicit "Send now" on a queued message.
extension ChatSession {
    /// A send while a turn runs steers it, unless the server runs the queue first.
    var steersOnSend: Bool { canSteer && !mexericaQueue.queueFirst }
}
