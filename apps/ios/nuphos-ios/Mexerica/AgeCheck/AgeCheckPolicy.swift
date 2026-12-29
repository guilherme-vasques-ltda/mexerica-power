import Foundation

/// What the system said about the person's age. Used at once: never saved nor sent anywhere.
enum AgeAnswer: Equatable, Sendable {
    /// The law where the person lives does not ask for it.
    case notRequired
    /// The lowest age of the range; nil is the youngest one, which has none.
    case from(Int?)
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
    var whenDeclined = WithoutAnswer.opens
    var whenUnavailable = WithoutAnswer.opens

    /// The ages the ranges start at, as the laws of Texas and California split them.
    static let gates = (13, 16, 18)
    static let current = AgeCheckPolicy()

    func verdict(_ answer: AgeAnswer) -> Verdict {
        switch answer {
        case .notRequired: .opens
        case .from(let age): (age ?? 0) >= minimumAge ? .opens : .tooYoung
        case .declined: whenDeclined == .opens ? .opens : .unconfirmed
        case .unavailable: whenUnavailable == .opens ? .opens : .unconfirmed
        }
    }
}
