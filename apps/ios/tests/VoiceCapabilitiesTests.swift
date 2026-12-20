import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func parse(_ json: String) -> VoiceCapabilities? { VoiceCapabilities.parse(Data(json.utf8)) }
private func reads(_ json: String) -> Bool {
    do { _ = try VoiceCapabilities.read(Data(json.utf8)); return true } catch { return false }
}

@main
enum VoiceCapabilitiesTests {
    static func main() async {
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
        let mamute = Data(#"{"keys":[{"provider":"mamute","last4":"ABCD","status":"invalid","checkedAt":"2026-12-05T00:00:00.000Z"}]}"#.utf8)
        check(VoiceKey.parseList(mamute) == [], "the transcription key is not a voice key")
        check(VoiceKey.parseList(mamute, providers: ["mamute"]) == [VoiceKey(provider: "mamute", last4: "ABCD", working: false, checkedAt: "2026-12-05T00:00:00.000Z")],
              "the transcription key reads like a voice key")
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
        // The keys read with the offer (MEP-198): only a server error or a lost connection is a failed read, never "no key".
        check(VoiceKeysRead.after(read: [savedKey], refusedStatus: nil).keys == [savedKey], "a list read with the offer is its keys")
        check(VoiceKeysRead.after(read: nil, refusedStatus: 404).keys == [], "a refusal (4xx) read with the offer is no keys")
        check(VoiceKeysRead.after(read: nil, refusedStatus: 403).keys == [], "a 403 read with the offer is no keys")
        check(VoiceKeysRead.after(read: nil, refusedStatus: 503).keys == nil, "a server error read with the offer is a failed read")
        check(VoiceKeysRead.after(read: nil, refusedStatus: nil).keys == nil, "a lost connection read with the offer is a failed read")
        check(VoiceKey.isOwnerRequest(method: "GET", path: "mexerica-voice/keys"), "seeing saved keys carries no AI notice")
        check(VoiceKey.isOwnerRequest(method: "DELETE", path: "mexerica-voice/keys/openai"), "removing a saved key carries no AI notice")
        for (method, path) in [("GET", "agent/mexerica-transcription/keys"), ("GET", "agent/mexerica-transcription/usage"),
                               ("DELETE", "agent/mexerica-transcription/keys/mamute")] {
            check(VoiceKey.isOwnerRequest(method: method, path: path), "\(method) \(path) carries no AI notice")
        }
        for (method, path) in [("PUT", "agent/mexerica-transcription/keys/mamute"), ("POST", "agent/mexerica-transcription/keys/mamute/test"),
                               ("PUT", "mexerica-voice/keys/openai"), ("POST", "mexerica-voice/keys/openai/test"),
                               ("GET", "mexerica-voice/capabilities"), ("POST", "mexerica-voice/speech"),
                               ("DELETE", "mexerica-voice/keys/elevenlabs")] {
            check(!VoiceKey.isOwnerRequest(method: method, path: path), "\(method) \(path) carries the AI notice")
        }
        check(parse("{}") == nil, "a server with voice off leaves it hidden")
        check(parse("not json") == nil, "a broken answer leaves it hidden")
        check(reads("{}"), "a server with voice off is a confirmed answer")
        check(!reads("<html>Sign in</html>"), "a page is no answer: reading it fails")
        check(!reads(#"{"voice":{"vers"#), "a cut answer is no answer: reading it fails")
        check(!reads(#"{"voice":{"version":1,"stt":["google"]}}"#), "an offer outside the contract is no answer")
        check(!reads(#"{"error":{"code":"x"}}"#), "an error is no answer")
        check(!reads(#"{"voice":{"version":1,"stt":"google","# + limits + "}}"), "a malformed list is no answer")
        check(!reads(#"{"voice":{"version":1,"stt":["google",7],"# + limits + "}}"), "a list with a non-name is no answer")
        check(reads(#"{"voice":{"version":1,"stt":[],"# + limits + "}}"), "an empty list is an answer")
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
        check(keys == [VoiceKey(provider: "openai", last4: "WXYZ", working: true, checkedAt: "2026-12-05T12:00:00.000Z")], "saved keys show only their last four, known providers only")
        check(VoiceKey.parseOne(Data((#"{"key":"# + key.replacingOccurrences(of: "\"ok\"", with: "\"invalid\"") + "}").utf8))?.working == false,
              "a key that stopped working is shown as such")
        check(VoiceKey.parseOne(Data("{}".utf8)) == nil, "a broken answer is refused")
        check(VoiceKey.parseList(Data("{}".utf8)) == nil, "a broken list is an error, not \"no key\"")
        func stream(_ count: Int) -> AsyncStream<UInt8> {
            AsyncStream { continuation in
                for _ in 0..<count { continuation.yield(7) }
                continuation.finish()
            }
        }
        let fits = try? await VoiceAnswer.collect(stream(16), expected: -1, max: 16)
        check(fits?.count == 16, "an answer up to the limit is read whole")
        var over = false
        do { _ = try await VoiceAnswer.collect(stream(17), expected: -1, max: 16) } catch { over = error is VoiceAnswer.TooLarge }
        check(over, "an answer without its size is cut off once it passes the limit")
        var declared = false
        do { _ = try await VoiceAnswer.collect(stream(0), expected: 17, max: 16) } catch { declared = error is VoiceAnswer.TooLarge }
        check(declared, "an answer that declares more than the limit is refused before it is read")
        check(VoiceAnswer.maxSpeechBytes == 32 * 1024 * 1024, "the apps allow the same audio size as the server")
        check(VoiceAnswer.limit(status: 200, mimeType: "audio/mpeg", audio: true) == VoiceAnswer.maxSpeechBytes, "audio gets the audio limit")
        check(VoiceAnswer.limit(status: 200, mimeType: "application/json", audio: true) == nil, "JSON answering 200 is not audio")
        check(VoiceAnswer.limit(status: 500, mimeType: "audio/mpeg", audio: true) == VoiceAnswer.maxBytes, "an error is read with the small limit")
        check(VoiceAnswer.limit(status: 200, mimeType: "audio/mpeg", audio: false) == VoiceAnswer.maxBytes, "other routes keep the small limit")
        // The Voice screen in blocks: announced by \`settingsV2: true\` on the v1 offer, absent on older servers (MEP-940).
        let relay = #""relay":{"protocol":1,"audio":["pcm16-24k"],"maxCallSeconds":1800,"providers":["google"]}"#
        let older = parse(#"{"voice":{"version":1,"keys":["openai","google"],"stt":["openai"],"tts":["google"],"# + relay + "," + limits + "}}")
        check(older?.settingsV2 == false, "a server without the field keeps the earlier screen")
        let blocks = parse(#"{"voice":{"version":1,"keys":["openai","google"],"stt":["openai"],"tts":["google"],"settingsV2":true,"# + relay + "," + limits + "}}")
        check(blocks?.settingsV2 == true, "a server with the field shows the blocks")
        var same = blocks
        same?.settingsV2 = false
        check(same == older, "the field changes nothing else in the offer")
        for value in ["false", "1", "\"true\"", "null", "{}"] {
            check(parse(#"{"voice":{"version":1,"settingsV2":"# + value + "," + limits + "}}")?.settingsV2 == false,
                  "only a JSON true shows the blocks, not \(value)")
        }
        check(blocks?.forOrigin(URL(string: "http://api.example.test")!).settingsV2 == true, "a plain HTTP server keeps the blocks to say why voice is off")
        if let blocks {
            check(VoiceKey.uses(of: "openai", in: blocks) == [.dictation], "a key serves the blocks its provider is offered in")
            check(VoiceKey.uses(of: "google", in: blocks) == [.botVoice, .liveConversation], "one key serves reading aloud and calls")
            check(VoiceKey.uses(of: "xai", in: blocks).isEmpty, "a provider offered nowhere serves no block")
        }
        let keyed = [VoiceKey(provider: "openai", last4: "f1x7", working: true), VoiceKey(provider: "google", last4: "AB12", working: false)]
        check(VoiceKey.works("openai", in: keyed), "a working key pays for its provider")
        check(!VoiceKey.works("google", in: keyed) && !VoiceKey.works("xai", in: keyed), "a broken or missing key still needs connecting")
        print("VoiceCapabilitiesTests passed")
    }
}
