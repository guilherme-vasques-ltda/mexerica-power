import Foundation
import Observation

/// A tool call an Agent's turn waits on, answered in the chat with it, as on Desktop (MEP-2780).
struct ChatApproval: Equatable, Identifiable, Sendable {
    let waitId: String
    let toolCallId: String
    let toolName: String
    /// What the call was given: its title and input.
    let call: JSONValue
    /// Epoch milliseconds.
    let askedAt: Double
    let explainable: Bool
    /// The durations the server offers when the call reads a plan's progress.
    let planStatus: PlanStatus.Request?

    var id: String { waitId }

    private struct Card {
        let waitId: String
        let toolCallId: String
        let toolName: String
        let askedAt: Double
        let open: Bool
        let explainable: Bool

        init?(_ json: JSONValue) {
            guard let waitId = json["waitId"]?.stringValue, let toolCallId = json["toolCallId"]?.stringValue else { return nil }
            self.waitId = waitId
            self.toolCallId = toolCallId
            toolName = json["toolName"]?.stringValue ?? ""
            askedAt = json["askedAt"]?.stringValue.flatMap(Self.milliseconds) ?? 0
            open = json["status"]?.stringValue == "waiting" && json["canAnswer"]?.boolValue == true
            explainable = json["explainable"]?.boolValue == true
        }

        private static func milliseconds(_ text: String) -> Double? {
            let format = ISO8601DateFormatter()
            format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = format.date(from: text) { return date.timeIntervalSince1970 * 1000 }
            format.formatOptions = [.withInternetDateTime]
            return format.date(from: text).map { $0.timeIntervalSince1970 * 1000 }
        }
    }

    /// The requests the viewer may answer in `detail`, oldest first, and those whose call must be read first.
    /// The server's record outlives a gap in the runtime's status, as while the server is replaced;
    /// `known` holds the calls seen before it. Nothing is shown without what it would do.
    static func waiting(in detail: JSONValue, known: [String: JSONValue] = [:]) -> (list: [ChatApproval], unread: [String]) {
        let cards = (detail["approvalCards"]?.arrayValue ?? []).compactMap(Card.init)
        let snapshot = detail["runtimeState"]
        var list: [ChatApproval] = []
        var unread: [String] = []
        var seen = Set<String>()
        func add(_ waitId: String, _ toolCallId: String, _ call: JSONValue?, _ askedAt: Double, _ card: Card?) {
            guard seen.insert(waitId).inserted else { return }
            guard let call = call ?? known[waitId] else { unread.append(waitId); return }
            list.append(ChatApproval(waitId: waitId, toolCallId: toolCallId,
                                     toolName: card?.toolName ?? call["title"]?.stringValue ?? "", call: call, askedAt: askedAt,
                                     explainable: card?.explainable == true,
                                     planStatus: PlanStatus.request(snapshot, toolCallId: toolCallId)))
        }
        for request in snapshot?["requests"]?.arrayValue ?? [] where request["kind"]?.stringValue == "agent-permission" {
            guard let waitId = request["waitId"]?.stringValue, let ref = request["ref"]?.stringValue, !ref.isEmpty else { continue }
            let card = cards.first { $0.waitId == waitId }
            guard card?.open ?? (detail["isOwner"]?.boolValue == true) else { continue }
            add(waitId, ref, request["toolCall"], request["createdAt"]?.numberValue ?? card?.askedAt ?? 0, card)
        }
        for card in cards where card.open { add(card.waitId, card.toolCallId, nil, card.askedAt, card) }
        return (list.sorted { $0.askedAt < $1.askedAt }, unread)
    }
}

protocol ChatApprovalServer {
    func detail(_ agent: String) async throws -> JSONValue
    /// What a request kept by the server asks; fails once it is over.
    func call(_ agent: String, waitId: String) async throws -> JSONValue
    func decide(_ agent: String, _ approval: ChatApproval, _ answer: PlanStatus.Answer, resolutionId: String) async throws
}

/// What an Agent's own turn waits on, in the chat with it.
@Observable
final class ChatApprovals {
    private var waiting: [ChatApproval] = []
    /// Answered here; hidden until the server no longer lists them.
    private var answered: Set<String> = []
    private(set) var sending: Set<String> = []
    private(set) var failures: [String: String] = [:]
    @ObservationIgnored private var calls: [String: JSONValue] = [:]
    /// The same answer sent again is the same decision for the server.
    @ObservationIgnored private var resolutions: [String: (answer: PlanStatus.Answer, id: String)] = [:]
    @ObservationIgnored private let server: ChatApprovalServer

    init(server: ChatApprovalServer) { self.server = server }

    var list: [ChatApproval] { waiting.filter { !answered.contains($0.id) } }

    /// A failed read keeps what is shown; the next one tries again.
    func refresh(_ agent: String) async {
        guard let detail = try? await server.detail(agent) else { return }
        var read = ChatApproval.waiting(in: detail, known: calls)
        for waitId in read.unread {
            if let call = try? await server.call(agent, waitId: waitId) { calls[waitId] = call }
        }
        if !read.unread.isEmpty { read = ChatApproval.waiting(in: detail, known: calls) }
        let open = Set(read.list.map(\.id) + read.unread)
        calls = calls.filter { open.contains($0.key) }
        for item in read.list { calls[item.id] = item.call }
        resolutions = resolutions.filter { open.contains($0.key) }
        failures = failures.filter { open.contains($0.key) }
        answered.formIntersection(open)
        if waiting != read.list { waiting = read.list }
    }

    func decide(_ approval: ChatApproval, _ answer: PlanStatus.Answer, agent: String) async {
        guard !sending.contains(approval.id), !answered.contains(approval.id) else { return }
        sending.insert(approval.id)
        defer { sending.remove(approval.id) }
        failures[approval.id] = nil
        let kept = resolutions[approval.id].flatMap { $0.answer == answer ? $0.id : nil } ?? UUID().uuidString.lowercased()
        resolutions[approval.id] = (answer, kept)
        do {
            try await server.decide(agent, approval, answer, resolutionId: kept)
            answered.insert(approval.id)
        } catch {
            failures[approval.id] = error.localizedDescription
        }
    }
}
