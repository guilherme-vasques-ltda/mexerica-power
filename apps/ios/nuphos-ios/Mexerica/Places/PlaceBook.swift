import Foundation

/// Which border starts an automation by place.
nonisolated enum PlaceEvent: String, Codable, Equatable, Sendable { case arrive, leave }

/// A spot the person saved, and the last time this device noticed them arriving there or leaving.
/// There is no trail: only one arrival and one departure are kept.
nonisolated struct SavedPlace: Codable, Equatable, Identifiable, Sendable {
    /// How far from the pin still counts as there. iOS is unreliable with anything much smaller.
    static let radius: Double = 200

    var id = UUID().uuidString
    var name: String
    var latitude: Double
    var longitude: Double
    var arrivedAt: Date?
    var leftAt: Date?
    /// Whether the person is there, nil until iOS says so for the first time.
    var inside: Bool?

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

/// What this device alone knows of an automation by place: where it is. The server has only `event`.
nonisolated struct PlaceAutomation: Codable, Equatable, Identifiable, Sendable {
    /// The automation's id on the server.
    let id: String
    let teamId: String
    var placeId: String
    var event: PlaceEvent
    var enabled = true
}

/// One crossing that should start an automation, and what came of it. While `waiting` it still has
/// to reach the server; its id makes the server start it once however many times it arrives.
nonisolated struct PlaceStart: Codable, Equatable, Identifiable, Sendable {
    enum Outcome: String, Codable, Sendable { case waiting, started, paused, offline, refused }

    let id: String
    let automationId: String
    let teamId: String
    let event: PlaceEvent
    let at: Date
    var outcome = Outcome.waiting
}

/// The places of one account on this device, the automations that use them, and the rules for what
/// counts as an arrival.
nonisolated struct PlaceBook: Codable, Equatable, Sendable {
    /// iOS watches at most twenty areas for each app.
    static let limit = 20
    /// An arrival that could not be told by then is no longer news.
    static let staleAfter: TimeInterval = 60 * 60
    /// iOS can see somebody at the edge come and go; the same border again so soon is the same visit.
    static let sameVisit: TimeInterval = 10 * 60
    /// How many past starts are kept for each automation.
    static let kept = 10

    private(set) var places: [SavedPlace] = []
    private(set) var automations: [PlaceAutomation] = []
    /// Oldest first.
    private(set) var starts: [PlaceStart] = []

    init() {}

    private enum CodingKeys: String, CodingKey { case places, automations, starts }

    /// A file from before automations has only places.
    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        places = try values.decode([SavedPlace].self, forKey: .places)
        automations = try values.decodeIfPresent([PlaceAutomation].self, forKey: .automations) ?? []
        starts = try values.decodeIfPresent([PlaceStart].self, forKey: .starts) ?? []
    }

    var isFull: Bool { places.count >= Self.limit }
    /// Only what an automation uses is watched: a place saved for later needs no permission.
    var watched: [SavedPlace] { places.filter { place in automations.contains { $0.placeId == place.id && $0.enabled } } }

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

    /// The automations that used it stay on the server and ask for another place here.
    mutating func remove(_ id: String) {
        places.removeAll { $0.id == id }
        automations.removeAll { $0.placeId == id }
    }

    /// Watching starts again after a stop: where the person was before is no longer known.
    mutating func restart(_ id: String) { change(id) { $0.inside = nil } }

    /// Where the person already was when the watching started. That is no arrival.
    mutating func settle(_ id: String, inside: Bool) { change(id) { if $0.inside == nil { $0.inside = inside } } }

    /// iOS says a border was crossed. Answers with what it starts; the same side twice is one visit.
    @discardableResult
    mutating func crossed(_ id: String, arriving: Bool, at now: Date) -> [PlaceStart] {
        var news = false
        change(id) { place in
            guard place.inside != arriving else { return }
            place.inside = arriving
            if arriving { place.arrivedAt = now } else { place.leftAt = now }
            news = true
        }
        guard news else { return [] }
        let event: PlaceEvent = arriving ? .arrive : .leave
        let begun = automations
            .filter { $0.placeId == id && $0.event == event && $0.enabled }
            .filter { automation in
                !starts.contains { $0.automationId == automation.id && $0.event == event && now.timeIntervalSince($0.at) < Self.sameVisit }
            }
            .map { PlaceStart(id: UUID().uuidString, automationId: $0.id, teamId: $0.teamId, event: event, at: now) }
        starts += begun
        return begun
    }

    private mutating func change(_ id: String, _ edit: (inout SavedPlace) -> Void) {
        guard let index = places.firstIndex(where: { $0.id == id }) else { return }
        edit(&places[index])
    }

    // MARK: Automations

    func place(of automationId: String) -> SavedPlace? {
        guard let automation = automations.first(where: { $0.id == automationId }) else { return nil }
        return places.first { $0.id == automation.placeId }
    }

    @discardableResult
    mutating func use(_ automation: PlaceAutomation) -> Bool {
        guard places.contains(where: { $0.id == automation.placeId }) else { return false }
        automations.removeAll { $0.id == automation.id }
        automations.append(automation)
        return true
    }

    /// What the server says now of a team's automations: one deleted elsewhere is forgotten, and one
    /// paused or turned around elsewhere is so here too.
    mutating func follow(_ known: [(id: String, event: PlaceEvent, enabled: Bool)], teamId: String) {
        automations = automations.compactMap { automation in
            guard automation.teamId == teamId else { return automation }
            guard let now = known.first(where: { $0.id == automation.id }) else { return nil }
            var next = automation
            next.event = now.event
            next.enabled = now.enabled
            return next
        }
        starts.removeAll { start in start.teamId == teamId && !known.contains { $0.id == start.automationId } }
    }

    // MARK: What a crossing started

    var waiting: [PlaceStart] { starts.filter { $0.outcome == .waiting } }

    /// Newest first.
    func starts(of automationId: String) -> [PlaceStart] { starts.filter { $0.automationId == automationId }.reversed() }

    mutating func settle(_ startId: String, _ outcome: PlaceStart.Outcome) {
        guard let index = starts.firstIndex(where: { $0.id == startId && $0.outcome == .waiting }) else { return }
        starts[index].outcome = outcome
        trim()
    }

    mutating func expire(at now: Date) {
        for start in waiting where now.timeIntervalSince(start.at) >= Self.staleAfter { settle(start.id, .offline) }
    }

    private mutating func trim() {
        for id in Set(starts.map(\.automationId)) {
            let done = starts.filter { $0.automationId == id && $0.outcome != .waiting }
            let old = Set(done.dropLast(Self.kept).map(\.id))
            starts.removeAll { old.contains($0.id) }
        }
    }
}

/// The saved place a person named out loud. Never a guess: the name has to be the whole of it.
nonisolated enum PlaceName {
    static func match(_ said: String, in places: [SavedPlace]) -> SavedPlace? {
        let heard = words(said)
        guard !heard.isEmpty else { return nil }
        let exact = places.filter { words($0.name) == heard }
        if !exact.isEmpty { return exact.count == 1 ? exact[0] : nil }
        // "the office", "o escritório", "a la oficina": the short words before a name are not part of it.
        let short = heard.prefix { $0.count <= 3 }.count
        for skipped in stride(from: 1, through: min(short, heard.count - 1), by: 1) {
            let found = places.filter { words($0.name) == Array(heard.dropFirst(skipped)) }
            if !found.isEmpty { return found.count == 1 ? found[0] : nil }
        }
        return nil
    }

    private static func words(_ text: String) -> [String] {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
            .split { !$0.isLetter && !$0.isNumber }
            .map(String.init)
    }
}
