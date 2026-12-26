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

        let original = ReplyScope(account: "a", teamId: "t", channelId: "c", revision: "r")
        asks.open(newest: "m2", scope: original, now: now)
        precondition(asks.wait(for: "m2", now: now) != nil)
        asks.answered("m2", with: ["first", "other"])
        precondition(asks.offer(for: "m2", working: false, scope: original)?.options.first == "first")
        for other in [
            ReplyScope(account: "other", teamId: "t", channelId: "c", revision: "r"),
            ReplyScope(account: "a", teamId: "other", channelId: "c", revision: "r"),
            ReplyScope(account: "a", teamId: "t", channelId: "other", revision: "r"),
            ReplyScope(account: "a", teamId: "t", channelId: "c", revision: "new"),
        ] {
            precondition(asks.offer(for: "m2", working: false, scope: other) == nil)
            var changed = asks
            changed.open(newest: "m2", scope: other, now: now)
            precondition(changed.wait(for: "m2", now: now) == ReplyAsks.settle)
        }
        asks.dismiss("m2")
        precondition(asks.offer(for: "m2", working: false, scope: original) == nil)
        precondition(asks.wait(for: "m2", now: now) == nil)
        let updated = ReplyScope(account: "a", teamId: "t", channelId: "c", revision: "new")
        asks.open(newest: "m2", scope: updated, now: now)
        precondition(asks.wait(for: "m2", now: now) == nil, "Changing preferences should not regenerate a dismissed reply")
        asks.answered("m2", with: ["late"])
        precondition(asks.offer(for: "m2", working: false, scope: updated) == nil)
        asks.open(newest: "m2", scope: ReplyScope(account: "a", teamId: "t", channelId: "other", revision: "new"), now: now)
        precondition(asks.wait(for: "m2", now: now) == ReplyAsks.settle)

        let decoder = JSONDecoder()
        let reply = try decoder.decode(ReplySuggestionsReply.self, from: Data(#"{"version":1,"messageId":"m2","suggestions":["a"," ","b","c","d"]}"#.utf8))
        precondition(reply.options(for: "m2") == ["a", "b", "c"])
        precondition(reply.options(for: "m1").isEmpty)
        let current = try decoder.decode(ReplySwitch.self, from: Data(#"{"version":1,"enabled":true,"ai":"unsupported"}"#.utf8))
        precondition(current.enabled && current.ai == .unsupported && current.preferences == nil)
        let custom = try decoder.decode(ReplySwitch.self, from: Data(#"""
        {"version":1,"enabled":true,"ai":"ready","revision":"r1",
         "models":[{"runtimeId":"a","model":"b","label":"My AI"}],
         "preferences":{"selection":{"runtimeId":"a","model":"b"},"prompt":"Uma frase.","personalize":false}}
        """#.utf8))
        precondition(custom.revision == "r1" && custom.models?.first?.label == "My AI")
        let preferences = custom.preferences!
        precondition(preferences.prompt == "Uma frase." && !preferences.personalize)
        precondition(preferences.selection == custom.models?.first?.selection)
        let style = preferences.changing(.style(true))
        precondition(style.selection == preferences.selection && style.prompt == preferences.prompt && style.personalize)
        let instructions = style.changing(.instructions(""))
        precondition(instructions.selection == preferences.selection && instructions.prompt.isEmpty && instructions.personalize)
        let automatic = instructions.changing(.model(nil))
        precondition(automatic.selection == nil && automatic.prompt.isEmpty && automatic.personalize)
        let data = try JSONEncoder().encode(automatic)
        let cleared = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        precondition(cleared["selection"] is NSNull && cleared["decision"] == nil)
        let modern = try decoder.decode(ReplySwitch.self, from: Data(#"""
        {"version":1,"enabled":true,"ai":"ready","revision":"v2",
         "models":[{"runtimeId":"key","model":"text","label":"Text"}],
         "decisionModels":[{"runtimeId":"key","model":"text","label":"Duplicate"},
                           {"runtimeId":"key","model":"fast","label":"Judge"}],
         "preferences":{"selection":null,"decision":{"mode":"off"},"prompt":"","personalize":true}}
        """#.utf8))
        let sameChat = modern.preferences!
        precondition(sameChat.selection == nil && sameChat.decision == .off)
        precondition(modern.models?.count == 1 && modern.decisionOptions.map(\.model) == ["text", "fast"])
        let judge = ReplySelection(runtimeId: "key", model: "fast")
        let text = ReplySelection(runtimeId: "key", model: "text")
        let fixed = sameChat.changing(.decision(.model(judge))).changing(.model(text))
        let edited = fixed.changing(.style(false)).changing(.instructions("Concise"))
        precondition(edited.selection == text && edited.decision == .model(judge))
        precondition(edited.changing(.model(nil)).decision == .model(judge))
        precondition(edited.changing(.decision(.chat)).selection == text)
        for (value, expected) in [
            (edited, ["mode": "model", "runtimeId": "key", "model": "fast"]),
            (edited.changing(.decision(.chat)), ["mode": "chat"]),
            (edited.changing(.decision(.off)), ["mode": "off"]),
        ] {
            let bytes = try JSONEncoder().encode(value)
            let payload = try JSONSerialization.jsonObject(with: bytes) as! [String: Any]
            precondition(payload["decision"] as? [String: String] == expected)
            let roundTrip = try decoder.decode(ReplyPreferences.self, from: bytes)
            precondition(roundTrip == value)
        }
        precondition((try? decoder.decode(ReplyDecision.self, from: Data(#"{"mode":"model"}"#.utf8))) == nil)
        precondition((try? decoder.decode(ReplyDecision.self, from: Data(#"{"mode":"other"}"#.utf8))) == nil)
        let decoded = try decoder.decode(ReplyPreferences.self, from: data)
        precondition(decoded == automatic)
        precondition((try? decoder.decode(ReplySwitch.self, from: Data(#"{"version":1,"enabled":true,"ai":"other"}"#.utf8))) == nil)
        print("Suggested replies checks passed")
    }
}
