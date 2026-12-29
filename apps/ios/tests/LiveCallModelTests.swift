import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func object(_ text: String) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
}

@main
enum LiveCallModelTests {
    @MainActor
    static func main() async throws {
        // Who sees the call button: only a server that announces the relay, for a provider with a working key.
        let relayJSON = #"{"voice":{"version":1,"call":[],"keys":["openai","google"],"realtime":[],"tts":[],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"relay":{"protocol":1,"providers":["openai","google","grok"],"audio":["pcm16-24k"],"maxCallSeconds":1800,"silenceChoices":[30,60,120,300,45],"geminiTerms":1}}}"#
        let offer = VoiceCapabilities.parse(Data(relayJSON.utf8))
        check(offer?.relay == VoiceRelayOffer(providers: ["openai", "google", "grok"], maxCallSeconds: 1800, silenceChoices: [30, 60, 120, 300], geminiTerms: 1),
              "the relay offer is read, with only the silences the app knows")
        let working = VoiceKey(provider: "openai", last4: "WXYZ", working: true)
        let google = VoiceKey(provider: "google", last4: "GGGG", working: true)
        check(LiveCallModel.providers(offer: offer, keys: [working]) == ["openai"], "a provider with a working key calls")
        check(LiveCallModel.providers(offer: offer, keys: [working, google, VoiceKey(provider: "grok", last4: "XXXX", working: true)]) == ["openai", "google"],
              "a provider this app cannot call is never shown")
        check(LiveCallModel.providers(offer: offer, keys: [VoiceKey(provider: "google", last4: "GGGG", working: false)]).isEmpty,
              "a key that stopped working offers no call")
        // Gemini only with geminiTerms: with it, Gemini shows and its call asks for Google's terms first.
        check(LiveCallModel.providers(offer: offer, keys: [google]) == ["google"] && LiveCallModel.needsGeminiTerms(provider: "google"),
              "with geminiTerms, Gemini is offered and needs the terms")
        check(!LiveCallModel.needsGeminiTerms(provider: "openai"), "an OpenAI call needs no Google terms")
        // An older server offers Gemini without asking for the terms: the app never offers or calls it.
        let reads = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #","geminiTerms":1"#, with: #","cards":1"#).utf8))
        check(offer?.relay?.cards == nil && reads?.relay?.cards == 1, "calls that read what waits are offered only by a server that says so")
        let noTerms = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #","geminiTerms":1"#, with: "").utf8))
        check(noTerms?.relay != nil && noTerms?.relay?.geminiTerms == nil, "a relay without geminiTerms still reads")
        check(LiveCallModel.providers(offer: noTerms, keys: [working, google]) == ["openai"], "without geminiTerms, only OpenAI shows")
        check(LiveCallModel.providers(offer: noTerms, keys: [google]).isEmpty, "without geminiTerms, a Gemini key alone shows no call button")
        let termsUser = "live-call-tests-gemini"
        LiveCallChoice.setProvider("google", for: termsUser)
        check(LiveCallChoice.provider(for: termsUser, offered: LiveCallModel.providers(offer: offer, keys: [working, google])) == "google",
              "a saved Gemini choice calls Gemini where the terms are announced")
        check(LiveCallChoice.provider(for: termsUser, offered: LiveCallModel.providers(offer: noTerms, keys: [working, google])) == "openai",
              "without geminiTerms, a saved Gemini choice calls OpenAI instead")
        check(LiveCallChoice.provider(for: termsUser, offered: LiveCallModel.providers(offer: noTerms, keys: [google])) == nil,
              "without geminiTerms, a saved Gemini choice with no other key never calls")
        UserDefaults.standard.removeObject(forKey: "mexerica.voice.live.provider.\(termsUser)")
        // Compatibility (plan §9): an older server, or live calls off, has no relay and shows no button.
        let mainOffer = VoiceCapabilities.parse(Data(#"{"voice":{"version":1,"call":["realtime"],"keys":["openai"],"realtime":["openai"],"tts":[],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60}}}"#.utf8))
        check(mainOffer != nil && mainOffer?.relay == nil, "an offer without relay still reads")
        check(LiveCallModel.providers(offer: mainOffer, keys: [working]).isEmpty, "no relay, no call button, even with the old direct call announced")
        check(LiveCallModel.providers(offer: nil, keys: [working]).isEmpty, "a server without voice offers no call")
        for relay in [#"{"protocol":2,"providers":["openai"],"audio":["pcm16-24k"],"maxCallSeconds":1800}"#,
                      #"{"protocol":1,"providers":["openai"],"audio":["opus"],"maxCallSeconds":1800}"#,
                      #"{"protocol":1,"providers":["openai"],"audio":["pcm16-24k"]}"#] {
            check(VoiceRelayOffer.parse(object(relay)) == nil, "a relay in another protocol or audio is no relay: \(relay)")
        }
        check(LiveCallModel.silence(saved: 120, offer: offer?.relay) == 120, "a silence still offered is sent")
        check(LiveCallModel.silence(saved: 900, offer: offer?.relay) == nil && LiveCallModel.silence(saved: nil, offer: offer?.relay) == nil,
              "a silence no longer offered, or none, leaves the server's default")

        // Opening a call: the body carries the chat and the picks, never a key; the answer must speak our protocol.
        let body = LiveCallModel.callBody(sessionId: "s1", provider: "google", model: nil, voice: "Kore", language: "pt-BR", silenceSeconds: 30)
        check(Set(body.keys) == ["sessionId", "provider", "voice", "language", "silenceSeconds"] && body["sessionId"] as? String == "s1"
              && body["provider"] as? String == "google" && body["voice"] as? String == "Kore" && body["silenceSeconds"] as? Int == 30,
              "the call body has only the chat, provider, voice, language and silence")
        check(LiveCallModel.openedCall(Data(#"{"call":{"id":"abc-123","protocol":1,"audio":"pcm16-24k","limits":{"maxCallSeconds":1800,"silenceSeconds":60}}}"#.utf8)) == "abc-123",
              "the call id is read")
        check(LiveCallModel.openedCall(Data(#"{"call":{"id":"abc","protocol":2,"audio":"pcm16-24k"}}"#.utf8)) == nil, "another protocol is refused")
        check(LiveCallModel.openedCall(Data(#"{"call":{"id":"../x","protocol":1,"audio":"pcm16-24k"}}"#.utf8)) == nil, "an id that is not plain is refused")
        let secure = URL(string: "https://example.test/base/relay/calls/demo/socket?teamId=team")!
        let local = URL(string: "http://127.0.0.1:4321/relay/calls/demo/socket")!
        check(LiveCallModel.socketURL(secure)?.absoluteString == "wss://example.test/base/relay/calls/demo/socket?teamId=team",
              "a TLS WebSocket keeps the selected origin, path and scope")
        check(LiveCallModel.socketURL(local)?.absoluteString == "ws://127.0.0.1:4321/relay/calls/demo/socket",
              "loopback can use a local WebSocket")
        check(LiveCallModel.socketURL(URL(string: "http://example.test/relay")!) == nil, "a remote cleartext WebSocket is refused")
        let api = (try? String(contentsOfFile: "nuphos-ios/Mexerica/Voice/LiveCallAPI.swift", encoding: .utf8)) ?? ""
        check(api.contains("task.maximumMessageSize = LiveCallServerMessage.maximumMessageBytes"), "the transport accepts the relay's bounded output")
        check(LiveCallServerMessage.maximumMessageBytes == 24_000 * 2 * 30, "the socket cap matches the relay's thirty-second output budget")
        let playback = (try? String(contentsOfFile: "nuphos-ios/Mexerica/Voice/LiveCallAudio.swift", encoding: .utf8)) ?? ""
        check(!playback.isEmpty && !playback.contains("|| !fromCar"), "iPhone playback rejection must also reach the call")

        // Google's terms: a 409 asks for them; the text is the plain one.
        check(LiveCallModel.asksForGeminiTerms(LiveCallRefusal.parse(Data(#"{"error":{"code":"voice_gemini_terms_required"}}"#.utf8), status: 409)),
              "a call without the terms accepted asks for them")
        check(LiveCallModel.asksForGeminiTerms(LiveCallRefusal(code: "voice_gemini_terms_changed", status: 409)), "changed terms ask again")
        check(!LiveCallModel.asksForGeminiTerms(LiveCallRefusal(code: "voice_key_missing", status: 409)), "another 409 does not")
        // A sign-in that is not recent enough: what clears it is read, a code or signing in again, and only for that refusal.
        let refusal = { (body: String) in LiveCallRefusal.parse(Data(body.utf8), status: 403) }
        check(refusal(#"{"error":{"code":"reauth_required","details":{"method":"mfa"}}}"#).reauth == "mfa", "a code clears it")
        check(refusal(#"{"error":{"code":"reauth_required","details":{"method":"sign_in"}}}"#).reauth == "sign_in", "signing in again clears it")
        check(refusal(#"{"error":{"code":"reauth_required"}}"#).reauth == "sign_in" && refusal(#"{"error":{"code":"reauth_required","details":{"method":7}}}"#).reauth == "sign_in",
              "without a method, signing in again")
        check(refusal(#"{"error":{"code":"session_required","details":{"method":"mfa"}}}"#).reauth == nil && refusal("oops").reauth == nil, "another refusal asks for neither")
        check(LiveCallModel.geminiTerms(Data(#"{"version":1,"accepted":false}"#.utf8)).map { "\($0.version)\($0.accepted)" } == "1false",
              "the terms status is read")
        check(LiveCallModel.geminiTerms(Data(#"{"version":"1"}"#.utf8)) == nil, "a broken status is refused")
        check(LiveCallModel.knowsGeminiTerms(1) && !LiveCallModel.knowsGeminiTerms(2),
              "only the version whose text this app shows may be accepted")
        check(LiveCallRefusal(code: "voice_gemini_terms_unknown").errorDescription == "Update the app to call.",
              "newer terms ask to update the app, never to accept words not shown")
        check(LiveCallModel.geminiTermsText.contains("human review") && LiveCallModel.geminiTermsText.contains("paid tier"),
              "the terms say free-tier speech may be used, with human review, and paid-tier speech is not")

        // The Bot in Gemini calls (MEP-686): a second choice, with its own version, never deduced from the terms.
        check(offer?.relay?.geminiBot == nil && LiveCallModel.providers(offer: offer, keys: [google]) == ["google"],
              "a server before the choice still offers Gemini")
        check(!LiveCallModel.readsGeminiBot(provider: "google", offer: offer?.relay) && !LiveCallModel.readsGeminiBot(provider: "google", offer: nil),
              "a server before the choice is never asked for it: its Gemini calls open as before")
        // What a person may let Berga do by voice in one call: read only as a whole number, absent on servers before it.
        let actsOffer = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"bergaActs":1"#).utf8))
        check(actsOffer?.relay?.bergaActs == 1 && offer?.relay?.bergaActs == nil, "bergaActs is read when announced, and absent on a server before it")
        for wrong in ["true", #""1""#, "1.5"] {
            let read = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"bergaActs":"# + wrong).utf8))
            check(read?.relay != nil && read?.relay?.bergaActs == nil, "bergaActs that is not a whole number is not an offer: \(wrong)")
        }
        let botOffer = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"geminiBot":1"#).utf8))
        check(botOffer?.relay?.geminiBot == 1 && botOffer?.relay?.geminiTerms == 1, "the choice's version is read beside the terms'")
        let bergaOffer = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"berga":1"#).utf8))
        check(bergaOffer?.relay?.berga == VoiceRelayOffer.bergaVersion && offer?.relay?.berga == nil,
              "a call with the Berga is offered only by a server that says so")
        for wrong in ["true", "1.5", "\"1\"", "[1]", "null"] {
            let parsed = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"berga":\#(wrong)"#).utf8))
            check(parsed?.relay != nil && parsed?.relay?.berga == nil, "berga sent as \(wrong) is not version 1")
        }
        let two = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #""geminiTerms":1"#, with: #""geminiTerms":1,"berga":2"#).utf8))
        check(two?.relay?.berga == 2 && two?.relay?.berga != VoiceRelayOffer.bergaVersion, "another version is read as itself, and is not this one")
        check(LiveCallModel.readsGeminiBot(provider: "google", offer: botOffer?.relay), "a Gemini call reads the choice where it is announced")
        check(!LiveCallModel.readsGeminiBot(provider: "openai", offer: botOffer?.relay), "an OpenAI call never reads it")
        func bot(_ json: String) -> GeminiBotChoice? { LiveCallModel.geminiBot(Data(json.utf8)) }
        check(bot(#"{"version":1,"decided":false,"allowed":false}"#) == GeminiBotChoice(version: 1, decided: false, allowed: false), "an open choice is read")
        check(bot(#"{"version":1,"decided":true,"allowed":true}"#) == GeminiBotChoice(version: 1, decided: true, allowed: true), "a yes is read")
        check(bot(#"{"version":1,"decided":true,"allowed":false}"#) == GeminiBotChoice(version: 1, decided: true, allowed: false), "a no is read")
        check(bot(#"{"version":1,"decided":false,"allowed":true}"#)?.allowed == false, "allowed without decided is not a yes")
        for broken in [#"{"version":1,"decided":true}"#, #"{"version":1,"allowed":true}"#, #"{"version":1,"decided":1,"allowed":1}"#,
                       #"{"version":1,"decided":"true","allowed":"true"}"#, #"{"version":"1","decided":true,"allowed":true}"#,
                       #"{"version":true,"decided":true,"allowed":true}"#, #"{"version":0,"decided":true,"allowed":true}"#,
                       #"{"version":1.5,"decided":true,"allowed":true}"#, #"{"accepted":true,"version":1}"#, "[]", "not json"] {
            check(bot(broken) == nil, "a choice outside the contract is not read: \(broken)")
        }
        // Ask or call: only an unanswered choice in the version this app shows asks.
        check(LiveCallModel.asksGeminiBot(bot(#"{"version":1,"decided":false,"allowed":false}"#)), "never answered: ask before calling")
        check(!LiveCallModel.asksGeminiBot(bot(#"{"version":1,"decided":true,"allowed":true}"#)), "allowed before: call")
        check(!LiveCallModel.asksGeminiBot(bot(#"{"version":1,"decided":true,"allowed":false}"#)), "refused before: call, and never ask again")
        check(!LiveCallModel.asksGeminiBot(bot(#"{"version":2,"decided":false,"allowed":false}"#)), "a choice this app cannot show is never asked")
        check(!LiveCallModel.asksGeminiBot(nil), "a read that failed (older server, 404, network) calls without asking")
        check(!LiveCallModel.asksGeminiBot(bot(#"{"error":{"code":"not_found"}}"#)), "an error answer calls without asking")
        // Saving: only the version this app shows and a plain yes or no are sent.
        for allowed in [true, false] {
            let sent = LiveCallModel.geminiBotBody(allowed: allowed)
            let wire = String(decoding: (try? JSONSerialization.data(withJSONObject: sent, options: [.sortedKeys])) ?? Data(), as: UTF8.self)
            check(wire == #"{"allowed":\#(allowed),"version":1}"#, "the saved choice is the known version and a boolean: \(wire)")
        }
        check(LiveCallModel.geminiBotVersion == 1, "this app shows version 1 of the choice")
        check(LiveCallModel.callBody(sessionId: "s1", provider: "google", model: nil, voice: nil, language: "en", silenceSeconds: nil).keys.sorted()
              == ["language", "provider", "sessionId"], "opening a call sends nothing about the choice: the server checks it")
        check(LiveCallModel.geminiBotText.contains("goes to your Bot") && LiveCallModel.geminiBotText.contains("human review")
              && LiveCallModel.geminiBotText.contains("other people's data") && LiveCallModel.geminiBotText.contains("other voices nearby")
              && LiveCallModel.geminiBotText.contains("only talks"), "the text says what goes where, whose words may count, and what a no keeps")
        // What the microphone hears may become a request to the Bot, so the call keeps echo cancellation on:
        // the voice chat mode and the engine's voice processing. Read from the source; audio needs a device.
        let audioSource = (try? String(contentsOfFile: "nuphos-ios/Mexerica/Voice/LiveCallAudio.swift", encoding: .utf8)) ?? ""
        check(audioSource.contains("setCategory(.playAndRecord, mode: .voiceChat,") && audioSource.contains("input.setVoiceProcessingEnabled(true)"),
              "the live call's audio keeps echo cancellation on")
        check(LiveCallAudioProfile.pick(fromCar: false, routeIsCar: true) == .car, "an iPhone-launched call wired to the car uses its routes")
        var input = LiveCallInputStartup()
        check(input.problem == .missingTap, "no tap is distinct from silence")
        input.observedBuffer()
        check(input.problem == .conversion, "tap without converted PCM is distinct from silence")
        input.observedPCM()
        check(input.problem == nil, "even converted PCM with only zero samples proves capture")
        for invalid in [0, -1, Double.nan, Double.infinity] {
            let setup = LiveCallInputSetup.makeConverter(rate: invalid, channels: 1) { 42 }
            guard case .failure(.sampleRate) = setup else { fatalError("invalid sample rates must be distinguished") }
        }
        let invalidChannels = LiveCallInputSetup.makeConverter(rate: 24_000, channels: 0) { 42 }
        guard case .failure(.channelCount) = invalidChannels else { fatalError("invalid channels must be distinguished") }
        let noConverter = LiveCallInputSetup.makeConverter(rate: 24_000, channels: 1) { nil as Int? }
        guard case .failure(.converter) = noConverter else { fatalError("converter creation failure must be distinguished") }
        let ready = LiveCallInputSetup.makeConverter(rate: 24_000, channels: 1) { 42 }
        guard case .success(42) = ready else { fatalError("a valid input format keeps its converter") }
        check(LiveCallPhoneRecovery.action(active: true, carRoute: false, routeReady: true, engineRunning: true,
                                           pending: false, queued: true) == .keep, "an unchanged playing phone route stays live")
        check(LiveCallPhoneRecovery.action(active: true, carRoute: false, routeReady: true, engineRunning: false,
                                           pending: false, queued: false) == .resume, "the socket can recover an idle engine before the route observer")
        check(LiveCallPhoneRecovery.action(active: true, carRoute: false, routeReady: true, engineRunning: true,
                                           pending: true, queued: false) == .resume, "a signalled change rebuilds capture even if the device resumed the engine")
        check(LiveCallPhoneRecovery.action(active: true, carRoute: false, routeReady: false, engineRunning: false,
                                           pending: true, queued: false) == .wait, "a missing route can settle before a restart")
        check(LiveCallPhoneRecovery.action(active: true, carRoute: false, routeReady: true, engineRunning: false,
                                           pending: true, queued: true) == .lostPlayback, "an engine change never acknowledges queued audio that might be discarded")
        check(LiveCallPhoneRecovery.action(active: false, carRoute: false, routeReady: true, engineRunning: false,
                                           pending: true, queued: false) == .inactive, "an interruption or closed call cannot restart")
        check(LiveCallPhoneRecovery.action(active: true, carRoute: true, routeReady: true, engineRunning: false,
                                           pending: true, queued: false) == .carRoute, "a switch to a car route cannot restart the phone profile")
        var output = LiveCallOutputQueue()
        output.enqueue(audible: true)
        output.enqueue(audible: false)
        check(output.queued == 2 && output.voices == 1, "silent output stays queued for playback but does not count as voice")
        check(output.complete(audible: true), "the echo tail starts when the last audible frame finishes")
        check(LiveCallAudioProfile.car.listens(speaking: output.voices > 0, msSinceVoice: 300), "queued zeros never keep the car mic blocked")
        check(!output.complete(audible: false) && output.queued == 0, "silent completion does not extend the echo tail")

        // The relay protocol, app to server.
        check(object(LiveCallAppMessage.mute(true)).count == 2 && object(LiveCallAppMessage.mute(true))["on"] as? Bool == true, "mute")
        check(LiveCallAppMessage.played(seq: 4, ms: 120) == #"{"type":"played","seq":4,"ms":120}"#, "played")
        check(LiveCallAppMessage.pong(3) == #"{"type":"pong","n":3}"# && LiveCallAppMessage.hangup == #"{"type":"hangup"}"#, "pong and hangup")
        check(LiveCallAppMessage.frameBytes == 1920, "a microphone frame is 40 ms of PCM16 at 24 kHz")

        // Server to app; a message this app does not know is ignored.
        let captions = LiveCallModel.callBody(sessionId: "focused", provider: "google", model: nil, voice: nil,
                                              language: "en", silenceSeconds: nil, transcripts: true)
        check(captions["sessionId"] as? String == "focused" && captions["transcripts"] as? Bool == true, "captions for the current session")
        check(LiveCallModel.callBody(sessionId: "s", provider: "google", model: nil, voice: nil, language: "en",
                                     silenceSeconds: nil, car: true, transcripts: true)["transcripts"] == nil, "no captions for the car")
        check(LiveCallModel.showsTranscript(Data(#"{"call":{"transcripts":1}}"#.utf8)), "the relay offers words")
        check(!LiveCallModel.showsTranscript(Data(#"{"call":{}}"#.utf8)), "audio alone on older relays")
        check(LiveCallServerMessage.parse(#"{"type":"transcript","role":"user","text":"Oi!","final":false}"#)
              == .transcript(.user, "Oi!", complete: false), "user's interim text")
        check(LiveCallServerMessage.parse(#"{"type":"transcript","role":"assistant","text":"Tudo bem?","final":true}"#)
              == .transcript(.assistant, "Tudo bem?", complete: true), "Bot's complete answer")
        for invalid in [#"{"type":"transcript","role":"system","text":"no","final":true}"#,
                        #"{"type":"transcript","role":"user","text":" ","final":false}"#,
                        #"{"type":"transcript","role":"assistant","text":"no","final":1}"#] {
            check(LiveCallServerMessage.parse(invalid) == nil, "unknown captions are ignored")
        }
        var words = LiveCallTranscript()
        words.update(.user, text: "One", complete: false)
        words.update(.user, text: "One two", complete: true)
        words.update(.assistant, text: "Three", complete: true)
        words.update(.assistant, text: "Four", complete: true)
        check(words.lines.map(\.text) == ["One two", "Three", "Four"], "partial words are replaced and final turns stay separate")
        for _ in 0..<260 { words.update(.user, text: "ok", complete: true) }
        check(words.lines.count == 256 && words.lines.last?.id == 262, "bounded call memory and stable line identifiers")
        check(LiveCallServerMessage.parse(#"{"type":"ready","protocol":1,"audio":"pcm16-24k","limits":{"maxCallSeconds":1740,"silenceSeconds":60}}"#)
              == .ready(maxCallSeconds: 1740, silenceSeconds: 60), "ready")
        check(LiveCallServerMessage.parse(#"{"type":"ending","reason":"silence","inSeconds":10}"#) == .ending(reason: "silence", inSeconds: 10), "ending")
        check(LiveCallServerMessage.parse(#"{"type":"ended","reason":"goodbye"}"#) == .ended(reason: "goodbye"), "ended")
        check(LiveCallServerMessage.parse(#"{"type":"card","id":"c1","canAllowByVoice":true}"#) == .card(id: "c1", canAllowByVoice: true), "card")
        check(LiveCallServerMessage.parse(#"{"type":"ending_cancelled","reason":"silence"}"#) == .endingCancelled, "ending cancelled")
        for unknown in [#"{"type":"transcript","text":"hi"}"#, "not json", #"{"type":"audio","seq":-1}"#, #"{"type":"ping","n":true}"#] {
            check(LiveCallServerMessage.parse(unknown) == nil, "ignored: \(unknown)")
        }

        // Phases.
        var state = LiveCallState()
        check(state.phase == .connecting, "a call starts connecting")
        check(state.receive(.phase("connecting"), nowMs: 0).isEmpty && state.receive(.notice("new_code"), nowMs: 0).isEmpty,
              "phase and an unknown notice change nothing")
        check(state.receive(.ping(n: 1), nowMs: 0) == [.send(#"{"type":"pong","n":1}"#)], "a ping is answered before ready too")
        check(state.receive(.ready(maxCallSeconds: 1800, silenceSeconds: 60), nowMs: 0).isEmpty && state.phase == .connecting,
              "a server ready alone does not mark the call live")
        state.audioStarted(maxCallSeconds: 1800)
        check(state.phase == .live && state.maxCallSeconds == 1800, "the call is live when local audio starts")
        _ = state.receive(.ready(maxCallSeconds: 60, silenceSeconds: nil), nowMs: 0)
        check(state.phase == .live && state.maxCallSeconds == 1800, "a second ready changes nothing")
        _ = state.receive(.ending(reason: "silence", inSeconds: 10), nowMs: 0)
        check(state.ending == "The call ends in 10 s because of silence. Speak to keep going.", "the silence warning is shown in words")
        _ = state.receive(.endingCancelled, nowMs: 0)
        check(state.ending == nil, "speaking cancels the warning")
        _ = state.receive(.card(id: "c1", canAllowByVoice: true), nowMs: 0)
        check(state.cardByVoice, "a card that may be allowed out loud is remembered")

        // Played and flush.
        _ = state.receive(.audio(seq: 1), nowMs: 0)
        check(state.playback.frame() == 1, "the binary after audio 1 is frame 1")
        check(state.playback.frame() == nil, "a binary without its audio is dropped")
        _ = state.receive(.audio(seq: 2), nowMs: 0)
        check(state.playback.frame() == 2 && state.playback.playing, "frame 2 queued")
        var rejected = state
        check(rejected.rejectPlayback().contains(.close(hangUp: true)), "unscheduled audio closes the call without a played acknowledgement")
        check(rejected.ended && !rejected.playback.playing && rejected.playback.owed == nil, "unscheduled audio clears the outstanding playback")
        check(rejected.playback.heard(seq: 2, ms: 40, nowMs: 1000) == nil, "a late callback after failure can never count as played")
        var quiet = LiveCallPlayback()
        let silence = Data(count: 96 * 1024)
        quiet.announce(1)
        check(quiet.frame(audible: silence.contains { $0 != 0 }) == 1 && quiet.playing && !quiet.speaking,
              "a large silent relay frame is queued but is not speech")
        quiet.announce(2)
        check(quiet.frame(audible: Data([0, 1]).contains { $0 != 0 }) == 2 && quiet.speaking, "nonzero PCM marks speech")
        for seq in 3...20 {
            quiet.announce(seq)
            _ = quiet.frame(audible: false)
        }
        _ = quiet.heard(seq: 1, ms: 2048, nowMs: 2048)
        check(quiet.speaking, "earlier silence does not hide queued speech")
        _ = quiet.heard(seq: 2, ms: 40, nowMs: 2088)
        check(!quiet.speaking && quiet.playing && quiet.heardMs == 2088, "continuous silence must not keep Speaking or fake a flush")
        _ = quiet.flush(20, nowMs: 3000)
        check(!quiet.speaking && !quiet.playing, "a flush clears audible and silent queues")
        check(state.playback.heard(seq: 1, ms: 40, nowMs: 1000) == #"{"type":"played","seq":1,"ms":40}"#, "the first heard frame is reported")
        check(state.playback.heard(seq: 2, ms: 40, nowMs: 1010) == nil && state.playback.owed == 2,
              "the last frame 10 ms later is owed, not sent: never two played within the floor")
        check(state.playback.due(nowMs: 1100) == nil, "still too soon")
        check(state.playback.due(nowMs: 1125) == #"{"type":"played","seq":2,"ms":80}"# && state.playback.owed == nil,
              "the owed played goes out once 125 ms passed")
        _ = state.receive(.audio(seq: 3), nowMs: 0); _ = state.playback.frame()
        _ = state.receive(.audio(seq: 4), nowMs: 0); _ = state.playback.frame()
        check(state.playback.heard(seq: 3, ms: 40, nowMs: 1200) == nil, "played waits 200 ms while more is queued")
        check(state.receive(.flush(seq: 4), nowMs: 1260) == [.interrupt, .send(#"{"type":"played","seq":4,"ms":120}"#)],
              "flush stops the voice and says where it stopped")
        check(!state.playback.playing && state.playback.heard(seq: 4, ms: 40, nowMs: 1270) == nil, "a flushed frame is never heard")
        var quick = LiveCallState()
        quick.audioStarted(maxCallSeconds: 60)
        _ = quick.receive(.audio(seq: 1), nowMs: 0); _ = quick.playback.frame()
        _ = quick.playback.heard(seq: 1, ms: 40, nowMs: 0)
        _ = quick.receive(.audio(seq: 2), nowMs: 0); _ = quick.playback.frame()
        check(quick.receive(.flush(seq: 2), nowMs: 30) == [.interrupt] && quick.playback.owed == 2,
              "a flush right after a played owes its played instead of breaking the rate")

        // The server ends a call with more than 10 played a second: frames that play one by one, each heard as soon
        // as it is queued, with flushes in between and the owed timer firing at the floor, never pass that.
        var burst = LiveCallState()
        burst.audioStarted(maxCallSeconds: 60)
        var sentAt: [Int] = []
        var seq = 0
        var timerAt = 100
        for now in stride(from: 0, through: 5000, by: 5) {
            if now % 20 == 0 {
                seq += 1
                _ = burst.receive(.audio(seq: seq), nowMs: now)
                if let frame = burst.playback.frame(), let played = burst.playback.heard(seq: frame, ms: 20, nowMs: now) { sentAt.append(now); _ = played }
            }
            if now % 370 == 0, case .send = burst.receive(.flush(seq: seq), nowMs: now).last { sentAt.append(now) }
            if now >= timerAt {
                timerAt = now + LiveCallPlayback.playedFloorMs
                if burst.playback.due(nowMs: now) != nil { sentAt.append(now) }
            }
        }
        let busiest = sentAt.map { start in sentAt.filter { $0 >= start && $0 < start + 1000 }.count }.max() ?? 0
        check(!sentAt.isEmpty && busiest <= 10, "never more than 10 played in any second (busiest: \(busiest))")
        check(zip(sentAt, sentAt.dropFirst()).allSatisfy { $1 - $0 >= LiveCallPlayback.playedFloorMs }, "played are at least the floor apart")
        check(sentAt.count > 20, "the burst really sends played (\(sentAt.count))")
        check(burst.playback.owed == nil || burst.playback.due(nowMs: 5000 + LiveCallPlayback.playedFloorMs) != nil,
              "an owed played still goes out once the floor passed")

        _ = state.receive(.audio(seq: 4), nowMs: 0)
        check(state.playback.frame() == nil, "audio up to the flush is dropped")

        // Ending.
        check(state.receive(.ended(reason: "silence"), nowMs: 0) == [.close(hangUp: false)], "ended closes without a hangup")
        check(state.phase == .ended("The call ended after a long silence."), "the reason is shown in words")
        check(state.receive(.ping(n: 2), nowMs: 0).isEmpty && state.hangUp().isEmpty, "nothing moves after the end")
        var hung = LiveCallState()
        check(hung.hangUp() == [.close(hangUp: true)] && hung.phase == .ended(nil), "hanging up says hangup and shows nothing")
        var late = LiveCallState()
        check(late.fail(LiveCallWords.ended("unreachable")) == [.close(hangUp: true)]
              && late.phase == .ended("Could not connect the call. Try again."), "no ready in time ends the call with a reason")
        var deaf = LiveCallState()
        deaf.audioStarted(maxCallSeconds: 60)
        _ = deaf.fail(LiveCallWords.ended("audio"))
        check(deaf.phase == .ended("Could not open the microphone."), "an audio failure is told")
        var cut = LiveCallState()
        check(cut.dropped() == [.close(hangUp: false)] && cut.phase == .ended("The call was cut off."), "a socket that closes is a cut")
        check(LiveCallWords.ended("lost") == "The connection to the voice service was lost and could not be restored. Call again.", "a lost voice service is told apart from a cut")
        check(LiveCallWords.ended("goodbye") == nil && LiveCallWords.ended("hangup") == nil, "a goodbye closes quietly")
        for reason in ["silence", "limit", "dropped", "provider", "key", "busy", "protocol", "server", "consent", "connection", "new_reason"] {
            check(!(LiveCallWords.ended(reason) ?? "").isEmpty, "\(reason) has words")
        }

        // Options and the saved model.
        let options = LiveCallOptions.parse(Data("""
        {"options":{"provider":"openai","models":["gpt-live-1.2","gpt-live-1.1","gpt-live-1"],"defaultModel":"gpt-live-1.2","voices":["marin","cedar"],"defaultVoice":"marin"}}
        """.utf8))
        check(options?.models == ["gpt-live-1.2", "gpt-live-1.1", "gpt-live-1"] && options?.defaultVoice == "marin", "options decode")
        check(options?.model(saved: "gpt-live-1.1") == "gpt-live-1.1", "a saved 1.1 stays selected")
        check(options?.model(saved: "gpt-live-1") == "gpt-live-1", "a saved model still offered is kept")
        check(options?.model(saved: "gpt-realtime") == "gpt-live-1.2", "a saved model no longer offered falls back to the default")
        check(options?.model(saved: nil) == "gpt-live-1.2", "no choice uses the default")
        check(options?.voice(saved: "cedar") == "cedar" && options?.voice(saved: "gone") == "marin", "voices fall back the same way")
        check(LiveCallModel.pick(saved: nil, offered: ["a", "b"], fallback: "z") == "a", "a default not offered takes the first")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":[],"defaultModel":"x","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "no models is not an answer")
        check(LiveCallOptions.parse(Data(#"{"options":{"provider":"openai","models":["m",3],"defaultModel":"m","voices":["a"],"defaultVoice":"a"}}"#.utf8)) == nil,
              "a broken list is refused")
        check(LiveCallOptions.parse(Data("{}".utf8)) == nil, "an empty answer is refused")
        let voices = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "pearl", "quartz", "ripple",
                      "halo", "vesper", "willow", "stone", "gleam", "meridian", "bossa", "tempo", "beacon", "delta", "cinder", "calandria",
                      "compas", "hornero", "luciernaga", "destello", "nuri", "juni", "flitz", "brise", "sillage", "nira", "harema", "shida", "noeul"]
        let all = LiveCallOptions.parse(try! JSONSerialization.data(withJSONObject: ["options": [
            "provider": "openai", "models": ["gpt-live-1.1"], "defaultModel": "gpt-live-1.1", "voices": voices, "defaultVoice": "marin",
        ]]))
        check(voices.count == 38 && all?.voices == voices && all?.voice(saved: nil) == "marin", "all 38 GPT-Live voices are listed, marin by default")
        let gemini = LiveCallOptions.parse(Data(#"{"options":{"provider":"google","models":["gemini-4-live","gemini-3.8-live"],"defaultModel":"gemini-4-live","voices":["Zephyr","Kore","Puck"],"defaultVoice":"Kore"}}"#.utf8))
        check(gemini?.model(saved: nil) == "gemini-4-live" && gemini?.voice(saved: nil) == "Kore", "Gemini takes the model and voice the server picks")
        check(LiveCallModel.note(provider: "openai") == "Actions you ask for by voice also use an OpenAI text model, billed to this same key.",
              "an OpenAI call says its actions also bill a text model")
        check(LiveCallModel.note(provider: "google") == LiveCallModel.geminiTermsText, "a Gemini call always shows the free-tier note")
        check(LiveCallModel.note(provider: "xai") == nil && LiveCallModel.note(provider: nil) == nil, "no other provider has a note")

        // A saved or removed key reads the options again, even for the same provider.
        let oldKey = VoiceKey(provider: "openai", last4: "AAAA", working: true)
        let newKey = VoiceKey(provider: "openai", last4: "BBBB", working: true)
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]) != LiveCallModel.optionsLoad(provider: "openai", keys: [newKey]),
              "another key for the same provider reads its own models")
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]) != LiveCallModel.optionsLoad(provider: "openai", keys: []),
              "a removed key reads the options again")
        check(LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey, VoiceKey(provider: "google", last4: "CCCC", working: true)])
              == LiveCallModel.optionsLoad(provider: "openai", keys: [oldKey]), "another provider's key changes nothing")
        let saved = #"{"key":{"provider":"openai","last4":"WXYZ","status":"ok","checkedAt":"2026-12-05T12:00:00.000Z"}}"#
        let first = VoiceKey.parseOne(Data(saved.utf8))
        let again = VoiceKey.parseOne(Data(saved.replacingOccurrences(of: "12:00:00", with: "12:05:00").utf8))
        check(first != nil && again != nil
              && LiveCallModel.optionsLoad(provider: "openai", keys: [first!]) != LiveCallModel.optionsLoad(provider: "openai", keys: [again!]),
              "the same key saved again, or another with the same last four, reads the options again")

        // Request bodies.
        check(LiveCallModel.previewBody(model: "gpt-live-1.1", voice: "cedar", language: "pt-BR")
              == ["model": "gpt-live-1.1", "voice": "cedar", "language": "pt-BR"], "the preview carries the model picked in Settings")
        check(LiveCallModel.previewBody(model: nil, voice: "cedar", language: "en") == ["voice": "cedar", "language": "en"],
              "a preview without a model still works on the older contract")
        check(LiveCallModel.previewBody(model: "gpt-live-1.2", voice: "marin", language: "pt-BR", tone: "calm", pace: "slow")
              == ["model": "gpt-live-1.2", "voice": "marin", "language": "pt-BR", "tone": "calm", "pace": "slow"],
              "a Bot's live preview carries the tone and pace it would call with")
        // A call with the person's own Bot asks for its saved live area; any other call stays as before (MEP-1450).
        // The car asks for what already waits, and shows its buttons only where the server takes them.
        let car = LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: nil, voice: nil, language: "en", silenceSeconds: nil, cards: true)
        check(car["cards"] as? Bool == true, "the car's call reads what waits")
        check(LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: nil, voice: nil, language: "en", silenceSeconds: nil, car: true)["car"] as? Bool == true
              && car["car"] == nil, "a call says it is in the car only when it is")
        check(LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: nil, voice: nil, language: "en", silenceSeconds: nil)["cards"] == nil,
              "any other call says nothing of it")
        check(LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: nil, voice: nil, language: "en", silenceSeconds: nil, places: true)["places"] as? Bool == true
              && car["places"] == nil, "a call says it can prepare an automation by place only when it can")
        let places = VoiceCapabilities.parse(Data(relayJSON.replacingOccurrences(of: #","geminiTerms":1"#, with: #","places":1"#).utf8))
        check(places?.relay?.places == 1 && offer?.relay?.places == nil, "offered only by a server that says so")
        check(LiveCallServerMessage.parse(#"{"type":"place","id":"place-1","place":"o escritório"}"#) == .place(id: "place-1", name: "o escritório"), "a place asked about")
        let task = String(repeating: "a", count: 1000)
        check(LiveCallServerMessage.parse(#"{"type":"place_create","id":"place-1","event":"leave","place":"x","task":"\#(task)"}"#)
              == .placeCreate(id: "place-1", leaving: true, task: task), "a long task arrives whole")
        for odd in [#"{"type":"place","id":"place-1"}"#, #"{"type":"place_create","id":"place-1","event":"near","task":"x"}"#,
                    #"{"type":"place_create","id":"place-1","event":"leave","task":"\#(task)a"}"#] {
            check(LiveCallServerMessage.parse(odd) == nil, "anything else is dropped")
        }
        check(LiveCallAppMessage.place(id: "place-1", state: "ready") == #"{"type":"place","id":"place-1","state":"ready"}"#
              && LiveCallAppMessage.placeCreated(id: "place-1", ok: true) == #"{"type":"place_created","id":"place-1","ok":true}"#, "exactly what the server reads")
        check(LiveCallModel.showsCards(Data(#"{"call":{"id":"c1","cards":1}}"#.utf8)), "a server that takes the buttons")
        for older in [#"{"call":{"id":"c1"}}"#, #"{"call":{"id":"c1","cards":2}}"#, "no"] {
            check(!LiveCallModel.showsCards(Data(older.utf8)), "an older server, or another version, does not")
        }
        check(LiveCallModel.opensOthers(Data(#"{"call":{"id":"c1","opens":1}}"#.utf8)) && !LiveCallModel.opensOthers(Data(#"{"call":{"id":"c1","cards":1}}"#.utf8)),
              "what waits elsewhere opens in the call only where the server says so")
        check(LiveCallAppMessage.waiting(session: "b2") == #"{"type":"waiting","session":"b2"}"#
              && LiveCallAppMessage.waiting(session: nil) == #"{"type":"waiting","session":null}"#, "what waits there, and back")
        check(LiveCallServerMessage.parse(#"{"type":"card_state","id":"card-1","state":"read"}"#) == .cardState(id: "card-1", state: "read"), "what became of a card")
        check(LiveCallServerMessage.parse(#"{"type":"card_state","id":"card-1"}"#) == nil, "without a state it is dropped")
        check(LiveCallAppMessage.answer(card: "card-1", allow: true) == #"{"type":"answer","card":"card-1","allow":true}"#, "the button's yes")

        let ownBot = LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: "gpt-live-1.2", voice: "marin", language: "pt-BR",
                                            silenceSeconds: nil, useBotSettings: true)
        check(ownBot["useBotSettings"] as? Bool == true && ownBot["provider"] as? String == "openai" && ownBot["sessionId"] as? String == "b1",
              "the own Bot's call names its settings and still carries the provider")
        check(LiveCallModel.callBody(sessionId: "b1", provider: "openai", model: nil, voice: nil, language: "en", silenceSeconds: nil)["useBotSettings"] == nil,
              "without the flag, as in the car, the body does not change")

        // Refusals: by code only.
        let refused = LiveCallRefusal.parse(Data(#"{"error":{"code":"voice_model_unavailable","message":"sk-secret leaked"}}"#.utf8), status: 409)
        check(refused.code == "voice_model_unavailable", "the refusal is read by its code")
        check(refused.errorDescription?.contains("sk-") == false, "the server's text is never shown")
        for code in ["voice_key_missing", "voice_key_invalid", "voice_voice_unavailable", "voice_calls_limited", "voice_provider_limited",
                     "voice_provider_unreachable", "voice_no_realtime_model", "not_found", "ai_consent_required",
                     "voice_gemini_terms_required", "voice_relay_busy", "voice_call_active", "voice_relay_upgrade"] {
            check(!(LiveCallRefusal(code: code).errorDescription ?? "").isEmpty, "\(code) has its own text")
        }
        let active = LiveCallRefusal.parse(Data(#"{"error":{"code":"voice_call_active"}}"#.utf8), status: 409)
        check(active.errorDescription == "End your current call before starting another.", "an active call is not a provider failure")
        check(LiveCallRefusal.parse(Data("<html>".utf8), status: 502).code == nil, "a page that is not JSON has no code")
        let deleting = LiveCallRefusal.parse(Data(#"{"error":{"code":"account_deletion_pending","message":"This account is being deleted"}}"#.utf8), status: 409)
        check(deleting.status == 409 && deleting.code == "account_deletion_pending", "a 409 for an account being deleted is read by its code")
        check(deleting.errorDescription == "Voice cannot be used while this account is being deleted.",
              "an account being deleted is told voice cannot be used, never to try again")
        // What the live voice button says when it cannot call (MEP-198): shown wherever voice is on, faded while blocked.
        check(LiveCallModel.blocker(offer: offer, keys: .read([working])) == nil, "a relay and a working key call")
        check(LiveCallModel.blocker(offer: offer, keys: .read([google])) == nil, "a working Google key calls where the terms are announced")
        check(LiveCallModel.blocker(offer: offer, keys: .read([])) == .key, "no saved key asks for an OpenAI or Google key")
        check(LiveCallModel.blocker(offer: offer, keys: .read([VoiceKey(provider: "openai", last4: "WXYZ", working: false)])) == .key,
              "a key that stopped working asks for one that works")
        check(LiveCallModel.blocker(offer: offer, keys: .read([VoiceKey(provider: "xai", last4: "XXXX", working: true)])) == .key,
              "a key for a provider that cannot call live asks for an OpenAI or Google key")
        check(LiveCallModel.blocker(offer: offer, keys: .loading) == .keysLoading, "keys still loading never read as no key")
        check(LiveCallModel.blocker(offer: offer, keys: .failed) == .keysFailed, "keys that could not be read never read as no key")
        check(LiveCallModel.blocker(offer: mainOffer, keys: .read([working])) == .off, "a server without the relay offers no live voice")
        check(LiveCallModel.blocker(offer: mainOffer, keys: .loading) == .off, "without the relay, keys loading still says live voice is off")
        check(LiveCallModel.blocker(offer: nil, keys: .read([working])) == .off, "a server without voice offers no live voice")
        let grokOnly = VoiceCapabilities.parse(Data(#"{"voice":{"version":1,"call":[],"keys":["openai"],"realtime":[],"tts":[],"stt":[],"limits":{"maxCallSeconds":1800,"silenceSeconds":60},"relay":{"protocol":1,"providers":["grok"],"audio":["pcm16-24k"],"maxCallSeconds":1800}}}"#.utf8))
        check(LiveCallModel.blocker(offer: grokOnly, keys: .read([working])) == .off, "a relay with no provider this app calls is no live voice")
        check(LiveCallModel.blocker(offer: noTerms, keys: .read([google])) == .key, "Gemini without geminiTerms asks for a key that can call")
        let insecure = offer?.forOrigin(URL(string: "http://api.example.test")!)
        check(LiveCallModel.blocker(offer: insecure, keys: .read([working])) == .insecure, "a plain-HTTP server says why voice is off")
        // The car's audio: the default mode without the system's echo cancellation, and the microphone waits while the Bot speaks.
        check(LiveCallAudioProfile.pick(fromCar: false, routeIsCar: false) == .phone, "a call on the iPhone alone is a phone call")
        check(LiveCallAudioProfile.pick(fromCar: true, routeIsCar: false) == .car, "the car's own call uses the car's audio")
        check(LiveCallAudioProfile.pick(fromCar: false, routeIsCar: true) == .car, "a call from the iPhone while its audio goes to the car uses the car's audio")
        check(LiveCallAudioProfile.phone.voiceChat && LiveCallAudioProfile.phone.voiceProcessing, "the iPhone keeps voice chat and echo cancellation")
        check(!LiveCallAudioProfile.car.voiceChat && !LiveCallAudioProfile.car.voiceProcessing,
              "the car never asks for voice chat, directly or through echo cancellation")
        check(LiveCallAudioProfile.phone.listens(speaking: true, msSinceVoice: 0), "the iPhone hears the person over the Bot's voice")
        check(LiveCallAudioProfile.car.listens(speaking: false, msSinceVoice: nil), "the car hears the person before the Bot ever spoke")
        check(!LiveCallAudioProfile.car.listens(speaking: true, msSinceVoice: nil), "the car's microphone waits while the Bot speaks")
        check(!LiveCallAudioProfile.car.listens(speaking: false, msSinceVoice: LiveCallAudioProfile.carEchoTailMs - 1), "and a moment after, for the echo")
        check(LiveCallAudioProfile.car.listens(speaking: false, msSinceVoice: LiveCallAudioProfile.carEchoTailMs), "then it hears again")
        try await inputSettling()
        openingBuffer()
        pace()
        print("live-call-model-tests: ok")
    }

    @MainActor
    static func inputSettling() async throws {
        enum Halt: Error { case ended }

        let start = ContinuousClock.now
        var time = start
        var reads = 0
        let value = try await LiveCallAudioSettle.wait(check: {}, probe: {
            reads += 1
            return [Result<Int, LiveCallInputSetup>.failure(.sampleRate), .failure(.channelCount), .failure(.converter), .success(42)][reads - 1]
        }, now: { time }, sleep: { time = $0 })
        check(value == 42 && reads == 4 && time == start + .milliseconds(150), "only the valid input finishes settling")

        for reason in [LiveCallInputSetup.sampleRate, .channelCount, .converter] {
            time = start
            reads = 0
            do {
                let _: Int = try await LiveCallAudioSettle.wait(check: {}, probe: {
                    reads += 1
                    return .failure(reads == 1 && reason != .sampleRate ? .sampleRate : reason)
                }, now: { time }, sleep: { time = $0 })
                fatalError("a persistent input failure cannot start")
            } catch let issue as LiveCallInputSetup {
                check(issue == reason && reads == 20 && time == start + .seconds(1), "timeout keeps the last issue without another probe")
            }
        }

        time = start
        reads = 0
        do {
            let _: Int = try await LiveCallAudioSettle.wait(check: {
                if time > start { throw Halt.ended }
            }, probe: {
                reads += 1
                return .failure(LiveCallInputSetup.converter)
            }, now: { time }, sleep: { time = $0 })
            fatalError("an invalidated call cannot start")
        } catch Halt.ended {
            check(reads == 1, "a liveness failure prevents the next hardware read")
        }

        let cancelled = Task { @MainActor in
            let _: Int = try await LiveCallAudioSettle.wait(check: {}, probe: {
                check(reads == 1, "a cancelled task never probes again")
                reads += 1
                return .failure(LiveCallInputSetup.converter)
            }, now: { time }, sleep: { _ in withUnsafeCurrentTask { $0?.cancel() } })
        }
        do {
            try await cancelled.value
            fatalError("a cancelled call cannot start")
        } catch is CancellationError {
            check(reads == 2, "cancellation stops before the next probe")
        }
    }

    /// The speaking pace on an open call: marked only once the voice confirmed it, and only where the server offers it.
    static func pace() {
        let ready = #"{"type":"ready","protocol":1,"audio":"pcm16-24k","limits":{"maxCallSeconds":60}"#
        check(LiveCallServerMessage.parse(ready + #","pace":"slow"}"#) == .ready(maxCallSeconds: 60, silenceSeconds: nil, pace: "slow"), "the pace of the call is read")
        check(LiveCallServerMessage.parse(ready + "}") == .ready(maxCallSeconds: 60, silenceSeconds: nil), "a server before the pace still opens the call")
        check(LiveCallServerMessage.parse(ready + #","pace":"warp"}"#) == .ready(maxCallSeconds: 60, silenceSeconds: nil), "a pace this app does not know is not offered")
        check(LiveCallServerMessage.parse(#"{"type":"pace","value":"fast","applied":true}"#) == .pace("fast", applied: true), "a confirmed pace")
        check(LiveCallServerMessage.parse(#"{"type":"pace","value":"fast"}"#) == .pace("fast", applied: false), "without a confirmation, not applied")
        check(LiveCallServerMessage.parse(#"{"type":"pace","value":"warp","applied":true}"#) == nil, "an unknown pace is ignored")

        var old = LiveCallState()
        old.audioStarted(maxCallSeconds: 60)
        check(old.pace == nil && old.askPace("slow").isEmpty, "a server that does not offer the pace is never asked for it")

        var state = LiveCallState()
        check(state.askPace("slow").isEmpty, "nothing is asked before the call is live")
        state.audioStarted(maxCallSeconds: 60, pace: "normal")
        check(state.askPace("normal").isEmpty && state.askPace("warp").isEmpty, "the pace in use, or an unknown one, is not asked for")
        check(state.askPace("slow") == [.send(#"{"type":"pace","value":"slow"}"#)], "a pace is asked for once")
        check(state.pace?.current == "normal" && state.pace?.asked == "slow", "the mark stays until the voice confirms")
        check(state.askPace("fast").isEmpty, "one pace at a time")
        _ = state.receive(.pace("slow", applied: true), nowMs: 0)
        check(state.pace?.current == "slow" && state.pace?.asked == nil && state.pace?.refused == false, "a confirmed pace is the one in use")
        _ = state.askPace("fast")
        _ = state.receive(.pace("fast", applied: false), nowMs: 0)
        check(state.pace?.current == "slow" && state.pace?.asked == nil && state.pace?.refused == true && state.phase == .live,
              "a refused pace keeps the one before, and the call goes on")
        _ = state.askPace("fast")
        _ = state.receive(.pace("normal", applied: true), nowMs: 0)
        check(state.pace?.current == "normal" && state.pace?.asked == "fast", "a late answer does not settle the pace asked for now")
    }

    static func openingBuffer() {
        typealias Packet = LiveCallOpeningBuffer.Packet
        var buffer = LiveCallOpeningBuffer()
        let ordered: [Packet] = [.control(.audio(seq: 1)), .audio(Data([1, 0])), .control(.flush(seq: 1))]
        for packet in ordered {
            check(!packet.bypassesOpening && buffer.append(packet), "playback waits for local audio")
        }
        check(Packet.control(.ping(n: 4)).bypassesOpening, "a ping does not wait for audio startup")
        for packet in [Packet.control(.ended(reason: "silence")), Packet.control(.ended(reason: "provider"))] {
            check(packet.bypassesOpening, "an explicit end is processed before buffered audio")
        }
        for expected in ordered {
            check(buffer.take() == expected, "buffered audio and flush keep the socket order")
        }
        check(buffer.take() == nil, "draining the buffer does not repeat packets")
        for _ in 0..<1024 { check(buffer.append(.control(.notice("test"))), "the queue fits its packet limit") }
        check(!buffer.append(.control(.notice("test"))), "pending packet count is bounded")
        buffer = LiveCallOpeningBuffer()
        check(buffer.append(.audio(Data(count: LiveCallServerMessage.maximumMessageBytes))), "one maximum-sized relay message fits")
        check(!buffer.append(.audio(Data([0]))) && !buffer.append(.control(.notice("test"))), "buffered PCM and text bytes are bounded together")

        var remoteEnd = LiveCallState()
        check(remoteEnd.receive(.ended(reason: "silence"), nowMs: 0) == [.close(hangUp: false)], "server end during startup does not send hangup")
        remoteEnd.audioStarted(maxCallSeconds: 60)
        check(remoteEnd.ended && remoteEnd.maxCallSeconds == 0, "a late startup cannot revive a remotely ended call")
        var localEnd = LiveCallState()
        check(localEnd.hangUp() == [.close(hangUp: true)], "local end during startup sends one hangup")
        localEnd.audioStarted(maxCallSeconds: 60)
        check(localEnd.ended && localEnd.hangUp().isEmpty, "a late startup cannot revive a locally ended call")
    }
}
