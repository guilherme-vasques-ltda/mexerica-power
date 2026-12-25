import Foundation

@main enum ReplySuggestionsTests {
    static func main() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        precondition(ReplyAsks.answerable(id: "m", fromBot: true, sentAt: now.addingTimeInterval(-60), now: now) == "m")
        precondition(ReplyAsks.answerable(id: "m", fromBot: false, sentAt: now, now: now) == nil)
        precondition(ReplyAsks.answerable(id: "m", fromBot: true, sentAt: nil, now: now) == nil)
        precondition(ReplyAsks.answerable(id: "m", fromBot: true, sentAt: now.addingTimeInterval(-25 * 3600), now: now) == nil)

        var asks = ReplyAsks()
        precondition(asks.wait(for: "m1", now: now) == nil, "nothing is asked before the chat is loaded")
        asks.open(newest: "m1", now: now)
        precondition(asks.wait(for: "m1", now: now) == ReplyAsks.settle, "a chat just opened waits")
        asks.open(newest: "m2", now: now.addingTimeInterval(9))
        precondition(asks.wait(for: "m1", now: now.addingTimeInterval(5)) == 0)
        precondition(asks.wait(for: "m2", now: now.addingTimeInterval(0.1)) == 0, "what arrives in it is asked about at once")
        asks.answered("m2", with: ["Qual o prazo?"])
        precondition(asks.wait(for: "m2", now: now) == nil, "one question per message")
        precondition(asks.offer(for: "m2", working: true) == nil, "never shown while the Bot works")
        precondition(asks.offer(for: "m2", working: false) == ReplyOffer(messageId: "m2", options: ["Qual o prazo?"]))
        precondition(asks.offer(for: "m1", working: false) == nil && asks.offer(for: nil, working: false) == nil)
        asks.answered("m3", with: [])
        precondition(asks.offer(for: "m3", working: false) == nil)

        let decoder = JSONDecoder()
        let reply = try decoder.decode(ReplySuggestionsReply.self, from: Data(#"{"version":1,"messageId":"m2","suggestions":["a"," ","b","c","d"]}"#.utf8))
        precondition(reply.options(for: "m2") == ["a", "b", "c"])
        precondition(reply.options(for: "m1").isEmpty)
        let current = try decoder.decode(ReplySwitch.self, from: Data(#"{"version":1,"enabled":true,"ai":"unsupported"}"#.utf8))
        precondition(current.enabled && current.ai == .unsupported)
        precondition((try? decoder.decode(ReplySwitch.self, from: Data(#"{"version":1,"enabled":true,"ai":"other"}"#.utf8))) == nil)
        print("Suggested replies checks passed")
    }
}
