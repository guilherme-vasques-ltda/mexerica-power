import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// A conversation as the server holds it: rewound to "a1" or whole.
private final class Server {
    var messages = ["u1", "a1", "u2", "a2"]
    var sent: [RewindChange] = []
    var refuse: (any Error)?
    var reads = 0
    var working = false

    func rewinder(chat: Bool = false) -> Rewinder {
        Rewinder(chat: chat, lastMessageId: { self.messages.last }, working: { self.working },
                 send: { self.sent.append($0); if let refuse = self.refuse { throw refuse } }, reread: { self.reads += 1 })
    }
}

private let cut = #"{"id":"r1","messageId":"a1","at":"2026-12-23T10:00:00.000Z","hidden":2}"#

/// MEP-1851: who may rewind, what is asked first, what goes to the server and why it refuses.
@main
enum RewindTests {
    static func main() async throws {
        let rewind = try JSONDecoder().decode(ConversationRewind.self, from: Data(cut.utf8))
        check(rewind.date == Date(timeIntervalSince1970: 1_798_020_000), "The time of the cut does not parse")
        check(rewind.hidden == 2 && rewind.messageId == "a1", "The cut does not decode")

        // The same requests as Desktop.
        check(RewindChange.to(messageId: "a1").request == ("rewind", "messageId", "a1"), "Rewind asks for something else")
        check(RewindChange.undo(rewindId: "r1").request == ("rewind/undo", "rewindId", "r1"), "Undo asks for something else")

        // Offered on an earlier reply, only where the server announces it and the viewer may write.
        let server = Server()
        let rewinder = server.rewinder()
        check(!rewinder.offers("a1"), "Offered before any read")
        rewinder.follow(canRewind: nil, readOnly: false, rewinds: nil)
        check(!rewinder.offers("a1"), "Offered on an older server")
        rewinder.follow(canRewind: true, readOnly: true, rewinds: nil)
        check(!rewinder.offers("a1"), "Offered to someone who only reads")
        rewinder.follow(canRewind: true, readOnly: false, rewinds: nil)
        check(rewinder.offers("a1") && !rewinder.offers("a2"), "Not offered on the earlier reply only")

        // While the Bot works, nothing is asked.
        server.working = true
        rewinder.ask("a1")
        check(rewinder.busy && rewinder.asking == nil, "Asked while the Bot works")
        server.working = false

        // Asked first, then made once, then read again.
        rewinder.ask("a1")
        check(rewinder.asking == .to(messageId: "a1") && server.sent.isEmpty, "Changed before the confirmation")
        await rewinder.run(.to(messageId: "a1"))
        check(server.sent == [.to(messageId: "a1")] && server.reads == 1, "The rewind was not made once and read again")
        check(rewinder.asking == nil && !rewinder.busy && rewinder.refusal == nil, "Left busy after the rewind")

        // A cut made here or on another device is told apart from an ordinary read.
        check(rewinder.differs(from: [rewind]), "A new cut goes unnoticed")
        check(rewinder.follow(canRewind: true, readOnly: false, rewinds: [rewind]), "A new cut goes unnoticed")
        check(!rewinder.follow(canRewind: true, readOnly: false, rewinds: [rewind]), "The same cut counts as new")
        check(rewinder.after("a1") == [rewind] && rewinder.after("a2").isEmpty, "The cut shows under another reply")

        // Undo goes at once when nothing was said since, and asks otherwise.
        server.messages = ["u1", "a1"]
        check(rewinder.undo(rewind) == .undo(rewindId: "r1") && rewinder.asking == nil, "Undo asks with nothing to lose")
        server.messages = ["u1", "a1", "u3"]
        check(rewinder.undo(rewind) == nil && rewinder.asking == .undo(rewindId: "r1"), "Undo does not ask")
        rewinder.asking = nil

        // Each refusal in its own words, never the server's.
        let general = RewindRefused(code: nil).reason
        for code in ["decision_pending", "conversation_busy", "rewind_mixed", "rewind_inside_reply", "rewind_changed"] {
            check(RewindRefused(code: code).reason != general, "\(code) has no words of its own")
        }
        check(RewindRefused(code: "runtime_moving").reason == RewindRefused(code: "conversation_busy").reason, "A move reads as something else")
        for code in ["rewind_not_found", "message_not_found"] {
            check(RewindRefused(code: code).reason == RewindRefused(code: "rewind_changed").reason, "\(code) reads as something else")
        }
        check(RewindRefused(code: "something_new").reason == general, "An unknown code has no words")
        server.refuse = RewindRefused(code: "rewind_mixed")
        await rewinder.run(.undo(rewindId: "r1"))
        check(rewinder.refusal == .init(change: .undo(rewindId: "r1"), reason: RewindRefused(code: "rewind_mixed").reason), "The refusal is not shown")
        check(server.reads == 2 && !rewinder.busy, "A refusal leaves the conversation unread")
        server.refuse = URLError(.notConnectedToInternet)
        await rewinder.run(.undo(rewindId: "r1"))
        check(rewinder.refusal?.reason == general, "No connection reads as something else")
        print("rewind tests passed")
    }
}
