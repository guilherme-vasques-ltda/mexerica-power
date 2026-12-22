import Foundation

/// The plainer words a person asked for on a question card (MEP-1740). It is never an answer:
/// the question stays open with the same options, whatever it says.
struct QuestionExplanation: Codable, Equatable, Hashable, Sendable {
    /// `available`, `pending` or `used` from the server; `failed` only here, when it could not be asked.
    var status: String
    var text: String? = nil

    static let pending = "pending"
    static let failed = "failed"

    var isPending: Bool { status == Self.pending }
    var hasFailed: Bool { status == Self.failed }
    /// A status this app does not know offers nothing to tap.
    var canAsk: Bool { status == "available" || hasFailed }
}
