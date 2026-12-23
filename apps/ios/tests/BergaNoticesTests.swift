import Foundation

// MEP-322: Berga's notices on the iPhone, by the route and the fields Desktop uses.
@main
@MainActor
struct BergaNoticesTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    static let old = #"{"items":[{"id":"digest.d","title":"Resumo do dia","at":"2026-12-11T09:00:00.000Z"}]}"#
    static let full = """
    {"items":[
      {"id":"digest.d","title":"Resumo do dia","at":"2026-12-11T09:00:00.000Z","sessionId":"s9"},
      {"id":"s.a.n1","title":"Boletins","at":"2026-12-11T09:10:00.000Z","answers":["never","maybe","earlier"]},
      {"title":"sem id"},
      {"id":"s.m.n1","title":"Equipe","at":"2026-12-11T09:20:00.000Z","urgent":true,"answers":["earlier","never"]}],
     "later":[{"id":"s.k.n1","title":"Notas fiscais","answers":["earlier","later","never"]}],
     "learned":[
      {"id":"mail:1:a","kind":"mail","name":"Notas fiscais","answer":"later","silenced":1},
      {"id":"x","kind":"decisions","answer":"never"},{"id":"y","kind":"mail","answer":"maybe"}]RULE}
    """
    static var sent: [JSONValue?] = []
    static var reply: () throws -> String = { plain }
    static var plain: String { full.replacingOccurrences(of: "RULE", with: "") }
    static var made: String { full.replacingOccurrences(of: "RULE", with: #","ruleCreated":"mail:1:a""#) }

    static func json(_ text: String) -> JSONValue { try! JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)) }

    static func ready() async -> BergaNoticesModel {
        sent = []
        reply = { plain }
        let model = BergaNoticesModel()
        model.use(scope: "team") { change in
            sent.append(change)
            return json(try reply())
        }
        await model.refresh()
        return model
    }

    static func main() async {
        let notices = try! BergaNotices(json(plain))
        check(notices.items.map(\.id) == ["s.m.n1", "digest.d", "s.a.n1"], "urgent first; a row without an id is dropped")
        check(notices.items[2].answers == [.earlier, .never], "only known answers are offered")
        check(notices.learned?.map(\.id) == ["mail:1:a"], "an unknown rule is dropped")
        check(notices.items[0].at != nil, "the time is read")
        check((try? BergaNotices(json("{}"))) == nil, "an answer without items is refused")

        var model = await ready()
        let digest = model.notices!.items[1], mail = model.notices!.items[2]
        await model.answer(mail, .never)
        check(sent.last! == json(#"{"answer":{"id":"s.a.n1","answer":"never"}}"#), "an answer is one write")
        await model.answer(mail, .later)
        check(sent.count == 2, "an answer the notice does not take is not sent")
        await model.dismiss(digest)
        check(sent.last! == json(#"{"dismissId":"digest.d","told":["s.k.n1"]}"#), "the summary says which notices it told")
        await model.opened(digest)
        check(sent.last! == json(#"{"openedId":"digest.d","told":["s.k.n1"]}"#), "opening the summary says it too")
        await model.opened(mail)
        check(sent.count == 4, "opening another notice needs no write")
        reply = { made }
        await model.answer(mail, .never)
        check(model.created?.id == "mail:1:a", "a new rule is offered to undo")
        await model.undo(model.created!)
        check(sent.last! == json(#"{"undoRule":"mail:1:a"}"#), "undo is one write")

        model = await ready()
        reply = { throw URLError(.notConnectedToInternet) }
        await model.answer(mail, .never)
        check(model.failure == .save && model.notices?.items.count == 3 && !model.saving, "a failed answer keeps the notice")
        reply = { throw BergaNoticesModel.RulesFull() }
        await model.answer(mail, .never)
        check(model.failure == .rulesFull, "the limit of rules has its own words")
        var first = true
        reply = { if first { first = false; throw BergaNoticesModel.Missing() }; return old }
        await model.answer(mail, .never)
        check(model.failure == nil && model.notices?.items.map(\.id) == ["digest.d"] && !model.saving, "a notice that left is read again")
        check(model.notices?.learned == nil, "an older server does not learn")
        await model.dismiss(model.notices!.items[0])
        check(sent.last! == json(#"{"dismissId":"digest.d"}"#), "an older server is never sent what the summary told")
        reply = { throw BergaNoticesModel.Missing() }
        await model.refresh()
        check(model.notices == nil && !model.loadFailed, "a server without the route hides the section")
        model.use(scope: "other") { _ in throw URLError(.notConnectedToInternet) }
        await model.refresh()
        check(model.loadFailed, "a failed first read offers to try again")

        let slowing = #"{"items":[{"id":"digest.d","title":"Resumo","keepDaily":true}],"preferences":{"digest":true,"keepDaily":false},"cadence":{"everyDays":1}}"#
        let between = #"{"items":[],"preferences":{"digest":true,"keepDaily":true},"cadence":{"everyDays":4}}"#
        model = await ready()
        check(model.notices?.pace == nil && model.notices?.items.contains(where: \.offersDaily) == false, "an older server has no daily choice")
        reply = { slowing }
        await model.refresh()
        check(model.notices?.items.first?.offersDaily == true, "a summary about to slow down offers to stay daily")
        reply = { between }
        await model.keepDaily(true)
        check(sent.last! == json(#"{"preferences":{"keepDaily":true}}"#), "the choice is one write")
        check(model.notices?.pace == SummaryPace(daily: true, everyDays: 4), "the pace is read")
        await model.keepDaily(false)
        check(sent.last! == json(#"{"preferences":{"keepDaily":false}}"#), "and it can be undone")
        let off = between.replacingOccurrences(of: #""digest":true"#, with: #""digest":false"#)
        check((try? BergaNotices(json(off)))?.pace == nil, "no choice while the summary is off")
        print("Berga notices tests passed")
    }
}
