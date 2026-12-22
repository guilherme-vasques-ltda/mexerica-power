import Foundation
import Observation

/// The order each person gave a team's projects and the ones they pinned, kept on this device.
/// Pinned projects come first; a project nobody placed yet follows the placed ones, as the server lists it.
@MainActor @Observable
final class MexericaProjectOrder {
    struct Saved: Codable, Equatable {
        var order: [String] = []
        var pinned: [String] = []
    }

    static let shared = MexericaProjectOrder()
    static let key = "mexerica.projects.order"
    private let defaults: UserDefaults
    private var teams: [String: Saved]

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        teams = defaults.data(forKey: Self.key).flatMap { try? JSONDecoder().decode([String: Saved].self, from: $0) } ?? [:]
    }

    func isPinned(_ id: String, team: String) -> Bool { teams[team]?.pinned.contains(id) == true }

    func arrange<Item>(_ items: [Item], team: String, id: (Item) -> String) -> [Item] {
        Self.arrange(items, saved: teams[team] ?? Saved(), id: id)
    }

    /// Pins or unpins `id`. A pin goes after the ones already pinned.
    func togglePin(_ id: String, team: String) {
        change(team) { saved in
            if saved.pinned.contains(id) { saved.pinned.removeAll { $0 == id } } else { saved.pinned.append(id) }
        }
    }

    /// Keeps `ids`, the whole list as the person left it. The pinned ones stay first among themselves.
    func place(_ ids: [String], team: String) {
        change(team) { saved in
            let pinned = Set(saved.pinned)
            saved.order = ids
            saved.pinned = ids.filter(pinned.contains)
        }
    }

    nonisolated static func arrange<Item>(_ items: [Item], saved: Saved, id: (Item) -> String) -> [Item] {
        let pins = Dictionary(saved.pinned.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        let places = Dictionary(saved.order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        return items.enumerated().sorted { a, b in
            let x = id(a.element), y = id(b.element)
            let left = (pins[x] ?? .max, places[x] ?? .max, a.offset), right = (pins[y] ?? .max, places[y] ?? .max, b.offset)
            return left < right
        }.map(\.element)
    }

    private func change(_ team: String, _ body: (inout Saved) -> Void) {
        var saved = teams[team] ?? Saved()
        body(&saved)
        teams[team] = saved
        if let data = try? JSONEncoder().encode(teams) { defaults.set(data, forKey: Self.key) }
    }
}
