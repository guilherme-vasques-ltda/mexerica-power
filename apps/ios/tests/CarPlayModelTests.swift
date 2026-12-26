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
        check(list.main == [CarPlayRow(target: .berga(teamId: "t1"), title: "Berga", detail: "2 waiting for you", face: .berga, mark: .waiting)], "Berga leads, with its count")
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
        check(CarPlayList(teamId: "t1", berga: 3, bots: many, limit: 0) == CarPlayList(), "no room, no rows")
        check(CarPlayList(teamId: "t1", berga: nil, bots: [bot("Other", team: "t2"), bot("")]) == CarPlayList(), "another team's Bot and a nameless one are left out")
        check(CarPlayList(teamId: nil, berga: 2, bots: many) == CarPlayList(), "no team, nothing to call")
        check(CarPlayList().main.isEmpty && CarPlayList().bots.isEmpty, "signed out lists nothing")

        checkBoard()
        checkAsk()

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

        // What waits is opened only where the server reads it in a call; every other row opens as before.
        for kind in [CarPlayAsk.Kind.approval, .question] {
            let waits = CarPlayRow(target: .waiting(teamId: "t1", sessionId: "s1", kind: kind), title: "Support", detail: nil, face: .app, mark: .waiting)
            check(CarPlayGate.opens(waits, cards: 1), "a server that reads it: the row opens")
            check(!CarPlayGate.opens(waits, cards: nil) && !CarPlayGate.opens(waits, cards: 2), "an older server, or another version: the row only tells")
            check(CarPlayGate.opensInCall(waits, reads: true) && !CarPlayGate.opensInCall(waits, reads: false), "during a call it opens only where the server reads it there")
        }
        check(CarPlayGate.opens(row, cards: nil) && CarPlayGate.opens(bergaRow, cards: nil), "a Bot and Berga are called on any server")
        check(!CarPlayGate.opensInCall(row, reads: true) && !CarPlayGate.opensInCall(bergaRow, reads: true), "one call at a time")

        // The voice screen has five states, each with words.
        check(CarPlayVoiceState.allCases.count == 5, "five states, the most the voice screen takes")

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
            + [CarPlayWords.botsSection, CarPlayWords.end, CarPlayWords.back, CarPlayWords.inCall, CarPlayWords.ok, CarPlayWords.waiting(3)] + boardWords + askWords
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
            + [CarPlayWords.botsSection, CarPlayWords.end, CarPlayWords.back, CarPlayWords.inCall, CarPlayWords.ok,
               "1 waiting for you", "%lld waiting for you", "Waiting for you", "Working", "No Bots yet"]
            + boardWords + askWords.filter { !$0.hasPrefix("Finance") } + ["%@ is reading it to you", "%lld working now", "%@ ago", "%lld min", "%lld h"]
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

    private static let boardWords = [CarPlayWords.forYou, CarPlayWords.jobs, CarPlayWords.job, CarPlayWords.tapToTalk, CarPlayWords.yourBots,
                                     CarPlayWords.approve, CarPlayWords.refuse, CarPlayWords.later, CarPlayWords.nothingWaits, CarPlayWords.nothingRuns,
                                     CarPlayWords.workingNow(1), CarPlayWords.asked(.approval, since: nil, now: Date()), CarPlayWords.asked(.question, since: nil, now: Date())]
    private static let askWords = [CarPlayAsk.Kind.approval, .question].flatMap { kind in
        CarPlayAsk.states(kind).map { CarPlayWords.title($0, kind, name: "Finance") }
    }

    /// The three tabs: faces to tap, what waits with the approvals first, and what is at work.
    private static func checkBoard() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func ago(_ minutes: Double) -> Date { now.addingTimeInterval(-minutes * 60) }
        func who(_ name: String) -> CarPlayWho { CarPlayWho(name: name, face: .bot(id: "bot-\(name)", avatar: nil, background: nil)) }
        func ask(_ id: String, _ kind: CarPlayAsk.Kind, _ minutes: Double?, team: String = "t1", _ by: CarPlayWho?) -> CarPlayWaiting {
            CarPlayWaiting(teamId: team, sessionId: id, kind: kind, who: by, since: minutes.map(ago))
        }
        let board = CarPlayBoard(teamId: "t1", berga: 2, bots: [bot("Finance", .working), bot("Support", .waiting), bot("Calendar"), bot("Sales"), bot("Extra")],
                                 waiting: [ask("q", .question, 90, who("Buying")), ask("a-new", .approval, 2, who("Finance")),
                                           ask("a-old", .approval, 180, who("Support")), ask("x", .approval, 1, team: "t2", who("Far")), ask("n", .question, nil, nil)],
                                 jobs: [CarPlayJob(teamId: "t1", talksTo: "one", who: who("Finance"), since: ago(4)),
                                        CarPlayJob(teamId: "t1", talksTo: "two", who: nil, since: ago(1)),
                                        CarPlayJob(teamId: "t2", talksTo: "far", who: who("Far"), since: ago(1))], now: now)
        check(board.bots.quick.map(\.title) == ["Berga", "Support", "Finance", "Calendar"], "four faces to tap, Berga first")
        check(board.bots.bots.first?.mark == .waiting && board.bots.bots[1].mark == .working && board.bots.bots[2].mark == nil, "the dot says the state")
        check(board.waiting.map(\.title) == ["Support", "Finance", "Buying", "Task", "Berga"], "approvals first, the oldest on top, then questions and Berga")
        check(board.waiting.map(\.detail) == ["Asks for approval · 3 h ago", "Asks for approval · 2 min ago", "Asked a question · 1 h ago", "Asked a question", "2 waiting for you"],
              "what it is and since when, never what it asks: \(board.waiting.map(\.detail))")
        check(board.waiting.first?.target == .waiting(teamId: "t1", sessionId: "a-old", kind: .approval), "the row calls the conversation that asked")
        check(board.waitingCount == 6 && board.jobsCount == 2, "another team's are not counted")
        check(board.jobs.map(\.title) == ["Task", "Finance"] && board.jobs.map(\.detail) == ["Working · 1 min", "Working · 4 min"], "work, newest first")
        check(board.jobs.first?.face == .app, "work no Bot started has the app's mark, never its title")
        let many = CarPlayBoard(teamId: "t1", berga: nil, bots: [], waiting: (1...20).map { ask("s\($0)", .approval, Double($0), who("B")) }, jobs: [], now: now)
        check(many.waiting.count == 12 && many.waitingCount == 20, "twelve rows, and the real count")
        check(CarPlayBoard(teamId: nil, berga: 1, bots: [], waiting: [ask("a", .approval, 1, who("B"))], jobs: [], now: now) == CarPlayBoard(), "no team, nothing")
    }

    /// The call that reads a request: a yes only after all of it was read, a no at any time.
    private static func checkAsk() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func at(_ seconds: Double) -> Date { now.addingTimeInterval(seconds) }
        for kind in [CarPlayAsk.Kind.approval, .question] {
            check(CarPlayAsk.states(kind).count <= 5, "five states at most")
            check(CarPlayAsk.states(kind).allSatisfy { (1...2).contains(CarPlayAsk.buttons($0, kind).count) }, "a way out, and two buttons at most")
            check(CarPlayAsk.states(kind).filter { CarPlayAsk.buttons($0, kind).contains(.approve) } == [.deciding], "a yes only once it was read")
            check(CarPlayAsk.states(kind).filter { CarPlayAsk.buttons($0, kind, inCall: true).contains(.approve) } == [.deciding], "nor inside another call")
            check(CarPlayAsk.buttons(.connecting, kind, inCall: true) == [.later], "leaving it does not hang up")
        }
        var ask = CarPlayAsk(kind: .approval)
        check(ask.answer(.approve) == nil && ask.answer(.refuse) == nil, "nothing read, nothing to answer")
        ask.live(at: now)
        ask.reads("card-1")
        check(ask.shown == .reading && ask.answer(.approve) == nil, "no yes while it is read")
        check(ask.answer(.refuse).map { $0 == ("card-1", false) } == true, "a no at any time")
        ask.became("read", of: "card-9", at: at(1))
        check(ask.shown == .reading, "another card changes nothing")
        ask.became("a-state-of-tomorrow", of: "card-1", at: at(1))
        check(ask.shown == .reading, "an unknown state changes nothing")
        ask.became("read", of: "card-1", at: at(5))
        check(ask.shown == .deciding && ask.answer(.approve).map { $0 == ("card-1", true) } == true, "read: a yes counts")
        ask.became("allowed", of: "card-1", at: at(8))
        check(ask.shown == .approved && ask.answer(.approve) == nil && ask.answer(.refuse) == nil, "answered once")
        ask.tick(speaking: true, at: at(9))
        ask.tick(speaking: false, at: at(12))
        ask.tick(speaking: false, at: at(13))
        check(ask.end == nil, "the voice finished a second ago")
        ask.tick(speaking: false, at: at(16))
        check(ask.end == .done, "quiet: it closes")

        var next = CarPlayAsk(kind: .approval)
        next.reads("card-1")
        next.became("denied", of: "card-1", at: at(1))
        check(next.shown == .refused, "refused")
        next.reads("card-2")
        for second in 2...20 { next.tick(speaking: false, at: at(Double(second))) }
        check(next.end == nil && next.shown == .reading, "the next card keeps the call open")

        var none = CarPlayAsk(kind: .approval)
        none.live(at: now)
        none.tick(speaking: false, at: at(11))
        check(none.end == nil, "the server is still looking")
        none.tick(speaking: false, at: at(12))
        check(none.end == .nothingWaits, "answered elsewhere: it says so")

        var question = CarPlayAsk(kind: .question)
        question.reads("question-1")
        question.became("read", of: "question-1", at: at(2))
        check(question.shown == .asking && question.answer(.approve) == nil && question.answer(.refuse) == nil, "a question is answered by voice only")
        question.became("answered", of: "question-1", at: at(4))
        check(question.shown == .answered, "the answer went")
    }
}
