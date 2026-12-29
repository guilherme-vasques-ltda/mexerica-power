import Foundation

// MEP-657: Berga on the iPhone's Bots list, by the routes and the count Desktop's row uses.
@main
struct MexericaBergaTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    static let tower = Data("""
    {"items":[
      {"sessionId":"t1","title":"Contrato","status":"attention","owned":true},
      {"sessionId":"t2","title":"Agenda","status":"working","owned":true},
      {"sessionId":"step1","title":"Passo","status":"attention","owned":true},
      {"title":"sem id","status":"attention"}],
     "requests":[
      {"id":"r1","title":"Reunião","status":"attention","originSessionId":"b1",
       "steps":[{"sessionId":"step0","status":"done"},{"sessionId":"step1","status":"attention"}]},
      {"id":"r2","title":"Relatório","status":"working","originSessionId":"b1","steps":[]},
      {"id":"r3","title":"Sem etapa","status":"attention","originSessionId":"b1","steps":[]}],
     "proposals":[
      {"id":"p1","name":"Agenda","role":"Marca reuniões","kind":"handoff","originSessionId":"b1"},
      {"id":"p2","name":"Financeiro","role":"Confere notas","kind":"bot"},
      {"id":"bad/id","name":"X"},
      {"name":"sem id"}],
     "bots":[],"nextCursor":null}
    """.utf8)

    static func main() async {
        capabilities()
        count()
        interruptedSteps()
        pagedInterruptions()
        await activity()
        await requests()
        await store()
        print("MexericaBergaTests passed")
    }

    static func capabilities() {
        check(BergaContract.supported(Data(#"{"berga":1,"autopilot":1}"#.utf8)), "a server announcing version 1 shows Berga")
        check(!BergaContract.supported(Data(#"{"berga":2}"#.utf8)), "a version this app does not read hides it")
        check(!BergaContract.supported(Data(#"{"berga":true}"#.utf8)), "a flag that is not a version hides it")
        check(!BergaContract.supported(Data("{}".utf8)), "an older server announces nothing")
        check(!BergaContract.supported(nil), "a failed read hides it")
        check(BergaContract.validId("p1") && BergaContract.validId("a.b:c-d_e") && !BergaContract.validId("../x") && !BergaContract.validId(""),
              "an id is the route's own pattern")
    }

    static func count() {
        let waiting = try! BergaContract.waiting(tower)
        check(waiting.proposals.map(\.id) == ["p1", "p2"], "proposals without a valid id are dropped")
        check(waiting.proposals[0].handoff && !waiting.proposals[1].handoff, "a handoff is told from a new specialist")
        check(waiting.attention.map(\.id) == ["task:t1", "request:r1", "request:r3"], "a request's step is counted with its request")
        check(waiting.count == 5, "the count is Desktop's: proposals, plus work and requests that need the person")
        check(waiting.attention.map(\.sessionId) == ["t1", "step1", "b1"], "a request opens the step that asks, else where it began")
        check((try? BergaContract.waiting(Data(#"{"proposals":[]}"#.utf8))) == nil, "a tower without items is refused")
        check(BergaContract.sessionId(Data(#"{"sessionId":"s1"}"#.utf8)) == "s1", "the chat's session is read")
    }

    static func interruptedSteps() {
        let data = """
        {"items":[{"sessionId":"original-task","title":"Some item","status":"attention"},
                  {"sessionId":"approval-task","title":"Approval","status":"attention"}],
         "requests":[
           {"id":"r1","status":"running","originSessionId":"origin-chat","steps":[
             {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true,"sessionId":"original-task","title":"Review the outline"},
             {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true},
             {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":true,"sessionId":".."},
             {"status":"failed","reasonCode":"run_crashed","canOpenInterruptedTask":1,"sessionId":"invalid-marker"},
             {"status":"failed","reasonCode":"run_crashed","sessionId":"older-server"},
             {"status":"failed","reasonCode":"stalled_after_retry","sessionId":"stalled-task"},
             {"status":"running","reasonCode":"run_crashed","sessionId":"already-running"}]},
           {"id":"r2","status":"stopped","steps":[{"status":"failed","reasonCode":"run_crashed","sessionId":"stopped-task"}]},
           {"id":"r3","status":"running","pause":{"state":"paused"},
            "steps":[{"status":"failed","reasonCode":"run_crashed","sessionId":"paused-task"}]}]}
        """
        let waiting = try! BergaContract.waiting(Data(data.utf8))
        check(waiting.attention.count == 2, "only an open interrupted step and existing approval need attention")
        check(waiting.attention.filter { $0.sessionId == "original-task" }.map(\.title) == ["Review the outline"],
              "the link points to the original task once, never its origin or a guessed session")
        check(waiting.attention.contains { $0.sessionId == "approval-task" }, "an existing approval retains its link")
    }

    static func pagedInterruptions() {
        let step = #"{"sessionId":"original","title":"Review","canOpenInterruptedTask":true}"#
        let first = try! BergaContract.waiting(Data("""
        {"items":[{"sessionId":"approval","status":"attention"}],
         "requests":[{"id":"r1","steps":[\(step),\(step)]}],"nextCursor":"second"}
        """.utf8))
        check(first.nextCursor == "second" && first.attention.map(\.sessionId) == ["approval", "original"],
              "a paged response offers the original interrupted task once")
        let second = try! first.appending(BergaContract.waiting(Data("""
        {"items":[{"sessionId":"more","status":"attention"}],
         "requests":[{"id":"r1","steps":[\(step)]}],"nextCursor":"last"}
        """.utf8)))
        check(second.nextCursor == "last" && second.attention.map(\.sessionId) == ["approval", "more", "original"],
              "the next page keeps old work, new work and a single interrupted task")
        let last = try! second.appending(BergaContract.waiting(Data("""
        {"items":[],"requests":[{"id":"r1","steps":[{"sessionId":"original"}]}]}
        """.utf8)))
        check(!last.hasMore && last.attention.map(\.sessionId) == ["approval", "more"],
              "a withdrawn interruption is not carried into the final page")
    }

    final class Fake: BergaSource, @unchecked Sendable {
        var changes: [BergaAction] = []
        func change(_ request: BergaRequest, action: BergaAction) async throws -> Bool {
            changes.append(action)
            return false
        }
        var supports = true
        var waitingNow = BergaWaiting.none
        var chat: Result<String, BergaSourceError> = .success("berga-chat")
        var refuse = false
        var failRead = false
        var answers: [(String, Bool)] = []
        var reads = 0

        func checkSupport() async -> Bool { supports }
        func waiting(cursor: String?) async throws -> BergaWaiting {
            reads += 1
            if failRead { throw BergaContract.Invalid() }
            return waitingNow
        }
        func openChat(locale: String) async throws -> String { try chat.get() }
        func answer(_ proposalId: String, accept: Bool) async throws {
            if refuse { throw BergaSourceError.unavailable }
            answers.append((proposalId, accept))
            waitingNow.proposals.removeAll { $0.id == proposalId }
        }
    }

    @MainActor
    static func activity() async {
        let fake = Fake()
        let store = MexericaBergaStore()
        store.use(fake, scope: "team")
        check(store.phase(responding: false) == .loading, "a first read is not an idle signal")
        func read(_ json: String) async {
            fake.waitingNow = try! BergaContract.waiting(Data(json.utf8))
            await store.refresh()
        }

        await read(#"{"items":[],"chat":{"sessionId":"private","responding":true},"requests":[]}"#)
        check(store.chatId == "private" && store.phase(responding: false) == .responding, "another device's reply is visible without opening the chat")
        check(store.refreshSeconds(responding: false) == 5, "active work refreshes quickly")
        await read(#"{"items":[],"chat":{"sessionId":"private","responding":false},"requests":[]}"#)
        check(store.phase(responding: false) == .idle && store.phase(responding: true) == .responding, "a live reply takes precedence over the last reading")
        check(store.waiting.activity?.counts == BergaActivity.Counts(), "empty recent work has zero counts")
        check(store.refreshSeconds(responding: false) > 5, "idle work waits longer between reads")
        await read(#"{"items":[],"chat":{"sessionId":"private","responding":1},"requests":[]}"#)
        check(store.phase(responding: false) == .unknown, "invalid chat state is not read as replying or idle")
        await read(#"{"items":[],"requests":[]}"#)
        check(store.phase(responding: false) == .unknown, "an older server cannot certify an idle chat")
        check(store.stateUnreported, "an older server with no doubtful work has no state to confirm")
        await read(#"{"items":[],"requests":[{"id":"r","status":"running","steps":[{"status":"?"}]}]}"#)
        check(!store.stateUnreported, "doubtful work on an older server still needs confirming")
        await read(#"{"items":[],"chat":{"sessionId":"private","responding":1},"requests":[]}"#)
        check(!store.stateUnreported, "an invalid chat state still needs confirming")
        await read(#"{"items":[],"chat":null}"#)
        check(store.waiting.activity?.counts == nil && store.phase(responding: false) == .unknown, "missing requests are not a zero")
        await read("""
        {"items":[{"sessionId":"job","status":"working"},{"sessionId":"other","status":"working"}],
         "chat":{"sessionId":"private","responding":false},"bots":[{"botId":"bot","name":"Agenda"}],
         "proposals":[{"id":"decision","kind":"specialist"}],"nextCursor":"page",
         "requests":[{"id":"r1","title":"Plan","status":"running","steps":[
             {"status":"done","title":"Check"},
             {"status":"starting","title":"Book","sessionId":"job","botId":"bot"},
             {"status":"running","title":"Notify"},
             {"status":"pending","title":"Confirm"},
             {"status":"waiting","sessionId":".."},
             {"status":"running","usageHeld":true}]},
             {"id":"r1","status":"running","steps":[{"status":"starting"}]},
             {"id":"r2","status":"done","steps":[{"status":"ready"},{"status":"done"}]},
             {"id":"r3","status":"failed","steps":[{"status":"failed"},{"status":"skipped"}]}]}
        """)
        let result = store.waiting.activity!
        check(result.counts == .init(running: 2, pending: 3, completed: 3, stopped: 1, failed: 1), "recent steps count once, held steps wait and ready reports complete their step")
        check(result.current?.bot == "Agenda" && result.current?.title == "Book" && result.current?.sessionId == "job", "an active step carries its own Bot and task")
        check(result.work.first?.steps[4].sessionId == nil, "bad task ids never become links")
        check(store.waiting.count == 1 && store.phase(responding: false) == .starting, "decisions are separate from delegated work")
        fake.failRead = true
        await store.refresh()
        check(store.phase(responding: false) == .unknown && store.lastReadFailed && !store.stateUnreported, "a network failure does not leave a stale running signal")
        fake.failRead = false
        await read(#"{"items":[],"requests":[{"id":"r","status":"running","steps":[{"status":"running","usageHeld":true}]}]}"#)
        check(store.phase(responding: false) == .waiting, "a held job is not shown as working")
        await read(#"{"items":[],"requests":[{"id":"r","status":"running","steps":[{"status":"running"}]}]}"#)
        check(store.phase(responding: false) == .working, "running steps work without the request controls capability")
        await read(#"{"items":[],"requests":[{"id":"r","status":"running","pause":{"state":"paused"},"steps":[{"status":"pending"}]}]}"#)
        check(store.phase(responding: false) == .paused, "a pause is not shown as live work")
        store.use(fake, scope: "other")
        check(store.chatId == nil && store.waiting.activity == nil, "activity follows the signed-in team")
    }

    @MainActor
    static func requests() async {
        let data = Data(#"{"requestPause":1,"items":[],"requests":[{"id":"r1","title":"Report","status":"running","canStop":true,"steps":[{"status":"done"},{"status":"pending"}],"pause":{"id":"r1","revision":1,"state":"paused","pendingCount":1,"startingCount":0,"runningCount":0,"waitingCount":0,"uncertainCount":0}}]}"#.utf8)
        check(try! BergaContract.waiting(data).requests.isEmpty, "legacy capabilities hide controls")
        check(!BergaContract.supportsPause(Data(#"{"berga":1,"requestPause":true}"#.utf8)), "boolean is not a pause version")
        let list = try! BergaContract.waiting(data, allowPause: true)
        let item = list.requests[0]
        check(item.state == .paused && item.done == 1 && list.count == 0, "paused work is not a decision")
        for (field, replacement) in [("\"requestPause\":1", "\"requestPause\":2"), ("\"revision\":1", "\"revision\":true"),
                                     ("\"canStop\":true", "\"canStop\":false"), ("\"runningCount\":0", "\"runningCount\":1")] {
            let malformed = String(decoding: data, as: UTF8.self).replacingOccurrences(of: field, with: replacement)
            check(try! BergaContract.waiting(Data(malformed.utf8), allowPause: true).requests.isEmpty, "invalid or unsupported counts and controls are hidden")
        }
        let fake = Fake()
        fake.waitingNow = list
        fake.waitingNow.proposals = [try! BergaContract.waiting(tower).proposals[0]]
        let state = MexericaBergaStore()
        state.use(fake, scope: "a")
        await state.refresh()
        state.requestsOpen = true
        await state.answer(state.waiting.proposals[0], accept: false)
        check(state.requestsOpen && state.waiting.count == 0, "last decision leaves paused work accessible")
        await state.change(item, action: .pause)
        await state.change(item, action: .resume)
        check(fake.changes == [.resume] && state.failure == .noSlot, "no slot does not queue a retry")
        state.use(Fake(), scope: "b")
        await state.change(item, action: .stop)
        check(!state.requestsOpen && state.waiting.requests.isEmpty && fake.changes == [.resume], "scope change discards request actions")
    }

    @MainActor
    static func store() async {
        let all = try! BergaContract.waiting(tower)

        let old = Fake()
        old.supports = false
        let hidden = MexericaBergaStore()
        hidden.use(old, scope: "a")
        await hidden.refresh()
        check(!hidden.enabled && old.reads == 0, "an older server hides Berga and is asked nothing else")

        let fake = Fake()
        fake.waitingNow = all
        let berga = MexericaBergaStore()
        berga.use(fake, scope: "a")
        await berga.refresh()
        check(berga.enabled && berga.waiting.count == 5, "the row shows what waits")

        await berga.answer(all.proposals[0], accept: true)
        check(fake.answers.map(\.0) == ["p1"] && fake.answers[0].1, "approving a handoff answers the server")
        check(berga.notice == .handoffApproved && berga.waiting.count == 4, "and says so, with one less waiting")
        await berga.answer(all.proposals[1], accept: false)
        check(fake.answers.count == 2 && !fake.answers[1].1 && berga.notice == .handoffApproved, "declining answers false and adds no notice")

        fake.refuse = true
        fake.waitingNow = all
        await berga.refresh()
        await berga.answer(all.proposals[1], accept: true)
        if case .answer = berga.failure {} else { check(false, "a refused answer says so") }
        check(berga.waiting.count == 5, "a refused answer keeps the proposal")

        fake.chat = .failure(.needsComputer)
        let none = await berga.open(locale: "pt-BR")
        check(none == nil && berga.needsComputer && berga.failure == .needsComputer && !berga.opening, "without a computer it says so and opens nothing")
        fake.chat = .success("berga-chat")
        let opened = await berga.open(locale: "pt-BR")
        check(opened == "berga-chat" && berga.chatId == opened && !berga.needsComputer, "opening returns the person's conversation")

        let other = Fake()
        berga.use(other, scope: "b")
        check(!berga.enabled && berga.chatId == nil && berga.waiting.count == 0 && berga.failure == nil, "another team starts over")

        let last = Fake()
        last.waitingNow = BergaWaiting(proposals: [all.proposals[1]])
        let closing = MexericaBergaStore()
        closing.use(last, scope: "c")
        await closing.refresh()
        closing.requestsOpen = true
        await closing.answer(all.proposals[1], accept: false)
        check(!closing.requestsOpen, "the list closes when nothing waits")
    }
}
