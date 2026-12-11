import Foundation

// The new home's pure rules (MEP-413): Sessions on Bots and their saves, Search and the Agenda.
@main
struct MexericaHomeTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    final class Calls: @unchecked Sendable {
        var puts: [(Int, [BotSection])] = []
        var gets = 0
    }

    static func main() async {
        sections()
        grouping()
        names()
        await saves()
        search()
        calendar()
        capabilities()
        print("MexericaHomeTests passed")
    }

    static func sections() {
        let a = BotSection(id: "a", name: "Loja", sessionIds: ["b1", "b2", "b3"])
        let b = BotSection(id: "b", name: "Clientes", sessionIds: ["b4"])
        let moved = BotSectionsEdit.move(sessionId: "b1", sectionId: "b", index: nil).apply(to: [a, b])
        check(moved[0].sessionIds == ["b2", "b3"] && moved[1].sessionIds == ["b4", "b1"], "a Bot moves out of its Session into the end of another")
        let down = BotSectionsEdit.move(sessionId: "b1", sectionId: "a", index: 2).apply(to: [a, b])
        check(down[0].sessionIds == ["b2", "b1", "b3"], "an index counts the list with the Bot still in it")
        let loose = BotSectionsEdit.move(sessionId: "b4", sectionId: nil, index: nil).apply(to: [a, b])
        check(loose[1].sessionIds.isEmpty && loose[0].sessionIds == a.sessionIds, "a Bot moved to No session leaves every Session")
        check(BotSectionsEdit.move(sessionId: "b1", sectionId: "gone", index: nil).apply(to: [a, b]) == [a, b], "a move into a deleted Session changes nothing")
        check(BotSectionsEdit.rename(id: "gone", name: "X").apply(to: [a]) == [a], "a rename of a deleted Session changes nothing")
        let long = String(repeating: "x", count: 65)
        check(BotSectionsEdit.move(sessionId: long, sectionId: "a", index: nil).apply(to: [a]) == [a], "an id longer than 64 is never saved")
        let created = BotSectionsEdit.create(id: "c", name: "Nova", sessionIds: ["b4", long, "b4"]).apply(to: [a, b])
        check(created.count == 3 && created[2].sessionIds == ["b4"] && created[1].sessionIds.isEmpty, "a new Session takes its Bot from the old one, once")
        check(BotSectionsEdit.create(id: "a", name: "Dup", sessionIds: []).apply(to: [a]) == [a], "a create replayed over itself adds nothing")
        check(BotSectionsEdit.delete(id: "a").apply(to: [a, b]) == [b], "delete removes only the Session")
        check(BotSectionsEdit.setCollapsed(id: "b", collapsed: true).apply(to: [a, b])[1].collapsed, "a Session closes")
        check(BotSectionsEdit.restore([a]).apply(to: [a, b]) == [a], "undo restores the list kept before")
        check(BotSections.section(of: "b4", in: [a, b])?.id == "b" && BotSections.section(of: "zz", in: [a, b]) == nil, "a Bot's Session, or none")
    }

    struct Row: Equatable { let id: String; let top: Bool }

    static func grouping() {
        let rows = [Row(id: "b1", top: true), Row(id: "t1", top: false), Row(id: "b2", top: true), Row(id: "b3", top: true)]
        let s = BotSection(id: "s", name: "S", sessionIds: ["b3", "unknown", "b1"])
        let split = BotSections.group(rows, in: [s], id: \.id, isTopLevel: \.top)
        check(split.sections[0].rows.map(\.id) == ["b3", "b1", "t1"], "a Session lists its Bots in its order, with their threads")
        check(split.loose.map(\.id) == ["b2"], "the rest is under No session")
        check(!split.sections[0].rows.contains { $0.id == "unknown" }, "an id from the Sessions that the app did not receive is ignored, never loaded")
        check(BotSections.listed(s, among: ["b1", "b3"]) == ["b3", "b1"], "only received Bots count in a Session")
        check(BotSections.group([Row](), in: [s], id: \.id, isTopLevel: \.top).sections[0].rows.isEmpty, "a Session of Bots not on screen is empty")
    }

    static func names() {
        let a = BotSection(id: "a", name: "Loja")
        check(BotSections.problem(with: "   ", among: [a]) == .empty, "an empty name is refused")
        check(BotSections.problem(with: " loja ", among: [a]) == .duplicate, "another Session's name is refused, ignoring case and spaces")
        check(BotSections.problem(with: "Loja", among: [a], excluding: "a") == nil, "a rename may keep its own name")
        check(BotSections.problem(with: String(repeating: "a", count: 41), among: []) == .tooLong, "more than 40 characters is refused")
        check(BotSections.problem(with: String(repeating: "a", count: 40), among: []) == nil, "40 characters is fine")
        check(BotSections.isSessionId(BotSections.newId()), "a new Session id is one the server accepts")
    }

    static func saves() async {
        let before = BotSectionsSnapshot(sections: [BotSection(id: "a", name: "A")], revision: 3, updatedAt: nil)
        let theirs = BotSectionsSnapshot(sections: [BotSection(id: "a", name: "A"), BotSection(id: "x", name: "X")], revision: 4, updatedAt: nil)
        let edit = BotSectionsEdit.move(sessionId: "b1", sectionId: "a", index: nil)

        let calls = Calls()
        let ok = BotSectionsSaver(put: { rev, s in calls.puts.append((rev, s)); return BotSectionsSnapshot(sections: s, revision: rev + 1, updatedAt: nil) },
                                  get: { calls.gets += 1; return theirs })
        let saved = await ok.save(edit, over: before)
        check(saved == .saved(BotSectionsSnapshot(sections: edit.apply(to: before.sections), revision: 4, updatedAt: nil)) && calls.puts.first?.0 == 3, "a save sends the revision it was made on")

        let replay = Calls()
        let once = BotSectionsSaver(put: { rev, s in
            replay.puts.append((rev, s))
            if replay.puts.count == 1 { throw BotSectionsSaver.Conflict(current: nil) }
            return BotSectionsSnapshot(sections: s, revision: rev + 1, updatedAt: nil)
        }, get: { replay.gets += 1; return theirs })
        let outcome = await once.save(edit, over: before)
        check(replay.gets == 1 && replay.puts.count == 2 && replay.puts[1].0 == 4, "a 409 reads the server's list and saves once more over it")
        check(outcome == .saved(BotSectionsSnapshot(sections: edit.apply(to: theirs.sections), revision: 5, updatedAt: nil)), "the replay keeps the other device's Session")

        let given = Calls()
        let carried = BotSectionsSaver(put: { rev, s in
            given.puts.append((rev, s))
            if given.puts.count == 1 { throw BotSectionsSaver.Conflict(current: theirs) }
            return BotSectionsSnapshot(sections: s, revision: rev + 1, updatedAt: nil)
        }, get: { given.gets += 1; return before })
        _ = await carried.save(edit, over: before)
        check(given.gets == 0 && given.puts[1].0 == 4, "a 409 that carries the list is replayed without another read")

        let twice = Calls()
        let fails = BotSectionsSaver(put: { rev, s in twice.puts.append((rev, s)); throw BotSectionsSaver.Conflict(current: nil) },
                                     get: { twice.gets += 1; return theirs })
        let lost = await fails.save(edit, over: before)
        check(twice.puts.count == 2 && lost == .failed(theirs, conflict: true), "a second 409 stops, reloads and says so")

        struct Down: Error {}
        let offline = BotSectionsSaver(put: { _, _ in throw Down() }, get: { theirs })
        check(await offline.save(edit, over: before) == .failed(before, conflict: false), "a failed save goes back to the list before it")
    }

    static func search() {
        check(HomeSearch.match("acao", in: "Revisar Ação") != nil, "search ignores accents")
        check(HomeSearch.match("LOJA", in: "minha loja") != nil, "search ignores case")
        check(HomeSearch.match("  ", in: "x") == nil, "an empty query matches nothing")
        check(HomeSearch.matches("pix", [nil, "Pagamentos PIX"]) && !HomeSearch.matches("pix", [nil, "nada"]), "any of the texts may match")
        let short = HomeSearch.snippet("Pedido pronto", query: "pronto")
        check(short.text == "Pedido pronto" && short.range.map { String(short.text[$0]) } == "pronto", "a match near the start shows the line from its start")
        let long = HomeSearch.snippet("Uma frase bem comprida que segue por muitas palavras antes de chegar no pedido", query: "pedido")
        check(long.text.hasPrefix("…") && long.range.map { String(long.text[$0]) } == "pedido", "a match far in shows from a word before it, after …")
        check(HomeSearch.Filter.all.shows(.bots) && !HomeSearch.Filter.tasks.shows(.bots), "a filter shows its own kind")
        var recents = HomeSearch.Recents()
        for q in ["a", "b", "c", "d", "e", "f", "g", "h", "i"] { recents.add(q) }
        check(recents.items.count == 8 && recents.items.first == "i", "eight recent searches, newest first")
        recents.add("Ação"); recents.add("acao")
        check(recents.items.first == "acao" && recents.items.filter { $0.lowercased().hasPrefix("a") }.count == 1, "a search typed again moves up, not repeated")
        recents.remove("acao")
        check(!recents.items.contains("acao"), "a recent search can be removed")
    }

    static func calendar() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "America/Sao_Paulo")!
        cal.firstWeekday = 1
        let dec = cal.date(from: DateComponents(year: 2026, month: 12, day: 11))!
        let days = AutomationCalendar.monthDays(of: dec, calendar: cal)
        check(days.count % 7 == 0 && days.count >= 28, "the month grid is whole weeks")
        check(cal.component(.day, from: days.first!) == 29 && cal.component(.month, from: days.first!) == 11, "December 2026 starts on Tuesday, after two November days")
        let window = AutomationCalendar.window(for: dec, calendar: cal)
        check(window.duration <= AutomationCalendar.maxWindow && window.end > window.start, "a read is never longer than 45 days")
        check(window.start == cal.date(from: DateComponents(year: 2026, month: 11, day: 24))!, "a read starts a week before the month")
        check(AutomationCalendar.date("2026-12-11T12:00:00.123Z") != nil && AutomationCalendar.date("2026-12-11T12:00:00Z") != nil, "ISO times with and without fractions")
        let json = """
        {"from":"2026-11-24T03:00:00Z","to":"2027-01-08T03:00:00Z","truncated":false,
         "automations":[{"id":"t1","name":"Resumo","enabled":true,"canManage":false,"targetSessionId":null,"scheduleDescription":"Todo dia","cronExpression":"0 9 * * *","timeZone":"America/Sao_Paulo"}],
         "runs":[{"automationId":"t1","at":"2026-12-11T12:00:00Z","state":"past"},{"automationId":"t1","at":"2026-12-12T12:00:00.000Z","state":"upcoming"},
                 {"automationId":"t1","at":"2026-12-10T12:00:00Z","state":"missed"},{"automationId":"t1","at":"2026-12-09T12:00:00Z","state":"ran"},
                 {"automationId":"gone","at":"2026-12-09T13:00:00Z","state":"failed"}]}
        """
        guard let page = try? AutomationRunsPage.decode(Data(json.utf8)) else { return check(false, "the runs page decodes") }
        check(page.runs.count == 5 && page.runs[3].state == .past, "an unknown state reads as past, never as ran")
        check(page.runs[2].state == .missed && page.runs[1].state == .upcoming, "missed and upcoming are kept")
        let byDay = AutomationCalendar.runsByDay(page.runs, calendar: cal)
        check(byDay[cal.startOfDay(for: page.runs[0].at)]?.count == 1 && byDay.count == 4, "runs are grouped by the device's day")
        check(AutomationCalendar.dots(9) == 4 && AutomationCalendar.dots(2) == 2, "at most four dots under a day")
        let now = AutomationCalendar.date("2026-12-11T13:00:00Z")!
        check(AutomationCalendar.next(3, of: "t1", in: page.runs, after: now) == [page.runs[1].at], "the next runs are after now")
        check(AutomationCalendar.rows(page.runs, automations: page.automations).count == 4, "a run of an automation not listed is left out")
        check(AutomationCalendar.weekdaySymbols(calendar: cal).count == 7, "seven weekday initials")
    }

    static func capabilities() {
        check(MexericaHomeCapabilities(data: Data(#"{"botSections":1,"automationCalendar":1}"#.utf8)) == MexericaHomeCapabilities(botSections: true, automationCalendar: true), "version 1 turns each feature on")
        check(MexericaHomeCapabilities(data: Data(#"{"botSections":2}"#.utf8)) == .none, "an unknown version, or a missing key, is off")
        check(MexericaHomeCapabilities(data: Data(#"{"botSections":"1","automationCalendar":1}"#.utf8)) == MexericaHomeCapabilities(automationCalendar: true), "a malformed key is off without hiding the other")
        check(MexericaHomeCapabilities(data: Data("<html>".utf8)) == .none, "an older server's answer is nothing")
    }
}
