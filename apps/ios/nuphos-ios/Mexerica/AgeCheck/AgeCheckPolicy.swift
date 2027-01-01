import Foundation

/// What the system said about the person's age. Used at once: never saved nor sent anywhere.
enum AgeAnswer: Equatable, Sendable {
    /// The law where the person lives does not ask for it.
    case notRequired
    /// The age the range starts at, none for the youngest one, and the age it ends at, none for the oldest.
    /// Apple gives that end as the next range's start or as the year before it; both decide the same.
    case range(from: Int?, to: Int?)
    case declined
    /// An older system, no connection or an account without a range.
    case unavailable
}

/// Every choice of the age check, in one place. The values are provisional until counsel confirms them.
struct AgeCheckPolicy: Sendable {
    enum Places: Sendable { case whereTheLawAsks, everywhere }
    enum WithoutAnswer: Sendable { case opens, closes }
    enum Verdict: Equatable, Sendable { case opens, tooYoung, unconfirmed }

    /// Off: turning it on also needs the `com.apple.developer.declared-age-range` entitlement in the profile.
    var isOn = false
    /// One of `gates`.
    var minimumAge = 16
    var places = Places.whereTheLawAsks
    /// The system can use the ranges of the local law instead of `gates`, so one may hold the minimum age inside it,
    /// such as "under 18", which can be a child.
    var whenRangeCrosses = WithoutAnswer.closes
    var whenDeclined = WithoutAnswer.opens
    var whenUnavailable = WithoutAnswer.opens

    /// The ages the ranges start at, as the laws of Texas and California split them.
    static let gates = (13, 16, 18)
    static let current = AgeCheckPolicy()

    func verdict(_ answer: AgeAnswer) -> Verdict {
        switch answer {
        case .notRequired: .opens
        case .range(let from?, _) where from >= minimumAge: .opens
        case .range(_, let to?) where to <= minimumAge: .tooYoung
        case .range(nil, nil): .tooYoung
        case .range: verdict(whenRangeCrosses)
        case .declined: verdict(whenDeclined)
        case .unavailable: verdict(whenUnavailable)
        }
    }

    private func verdict(_ choice: WithoutAnswer) -> Verdict { choice == .opens ? .opens : .unconfirmed }
}

/// Whether what works away from the app's window may work: sharing, replies to a notification, the car
/// and the Agents' requests. Only this yes or no stays on the device, never the age range.
enum AgeCheckDoor {
    private static let key = "mexerica.ageCheck.opens"
    nonisolated(unsafe) static let shared = UserDefaults(suiteName: "group.computer.mexerica.appios") ?? .standard

    /// Closed until the app opens once with the check on: these places cannot ask.
    static func isOpen(_ policy: AgeCheckPolicy = .current, in defaults: UserDefaults = shared) -> Bool {
        !policy.isOn || defaults.bool(forKey: key)
    }

    static func keep(_ opens: Bool, in defaults: UserDefaults = shared) { defaults.set(opens, forKey: key) }

    struct Closed: LocalizedError {
        var errorDescription: String? { String(localized: "Open Mexerica first.") }
    }
}
