import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func bot(_ name: String, _ state: CarPlayBot.State = .idle, team: String = "t1") -> CarPlayBot {
    CarPlayBot(teamId: team, botId: "bot-\(name)", name: name, state: state)
}

/// What the car shows: Berga first, the Bots within the car's limit, five voice states, and a few
/// words when a call fails. Made-up Bots only.
@main
enum CarPlayModelTests {
    static func main() throws {
        // The list: Berga is the main row, with a count only when something waits.
        let list = CarPlayList(teamId: "t1", berga: 2, bots: [bot("Finance", .working), bot("Support", .waiting), bot("Calendar")])
        check(list.main == [CarPlayRow(target: .berga(teamId: "t1"), title: "Berga", detail: "2 waiting for you")], "Berga leads, with its count")
        check(list.bots.map(\.title) == ["Support", "Finance", "Calendar"], "a Bot that waits comes first, then one at work")
        check(list.bots.map(\.detail) == ["Waiting for you", "Working", nil], "a Bot shows its state, and nothing when idle")
        check(list.bots.first?.target == .bot(teamId: "t1", botId: "bot-Support"), "a row calls the Bot's own conversation")
        check(CarPlayList(teamId: "t1", berga: 1, bots: []).main.first?.detail == "1 waiting for you", "one thing waits")
        check(CarPlayList(teamId: "t1", berga: 0, bots: []).main.first?.detail == nil, "nothing waits: Berga alone, no count")
        check(CarPlayList(teamId: "t1", berga: nil, bots: [bot("Finance")]).main.isEmpty, "a server without Berga lists the Bots only")

        // Twelve rows in all, Berga included, and never a Bot of another team or one without a name.
        let many = (1...20).map { bot("Bot \($0)") }
        let full = CarPlayList(teamId: "t1", berga: 0, bots: many)
        check(full.main.count + full.bots.count == 12 && full.bots.count == 11, "twelve rows with Berga")
        check(CarPlayList(teamId: "t1", berga: nil, bots: many).bots.count == 12, "twelve rows without Berga")
        check(CarPlayList(teamId: "t1", berga: 0, bots: many, limit: 1).bots.isEmpty, "a limit of one leaves Berga alone")
        check(CarPlayList(teamId: "t1", berga: 3, bots: many, limit: 0).isEmpty, "no room, no rows")
        check(CarPlayList(teamId: "t1", berga: nil, bots: [bot("Other", team: "t2"), bot("")]).isEmpty, "another team's Bot and a nameless one are left out")
        check(CarPlayList(teamId: nil, berga: 2, bots: many).isEmpty, "no team, nothing to call")
        check(CarPlayList().isEmpty, "signed out lists nothing")

        // The voice screen has five states, each with words.
        check(CarPlayVoiceState.allCases.count == 5, "five states, the most the voice screen takes")
        check(Set(CarPlayVoiceState.allCases.map(\.rawValue)).count == 5 && CarPlayVoiceState.allCases.allSatisfy { !$0.title.isEmpty }, "each state has its own id and title")

        // An end that is not a failure shows nothing.
        for code in [nil, "hangup", "goodbye", "silence", "limit", "connection"] as [String?] {
            check(CarPlayFailure(code: code) == nil, "\(code ?? "nil") is not a failure")
        }
        // The server's refusals and reasons, by code.
        let failures: [(String, CarPlayFailure)] = [
            ("voice_key_missing", .notSetUp), ("voice_key_invalid", .notSetUp), ("key", .notSetUp), ("voice_no_realtime_model", .notSetUp),
            ("microphone", .microphone), ("audio", .microphone), ("voice_call_active", .callActive),
            ("voice_relay_busy", .busy), ("busy", .busy), ("server", .busy), ("voice_calls_limited", .busy),
            ("not_found", .unavailable), ("voice_insecure_server", .unavailable), ("upgrade_required", .unavailable), ("voice_engine_closed", .unavailable),
            ("ai_consent_required", .consent), ("consent", .consent), ("voice_gemini_terms_required", .consent),
            ("unreachable", .offline), ("dropped", .offline), ("provider", .offline), ("a-code-of-tomorrow", .offline),
        ]
        for (code, failure) in failures { check(CarPlayFailure(code: code) == failure, "\(code) reads \(failure)") }

        // What the car shows never tells the driver to use the iPhone, and never names a setting, a provider or a key.
        let all: [CarPlayFailure] = [.signedOut, .offline, .notSetUp, .microphone, .callActive, .busy, .unavailable, .consent, .noComputer]
        let shown = all.map(\.words) + CarPlayVoiceState.allCases.map(\.title)
            + [CarPlayWords.mainSection, CarPlayWords.botsSection, CarPlayWords.end, CarPlayWords.back, CarPlayWords.ok, CarPlayWords.waiting(3)]
        for words in shown {
            check(!words.isEmpty && words.count <= 40, "\"\(words)\" is short enough for the car")
            for hidden in ["iphone", "your phone", "the phone", "settings", "account >", "openai", "google", "gemini", "key", "nuphos", "composio", "engine", "runtime"] {
                check(!words.lowercased().contains(hidden), "\"\(words)\" never says \(hidden)")
            }
        }

        // Every word the car shows is translated into every language of the app.
        guard CommandLine.arguments.count > 1 else { return print("CarPlay model tests passed (strings not checked)") }
        let catalog = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as? [String: Any]
        let strings = catalog?["strings"] as? [String: Any] ?? [:]
        let languages = ["es", "fr", "id", "ja", "ko", "pt-BR", "th", "zh-Hans", "zh-Hant"]
        let keys = all.map(\.words) + CarPlayVoiceState.allCases.map(\.title)
            + [CarPlayWords.mainSection, CarPlayWords.botsSection, CarPlayWords.end, CarPlayWords.back, CarPlayWords.ok,
               "1 waiting for you", "%lld waiting for you", "Waiting for you", "Working", "No Bots yet"]
        for key in keys {
            let translations = (strings[key] as? [String: Any])?["localizations"] as? [String: Any] ?? [:]
            for language in languages {
                let value = ((translations[language] as? [String: Any])?["stringUnit"] as? [String: Any])?["value"] as? String
                check(value?.isEmpty == false, "\"\(key)\" is translated into \(language)")
            }
        }
        print("CarPlay model tests passed")
    }
}
