import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func capabilities(_ json: String) -> TurnPauseCapabilities { .decode(Data(json.utf8)) }

/// A server the test drives: what it announces, what is open, and what it says to an answer.
private final class Server {
    var announced = TurnPauseCapabilities(continues: true, cancels: true, reassigns: true, chats: true)
    var open: [TurnPause]? = []
    var result = TurnPauseResult.done
    /// Runs while an answer is on its way.
    var onAnswer: () async -> Void = {}
    var reads = 0
    var answers: [String] = []
    var readDelay: Duration = .zero

    var client: TurnPauseClient {
        TurnPauseClient(
            capabilities: { self.announced },
            read: {
                self.reads += 1
                let open = self.open
                if self.readDelay > .zero { try? await Task.sleep(for: self.readDelay) }
                return open
            },
            answer: { pause, action, target in
                self.answers.append("\(pause.sessionId)/\(pause.id)/\(action.rawValue)\(target.map { " \($0)" } ?? "")")
                await self.onAnswer()
                return self.result
            })
    }
}

/// The contract of a turn that stopped by itself (MEP-1787), and the cards of one conversation or chat.
@main
enum TurnPauseTests {
    @MainActor
    static func main() async throws {
        let fixture = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
        func body(_ key: String) throws -> Data {
            try JSONSerialization.data(withJSONObject: (fixture["GET /agent/" + key] as! [String: Any])["body"]!)
        }
        let full = TurnPauseCapabilities.decode(try body("mexerica-turn-pause/capabilities"))
        let task = TurnPause.decodeSession(try body("conversations/task-cards/mexerica-turn-pause"), sessionId: "task-cards")
        let direct = TurnPause.decodeChat(try body("conversations/chat-bot-trip/mexerica-turn-pauses"))
        let group = TurnPause.decodeChat(try body("conversations/chat-hike/mexerica-turn-pauses"))

        readsOnlyWhatTheServerAnnounces(full)
        readsThePauses(task: task, direct: direct, group: group)
        ignoresWhatItCannotRead()
        try everyWordIsInTheCatalog(CommandLine.arguments[2], pauses: task + direct + group)
        await anOldServerShowsNoCard(task)
        await anEarlierServerShowsCardsOnlyInItsOwnConversation(task)
        await everyAnswerSaysWhatHappened(task[0])
        await anAnswerGoesOnceToTheBotsSession(direct[0])
        await aReadBegunBeforeTheAnswerNeverBringsTheCardBack(task[0])
        await aReadThatFailsKeepsWhatShows(task)
        await theOpenScreenReadsAgainInItsTime()
        await theLiveFrameOnlyAsksForARead(task)
        print("Turn pause passed")
    }

    private static func readsOnlyWhatTheServerAnnounces(_ full: TurnPauseCapabilities) {
        check(full == TurnPauseCapabilities(continues: true, cancels: true, reassigns: true, chats: true), "the new server's capabilities are read")
        let earlier = capabilities(#"{"turnPause":{"version":1,"continue":true,"cancel":true,"reassign":true}}"#)
        check(earlier.offersCard && !earlier.chats, "a server without chats still offers the card")
        for strange in ["", "not json", "[]", "{}", #"{"turnPause":true}"#, #"{"turnPause":{"continue":true,"cancel":true}}"#,
                        #"{"turnPause":{"version":0,"continue":true,"cancel":true}}"#, #"{"turnPause":{"version":"1","continue":true,"cancel":true}}"#] {
            check(capabilities(strange) == .off, "\(strange) turns something on")
        }
        check(!capabilities(#"{"turnPause":{"version":1,"continue":"true","cancel":1}}"#).offersCard, "only true turns an answer on")
        check(!capabilities(#"{"turnPause":{"version":1,"continue":true}}"#).offersCard, "a card without Cancel is offered")
    }

    private static func readsThePauses(task: [TurnPause], direct: [TurnPause], group: [TurnPause]) {
        check(task.count == 1 && task[0].id == "pause-task" && task[0].sessionId == "task-cards", "the conversation's pause is not read")
        check(task[0].code == .error && task[0].count == 5 && task[0].canDecide, "the conversation's pause is misread")
        check(task[0].candidates.map(\.title) == ["Leo", "Ada"], "the candidates are misread")
        check(direct.count == 1 && direct[0].sessionId == "bot-trip" && direct[0].canDecide, "the Bot's pause is not its own session's")
        check(group.map(\.botName) == ["Trip planner", "Nina"] && group.map(\.canDecide) == [true, false], "the group's pauses are misread")
        check(task[0].headline == "The bot ran into the same problem 5 times and stopped.", task[0].headline)
        check(group[0].headline == "The bot went back and forth between the same steps 4 times and stopped.", group[0].headline)
        check(direct[0].headline == "The bot repeated the same action 12 times and stopped.", direct[0].headline)
        check(group[0].hint == "Nothing is lost. Choose what happens next.", group[0].hint)
        check(group[1].hint == "Whoever takes care of this Bot decides. A new message from you also gets it going.", group[1].hint)
    }

    private static func ignoresWhatItCannotRead() {
        for strange in ["", "[]", "{}", #"{"pause":null}"#, #"{"pause":[]}"#, #"{"pause":{"id":"p","status":"resumed","code":"repeat","count":3}}"#,
                        #"{"pause":{"id":"p","status":"paused","code":"new","count":3}}"#, #"{"pause":{"id":"p","status":"paused","code":"repeat","count":"3"}}"#,
                        #"{"pause":{"status":"paused","code":"repeat","count":3}}"#, #"{"pause":{"id":"p","status":"paused","code":"repeat","count":1e300}}"#] {
            check(TurnPause.decodeSession(Data(strange.utf8), sessionId: "s").isEmpty, "\(strange) shows a card")
        }
        let one = #"{"id":"p","status":"paused","code":"repeat","count":3"#
        check(TurnPause.decodeSession(Data("{\"pause\":\(one)}}".utf8), sessionId: "s").first?.candidates == [], "a pause without candidates is dropped")
        let chat = TurnPause.decodeChat(Data("{\"pauses\":[\(one)},7,\(one),\"sessionId\":\"b\"}]}".utf8))
        check(chat.count == 1 && chat[0].sessionId == "b", "a pause that does not say whose it is shows: \(chat)")
        check(!chat[0].canDecide, "a pause that does not say who decides has buttons")
        let away = TurnPause.decodeChat(Data(#"{"pauses":[],"away":[{"sessionId":"bot-a","botName":"Nina"},{"botName":"Lia"},7]}"#.utf8))
        check(away.count == 1 && away[0].code == .away && away[0].botName == "Nina" && !away[0].canDecide, "a Bot paused elsewhere is misread: \(away)")
        check(away[0].headline == "This Bot is paused. It will reply when it is back.", away[0].headline)
        check(TurnPause.decodeSession(Data(#"{"pause":{"id":"p","status":"paused","code":"away","count":1}}"#.utf8), sessionId: "s").isEmpty, "away is read as a pause")
        for strange in ["", "{}", #"{"pauses":null}"#, #"{"pauses":{}}"#] { check(TurnPause.decodeChat(Data(strange.utf8)).isEmpty, strange) }
    }

    /// The words are Desktop's: each is in the catalog, in every language.
    private static func everyWordIsInTheCatalog(_ path: String, pauses: [TurnPause]) throws {
        let catalog = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: path))) as! [String: Any]
        let strings = catalog["strings"] as! [String: [String: Any]]
        let results: [TurnPauseResult] = [.settled, .expired, .gone, .refused, .failed]
        let actions: [TurnPauseAction] = [.continue, .reassign, .cancel]
        var words = pauses.map { $0.headline.replacingOccurrences(of: "\($0.count)", with: "%lld") } + pauses.map(\.hint)
        words += results.compactMap(\.failure) + actions.flatMap { [$0.label(working: false), $0.label(working: true)] }
        words += ["The task was cancelled.", "The task went to %@.", "The bot stopped and needs you", "Pick the Bot that takes this task", "Back"]
        for word in words {
            let languages = strings[word]?["localizations"] as? [String: Any] ?? [:]
            check(languages.keys.filter { $0 != "en" }.count == 20, "\"\(word)\" is in \(languages.count) languages")
        }
    }

    private static func anOldServerShowsNoCard(_ open: [TurnPause]) async {
        let server = Server()
        server.announced = .off
        server.open = open
        for inChat in [false, true] {
            let pauses = TurnPauses(client: server.client, inChat: inChat)
            await pauses.read()
            check(pauses.items.isEmpty && server.reads == 0, "an old server is asked for its pauses")
        }
    }

    private static func anEarlierServerShowsCardsOnlyInItsOwnConversation(_ open: [TurnPause]) async {
        let server = Server()
        server.announced.chats = false
        server.open = open
        let chat = TurnPauses(client: server.client, inChat: true)
        await chat.read()
        check(chat.items.isEmpty && server.reads == 0, "a chat asks a server that does not list its pauses")
        let session = TurnPauses(client: server.client, inChat: false)
        await session.read()
        check(session.items == open, "the conversation lost its card on an earlier server")
        server.announced = .off
        await session.read()
        check(session.items.isEmpty, "the card stays after the server stopped offering it")
    }

    private static func everyAnswerSaysWhatHappened(_ pause: TurnPause) async {
        let statuses: [(Int?, TurnPauseResult, Bool)] = [(409, .settled, true), (410, .expired, true), (404, .gone, true),
                                                         (403, .refused, false), (500, .failed, false), (nil, .failed, false)]
        for (status, result, closes) in statuses {
            check(TurnPauseResult(refusedWith: status) == result, "\(status ?? 0) reads as \(TurnPauseResult(refusedWith: status))")
            let server = Server()
            server.open = [pause]
            let pauses = TurnPauses(client: server.client, inChat: false)
            await pauses.read()
            server.result = result
            if closes { server.open = [] }
            await pauses.answer(pause, .continue)
            check(server.reads == 2, "\(result): the server was not read again")
            check(pauses.items.isEmpty == closes, "\(result): the card is \(closes ? "still there" : "gone")")
            check(pauses.outcome?.text == result.failure && pauses.outcome?.failed == true, "\(result): says \(pauses.outcome?.text ?? "nothing")")
            check((pauses.note != nil) == closes, "\(result): the line is not where the card was")
            check(pauses.working.isEmpty, "\(result): the buttons stay off")
            if let note = pauses.note { pauses.dismiss(note); check(pauses.note == nil, "the line stays") }
        }
        for (action, target, text) in [(TurnPauseAction.continue, nil, nil), (.cancel, nil, "The task was cancelled."),
                                       (.reassign, pause.candidates[0], "The task went to Leo.")] as [(TurnPauseAction, TurnPause.Candidate?, String?)] {
            let server = Server()
            server.open = [pause]
            let pauses = TurnPauses(client: server.client, inChat: false)
            await pauses.read()
            server.onAnswer = { server.open = [] }
            await pauses.answer(pause, action, to: target)
            check(pauses.items.isEmpty && pauses.outcome?.text == text && pauses.outcome?.failed != true, "\(action): says \(pauses.outcome?.text ?? "nothing")")
        }
        // An answer that never took effect: the server lists the pause again, and so does the screen.
        let server = Server()
        server.open = [pause]
        let pauses = TurnPauses(client: server.client, inChat: false)
        await pauses.read()
        await pauses.answer(pause, .continue)
        check(pauses.items == [pause], "a pause the server still lists has no card")
    }

    private static func anAnswerGoesOnceToTheBotsSession(_ pause: TurnPause) async {
        let server = Server()
        server.open = [pause]
        let pauses = TurnPauses(client: server.client, inChat: true)
        await pauses.read()
        check(!pauses.canReassign(pause), "Reassign shows with nobody to take the task")
        server.onAnswer = {
            server.open = []
            await pauses.read()
            check(pauses.items == [pause], "the card left before its answer came back")
            check(pauses.working[pause.id] == .continue, "nothing says the answer is on its way")
            await pauses.answer(pause, .cancel)
        }
        await pauses.answer(pause, .continue)
        check(server.answers == ["bot-trip/pause-direct/continue"], "sent \(server.answers)")
        check(pauses.items.isEmpty, "the answered pause keeps its card")
    }

    private static func aReadBegunBeforeTheAnswerNeverBringsTheCardBack(_ pause: TurnPause) async {
        let server = Server()
        server.open = [pause]
        let pauses = TurnPauses(client: server.client, inChat: false)
        await pauses.read()
        check(pauses.canReassign(pause), "Reassign is missing")
        server.readDelay = .milliseconds(200)
        let early = Task { await pauses.read() }
        try? await Task.sleep(for: .milliseconds(50))
        server.onAnswer = { server.open = [] }
        await pauses.answer(pause, .reassign, to: pause.candidates[1])
        await early.value
        check(pauses.items.isEmpty, "the card is back")
        check(server.answers == ["task-cards/pause-task/reassign bot-ada"], "sent \(server.answers)")
    }

    private static func aReadThatFailsKeepsWhatShows(_ open: [TurnPause]) async {
        let server = Server()
        server.open = open
        let pauses = TurnPauses(client: server.client, inChat: false)
        await pauses.read()
        server.open = nil
        await pauses.read()
        check(pauses.items == open, "an offline read took the card away")
        server.open = []
        await pauses.read()
        check(pauses.items.isEmpty, "a pause decided elsewhere keeps its card")
    }

    private static func theOpenScreenReadsAgainInItsTime() async {
        let server = Server()
        let pauses = TurnPauses(client: server.client, inChat: true)
        await pauses.read(olderThan: 12)
        await pauses.read(olderThan: 12)
        check(server.reads == 1, "a tick reads \(server.reads) times at once")
        await pauses.read(olderThan: 12, now: .now.addingTimeInterval(13))
        check(server.reads == 2, "a late tick does not read")
    }

    private static func theLiveFrameOnlyAsksForARead(_ open: [TurnPause]) async {
        let server = Server()
        server.open = open
        let pauses = TurnPauses(client: server.client, inChat: false)
        pauses.hear(.object(["type": .string("atlas-turn-guard"), "guard": .string("warning")]))
        try? await Task.sleep(for: .milliseconds(50))
        check(server.reads == 0, "another guard reads the pause")
        pauses.hear(.object(["type": .string("atlas-turn-guard"), "guard": .string("paused"), "pauseId": .string("other")]))
        try? await Task.sleep(for: .milliseconds(50))
        check(pauses.items == open, "the frame did not bring the server's pause")
    }
}
