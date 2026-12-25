import Foundation

/// A spot the person saved, and the last time this device noticed them arriving there or leaving.
/// There is no trail: only one arrival and one departure are kept.
nonisolated struct SavedPlace: Codable, Equatable, Identifiable, Sendable {
    /// How far from the pin still counts as there. iOS is unreliable with anything much smaller.
    static let radius: Double = 200

    var id = UUID().uuidString
    var name: String
    var latitude: Double
    var longitude: Double
    var arrivals = true
    var departures = true
    var arrivedAt: Date?
    var leftAt: Date?
    /// Whether the person is there, nil until iOS says so for the first time.
    var inside: Bool?

    /// With both switches off there is nothing to notice.
    var watched: Bool { arrivals || departures }

    enum Visit: Equatable, Sendable { case arrived(Date), left(Date) }

    /// The newest of the two, nil when nothing was noticed yet.
    var lastVisit: Visit? {
        switch (arrivedAt, leftAt) {
        case (let arrived?, let left?): arrived > left ? .arrived(arrived) : .left(left)
        case (let arrived?, nil): .arrived(arrived)
        case (nil, let left?): .left(left)
        case (nil, nil): nil
        }
    }
}

/// The places of one account on this device, and the rules for what counts as an arrival.
nonisolated struct PlaceBook: Codable, Equatable, Sendable {
    /// iOS watches at most twenty areas for each app.
    static let limit = 20

    private(set) var places: [SavedPlace] = []

    var isFull: Bool { places.count >= Self.limit }
    var watched: [SavedPlace] { places.filter(\.watched) }

    /// Adds the place or replaces the one with its id. A place without a name, a spot that is not on
    /// Earth, or one more than iOS watches is refused.
    @discardableResult
    mutating func save(_ place: SavedPlace) -> Bool {
        var place = place
        place.name = String(place.name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(60))
        guard !place.name.isEmpty, (-90...90).contains(place.latitude), (-180...180).contains(place.longitude) else { return false }
        guard let index = places.firstIndex(where: { $0.id == place.id }) else {
            guard !isFull else { return false }
            places.append(place)
            return true
        }
        let old = places[index]
        // What was noticed at the old spot says nothing of the new one.
        if old.latitude != place.latitude || old.longitude != place.longitude {
            place.arrivedAt = nil
            place.leftAt = nil
            place.inside = nil
        } else {
            // Noticed while the editor was open.
            place.arrivedAt = old.arrivedAt
            place.leftAt = old.leftAt
            place.inside = old.inside
        }
        places[index] = place
        return true
    }

    mutating func remove(_ id: String) { places.removeAll { $0.id == id } }

    /// Watching starts again after a stop: where the person was before is no longer known.
    mutating func restart(_ id: String) { change(id) { $0.inside = nil } }

    /// Where the person already was when the watching started. That is no arrival.
    mutating func settle(_ id: String, inside: Bool) { change(id) { if $0.inside == nil { $0.inside = inside } } }

    /// iOS says a border was crossed. True when it is news the person asked for; the same side twice is one visit.
    @discardableResult
    mutating func crossed(_ id: String, arriving: Bool, at now: Date) -> Bool {
        var news = false
        change(id) { place in
            guard place.inside != arriving else { return }
            place.inside = arriving
            guard arriving ? place.arrivals : place.departures else { return }
            if arriving { place.arrivedAt = now } else { place.leftAt = now }
            news = true
        }
        return news
    }

    private mutating func change(_ id: String, _ edit: (inout SavedPlace) -> Void) {
        guard let index = places.firstIndex(where: { $0.id == id }) else { return }
        edit(&places[index])
    }
}
