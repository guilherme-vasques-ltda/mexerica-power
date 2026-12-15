import Foundation
import Observation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Stand-ins for what the sources under test only name.
final class Analytics {
    static let shared = Analytics()
    func track(_ event: String, teamID: String? = nil, properties: [String: Any] = [:]) {}
}

@Observable final class AuthSession { var user: NuphosUser? }

private func message(_ text: String) -> ChatMessage {
    do { return try JSONDecoder().decode(ChatMessage.self, from: Data(text.utf8)) } catch { print("FAIL: \(error)"); exit(1) }
}

private func hint(_ rows: [ChatRow]) -> String? {
    for case .hint(_, let text, _) in rows { return text }
    return nil
}

/// The voice mark and the request that did not run, in the transcript's own rows.
@main
enum VoiceMarkRowsTests {
    static func main() throws {
        let asked = message(#"{"id":"u1","role":"user","parts":[{"type":"text","text":"Deploy it"}],"metadata":{"version":1,"sender":{"type":"user","id":"me","displayName":"Ana"},"voice":{"provider":"openai","proven":true}}}"#)
        let handed = message(#"{"id":"u2","role":"user","parts":[{"type":"text","text":"Done"}],"metadata":{"version":1,"source":"agent.thread","sourceSessionId":"t1","sender":{"type":"agent","id":"t1","displayName":"Ops"},"voice":{"provider":"delegated","proven":false}}}"#)
        let typed = message(#"{"id":"u3","role":"user","parts":[{"type":"text","text":"Hello"}],"metadata":{"version":1,"sender":{"type":"user","id":"me","displayName":"Ana"}}}"#)
        let steered = message(#"{"id":"a0","role":"assistant","parts":[{"type":"data-steering","data":{"id":"s1","text":"And test it","metadata":{"voice":{"provider":"google","proven":false}}}},{"type":"data-steering","data":{"id":"s2","text":"Typed"}}]}"#)
        let messages = [asked, handed, typed, steered]
        check(MexericaVoiceMark.of(row: "user.u1", in: messages) == .spoken, "a spoken request's bubble is marked")
        check(MexericaVoiceMark.of(row: "user.u2", in: messages) == .delegated, "handed-over work's line is marked as from a call")
        check(MexericaVoiceMark.of(row: "user.u3", in: messages) == nil, "a typed message has no mark")
        check(MexericaVoiceMark.of(row: "steering.s1", in: messages) == .spoken, "a spoken steer is marked by its own receipt")
        check(MexericaVoiceMark.of(row: "steering.s2", in: messages) == nil, "a typed steer has no mark")
        check(MexericaVoiceMark.of(row: "user.gone", in: messages) == nil && MexericaVoiceMark.of(row: "text.u1.0", in: messages) == nil,
              "a row of no marked message has no mark")
        // The app keeps the mark as it came: reading and writing a message changes nothing in it.
        let kept = try JSONDecoder().decode(ChatMessage.self, from: JSONEncoder().encode(asked))
        check(kept.metadata == asked.metadata && kept.metadata?["voice"]?["provider"]?.stringValue == "openai", "the mark survives the app's own copy untouched")

        // A voice request the server did not run: our line in place of today's, whatever the reason, and no one-tap resend.
        // The server stores it as a cancelled turn, which without the code reads Stopped.
        let voiceLine = String(localized: "This voice request was not run. Type the request in the app.")
        for reason in ["cancelled", "error", "timeout", "a-reason-of-tomorrow"] {
            let refused = message(#"{"id":"a1","role":"assistant","parts":[{"type":"turn-interrupted","id":"i1","reason":"\#(reason)","message":"Engine closed","code":"voice_engine_closed","createdAt":"2026-12-14T10:00:00.000Z"}]}"#)
            check(hint(ChatRow.assistantRows(refused, live: false, lastApprovalCallId: nil)) == voiceLine, "the known code shows the voice line when the reason is \(reason)")
            check(ChatRow.failedTurn(in: [asked, refused], userId: "me", foreignChat: false) == nil, "a request to type again is not resent by a tap (\(reason))")
            let again = try JSONDecoder().decode(ChatMessage.self, from: JSONEncoder().encode(refused))
            check(hint(ChatRow.assistantRows(again, live: false, lastApprovalCallId: nil)) == voiceLine, "the code survives the app's own copy (\(reason))")
        }
        // No code (an older server) or one this app does not know: today's lines and Retry, as before.
        for code in ["", #","code":"voice_engine_tomorrow""#, #","code":7"#, #","code":null"#] {
            let name = code.isEmpty ? "no code" : code
            let failed = message(#"{"id":"a2","role":"assistant","parts":[{"type":"turn-interrupted","id":"i2","reason":"error","message":"Engine closed"\#(code),"createdAt":"2026-12-14T10:00:00.000Z"}]}"#)
            check(hint(ChatRow.assistantRows(failed, live: false, lastApprovalCallId: nil)) == "Engine closed", "today's line with \(name)")
            check(ChatRow.failedTurn(in: [typed, failed], userId: "me", foreignChat: false)?.prompt == "Hello", "today's Retry with \(name)")
            let stopped = message(#"{"id":"a3","role":"assistant","parts":[{"type":"turn-interrupted","id":"i3","reason":"cancelled","message":"Engine closed"\#(code),"createdAt":"2026-12-14T10:00:00.000Z"}]}"#)
            check(hint(ChatRow.assistantRows(stopped, live: false, lastApprovalCallId: nil)) == String(localized: "Stopped."), "a stopped turn still reads Stopped with \(name)")
            check(ChatRow.failedTurn(in: [typed, stopped], userId: "me", foreignChat: false) == nil, "a stopped turn offers no Retry, as before, with \(name)")
        }
        print("Voice mark rows tests passed")
    }
}
