import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// The Automations page's rules (MEP-1912): what a server's list reads as, what the form sends, and the last runs.
@main
enum AutomationTests {
    static func main() throws {
        try reading()
        schedules()
        try drafts()
        try times()
        print("Automation tests passed")
    }

    static func reading() throws {
        let list = try MexericaAutomation.list(Data(#"""
        [{"id":"p","name":"Recados","enabled":true,"triggerType":"place","place":{"event":"arrive"},"scheduleDescription":"When you arrive at a place"},
         {"id":"c","name":"Resumo","enabled":false,"triggerType":"cron","cronExpression":"0 8 * * 1-5","timeZone":"America/Sao_Paulo"},
         {"id":"w","name":"Pedido","enabled":true,"triggerType":"webhook"},
         {"id":"e","name":"E-mail","enabled":true,"triggerType":"composio","composio":{"event":"gmail.new_message"}},
         {"id":"n","name":"Novo","enabled":true,"triggerType":"something-new","place":{"event":"arrive"}},
         {"name":"broken"}]
        """#.utf8))
        check(list.map(\.id) == ["p", "c", "w", "e", "n"], "a row it cannot read does not hide the others")
        check(list.map(\.kind) == [.place, .time, .notice, .notice, .notice], "each in its group, a new kind among the notices")
        check(list[0].placeEvent == .arrive && list[4].placeEvent == nil, "only one by place has an event")
    }

    static func schedules() {
        check(AutomationSchedule.parse("30 8 * * 1-5") == AutomationSchedule(hour: 8, minute: 30, days: [2, 3, 4, 5, 6]), "weekdays")
        check(AutomationSchedule.parse("0 9 * * *")?.days.count == 7 && AutomationSchedule.parse("0 9 * * 0,7")?.days == [1], "every day, and both Sundays")
        for cron in ["0 9 1 * *", "*/5 * * * *", "0 */2 * * *", "0 9 * * MON", "0 25 * * *", "nope", "0 9 * * 5-1", "0 9 * * 1-2-3"] {
            check(AutomationSchedule.parse(cron) == nil, "\(cron) is left as it is")
        }
        for cron in ["30 8 * * 1,2,3,4,5", "0 9 * * *", "5 0 * * 0,6"] { check(AutomationSchedule.parse(cron)?.cron == cron, "\(cron) comes back the same") }
    }

    static func drafts() throws {
        var draft = AutomationDraft()
        draft.start = .arrive
        check(draft.problem == .place, "a place first")
        draft.placeId = "office"
        check(draft.problem == .bot, "then the Bot")
        draft.botId = "b1"
        check(draft.problem == .task, "then what to do")
        draft.task = "  Me passe os recados.  "
        check(draft.problem == nil && draft.title == "Me passe os recados.", "without a name it takes the task's")
        let sent = draft.creation(teamId: "t1", key: "k")
        check(Set(sent.keys) == ["teamId", "targetSessionId", "name", "messageTemplate", "dedupeKey", "triggerType", "place"]
              && sent["place"] as? [String: String] == ["event": "arrive"] && sent["messageTemplate"] as? String == "Me passe os recados.",
              "the place itself is not in what is sent")
        check(!String(decoding: try JSONSerialization.data(withJSONObject: sent), as: UTF8.self).contains("office"), "not even its id")

        var timed = AutomationDraft()
        timed.botId = "b1"
        timed.task = String(repeating: "palavra ", count: 20)
        timed.timeZone = "America/Sao_Paulo"
        timed.schedule = AutomationSchedule(hour: 8, minute: 0, days: [])
        check(timed.problem == .days, "a day at least")
        timed.schedule?.days = [2, 3, 4, 5, 6]
        let body = timed.creation(teamId: "t1", key: "k")
        check(body["cronExpression"] as? String == "0 8 * * 1,2,3,4,5" && body["timeZone"] as? String == "America/Sao_Paulo" && body["place"] == nil, "by time")
        check(timed.title.count <= 61 && timed.title.hasSuffix("…"), "a long task makes a short name")

        let monthly = try MexericaAutomation.list(Data(#"[{"id":"m","name":"Fechamento","enabled":true,"triggerType":"cron","cronExpression":"0 9 1 * *","timeZone":"UTC","messageTemplate":"Feche","targetSessionId":"b1"}]"#.utf8))[0]
        let before = AutomationDraft(editing: monthly, placeId: nil)
        check(before.schedule == nil && before.problem == nil && before.changes(from: before).isEmpty, "a rule the form cannot show can still be opened")
        var after = before
        after.name = "Fechamento do mês"
        check(Set(after.changes(from: before).keys) == ["name"], "and is not written over")
        var turned = draft
        turned.start = .leave
        check(turned.changes(from: draft)["place"] as? [String: String] == ["event": "leave"], "arriving turned into leaving")
        turned = draft
        turned.placeId = "home"
        check(turned.changes(from: draft).isEmpty, "another place is only this iPhone's business")
    }

    static func times() throws {
        let row = try MexericaAutomation.list(Data(#"""
        [{"id":"c","name":"Resumo","enabled":true,"triggerType":"cron","lastRunAt":"2026-12-23T11:00:00.000Z","missedRunAt":"2026-12-22T11:00:00Z",
          "runAnomalies":[{"id":"1","kind":"scheduled","at":"2026-12-22T11:00:00.000Z","reason":"did-not-run"},{"id":"2","kind":"manual","at":"2026-12-21T11:00:00Z","reason":"timed-out"}]}]
        """#.utf8))[0]
        check(AutomationTime.of(row, starts: []).map(\.outcome) == [.ran, .didNotRun, .timedOut], "newest first, a missed one told once")

        let place = try MexericaAutomation.list(Data(#"[{"id":"p","name":"R","enabled":true,"triggerType":"place","place":{"event":"arrive"},"lastRunAt":"2026-12-23T11:00:04Z"}]"#.utf8))[0]
        let at = MexericaAutomation.date("2026-12-23T11:00:00Z")!
        let starts = [PlaceStart(id: "1", automationId: "p", teamId: "t", event: .arrive, at: at, outcome: .started),
                      PlaceStart(id: "2", automationId: "p", teamId: "t", event: .arrive, at: at.addingTimeInterval(-86_400), outcome: .offline)]
        check(AutomationTime.of(place, starts: starts).map(\.outcome) == [.ran, .offline], "one arrival is one line, with why it did not run")
        check(AutomationTime.of(place, starts: []).map(\.outcome) == [.ran], "on another iPhone, only what the server says")
    }
}
