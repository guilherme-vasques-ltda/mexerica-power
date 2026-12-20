import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func bot(_ name: String, _ state: CarPlayBot.State = .idle, team: String = "t1") -> CarPlayBot {
    CarPlayBot(teamId: team, botId: "bot-\(name)", name: name, state: state)
}

private extension CarPlayBot {
    var asRow: CarPlayRow { CarPlayRow(target: .bot(teamId: teamId, botId: botId), title: name, detail: nil) }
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

        // A row calls only for the sign-in its list was made for, while it is still the iPhone's.
        let ana = CarPlaySignIn(token: "tok-a", userID: "ana", teamId: "t1")
        let row = list.bots[0], bergaRow = list.main[0]
        check(CarPlayGate.mayCall(row, listed: ana, active: ana) && CarPlayGate.mayCall(bergaRow, listed: ana, active: ana), "the listed sign-in, still active, calls")
        check(!CarPlayGate.mayCall(row, listed: ana, active: CarPlaySignIn(token: "tok-b", userID: "bia", teamId: "t1")), "the iPhone changed account: the old list calls nobody")
        check(!CarPlayGate.mayCall(row, listed: ana, active: CarPlaySignIn(token: "tok-a2", userID: "ana", teamId: "t1")), "the same person on another sign-in is another sign-in")
        check(!CarPlayGate.mayCall(row, listed: ana, active: CarPlaySignIn(token: "tok-a", userID: "ana", teamId: "t2")), "the team changed: the old rows call nobody")
        check(!CarPlayGate.mayCall(row, listed: ana, active: nil), "signed out, or AI sharing taken back: no call")
        check(!CarPlayGate.mayCall(row, listed: nil, active: ana), "no list was made for anybody: no call")
        check(!CarPlayGate.mayCall(bot("Far", team: "t2").asRow, listed: ana, active: ana), "a row of another team is never called")
        check(!CarPlayGate.mayCall(row, listed: CarPlaySignIn(token: "tok-a", userID: "ana", teamId: nil), active: CarPlaySignIn(token: "tok-a", userID: "ana", teamId: nil)), "no team, no call")
        // A call that is open ends when its sign-in is no longer the active one.
        check(CarPlayGate.holds(ana, active: ana), "the call goes on while its sign-in is the active one")
        check(!CarPlayGate.holds(ana, active: nil) && !CarPlayGate.holds(ana, active: CarPlaySignIn(token: "tok-b", userID: "bia", teamId: "t1")), "it ends on a sign out or another account")

        // The microphone opens only with the voice screen, and its button to end the call, really shown.
        check(CarPlayGate.mayOpenAudio(presented: true, connected: true, sameCall: true), "shown, connected and the same call: it starts")
        check(!CarPlayGate.mayOpenAudio(presented: false, connected: true, sameCall: true), "the car refused the screen: no call")
        check(!CarPlayGate.mayOpenAudio(presented: nil, connected: true, sameCall: true), "showing the screen failed: no call")
        check(!CarPlayGate.mayOpenAudio(presented: true, connected: false, sameCall: true), "the car went away meanwhile: no call")
        check(!CarPlayGate.mayOpenAudio(presented: true, connected: true, sameCall: false), "the call was closed or replaced meanwhile: no call")

        let phoneRoute = CarPlayAudioRoute(inputs: ["phone"], outputs: ["phone"])
        let pendingCar = CarPlayAudioRoute(inputs: ["phone"], outputs: ["car"])
        let carRoute = CarPlayAudioRoute(inputs: ["car"], outputs: ["car"])
        let noInput = CarPlayAudioRoute(inputs: [], outputs: ["car"])
        check(phoneRoute.waitForOutputBeforeSelection(car: "car", inputOffered: false), "wait for car output before reading options again")
        check(!phoneRoute.waitForOutputBeforeSelection(car: "car", inputOffered: true), "an offered car input can be preferred right away")
        check(pendingCar.shouldPreferInput(car: "car", inputOffered: true), "prefer the offered car mic when not selected")
        check(!carRoute.shouldPreferInput(car: "car", inputOffered: true), "do not reselect an active car mic")
        check(!phoneRoute.canStart(car: "car", requiresCarInput: false), "never open audio on the phone route")
        check(!noInput.canStart(car: "car", requiresCarInput: false), "wait for an actual input")
        check(!pendingCar.canStart(car: "car", requiresCarInput: true), "wait until the preferred input becomes active")
        check(pendingCar.canStart(car: "car", requiresCarInput: false), "keep the system input if the car does not offer one")
        check(carRoute.canStart(car: "car", requiresCarInput: true), "start after both directions settled")
        check(CarPlayAudioRoute<String>.readiness(matches: false, beforeDeadline: true) == .wait, "a pending preference still has time to settle")
        check(CarPlayAudioRoute<String>.readiness(matches: false, beforeDeadline: false) == .unavailable, "an unsettled route never starts after the deadline")
        check(CarPlayAudioRoute<String>.readiness(matches: true, beforeDeadline: true) == .ready, "a settled route has no delay")
        check(carRoute.action(on: carRoute, engineRunning: true, sameInputFormat: true, mayResume: true, voiceQueued: false) == .keep,
              "an unchanged notification does not end the call")
        check(carRoute.action(on: phoneRoute, engineRunning: false, sameInputFormat: true, mayResume: true, voiceQueued: false) == .route,
              "loss of the car output ends the call instead of restarting")
        check(carRoute.action(on: pendingCar, engineRunning: true, sameInputFormat: true, mayResume: true, voiceQueued: false) == .route,
              "changing the input does not reopen the tap")
        check(carRoute.action(on: carRoute, engineRunning: false, sameInputFormat: true, mayResume: true, voiceQueued: false) == .resume,
              "resume once on the same stable route and format with no voice queued")
        check(carRoute.action(on: carRoute, engineRunning: false, sameInputFormat: true, mayResume: false, voiceQueued: false) == .configuration,
              "an interrupted or already restarted session does not restart")
        check(carRoute.action(on: carRoute, engineRunning: false, sameInputFormat: true, mayResume: true, voiceQueued: true) == .configuration,
              "queued voice is not replayed")
        check(carRoute.action(on: carRoute, engineRunning: false, sameInputFormat: false, mayResume: true, voiceQueued: false) == .format,
              "a new format never reuses the converter")
        var audio = CarPlayAudioValidity()
        check(audio.start(), "a ready session can start")
        audio.stop()
        check(!audio.start() && !audio.invalidate(), "a closed session cannot reopen or be invalidated again")
        var preparing = CarPlayAudioValidity()
        check(preparing.invalidate(), "an interruption invalidates even before running")
        check(!preparing.start() && !preparing.running && !preparing.valid, "a late route cannot start audio after interruption")
        check(!preparing.invalidate(), "duplicate interruption does not schedule another close")

        // Berga is called only on version 1, in an offer read for this call.
        let asked = Date()
        check(CarPlayGate.bergaOffered(1, readAt: asked.addingTimeInterval(0.2), asked: asked), "offered now: called")
        check(!CarPlayGate.bergaOffered(nil, readAt: asked.addingTimeInterval(0.2), asked: asked), "a server that does not offer it")
        check(!CarPlayGate.bergaOffered(2, readAt: asked.addingTimeInterval(0.2), asked: asked) && !CarPlayGate.bergaOffered(0, readAt: asked.addingTimeInterval(0.2), asked: asked), "another version is not this one")
        check(!CarPlayGate.bergaOffered(1, readAt: asked.addingTimeInterval(-60), asked: asked), "an offer kept from before, the new read having failed")
        check(!CarPlayGate.bergaOffered(1, readAt: nil, asked: asked), "an offer never read")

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
            ("unreachable", .offline), ("dropped", .offline), ("provider", .provider), ("voice_provider_unreachable", .provider),
            ("protocol", .unavailable), ("voice_relay_upgrade", .unavailable), ("a-code-of-tomorrow", .unavailable),
        ]
        for (code, failure) in failures { check(CarPlayFailure(code: code) == failure, "\(code) reads \(failure)") }
        check(CarPlayFailure(code: nil, status: 401) == .signedOut, "an HTTP 401 is not an offline failure")

        // What the car shows never tells the driver to use the iPhone, and never names a setting, a provider or a key.
        let all: [CarPlayFailure] = [.signedOut, .offline, .notSetUp, .microphone, .callActive, .busy, .unavailable, .consent, .noComputer, .provider]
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
        let languages = ["es", "fr", "id", "ja", "ko", "pt-BR", "th", "zh-Hans", "zh-Hant",
                         "hi", "pt-PT", "it", "bn", "ru", "ur", "gn", "es-AR", "de", "pl", "uk"]
        let keys = all.map(\.words) + CarPlayVoiceState.allCases.map(\.title)
            + [CarPlayWords.mainSection, CarPlayWords.botsSection, CarPlayWords.end, CarPlayWords.back, CarPlayWords.ok,
               "1 waiting for you", "%lld waiting for you", "Waiting for you", "Working", "No Bots yet"]
        for key in keys {
            let translations = (strings[key] as? [String: Any])?["localizations"] as? [String: Any] ?? [:]
            for language in languages {
                let value = ((translations[language] as? [String: Any])?["stringUnit"] as? [String: Any])?["value"] as? String
                check(value?.isEmpty == false, "\"\(key)\" is translated into \(language)")
                if key == CarPlayFailure.provider.words {
                    check(value?.count ?? 0 <= 40, "the call-ended alert is short enough in \(language)")
                }
            }
        }
        print("CarPlay model tests passed")
    }
}
