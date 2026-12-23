import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private struct Failed: Error {}

private final class FakeServer: PlanStatusServer {
    var held = [PlanStatus.Rule(id: "r1", planRef: "ab12cd34", expiresAt: Date(timeIntervalSince1970: 2))]
    var answer: Result<Bool, Error> = .success(true)
    var readFails = false

    func rules() async throws -> [PlanStatus.Rule] {
        if readFails { throw Failed() }
        return held
    }
    func revoke(_ id: String) async throws -> Bool {
        let revoked = try answer.get()
        if revoked { held.removeAll { $0.id == id } }
        return revoked
    }
}

private func json(_ text: String) -> JSONValue { try! JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)) }

private let offer = #"{"capability":"plan-status-approval-v1","planRef":"ab12cd34","botName":"Vendas","waitUntil":1000,"sevenDaysUntil":2000}"#

private func snapshot(_ planStatus: String?) -> JSONValue {
    json(#"{"requests":[{"waitId":"w1","kind":"agent-permission","ref":"call","toolCall":{"title":"plugin_status""#
        + (planStatus.map { #","planStatus":"# + $0 } ?? "") + "}}]}")
}

@main
enum PlanStatusTests {
    static func main() async {
        let request = PlanStatus.Request(toolCallId: "call", waitId: "w1", planRef: "ab12cd34", botName: "Vendas",
                                         waitUntil: Date(timeIntervalSince1970: 1), sevenDaysUntil: Date(timeIntervalSince1970: 2))
        check(PlanStatus.request(snapshot(offer), toolCallId: "call") == request, "the offer is read for its call")
        check(PlanStatus.request(snapshot(offer), toolCallId: "other") == nil, "another call keeps the ordinary card")
        check(PlanStatus.request(nil, toolCallId: "call") == nil, "no snapshot, no offer")

        // An older server, or an offer in another format: the ordinary card.
        for refused in [nil, "{}", "null", offer.replacingOccurrences(of: "v1", with: "v2"), offer.replacingOccurrences(of: "ab12cd34", with: "../../etc"),
                        offer.replacingOccurrences(of: "1000", with: "\"1000\""), offer.replacingOccurrences(of: "2000", with: "1000"),
                        offer.replacingOccurrences(of: "2000", with: "1e300")] {
            check(PlanStatus.request(snapshot(refused), toolCallId: "call") == nil, "\(refused ?? "no offer") keeps the ordinary card")
        }
        check(PlanStatus.request(snapshot(offer.replacingOccurrences(of: "Vendas", with: "<b>")), toolCallId: "call")?.botName == nil, "an odd name is left out")

        // Only seven days names a duration.
        check(PlanStatus.body(request, .once, resolutionId: "u") == ["decision": "allow", "waitId": "w1", "resolutionId": "u"], "once")
        check(PlanStatus.body(request, .sevenDays, resolutionId: "u") == ["decision": "allow", "waitId": "w1", "resolutionId": "u", "duration": "sevenDays"], "seven days")
        check(PlanStatus.body(request, .deny, resolutionId: "u") == ["decision": "reject", "waitId": "w1", "resolutionId": "u"], "deny")

        for id in ["", ".", "..", "a/b", "a?x=1", "a%2Fb", "a#b"] { check(PlanStatus.segment(id) == nil, "\(id) is refused") }
        check(PlanStatus.segment("toolu_01-a:b") == "toolu_01-a:b", "a call's id is kept")

        check(PlanStatus.rules(json(#"{"rules":[{"id":"r1","planRef":"ab12cd34","expiresAt":2000},{"id":"r2"}]}"#)) == FakeServer().held, "rules decode")
        check(PlanStatus.rules(json("{}")).isEmpty, "an older answer has no rules")

        // Revoking takes the rule away; a refusal or a failure keeps it and says so.
        let server = FakeServer()
        let model = PlanStatusModel(server: server)
        await model.load()
        check(model.rules.count == 1, "the rule shows")
        for refusal in [Result<Bool, Error>.success(false), .failure(Failed())] {
            server.answer = refusal
            await model.revoke(model.rules[0])
            check(model.failed && model.rules.count == 1 && !model.busy, "a refused revoke keeps the rule")
        }
        server.answer = .success(true)
        server.readFails = true
        await model.revoke(model.rules[0])
        check(!model.failed && model.rules.isEmpty, "a revoked rule leaves even when the list cannot be read again")
        print("plan status tests passed")
    }
}
