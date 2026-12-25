import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ text: String) -> Data { Data(text.utf8) }

private func wire(_ object: Any) -> String {
    String(decoding: (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data(), as: UTF8.self)
}

/// Bot voices (MEP-1450): the offer, each area's value, views, saves, batches and undo, against servers with
/// and without it and answers this app does not know.
@main
enum BotVoiceAreasTests {
    static func main() async {
        offer()
        values()
        views()
        saves()
        batches()
        picking()
        await turns()
        words()
        print("bot voice areas: ok")
    }

    static func offer() {
        let full = data(#"{"voice":{"version":1,"botVoice":1,"botVoiceAreas":{"version":1,"maxBots":50,"tools":{"translation":true},"tuning":{"readAloud":[{"provider":"elevenlabs","controls":{"speed":{"min":0.7,"max":1.2,"step":0.05},"stability":{"min":0,"max":1,"step":0.01},"tone":{"values":["natural","calm","whisper"]},"echo":{"min":0,"max":1,"step":1}}},{"provider":"elevenlabs","model":"eleven_v4","controls":{"speed":{"min":0.8,"max":1.1,"step":0.1}}},{"provider":"xai","model":null,"controls":{"speed":{"min":0.5,"max":1.5,"step":0.05}}},{"provider":"acme","controls":{"speed":{"min":0,"max":2,"step":0.1}}}],"live":[{"provider":"openai","controls":{"tone":{"values":["calm","formal"]},"pace":{"values":["slow","fast"]},"speed":{"min":0,"max":2,"step":1}}}]}}}}"#)
        guard let offer = BotVoiceAreasOffer.parse(full) else { return check(false, "a version 1 offer is read") }
        check(offer.maxBots == 50 && offer.translation, "the limit and translation come from the offer")
        check(offer.readTuning.count == 3, "a provider this app does not know is skipped")
        let eleven = BotVoiceAreasOffer.controls(for: "elevenlabs", model: "eleven_v4_turbo", in: offer.readTuning)
        check(eleven["speed"] == .range(min: 0.7, max: 1.2, step: 0.05) && eleven["stability"] != nil, "an entry without a model holds for each model")
        check(eleven["tone"] == .values(["natural", "calm"]), "an unknown tone is left out of the list")
        check(eleven["echo"] == nil, "a control this app does not know is ignored")
        let v4 = BotVoiceAreasOffer.controls(for: "elevenlabs", model: "eleven_v4", in: offer.readTuning)
        check(v4["speed"] == .range(min: 0.8, max: 1.1, step: 0.1) && v4["stability"] != nil, "a model's own entry wins over the provider's")
        check(BotVoiceAreasOffer.controls(for: "xai", model: nil, in: offer.readTuning)["speed"] != nil, "model null names a provider without models")
        check(BotVoiceAreasOffer.controls(for: "xai", model: "grok-voice", in: offer.readTuning).isEmpty, "model null is not every model")
        check(BotVoiceAreasOffer.controls(for: "google", model: "gemini", in: offer.readTuning).isEmpty, "nothing announced, nothing shown")
        let live = BotVoiceAreasOffer.controls(for: "openai", model: "gpt-live-1.2", in: offer.liveTuning)
        check(live["tone"] == .values(["calm", "formal"]) && live["pace"] == .values(["slow", "fast"]) && live["speed"] == nil,
              "a call takes only tone and pace")
        check(BotVoiceAreasOffer.clamp(1.37, to: .range(min: 0.7, max: 1.2, step: 0.05)) == 1.2, "a value is kept within the range")
        check(abs(BotVoiceAreasOffer.clamp(0.93, to: .range(min: 0.7, max: 1.2, step: 0.05)) - 0.95) < 0.0001, "a value lands on a step")

        check(BotVoiceAreasOffer.parse(data(#"{"voice":{"version":1,"botVoice":1}}"#)) == nil, "no block: the earlier behaviour")
        check(BotVoiceAreasOffer.parse(data(#"{"voice":{"version":1,"botVoiceAreas":{"version":2,"maxBots":50,"tuning":{}}}}"#)) == nil,
              "an unknown version is no offer")
        check(BotVoiceAreasOffer.parse(data(#"{"voice":{"version":1,"botVoiceAreas":{"version":true,"maxBots":50}}}"#)) == nil, "true is no version")
        check(BotVoiceAreasOffer.parse(data(#"{"voice":{"version":1,"botVoiceAreas":{"version":1}}}"#)) == nil, "no limit, no offer")
        check(BotVoiceAreasOffer.parse(data(#"{"voice":{"version":1,"botVoiceAreas":"yes"}}"#)) == nil, "a broken block is no offer")
        check(BotVoiceAreasOffer.parse(data("<html>")) == nil, "a page is no offer")
        let bare = BotVoiceAreasOffer.parse(data(#"{"voice":{"botVoiceAreas":{"version":1,"maxBots":500}}}"#))
        check(bare?.maxBots == 50 && bare?.translation == false && bare?.readTuning.isEmpty == true, "at most 50 Bots; no translation unless announced")
        check(bare?.toolsAvailable == false && offer.toolsAvailable, "only teams with a tools offer can open Bot tools")
        let tools = BotVoiceAreasOffer.parse(data(#"{"voice":{"botVoiceAreas":{"version":1,"maxBots":50,"tools":{"translation":false}}}}"#))
        check(tools?.toolsAvailable == true && tools?.translation == false, "transcription without translation is still available")
    }

    static func values() {
        let cloud = #"{"enabled":true,"choice":{"provider":"xai","model":null,"voice":"eve","tuning":{"speed":1.15,"tone":"calm"}}}"#
        let read = BotVoiceValue.parse(.readAloud, try? JSONSerialization.jsonObject(with: data(cloud)))
        check(read == .readAloud(BotReadAloud(enabled: true, choice: .cloud(provider: "xai", model: nil, voice: "eve",
                                                                           tuning: BotReadTuning(speed: 1.15, tone: .calm)))), "a cloud read is read whole")
        check(wire(read!.json) == #"{"choice":{"model":null,"provider":"xai","tuning":{"speed":1.15,"tone":"calm"},"voice":"eve"},"enabled":true}"#,
              "and sent back as it came: \(wire(read!.json))")
        check(BotVoiceValue.parse(.readAloud, ["enabled": false, "choice": NSNull()]) == .readAloud(BotReadAloud(enabled: false, choice: nil)),
              "off with the account's choice")
        check(wire(BotVoiceValue.readAloud(BotReadAloud(enabled: true, choice: nil)).json) == #"{"choice":null,"enabled":true}"#,
              "choice null is sent as null, never left out")
        check(BotVoiceValue.parse(.readAloud, ["enabled": true, "choice": ["provider": "device"]]) == .readAloud(BotReadAloud(enabled: true, choice: .device(voice: nil))),
              "this phone's voice")
        for broken: [String: Any] in [
            ["enabled": true, "choice": ["provider": "acme", "model": NSNull(), "voice": "x"]],
            ["enabled": true, "choice": ["provider": "xai", "voice": "eve"]],
            ["enabled": true, "choice": ["provider": "xai", "model": NSNull(), "voice": ""]],
            ["enabled": 1, "choice": NSNull()],
            ["enabled": true, "choice": ["provider": "xai", "model": NSNull(), "voice": "eve", "tuning": ["tone": "whisper"]]],
            ["enabled": true, "choice": ["provider": "xai", "model": NSNull(), "voice": "eve", "tuning": ["warmth": 1]]],
            ["enabled": true, "choice": ["provider": "xai", "model": NSNull(), "voice": "eve", "tuning": ["speed": true]]],
        ] {
            check(BotVoiceValue.parse(.readAloud, broken) == nil, "a value this app does not know is never edited here: \(broken)")
        }

        let call: [String: Any] = ["enabled": true, "choice": ["provider": "openai", "model": "gpt-live-1.2", "voice": "marin", "tone": "calm", "pace": "slow"],
                                   "silenceSeconds": 120]
        let live = BotVoiceValue.parse(.live, call)
        check(live == .live(BotLive(enabled: true, choice: BotLiveChoice(provider: "openai", model: "gpt-live-1.2", voice: "marin", tone: .calm, pace: .slow),
                                    silenceSeconds: 120)), "a call's choice and silence")
        check(wire(live!.json) == #"{"choice":{"model":"gpt-live-1.2","pace":"slow","provider":"openai","tone":"calm","voice":"marin"},"enabled":true,"silenceSeconds":120}"#,
              "sent back whole")
        check(BotVoiceValue.parse(.live, ["enabled": false, "choice": NSNull()]) == .live(BotLive(enabled: false, choice: nil, silenceSeconds: nil)),
              "off, without silence")
        check(BotVoiceValue.parse(.live, ["enabled": true, "choice": NSNull(), "silenceSeconds": 45]) == nil, "silence only from the four choices")
        check(BotVoiceValue.parse(.live, ["enabled": true, "choice": ["provider": "xai", "model": "m", "voice": "v"]]) == nil, "calls only with OpenAI or Google")
        check(BotVoiceValue.parse(.live, ["enabled": true, "choice": ["provider": "openai", "voice": "v"]]) == nil, "a call's choice names its model")

        check(BotVoiceValue.parse(.tools, ["transcription": true, "translation": false]) == .tools(BotToolsValue(transcription: true, translation: false)),
              "the tools are two switches")
        check(BotVoiceValue.parse(.tools, ["transcription": true]) == nil, "both switches or none")
        check(BotVoiceValue.parse(.tools, ["transcription": "yes", "translation": false]) == nil, "only booleans")
        check(!BotVoiceValue.tools(BotToolsValue(transcription: false, translation: false)).enabled, "no tool on is off")
    }

    static func views() {
        let one = data(#"{"value":{"enabled":true,"choice":null},"revision":"r1","inherited":true}"#)
        check(BotVoiceView.parseOne(.readAloud, one) == BotVoiceView(value: .readAloud(BotReadAloud(enabled: true, choice: nil)), revision: "r1", inherited: true),
              "a view carries its value, revision and origin")
        check(BotVoiceView.parseOne(.readAloud, data(#"{"value":{"enabled":true,"choice":null},"revision":"","inherited":true}"#)) == nil,
              "no revision, nothing to change it with")
        check(BotVoiceView.parseOne(.readAloud, data(#"{"value":{"enabled":true,"choice":null},"revision":"r1"}"#)) == nil, "inherited is required")
        check(BotVoiceView.parseOne(.live, data(#"{"value":{"enabled":true,"choice":{"provider":"xai","model":null,"voice":"eve"}},"revision":"r1","inherited":false}"#)) == nil,
              "a read aloud choice is no call")

        let list = data(#"{"bots":{"a":{"value":{"enabled":false,"choice":null},"revision":"ra","inherited":false},"b":{"value":{"enabled":true,"choice":{"provider":"meta","model":"x","voice":"y"}},"revision":"rb","inherited":false},"z":{"value":{"enabled":true,"choice":null},"revision":"rz","inherited":true}}}"#)
        let read = BotVoiceView.parseList(.live, list, asked: ["a", "b", "c"])
        check(read?.views.keys.sorted() == ["a"], "only the Bots asked and readable: \(String(describing: read?.views.keys.sorted()))")
        check(read?.unreadable == ["b"], "a Bot this app cannot read is set apart, not taken as missing")
        check(BotVoiceView.parseList(.live, data(#"{"bots":[]}"#), asked: ["a"]) == nil, "a broken list is a failure")
    }

    static func saves() {
        let saved = data(#"{"view":{"value":{"enabled":false,"choice":null},"revision":"r2","inherited":false},"before":{"enabled":true,"choice":{"provider":"openai","model":"gpt-live-1.2","voice":"marin"}}}"#)
        let parsed = BotVoiceSaved.parseOne(.live, saved)
        check(parsed?.view.revision == "r2" && parsed?.before == .live(BotLive(enabled: true, choice: BotLiveChoice(provider: "openai", model: "gpt-live-1.2", voice: "marin"), silenceSeconds: nil)),
              "a save answers the new view and what came before")
        check(BotVoiceSaved.parseOne(.live, data(#"{"view":{"value":{"enabled":false,"choice":null},"revision":"r2","inherited":false},"before":null}"#))?.before == nil,
              "before null: the area had no setting of its own")
        check(BotVoiceSaved.parseOne(.live, data(#"{"view":{"value":{"enabled":false,"choice":null},"revision":"r2","inherited":false}}"#)) == nil,
              "without before there is nothing to undo with: not a save")

        check(wire(BotVoiceChange.body(value: .live(BotLive(enabled: false, choice: nil, silenceSeconds: nil)), ifRevision: "REV"))
              == #"{"ifRevision":"REV","value":{"choice":null,"enabled":false}}"#, "the change names the revision it was read at")
        check(wire(BotVoiceChange.body(value: nil, ifRevision: "REV")) == #"{"ifRevision":"REV","value":null}"#, "value null removes the Bot's own setting")
        // Undo sends the before of the save with the revision the save answered.
        if let parsed {
            check(wire(BotVoiceChange.body(value: parsed.before, ifRevision: parsed.view.revision))
                  == #"{"ifRevision":"r2","value":{"choice":{"model":"gpt-live-1.2","provider":"openai","voice":"marin"},"enabled":true}}"#,
                  "undo puts back what was there, at the new revision")
        }

        // Every part of a Bot's read aloud names the revision read before the reading, with or without a backup.
        check(wire(BotVoiceChange.speech(botId: "BOT", text: "One.", ifRevision: "r7", reserveRevision: nil))
              == #"{"botId":"BOT","ifRevision":"r7","text":"One."}"#, "a part without a backup still names the revision")
        check(wire(BotVoiceChange.speech(botId: "BOT", text: "Two.", ifRevision: "r7", reserveRevision: "r7"))
              == #"{"botId":"BOT","ifRevision":"r7","reserveRevision":"r7","reserveVersion":1,"text":"Two."}"#,
              "a part with a backup names the same revision and both backup marks")
        let parts = ["One.", "Two.", "Three."].map { BotVoiceChange.speech(botId: "BOT", text: $0, ifRevision: "r7", reserveRevision: nil)["ifRevision"] as? String }
        check(parts == ["r7", "r7", "r7"], "the revision stays the same for the whole reading")
    }

    static func batches() {
        let tools = BotVoiceValue.tools(BotToolsValue(transcription: true, translation: false))
        check(wire(BotVoiceChange.batchBody(value: tools, bots: [("a", "ra"), ("b", "rb")]))
              == #"{"bots":[{"botId":"a","ifRevision":"ra"},{"botId":"b","ifRevision":"rb"}],"value":{"transcription":true,"translation":false}}"#,
              "a batch is one value and each Bot's revision")
        func view(_ revision: String) -> BotVoiceView { BotVoiceView(value: tools, revision: revision, inherited: false) }
        let views = ["a": view("ra"), "b": view("rb"), "c": view("rc"), "hidden": view("rh")]
        let parts = BotVoiceChange.parts(shown: ["a", "b", "a", "c", "gone"], views: views, max: 2)
        check(parts.map { $0.map(\.botId) } == [["a", "b"], ["c"]], "only the Bots shown and read, each once, in parts")
        check(parts.flatMap { $0 }.allSatisfy { $0.botId != "hidden" }, "a Bot not shown is never sent")
        check(BotVoiceChange.parts(shown: Array(repeating: "a", count: 3), views: views, max: 50).map(\.count) == [1], "repeated IDs go once")
        let many = (0..<120).map { "b\($0)" }
        let manyViews = Dictionary(uniqueKeysWithValues: many.map { ($0, view("r\($0)")) })
        check(BotVoiceChange.parts(shown: many, views: manyViews, max: 50).map(\.count) == [50, 50, 20], "at most 50 per request")

        let answer = data(#"{"results":[{"botId":"a","ok":true,"view":{"value":{"transcription":true,"translation":false},"revision":"ra2","inherited":false},"before":null},{"botId":"b","ok":false,"code":"bot_voice_conflict"},{"botId":"c","ok":false,"code":"new_code"}]}"#)
        let results = BotVoiceResult.parseBatch(.tools, answer, asked: ["a", "b", "c"])
        check(results?.count == 3, "one result per Bot, in order")
        if case .saved(let saved)? = results?.first?.outcome { check(saved.view.revision == "ra2" && saved.before == nil, "a saved Bot") } else { check(false, "a saved Bot") }
        check(results?[1].outcome == .refused("bot_voice_conflict"), "a refused Bot keeps its reason")
        check(results?[2].outcome == .refused("failed"), "an unknown reason reads as a failure")
        check(BotVoiceResult.parseBatch(.tools, answer, asked: ["a", "c", "b"]) == nil, "results out of order are not trusted")
        check(BotVoiceResult.parseBatch(.tools, answer, asked: ["a", "b"]) == nil, "a result for a Bot not asked fails the answer")

        let before1 = BotVoiceValue.tools(BotToolsValue(transcription: false, translation: false))
        let after = BotVoiceView(value: tools, revision: "x", inherited: false)
        let groups = BotVoiceChange.undoGroups([
            ("a", BotVoiceSaved(view: BotVoiceView(value: tools, revision: "a2", inherited: false), before: before1)),
            ("b", BotVoiceSaved(view: BotVoiceView(value: tools, revision: "b2", inherited: false), before: nil)),
            ("c", BotVoiceSaved(view: BotVoiceView(value: tools, revision: "c2", inherited: false), before: before1)),
        ])
        _ = after
        check(groups.count == 2, "Bots that were alike go back together")
        check(groups[0].value == before1 && groups[0].bots.map(\.botId) == ["a", "c"] && groups[0].bots.map(\.ifRevision) == ["a2", "c2"],
              "each at the revision its save answered")
        check(groups[1].value == nil && groups[1].bots.map(\.botId) == ["b"], "a Bot with no setting before goes back to none")
    }

    /// Something picked on an open call goes over the choice as it is saved now, and never over one made elsewhere.
    static func picking() {
        let live = BotLive(enabled: true, choice: BotLiveChoice(provider: "openai", model: "gpt-live-1.2", voice: "marin", tone: .calm, pace: .slow), silenceSeconds: 120)
        check(live.picking(on: "openai") { $0.voice = "cedar" }
              == BotLive(enabled: true, choice: BotLiveChoice(provider: "openai", model: "gpt-live-1.2", voice: "cedar", tone: .calm, pace: .slow), silenceSeconds: 120),
              "only the voice changes")
        check(live.picking(on: "openai") { $0.pace = .fast }?.choice?.voice == "marin", "a pace leaves the voice")
        check(live.picking(on: "google") { $0.voice = "Kore" } == nil, "a Bot now on another provider is left alone")
        check(BotLive(enabled: false, choice: live.choice, silenceSeconds: nil).picking(on: "openai") { $0.voice = "cedar" } == nil, "a Bot whose calls went off is left alone")
        check(BotLive(enabled: true, choice: nil, silenceSeconds: nil).picking(on: "openai") { $0.voice = "cedar" } == nil, "a Bot with no voice of its own gets none")
    }

    /// A pace and a voice picked in a row, over a server that refuses an old version and answers late.
    @MainActor static func turns() async {
        var version = 1
        var kept: [String] = []
        var refused = 0
        let turns = SaveTurns()
        let save: @MainActor (String) async throws -> Void = { value in
            try await turns.run {
                let read = version
                try await Task.sleep(nanoseconds: 5_000_000)
                guard value != "bad", read == version else { refused += 1; throw CancellationError() }
                version += 1
                kept.append(value)
            }
        }
        let bad = Task { @MainActor in try await save("bad") }
        let pace = Task { @MainActor in try await save("pace") }
        let voice = Task { @MainActor in try await save("voice") }
        _ = await (bad.result, pace.result, voice.result)
        check(refused == 1 && Set(kept) == ["pace", "voice"], "saves in a row are all kept, and one that failed holds none back")
    }

    static func words() {
        for code in BotVoiceResult.codes + ["bot_voice_off", "bot_live_off", "unreachable", "upgrade", "something_else"] {
            let text = BotVoiceWords.refusal(code)
            check(!text.isEmpty && !text.contains("_"), "plain words, never the raw code: \(code)")
        }
        check(BotVoiceWords.refusal("not_found") != BotVoiceWords.refusal("bot_voice_conflict"), "each reason says its own thing")
    }
}
