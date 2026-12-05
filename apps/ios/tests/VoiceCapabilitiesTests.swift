import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func parse(_ json: String) -> VoiceCapabilities? { VoiceCapabilities.parse(Data(json.utf8)) }

@main
enum VoiceCapabilitiesTests {
    static func main() {
        let limits = #""limits":{"maxCallSeconds":1800,"silenceSeconds":60}"#
        let offer = parse(#"{"voice":{"version":1,"call":[],"keys":[],"realtime":[],"tts":[],"stt":[],"# + limits + "}}")
        check(offer == VoiceCapabilities(call: [], keys: [], realtime: [], tts: [], stt: [], maxCallSeconds: 1800, silenceSeconds: 60),
              "reads the version 1 offer")
        for safe in ["https://api.example.test", "http://localhost:3000", "http://127.0.0.1:8787", "http://[::1]:3000"] {
            check(VoiceCapabilities.originIsSafe(URL(string: safe)!), "voice may go to \(safe)")
        }
        for unsafe in ["http://api.example.test", "http://192.168.1.20:3000", "http://localhost.example.test", "http://127.0.0.2", "ftp://localhost"] {
            check(!VoiceCapabilities.originIsSafe(URL(string: unsafe)!), "voice never goes to \(unsafe)")
        }
        let full = VoiceCapabilities(call: ["speech"], keys: ["openai"], realtime: [], tts: ["openai"], stt: ["openai"], maxCallSeconds: 1800, silenceSeconds: 60)
        check(full.forOrigin(URL(string: "https://api.example.test")!) == full, "an HTTPS server keeps its offer")
        check(full.forOrigin(URL(string: "http://api.example.test")!)
              == VoiceCapabilities(call: [], keys: [], realtime: [], tts: [], stt: [], maxCallSeconds: 1800, silenceSeconds: 60, insecureServer: true),
              "a plain HTTP server only says why voice is off")
        let savedKey = VoiceKey(provider: "openai", last4: "WXYZ", working: true)
        check(VoiceKey.onlyToRemove(offer: nil, saved: [savedKey]) == [savedKey], "with voice off or AI sharing withdrawn, a saved key can still be removed")
        check(VoiceKey.onlyToRemove(offer: full.forOrigin(URL(string: "http://api.example.test")!), saved: [savedKey]) == [savedKey],
              "on a plain HTTP server, a saved key can still be removed")
        check(VoiceKey.onlyToRemove(offer: full, saved: [savedKey]).isEmpty, "where keys are managed, they are not listed twice")
        let first = VoiceKey.afterRead(previous: [], read: [savedKey], refusedStatus: nil)
        check(first.keys == [savedKey] && !first.offline, "a list is an answer")
        let failed = VoiceKey.afterRead(previous: first.keys, read: nil, refusedStatus: 503)
        check(failed.keys == [savedKey] && failed.offline, "a server error keeps the saved keys and offers a retry")
        let again = VoiceKey.afterRead(previous: failed.keys, read: [savedKey], refusedStatus: nil)
        check(again.keys == [savedKey] && !again.offline, "after a server error, the next answer replaces the list")
        let lost = VoiceKey.afterRead(previous: [savedKey], read: nil, refusedStatus: nil)
        check(lost.keys == [savedKey] && lost.offline, "a lost connection keeps the saved keys and offers a retry")
        let none = VoiceKey.afterRead(previous: [savedKey], read: nil, refusedStatus: 404)
        check(none.keys.isEmpty && !none.offline, "a server without voice has no keys to show")
        check(VoiceKey.isOwnerRequest(method: "GET", path: "mexerica-voice/keys"), "seeing saved keys carries no AI notice")
        check(VoiceKey.isOwnerRequest(method: "DELETE", path: "mexerica-voice/keys/openai"), "removing a saved key carries no AI notice")
        for (method, path) in [("PUT", "mexerica-voice/keys/openai"), ("POST", "mexerica-voice/keys/openai/test"),
                               ("GET", "mexerica-voice/capabilities"), ("POST", "mexerica-voice/speech"),
                               ("DELETE", "mexerica-voice/keys/elevenlabs")] {
            check(!VoiceKey.isOwnerRequest(method: method, path: path), "\(method) \(path) carries the AI notice")
        }
        check(parse("{}") == nil, "a server with voice off leaves it hidden")
        check(parse("not json") == nil, "a broken answer leaves it hidden")
        check(parse(#"{"voice":{"version":2,"# + limits + "}}") == nil, "an unknown version is refused")
        for version in ["true", "1.5", #""1""#] {
            check(parse(#"{"voice":{"version":"# + version + "," + limits + "}}") == nil, "version \(version) is not 1")
        }
        let mixed = parse(#"{"voice":{"version":1,"tts":["openai",7,null,"google"],"# + limits + "}}")
        check(mixed?.tts == ["openai", "google"], "a stray value in a list drops only itself")
        let newer = parse(#"{"voice":{"version":1,"call":["speech","video"],"keys":["openai","elevenlabs"],"tts":["google","elevenlabs"],"extra":true,"# + limits + "}}")
        check(newer?.call == ["speech"] && newer?.keys == ["openai"] && newer?.tts == ["google"] && newer?.stt == [],
              "a newer server stays usable with what this app knows")
        for bad in [#""limits":{}"#, #""limits":{"maxCallSeconds":0,"silenceSeconds":60}"#,
                    #""limits":{"maxCallSeconds":"1800","silenceSeconds":60}"#, #""limits":{"maxCallSeconds":true,"silenceSeconds":60}"#] {
            check(parse(#"{"voice":{"version":1,"# + bad + "}}") == nil, "limits are never guessed: \(bad)")
        }
        let key = #"{"provider":"openai","last4":"WXYZ","status":"ok","checkedAt":"2026-12-05T12:00:00.000Z"}"#
        let keys = VoiceKey.parseList(Data((#"{"keys":["# + key + #",{"provider":"elevenlabs","last4":"ABCD","status":"ok","checkedAt":"x"}]}"#).utf8))
        check(VoiceKey.parseList(Data((#"{"keys":["# + key + #",{"provider":"xai","last4":"sk-whole-key","status":"ok","checkedAt":"x"}]}"#).utf8)) == nil,
              "a broken entry for a known provider fails the list")
        for broken in ["null", "{}", "7", #"{"provider":""}"#, #"{"provider":1}"#] {
            check(VoiceKey.parseList(Data((#"{"keys":["# + broken + "]}").utf8)) == nil, "an entry without a provider fails the list")
        }
        check(keys == [VoiceKey(provider: "openai", last4: "WXYZ", working: true)], "saved keys show only their last four, known providers only")
        check(VoiceKey.parseOne(Data((#"{"key":"# + key.replacingOccurrences(of: "\"ok\"", with: "\"invalid\"") + "}").utf8))?.working == false,
              "a key that stopped working is shown as such")
        check(VoiceKey.parseOne(Data("{}".utf8)) == nil, "a broken answer is refused")
        check(VoiceKey.parseList(Data("{}".utf8)) == nil, "a broken list is an error, not \"no key\"")
        print("VoiceCapabilitiesTests passed")
    }
}
