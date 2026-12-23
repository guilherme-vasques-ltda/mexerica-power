import Foundation
import Observation

/// Whether a Bot may write to its owner first (MEP-1769), as the server keeps it. An answer this app cannot read
/// fails to decode; it never reads as off.
struct BotInitiative: Decodable, Equatable, Sendable {
    struct Limits: Decodable, Equatable, Sendable {
        let perBot: Int
        let perPerson: Int
        let ignored: Int
    }

    /// False without a private chat between the person and the Bot: it has nowhere to speak.
    let available: Bool
    /// Why it is not available. Nil from a server that does not say.
    let deletionPending: Bool?
    var enabled: Bool
    /// Minutes after midnight.
    let quietStart: Int
    let quietEnd: Int
    /// When it turned itself off for lack of answers.
    let turnedOffAt: String?
    let limits: Limits

    var canChange: Bool { available || enabled }
    var hasQuietHours: Bool { enabled && quietStart != quietEnd }
}

protocol BotInitiativeServer {
    /// Nil on a 404: an older server, or a Bot that is not the person's.
    func read() async throws -> BotInitiative?
    func save(enabled: Bool) async throws -> BotInitiative
}

@Observable
final class BotInitiativeModel {
    /// Nil hides the card, unless `unread`.
    private(set) var choice: BotInitiative?
    /// The server has this, but the choice could not be read: said, never shown as off.
    private(set) var unread = false
    private(set) var busy = false
    private(set) var failed = false
    @ObservationIgnored private let server: BotInitiativeServer

    init(server: BotInitiativeServer) { self.server = server }

    func load() async {
        do {
            choice = try await server.read()
            unread = false
        } catch {
            unread = !Task.isCancelled
        }
    }

    /// Shows the change at once; a refused save puts the switch back and says so.
    func set(_ enabled: Bool) async {
        guard let before = choice, !busy else { return }
        choice?.enabled = enabled
        busy = true
        failed = false
        defer { busy = false }
        do { choice = try await server.save(enabled: enabled) } catch {
            choice = before
            failed = !(error is CancellationError)
        }
    }
}
