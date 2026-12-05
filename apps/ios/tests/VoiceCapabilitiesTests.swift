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
        print("VoiceCapabilitiesTests passed")
    }
}
