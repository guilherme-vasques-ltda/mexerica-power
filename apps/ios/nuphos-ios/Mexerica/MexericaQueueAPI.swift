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

    @ObservationIgnored private let token: String
    @ObservationIgnored private let teamId: String
    @ObservationIgnored private let sessionId: String

    init(token: String, teamId: String, sessionId: String) {
        self.token = token
        self.teamId = teamId
        self.sessionId = sessionId
    }

    var queueFirst: Bool { capabilities.queueFirst }

    /// Reads the queue, after the server's capabilities; without them it reads as it always did.
    func read() async throws -> AgentChatAPI.Queue {
        let announced = await AgentChatAPI.mexericaQueueCapabilities(token: token, teamId: teamId)
        if announced != capabilities { capabilities = announced }
        return try await AgentChatAPI.queue(token: token, teamId: teamId, sessionId: sessionId)
    }
}
