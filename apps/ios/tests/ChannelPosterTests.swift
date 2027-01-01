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
        let quote = ana.mentionLabel(reference: true, among: [ana, omar])
        let call = omar.mentionLabel(reference: false, among: [ana, omar])
        let picks = ChannelAgent.mentions(in: quote + " " + call, agents: [ana, omar], picks: [:])
        check(picks[quote] == .init(id: "one", mode: "reference"), "Citation could wake a Bot")
        check(picks[call] == .init(id: "two", mode: "wake"), "Wrong homonym")
        check(ChannelAgent.mentions(in: quote, agents: [], picks: picks).count == 1, "Deleted call survived")
        check(ChannelAgent.mentions(in: "@Review", agents: [ana, omar], picks: picks).isEmpty, "Legacy text auto-selected a Bot")
        bareMentionNames()
        writtenRoles()
        print("Channel poster passed")
    }

    static func bareMentionNames() {
        let nina = ChannelAgent(sessionId: "agent-5aef2a", title: "Nina", ownerId: "1", mentionModes: true, ownerName: "Guilherme")
        let silva = ChannelAgent(sessionId: "silva", title: "Nina Silva", ownerId: "2", ownerName: "Ana")
        let other = ChannelAgent(sessionId: "agent-9b1c3d", title: "Nina", ownerId: "2", mentionModes: true, ownerName: "Ana")
        let twin = ChannelAgent(sessionId: "agent-0f0f0f", title: "Nina", ownerId: "1", mentionModes: true, ownerName: "Guilherme")
        let call = nina.mentionLabel(reference: false, among: [nina, silva])
        check(call == "@Nina", "A lone name shows a code: \(call)")
        check(nina.mentionLabel(reference: false, among: [nina, other]) == "@Nina (Guilherme)", "Two names do not show their owners")
        check(nina.mentionLabel(reference: false, among: [nina, twin]) == "@Nina (Guilherme · 5aef2a)", "One owner's two do not show a code")
        func woken(_ text: String, picks: [String: ChannelAgent.Mention] = [:], taken: [String] = []) -> [String] {
            ChannelAgent.mentions(in: text, agents: [nina, silva], picks: picks, taken: taken).values.map(\.id)
        }
        let picked = ["@Nina": ChannelAgent.Mention(id: nina.sessionId, mode: "wake")]
        check(woken("oi @Nina, veja") == [nina.sessionId], "A bare name is not read back")
        check(woken("oi @Nina Silva").isEmpty && woken("oi @Nina Silva", picks: picked).isEmpty, "@Nina was found inside @Nina Silva")
        check(woken("oi @Ninas").isEmpty && woken("oi @Ninas", picks: picked).isEmpty, "@Nina was found inside @Ninas")
        check(woken("ela disse “Nina” ontem").isEmpty, "A quoted word cited an agent")
        let quote = ["“Nina”": ChannelAgent.Mention(id: nina.sessionId, mode: "reference")]
        check(woken("veja “Nina”", picks: quote) == [nina.sessionId], "A picked citation was lost")
        check(woken("oi @Nina", taken: ["Nina"]).isEmpty, "A person's name woke an agent")
    }

    static func writtenRoles() {
        func row(_ role: String) -> AgentConversation? {
            try? JSONDecoder().decode(AgentConversation.self, from: Data("{\"sessionId\":\"bot\",\"role\":\(role)}".utf8))
        }
        check(row("\" Contas e prazos\\n\"")?.writtenRole == "Contas e prazos", "The written role is not read")
        check(row("7") != nil && row("7")?.writtenRole == nil && row("\"\"")?.writtenRole == nil, "A bad role costs the row")
    }
}
