import Foundation

/// A new task in a project (MEP-500): the first `POST /agent/chat` carries `mexericaProjectId`, a
/// request without one sends no such key, and a conversation row reads back the project it is in.
@main
enum MexericaProjectChatTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    static func body(_ request: AgentChatAPI.ChatRequest) throws -> [String: Any] {
        let data = try AgentChatAPI.encoder.encode(request)
        return try JSONSerialization.jsonObject(with: data) as! [String: Any]
    }

    static func main() throws {
        var request = AgentChatAPI.ChatRequest(id: "s1", teamId: "t1", messages: [], streamId: "st1")
        check(try body(request)["mexericaProjectId"] == nil, "a task outside any project sends no mexericaProjectId")
        request.mexericaProjectId = "6f1c2a4e-0000-4000-8000-000000000001"
        let sent = try body(request)
        check(sent["mexericaProjectId"] as? String == "6f1c2a4e-0000-4000-8000-000000000001", "a task in a project sends its id")
        check(sent["id"] as? String == "s1" && sent["teamId"] as? String == "t1", "the rest of the body is unchanged")
        let urlRequest = try AgentChatAPI.chatRequest(token: "test", body: request)
        let wire = try JSONSerialization.jsonObject(with: urlRequest.httpBody ?? Data()) as? [String: Any]
        check(wire?["mexericaProjectId"] as? String == "6f1c2a4e-0000-4000-8000-000000000001", "the POST the app makes carries it")

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let row = try decoder.decode(AgentConversation.self, from: Data(#"{"sessionId":"t","title":"A task","mexericaProjectId":"p1"}"#.utf8))
        check(row.mexericaProjectId == "p1", "a conversation row reads the project it is in")
        let old = try decoder.decode(AgentConversation.self, from: Data(#"{"sessionId":"t","title":"A task"}"#.utf8))
        check(old.mexericaProjectId == nil, "a row from a server without projects has none")
        print("MexericaProjectChatTests passed")
    }
}
