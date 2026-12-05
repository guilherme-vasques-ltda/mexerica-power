import Foundation
import Observation

/// What a Mexerica server announces for the chat's message queue (MEP-162).
/// Each key is present only when on. An older server answers 404; that, any
/// other error, or an answer that cannot be read all leave every feature off.
struct MexericaQueueCapabilities: Equatable, Sendable {
    var queueFirst = false

    static let off = MexericaQueueCapabilities()

    static func decode(_ data: Data) -> MexericaQueueCapabilities {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = json else { return .off }
        func on(_ key: String) -> Bool { json[key]?.boolValue == true }
        return MexericaQueueCapabilities(queueFirst: on("queueFirst"))
    }
}

extension AgentChatAPI {
    /// The capabilities each server announced, read again after five minutes.
    private static var mexericaQueueCapabilityCache: [String: (at: Date, value: MexericaQueueCapabilities)] = [:]
    static let mexericaQueueCapabilityLifetime: TimeInterval = 5 * 60

    /// `GET /agent/mexerica-queue/capabilities`: everything off unless the server says otherwise.
    static func mexericaQueueCapabilities(token: String, teamId: String, now: Date = .now) async -> MexericaQueueCapabilities {
        let key = NuphosAPI.baseURL(for: token).absoluteString
        if let cached = mexericaQueueCapabilityCache[key], now.timeIntervalSince(cached.at) < mexericaQueueCapabilityLifetime {
            return cached.value
        }
        do {
            let data = try await send("GET", "agent/mexerica-queue/capabilities",
                query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none)
            let value = MexericaQueueCapabilities.decode(data)
            mexericaQueueCapabilityCache[key] = (now, value)
            return value
        } catch Conflict.other(_, _, let status) where status == 404 {
            mexericaQueueCapabilityCache[key] = (now, .off)
            return .off
        } catch {
            return .off
        }
    }

    static func forgetMexericaQueueCapabilities() { mexericaQueueCapabilityCache = [:] }
}

/// One chat's queue features: what the server announced, read before the queue.
@Observable
final class MexericaQueue {
    private(set) var capabilities = MexericaQueueCapabilities.off
    /// Messages this app queued with text alone: "Send now" can hand the runtime all of them.
    private(set) var textOnly: Set<String> = []

    @ObservationIgnored private let token: String
    @ObservationIgnored private let teamId: String
    @ObservationIgnored private let sessionId: String

    init(token: String, teamId: String, sessionId: String) {
        self.token = token
        self.teamId = teamId
        self.sessionId = sessionId
    }

    var queueFirst: Bool { capabilities.queueFirst }

    /// The server keeps this many characters of a waiting message's text; a longer one reads cut short.
    static let queuedTextLimit = 4_000

    /// Records what this app queued: steering sends text only, so a message with attachments never steers.
    func noteQueued(_ id: String, attachments: Bool) {
        if attachments { textOnly.remove(id) } else { textOnly.insert(id) }
    }

    /// "Send now" only for a message whose whole content the app holds: queued here with text alone,
    /// and short enough that the queue did not cut it. Any other stays in the queue.
    func canSendNow(_ item: AgentChatAPI.QueuedMessage) -> Bool {
        textOnly.contains(item.id) && !item.text.isEmpty && item.text.utf16.count < Self.queuedTextLimit
    }

    /// Editing takes the message out of the queue and hands back its text alone, so it is offered
    /// only for the same messages: any other would lose its attachments or the end of its text.
    func canEdit(_ item: AgentChatAPI.QueuedMessage) -> Bool { canSendNow(item) }

    /// Reads the queue, after the server's capabilities; without them it reads as it always did.
    func read() async throws -> AgentChatAPI.Queue {
        let announced = await AgentChatAPI.mexericaQueueCapabilities(token: token, teamId: teamId)
        if announced != capabilities { capabilities = announced }
        return try await AgentChatAPI.queue(token: token, teamId: teamId, sessionId: sessionId)
    }
}
