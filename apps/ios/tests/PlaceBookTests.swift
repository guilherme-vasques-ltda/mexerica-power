import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// What counts as arriving at a saved place and leaving it. Made-up places only.
@main
enum PlaceBookTests {
    static func main() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func at(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }

        var book = PlaceBook()
        check(book.save(SavedPlace(id: "a", name: "  Office ", latitude: 10, longitude: 20)) && book.places[0].name == "Office", "saved, with a clean name")
        check(!book.save(SavedPlace(name: "   ", latitude: 10, longitude: 20)), "a place needs a name")
        check(!book.save(SavedPlace(name: "Nowhere", latitude: 91, longitude: 20)) && !book.save(SavedPlace(name: "Nowhere", latitude: .nan, longitude: 20)), "and a spot on Earth")

        // Saved while standing there: that is no arrival. Leaving and coming back are news, once each.
        book.settle("a", inside: true)
        check(book.places[0].lastVisit == nil, "being there already is no arrival")
        check(!book.crossed("a", arriving: true, at: at(1)), "iOS repeating the same side is no news")
        check(book.crossed("a", arriving: false, at: at(5)) && book.places[0].lastVisit == .left(at(5)), "left")
        book.settle("a", inside: true)
        check(book.places[0].inside == false, "a late reading never overrides a border")
        check(book.crossed("a", arriving: true, at: at(9)) && book.places[0].lastVisit == .arrived(at(9)), "arrived")
        check(!book.crossed("a", arriving: true, at: at(10)) && book.places[0].arrivedAt == at(9), "a repeated event changes nothing")
        check(!book.crossed("gone", arriving: true, at: at(10)), "a place that was deleted")

        // A switch that is off notes nothing, but the side is still known.
        var quiet = book.places[0]
        quiet.departures = false
        check(book.save(quiet) && !book.crossed("a", arriving: false, at: at(20)) && book.places[0].leftAt == at(5), "departures off: not noted")
        check(book.crossed("a", arriving: true, at: at(30)), "the next arrival is still news")
        quiet.arrivals = false
        check(book.save(quiet) && book.watched.isEmpty, "both off: nothing to watch")

        // An edit keeps what was noticed meanwhile, and a moved pin forgets it.
        check(book.places[0].arrivedAt == at(30), "the editor's older copy does not undo a visit")
        quiet.latitude = 11
        check(book.save(quiet) && book.places[0].lastVisit == nil && book.places[0].inside == nil, "a moved pin starts again")

        // Watching again after a stop: a side known from before is not trusted.
        var again = PlaceBook()
        again.save(SavedPlace(id: "b", name: "Gym", latitude: 1, longitude: 1))
        again.crossed("b", arriving: true, at: now)
        again.restart("b")
        again.settle("b", inside: false)
        check(again.crossed("b", arriving: true, at: at(60)), "an arrival after the stop counts")

        // Twenty at most; the ones there can still be changed.
        for index in 1...30 { again.save(SavedPlace(id: "p\(index)", name: "P\(index)", latitude: 1, longitude: 1)) }
        check(again.places.count == PlaceBook.limit && again.isFull, "twenty places")
        check(again.save(SavedPlace(id: "b", name: "Club", latitude: 1, longitude: 1)), "a full list still edits")
        again.remove("b")
        check(!again.isFull && !again.places.contains { $0.id == "b" }, "deleted")

        let copy = try JSONDecoder().decode(PlaceBook.self, from: JSONEncoder().encode(book))
        check(copy == book, "it reads back what it wrote")
        print("Place book tests passed")
    }
}
