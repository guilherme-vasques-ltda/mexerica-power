import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue { try! JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)) }

private struct Failed: Error {}

private let live = #"{"waitId":"w1","kind":"agent-permission","ref":"call","createdAt":1000,"toolCall":{"title":"Clear the cache","input":{"command":"rm -r cache"}}}"#

private func card(_ status: String = "waiting", canAnswer: Bool = true) -> String {
    #"{"waitId":"w1","toolCallId":"call","toolName":"Bash","askedAt":"1970-01-01T00:00:01.000Z","status":"\#(status)","canAnswer":\#(canAnswer),"explainable":true}"#
}

private func reading(requests: String = "", cards: String = "", owner: Bool = true) -> JSONValue {
    json(#"{"isOwner":\#(owner),"approvalCards":[\#(cards)],"runtimeState":{"requests":[\#(requests)]}}"#)
}

private final class FakeServer: ChatApprovalServer {
    var state = reading(requests: live, cards: card())
    var readFails = false
    var refuses = false
    var calls: [String: JSONValue] = [:]
    var decided: [(answer: PlanStatus.Answer, id: String)] = []

    func detail(_ agent: String) async throws -> JSONValue {
        if readFails { throw Failed() }
        return state
    }
    func call(_ agent: String, waitId: String) async throws -> JSONValue {
        guard let call = calls[waitId] else { throw Failed() }
        return call
    }
    func decide(_ agent: String, _ approval: ChatApproval, _ answer: PlanStatus.Answer, resolutionId: String) async throws {
        decided.append((answer, resolutionId))
        if refuses { throw Failed() }
    }
}

@main
enum ChatApprovalTests {
    static func main() async {
        let shown = ChatApproval.waiting(in: reading(requests: live, cards: card())).list
        check(shown.map(\.id) == ["w1"] && shown[0].toolCallId == "call" && shown[0].askedAt == 1000 && shown[0].explainable, "one card for a request and its record")
        check(shown[0].call["input"]?["command"]?.stringValue == "rm -r cache", "the card says what it runs")

        check(ChatApproval.waiting(in: reading(requests: live)).list.count == 1, "an older server without records still shows it to the owner")
        check(ChatApproval.waiting(in: reading(requests: live, owner: false)).list.isEmpty, "nobody else answers it")
        check(ChatApproval.waiting(in: reading(requests: live, cards: card(canAnswer: false))).list.isEmpty, "only who it waits for answers it")
        check(ChatApproval.waiting(in: reading(requests: live, cards: card("finished"))).list.isEmpty, "a decided record beats a stale status")
        check(ChatApproval.waiting(in: reading(requests: live.replacingOccurrences(of: "agent-permission", with: "client-tool"))).list.isEmpty, "a device's tool is no approval")
        let unread = ChatApproval.waiting(in: reading(cards: card()))
        check(unread.list.isEmpty && unread.unread == ["w1"], "nothing is shown without what it would do")

        let server = FakeServer()
        let model = ChatApprovals(server: server)
        await model.refresh("bot")
        check(model.list.count == 1, "the request shows")
        // The server is replaced: the runtime's status is gone for a while, the record is not.
        server.state = reading(cards: card())
        await model.refresh("bot")
        check(model.list.first?.call["title"]?.stringValue == "Clear the cache", "the card stays through the gap")
        server.readFails = true
        await model.refresh("bot")
        check(model.list.count == 1, "a failed read keeps it")
        server.readFails = false

        server.refuses = true
        await model.decide(model.list[0], .once, agent: "bot")
        check(model.list.count == 1 && model.failures["w1"] != nil && model.sending.isEmpty, "a refused answer keeps the card and says so")
        server.refuses = false
        await model.decide(model.list[0], .once, agent: "bot")
        check(model.list.isEmpty && server.decided.count == 2 && server.decided[0].id == server.decided[1].id, "the same answer again is the same decision")
        await model.refresh("bot")
        check(model.list.isEmpty, "answered here, it does not come back")

        // Opened after it was asked, with no status: what it asks is read before the card shows.
        server.calls["w1"] = json(#"{"title":"Clear the cache"}"#)
        let late = ChatApprovals(server: server)
        await late.refresh("bot")
        check(late.list.count == 1, "the call is read for a kept request")
        server.state = reading()
        await late.refresh("bot")
        check(late.list.isEmpty, "a request that ended leaves")
        print("chat approval tests passed")
    }
}
