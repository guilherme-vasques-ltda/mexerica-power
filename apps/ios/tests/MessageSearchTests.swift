import Foundation

/// Search inside messages (MEP-1743): the server's answer, the list's states and the way back to an old message.
@main
struct MessageSearchTests {
    struct Row: Identifiable, Equatable { let id: String }
    struct Offline: Error {}

    @MainActor static var failures = 0

    @MainActor static func check(_ ok: Bool, _ what: String) {
        if !ok { failures += 1; print("FAIL: \(what)") }
    }

    static func answer(_ hits: String, cursor: String = "null", pending: Bool = false) -> Data {
        Data("{\"hits\":[\(hits)],\"nextCursor\":\(cursor),\"hasMore\":false,\"indexingPending\":\(pending),\"files\":{\"unread\":[]}}".utf8)
    }

    static func hit(_ id: String, session: String = "s1", index: Int = 3, extra: String = "") -> String {
        "{\"sessionId\":\"\(session)\",\"conversationTitle\":\"Orçamento\",\"conversationKind\":\"agent\",\"messageId\":\"\(id)\",\"messageIndex\":\(index),\"snippet\":\"🍊 o contrato\",\"matchRanges\":[{\"start\":5,\"end\":13}]\(extra)}"
    }

    static func rows(_ range: Range<Int>) -> [Row] { range.map { Row(id: "m\($0)") } }

    @MainActor static func contract() throws {
        let page = try MessageSearchContract.parse(answer(
            hit("m3", extra: ",\"senderName\":\"Ana\",\"attachment\":{\"fileName\":\"a.pdf\",\"fileId\":\"f\",\"page\":2},\"new\":1")
                + ",{\"sessionId\":\"s1\",\"conversationKind\":\"agent\",\"snippet\":\"x\"}"
                + ",{\"sessionId\":\"s1\",\"conversationKind\":\"later\",\"messageId\":\"m\",\"messageIndex\":0}",
            cursor: "\"next\"", pending: true))
        check(page.hits.count == 1, "a hit that cannot be opened is left out")
        check(page.nextCursor == "next" && page.indexing, "the cursor and the pending index are read")
        check(page.hits.first?.target == MessageTarget(messageId: "m3", index: 3, words: "contrato"), "ranges count UTF-16 units, as the server does")
        check(page.hits.first?.fileName == "a.pdf" && page.hits.first?.senderName == "Ana", "the sender and the file are read")
        let odd = try MessageSearchContract.parse(answer(hit("m3").replacingOccurrences(of: "\"end\":13", with: "\"end\":99")))
        check(odd.hits.first?.matches.isEmpty == true, "a range outside the text is ignored")
        check((try? MessageSearchContract.parse(Data("<html>".utf8))) == nil, "an answer that is not the search's fails")
    }

    @MainActor static func states() async {
        var asked: [String] = []
        var next: (String?) throws -> Data = { _ in answer("") }
        let state = MessageSearchState { team, text, cursor in
            asked.append("\(team)|\(text)|\(cursor ?? "")")
            return try MessageSearchContract.parse(try next(cursor))
        }
        await state.search("  ", team: "t1")
        check(asked.isEmpty && state.phase == .idle, "nothing typed asks nothing")

        next = { $0 == nil ? answer(hit("m3"), cursor: "\"c1\"") : answer(hit("m3") + "," + hit("m4")) }
        await state.search(" contrato ", team: "t1")
        check(asked == ["t1|contrato|"] && state.phase == .found && state.hits.count == 1 && state.hasMore, "the first page")
        await state.search("contrato", team: "t1")
        check(asked.count == 1, "the same search is not asked again")
        await state.more()
        check(state.hits.map(\.messageId) == ["m3", "m4"] && !state.hasMore, "the next page adds what is new")

        next = { _ in throw Offline() }
        await state.search("nota", team: "t1")
        check(state.phase == .failed && state.available && state.hits.isEmpty, "no connection is a failure, not an empty list")
        next = { _ in answer("") }
        await state.search("nota", team: "t1")
        check(state.phase == .found && state.hits.isEmpty, "trying again asks again")

        next = { $0 == nil ? answer(hit("m3"), cursor: "\"c1\"") : try { throw Offline() }() }
        await state.search("mais", team: "t1")
        await state.more()
        check(state.moreFailed && state.hits.count == 1 && state.hasMore, "a failed next page keeps the list")

        next = { _ in throw MessageSearchContract.Missing() }
        await state.search("velho", team: "t1")
        check(!state.available && state.phase == .idle, "an older server has no such search")
        let before = asked.count
        await state.search("outra", team: "t1")
        check(asked.count == before, "and is not asked again")
        next = { _ in answer(hit("m3")) }
        await state.search("outra", team: "t2")
        check(state.available && state.hits.count == 1 && asked.last == "t2|outra|", "another team is asked anew")

        let typing = Task { await state.search("digitando", team: "t2") { try? await Task.sleep(for: .seconds(30)) } }
        while state.phase != .searching { await Task.yield() }
        typing.cancel()
        await typing.value
        check(asked.last == "t2|outra|", "typing on cancels the request")
    }

    @MainActor static func reaching() async {
        var tail = rows(900..<1000), base = 900
        var calls: [String] = []
        var online = true
        let earlier = EarlierTranscript<Row>(page: { before, limit in
            calls.append("\(before)|\(limit)")
            if !online { throw Offline() }
            let first = max(0, before - limit)
            return (rows(first..<before), first)
        }, pause: {})
        func reach(_ index: Int, id: String? = nil) async -> Reached? {
            await earlier.reach(MessageTarget(messageId: id ?? "m\(index)", index: index), tail: { tail }, base: { base })
        }
        check(await reach(950) == .found && calls.isEmpty, "a message on screen needs no read")
        online = false
        check(await reach(850) == .failed, "no connection says so")
        online = true
        calls = []
        check(await reach(850) == .found && calls == ["900|70"], "reads back to a little before the message")
        check(earlier.kept.shown(tail, base: base) == rows(830..<1000), "with no gap or repeat")
        calls = []
        check(await reach(10) == .found && calls == ["830|500", "330|340"], "an old one takes as many pages as it needs")
        check(earlier.kept.shown(tail, base: base) == rows(0..<1000), "from the start")

        tail = rows(903..<1003)
        base = 903
        earlier.follow(tail, base: base)
        check(earlier.kept.shown(tail, base: base) == rows(0..<1003), "new messages keep the older ones in place")
        check(await reach(20, id: "deleted") == .gone, "a message no longer there")
        tail = rows(5000..<5100)
        base = 5000
        earlier.follow(tail, base: base)
        check(earlier.kept.shown(tail, base: base) == tail, "a jump ahead drops what no longer connects")

        var arriving = rows(0..<5), looks = 0
        let late = EarlierTranscript<Row>(page: { _, _ in ([], 0) }, pause: { looks += 1; if looks == 2 { arriving = rows(0..<7) } })
        check(await late.reach(MessageTarget(messageId: "m6", index: 6), tail: { arriving }, base: { 0 }) == .found, "waits for a message still arriving")
        check(await late.reach(MessageTarget(messageId: "m9", index: 9), tail: { arriving }, base: { 0 }) == .gone, "but not forever")
    }

    @MainActor static func main() async throws {
        try contract()
        await states()
        await reaching()
        if failures > 0 { exit(1) }
        print("message search tests passed")
    }
}
