import Foundation
import Observation

/// Letting a bot check one plan's progress once or for seven days, as Desktop does (MEP-775).
enum PlanStatus {
    enum Answer: Equatable, Sendable { case once, sevenDays, deny }

    /// A plan-progress read the bot's turn waits on, with the durations the server offers for it.
    struct Request: Equatable, Sendable {
        let toolCallId: String
        let waitId: String
        let planRef: String
        let botName: String?
        /// Past it the server takes the answer for this call only.
        let waitUntil: Date
        let sevenDaysUntil: Date
    }

    /// A plan the bot may read for a while.
    struct Rule: Equatable, Identifiable, Sendable {
        let id: String
        let planRef: String
        let expiresAt: Date
    }

    private static let capability = "plan-status-approval-v1"

    /// The offer beside the request the call waits on; nil on an older server, for any other call or in another format.
    static func request(_ snapshot: JSONValue?, toolCallId: String) -> Request? {
        guard let request = snapshot?["requests"]?.arrayValue?.first(where: { $0["ref"]?.stringValue == toolCallId }),
              let waitId = request["waitId"]?.stringValue, !waitId.isEmpty,
              let offer = request["toolCall"]?["planStatus"], offer["capability"]?.stringValue == capability,
              let plan = offer["planRef"]?.stringValue, plan.range(of: "^[A-Fa-f0-9]{8}$", options: .regularExpression) != nil,
              let waitUntil = date(offer["waitUntil"]), let sevenDaysUntil = date(offer["sevenDaysUntil"]), sevenDaysUntil > waitUntil
        else { return nil }
        let name = offer["botName"]?.stringValue.flatMap {
            $0.range(of: #"^[\p{L}\p{M}\p{N} ._()-]{1,60}$"#, options: .regularExpression) == nil ? nil : $0
        }
        return Request(toolCallId: toolCallId, waitId: waitId, planRef: plan, botName: name, waitUntil: waitUntil, sevenDaysUntil: sevenDaysUntil)
    }

    static func rules(_ body: JSONValue?) -> [Rule] {
        (body?["rules"]?.arrayValue ?? []).compactMap { rule in
            guard let id = rule["id"]?.stringValue, !id.isEmpty, let plan = rule["planRef"]?.stringValue,
                  let expiresAt = date(rule["expiresAt"]) else { return nil }
            return Rule(id: id, planRef: plan, expiresAt: expiresAt)
        }
    }

    /// The answer's body: only seven days names a duration, so any other answer is good for this call.
    static func body(_ request: Request, _ answer: Answer, resolutionId: String) -> [String: String] {
        body(waitId: request.waitId, answer, resolutionId: resolutionId)
    }

    static func body(waitId: String, _ answer: Answer, resolutionId: String) -> [String: String] {
        var body = ["decision": answer == .deny ? "reject" : "allow", "waitId": waitId, "resolutionId": resolutionId]
        if answer == .sevenDays { body["duration"] = "sevenDays" }
        return body
    }

    /// An id that could change the route is refused.
    static func segment(_ id: String) -> String? {
        id.range(of: "^[A-Za-z0-9_:-]{1,200}$", options: .regularExpression) == nil ? nil : id
    }

    private static func date(_ value: JSONValue?) -> Date? {
        guard let at = value?.numberValue, (0...8.64e15).contains(at) else { return nil }
        return Date(timeIntervalSince1970: at / 1000)
    }
}

protocol PlanStatusServer {
    /// Fails on a server that does not keep them, and for anyone but the bot's owner.
    func rules() async throws -> [PlanStatus.Rule]
    func revoke(_ id: String) async throws -> Bool
}

/// What the bot's owner allowed for a while; empty hides the card.
@Observable
final class PlanStatusModel {
    private(set) var rules: [PlanStatus.Rule] = []
    private(set) var busy = false
    private(set) var failed = false
    @ObservationIgnored private let server: PlanStatusServer

    init(server: PlanStatusServer) { self.server = server }

    func load() async {
        if let read = try? await server.rules() { rules = read }
    }

    func revoke(_ rule: PlanStatus.Rule) async {
        guard !busy else { return }
        busy = true
        failed = false
        defer { busy = false }
        do {
            failed = !(try await server.revoke(rule.id))
            if !failed { rules.removeAll { $0.id == rule.id } }
        } catch is CancellationError {} catch { failed = true }
        await load()
    }
}
