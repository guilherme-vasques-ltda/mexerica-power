import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// What counts as arriving at a saved place and leaving it, and what that starts. Made-up places only.
@main
enum PlaceBookTests {
    static let now = Date(timeIntervalSince1970: 1_800_000_000)
    static func at(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }

    static func main() throws {
        try places()
        try starts()
        names()
        try notices()
        print("Place book tests passed")
    }

    static func places() throws {
        var book = PlaceBook()
        check(book.save(SavedPlace(id: "a", name: "  Office ", latitude: 10, longitude: 20)) && book.places[0].name == "Office", "saved, with a clean name")
        check(!book.save(SavedPlace(name: "   ", latitude: 10, longitude: 20)), "a place needs a name")
        check(!book.save(SavedPlace(name: "Nowhere", latitude: 91, longitude: 20)) && !book.save(SavedPlace(name: "Nowhere", latitude: .nan, longitude: 20)), "and a spot on Earth")

        // Saved while standing there: that is no arrival. Leaving and coming back are news, once each.
        book.settle("a", inside: true)
        book.crossed("a", arriving: true, at: at(1))
        check(book.places[0].lastVisit == nil, "being there already is no arrival, nor is iOS repeating the same side")
        book.crossed("a", arriving: false, at: at(5))
        check(book.places[0].lastVisit == .left(at(5)), "left")
        book.settle("a", inside: true)
        check(book.places[0].inside == false, "a late reading never overrides a border")
        book.crossed("a", arriving: true, at: at(9))
        check(book.places[0].lastVisit == .arrived(at(9)), "arrived")
        book.crossed("a", arriving: true, at: at(10))
        check(book.places[0].arrivedAt == at(9), "a repeated event changes nothing")
        check(book.crossed("gone", arriving: true, at: at(10)).isEmpty, "a place that was deleted")

        // An edit keeps what was noticed meanwhile, and a moved pin forgets it.
        var older = SavedPlace(id: "a", name: "Work", latitude: 10, longitude: 20)
        check(book.save(older) && book.places[0].arrivedAt == at(9), "the editor's older copy does not undo a visit")
        older.latitude = 11
        check(book.save(older) && book.places[0].lastVisit == nil && book.places[0].inside == nil, "a moved pin starts again")

        // Watching again after a stop: a side known from before is not trusted.
        var again = PlaceBook()
        again.save(SavedPlace(id: "b", name: "Gym", latitude: 1, longitude: 1))
        again.crossed("b", arriving: true, at: now)
        again.restart("b")
        again.settle("b", inside: false)
        again.crossed("b", arriving: true, at: at(60))
        check(again.places[0].arrivedAt == at(60), "an arrival after the stop counts")

        // Twenty at most; the ones there can still be changed.
        for index in 1...30 { again.save(SavedPlace(id: "p\(index)", name: "P\(index)", latitude: 1, longitude: 1)) }
        check(again.places.count == PlaceBook.limit && again.isFull, "twenty places")
        check(again.save(SavedPlace(id: "b", name: "Club", latitude: 1, longitude: 1)), "a full list still edits")
        again.remove("b")
        check(!again.isFull && !again.places.contains { $0.id == "b" }, "deleted")

        let copy = try JSONDecoder().decode(PlaceBook.self, from: JSONEncoder().encode(book))
        check(copy == book, "it reads back what it wrote")
        let before = #"{"places":[{"id":"a","name":"Office","latitude":1,"longitude":2,"arrivals":true,"departures":false}]}"#
        let read = try JSONDecoder().decode(PlaceBook.self, from: Data(before.utf8))
        check(read.places.map(\.name) == ["Office"] && read.automations.isEmpty && read.watched.isEmpty, "a list from before automations still opens")
    }

    static func starts() throws {
        var book = PlaceBook()
        book.save(SavedPlace(id: "a", name: "Office", latitude: 10, longitude: 20))
        check(book.watched.isEmpty, "a place no automation uses is not watched")
        check(!book.use(PlaceAutomation(id: "x", teamId: "t", placeId: "nowhere", event: .arrive)), "an automation needs a saved place")
        check(book.use(PlaceAutomation(id: "in", teamId: "t", placeId: "a", event: .arrive)), "an arrival")
        check(book.use(PlaceAutomation(id: "out", teamId: "t", placeId: "a", event: .leave)), "and a departure")
        check(book.watched.map(\.id) == ["a"] && book.place(of: "in")?.name == "Office", "the place is watched once")

        book.settle("a", inside: false)
        let first = book.crossed("a", arriving: true, at: at(0))
        check(first.map(\.automationId) == ["in"] && first[0].event == .arrive && book.waiting == first, "an arrival starts only what waits for one")
        check(book.crossed("a", arriving: true, at: at(1)).isEmpty, "the same side twice starts nothing")
        check(book.crossed("a", arriving: false, at: at(2)).map(\.automationId) == ["out"], "a departure starts the other")
        check(book.crossed("a", arriving: true, at: at(4)).isEmpty, "back at the edge within ten minutes is the same visit")
        book.crossed("a", arriving: false, at: at(20))
        check(book.crossed("a", arriving: true, at: at(30)).count == 1, "a new visit starts it again")

        book.settle(first[0].id, .started)
        book.settle(first[0].id, .offline)
        check(book.starts(of: "in").last?.outcome == .started, "what is settled stays so")
        book.expire(at: at(79))
        check(book.waiting.count == 2, "within the hour they still wait")
        book.expire(at: at(90))
        check(book.waiting.isEmpty && book.starts(of: "in").first?.outcome == .offline, "after an hour an arrival is no longer news")

        // Paused, turned around or deleted elsewhere; another team's are left alone.
        book.use(PlaceAutomation(id: "other", teamId: "t2", placeId: "a", event: .arrive))
        book.follow([(id: "in", event: .arrive, enabled: false)], teamId: "t")
        check(book.automations.map(\.id) == ["in", "other"] && book.starts(of: "out").isEmpty, "one deleted elsewhere is forgotten")
        book.restart("a")
        check(book.crossed("a", arriving: true, at: at(200)).map(\.automationId) == ["other"], "a paused one does not start")
        book.follow([], teamId: "t2")
        check(book.watched.isEmpty, "with all of them paused or gone, nothing is watched")
        book.follow([(id: "in", event: .leave, enabled: true)], teamId: "t")
        check(book.crossed("a", arriving: false, at: at(300)).map(\.automationId) == ["in"], "turned around elsewhere")

        for index in 1...30 {
            book.crossed("a", arriving: true, at: at(300 + Double(index) * 40 - 20))
            for start in book.crossed("a", arriving: false, at: at(300 + Double(index) * 40)) { book.settle(start.id, .started) }
        }
        check(book.starts(of: "in").count <= PlaceBook.kept + 1, "only the latest ones are kept")
        check(try JSONDecoder().decode(PlaceBook.self, from: JSONEncoder().encode(book)) == book, "the automations are kept too")
        book.remove("a")
        check(book.automations.isEmpty, "without its place an automation asks for another one")
    }

    static func names() {
        let places = ["Escritório", "Casa", "Casa da Mãe", "Gym", "公司", "Gym 2"].map { SavedPlace(id: $0, name: $0, latitude: 1, longitude: 1) }
        for (said, found) in [("escritorio", "Escritório"), ("o escritório", "Escritório"), ("Ao Escritório.", "Escritório"), ("casa", "Casa"),
                              ("a casa da mãe", "Casa da Mãe"), ("the gym", "Gym"), ("公司", "公司"), ("gym 2", "Gym 2")] {
            check(PlaceName.match(said, in: places)?.id == found, "\(said) is \(found)")
        }
        for said in ["casa da praia", "casa do pai", "academia", "", "the", "minha casa nova", "gym 3"] {
            check(PlaceName.match(said, in: places) == nil, "\(said) is no saved place, and none is guessed")
        }
        let twins = ["Casa", "casa"].map { SavedPlace(name: $0, latitude: 1, longitude: 1) }
        check(PlaceName.match("casa", in: twins) == nil, "two with one name are not chosen between")
    }

    static func notices() throws {
        let start = PlaceStart(id: "11111111-1111-4111-8111-111111111111", automationId: "a1", teamId: "t1", event: .leave, at: now)
        check(PlaceNoticeRequest.path(start) == "teams/t1/mexerica-home/place-automations/a1/crossings", "the server's route")
        check(String(decoding: try PlaceNoticeRequest.body(start), as: UTF8.self) == #"{"event":"leave","requestId":"11111111-1111-4111-8111-111111111111"}"#,
              "only which way, never where")
        func outcome(_ status: Int, _ body: String = "") -> PlaceStart.Outcome? { PlaceNoticeRequest.outcome(status: status, data: Data(body.utf8)) }
        check(outcome(200, #"{"started":true}"#) == .started && outcome(200, #"{"started":true,"duplicate":true}"#) == .started, "started, or already was")
        check(outcome(200, #"{"started":false,"reason":"paused"}"#) == .paused, "a no is final")
        check(outcome(500) == nil && outcome(503) == nil && outcome(429) == nil, "a server in trouble is asked again")
        check(outcome(404) == .refused && outcome(401) == .refused && outcome(200, "no") == .refused, "anything else is dropped")
    }
}
