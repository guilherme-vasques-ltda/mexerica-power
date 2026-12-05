import Foundation
import Observation

/// What a Mexerica server announces for the chat's message queue (MEP-162).
/// Each key is present only when on. An older server answers 404; that, any
/// other error, or an answer that cannot be read all leave every feature off.
struct MexericaQueueCapabilities: Equatable, Sendable {
    var queueFirst = false
    var queueReorder = false

    static let off = MexericaQueueCapabilities()

    static func decode(_ data: Data) -> MexericaQueueCapabilities {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = json else { return .off }
        func on(_ key: String) -> Bool { json[key]?.boolValue == true }
        return MexericaQueueCapabilities(queueFirst: on("queueFirst"), queueReorder: on("queueReorder"))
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

    /// `POST …/mexerica-queue/order`: the caller's own messages in this order, in the places they hold;
    /// the answer is the order the queue really has (a message being delivered keeps its place).
    static func reorderQueue(token: String, teamId: String, sessionId: String, ids: [String]) async throws -> [String] {
        struct Body: Encodable { var ids: [String] }
        struct Order: Decodable { let ids: [String] }
        let data = try await send("POST", "agent/conversations/\(sessionId)/mexerica-queue/order",
            query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Body(ids: ids))
        return try JSONDecoder().decode(Order.self, from: data).ids
    }
}

/// One chat's queue features: what the server announced, read before the queue.
@Observable
final class MexericaQueue {
    private(set) var capabilities = MexericaQueueCapabilities.off
    /// The order shown while a reorder is on its way and until the queue is read again.
    private(set) var order: [String]?
    @ObservationIgnored private var reordering = false
    /// A short line the strip shows after an action on the queue failed.
    var notice: String?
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

    /// The strip is this app's own once the server runs any part of the queue.
    var ownsStrip: Bool { capabilities.queueFirst || capabilities.queueReorder }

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
        let queue = try await AgentChatAPI.queue(token: token, teamId: teamId, sessionId: sessionId)
        if !reordering, order != nil { order = nil }
        return queue
    }

    /// Shows `ids` at once, then the order the server answers; the queue as read on failure.
    func reorder(_ ids: [String]) async {
        guard capabilities.queueReorder else { return }
        order = ids
        reordering = true
        defer { reordering = false }
        do {
            order = try await AgentChatAPI.reorderQueue(token: token, teamId: teamId, sessionId: sessionId, ids: ids)
            notice = nil
        } catch {
            order = nil
            notice = String(localized: "Couldn't reorder the queue.")
        }
    }

    /// `messages` in the order a reorder set, any it does not name after the rest as read.
    func arranged(_ messages: [AgentChatAPI.QueuedMessage]) -> [AgentChatAPI.QueuedMessage] {
        guard let order else { return messages }
        let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        return messages.enumerated()
            .sorted { (rank[$0.element.id] ?? order.count + $0.offset, $0.offset) < (rank[$1.element.id] ?? order.count + $1.offset, $1.offset) }
            .map(\.element)
    }
}
