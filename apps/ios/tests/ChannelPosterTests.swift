// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// A post's poster is its `sender.id`, even when a Task wrote it in its Bot's name
/// and `sourceSessionId` names the Task.
@main
enum ChannelPosterTests {
    static func main() {
        var message = ChatMessage(id: "m1", role: .user, parts: [.text(.init(text: "Done", state: .done))], createdAt: nil)
        message.metadata = .object([
            "version": .number(1), "sentAt": .string("2026-11-03T09:00:00.000Z"), "sourceSessionId": .string("task-under-ada"),
            "sender": .object(["type": .string("agent"), "id": .string("ada"), "displayName": .string("Ada")]),
        ])
        let post = ChannelPost(message)
        check(post?.senderId == "ada", "A Task's post in its Bot's name is not the Bot's: \(post?.senderId ?? "no post")")
        let ana = ChannelAgent(sessionId: "one", title: "Review", ownerId: "1", mentionModes: true, ownerName: "Ana")
        let omar = ChannelAgent(sessionId: "two", title: "Review", ownerId: "2", mentionModes: true, ownerName: "Omar")
        let quote = ana.mentionLabel(reference: true)
        let call = omar.mentionLabel(reference: false)
        let picks = ChannelAgent.mentions(in: quote + " " + call, agents: [ana, omar], picks: [:])
        check(picks[quote] == .init(id: "one", mode: "reference"), "Citation could wake a Bot")
        check(picks[call] == .init(id: "two", mode: "wake"), "Wrong homonym")
        check(ChannelAgent.mentions(in: quote, agents: [], picks: picks).count == 1, "Deleted call survived")
        check(ChannelAgent.mentions(in: "@Review", agents: [ana, omar], picks: picks).isEmpty, "Legacy text auto-selected a Bot")
        print("Channel poster passed")
    }
}
