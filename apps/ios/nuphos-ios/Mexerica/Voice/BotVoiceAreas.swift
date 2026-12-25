import Foundation

/// Bot voices (MEP-1450): the read aloud, live voice and tools of each Bot the person owns, one area at a time.
/// Only offered when the server announces `voice.botVoiceAreas` version 1; without it nothing here is asked and
/// the earlier behaviour stays. Kept free of UI so it is tested alone.
enum BotVoiceArea: String, CaseIterable, Identifiable, Sendable {
    case readAloud, live, tools
    var id: String { rawValue }
}

enum BotVoiceTone: String, CaseIterable, Sendable { case natural, calm, animated, formal }
enum BotVoicePace: String, CaseIterable, Sendable { case slow, normal, fast }

/// How a cloud voice reads. A value this app does not know makes the whole area unreadable, so it is never
/// sent back without it.
struct BotReadTuning: Equatable, Sendable {
    var speed: Double?
    var tone: BotVoiceTone?
    var pace: BotVoicePace?
    var stability: Double?
    var similarity: Double?
    var styleExaggeration: Double?

    static let numbers = ["speed", "stability", "similarity", "styleExaggeration"]
    static let keys = numbers + ["tone", "pace"]

    var isEmpty: Bool { self == BotReadTuning() }

    func number(_ key: String) -> Double? {
        switch key {
        case "speed": speed
        case "stability": stability
        case "similarity": similarity
        case "styleExaggeration": styleExaggeration
        default: nil
        }
    }

    mutating func set(_ key: String, _ value: Double?) {
        switch key {
        case "speed": speed = value
        case "stability": stability = value
        case "similarity": similarity = value
        case "styleExaggeration": styleExaggeration = value
        default: break
        }
    }

    var json: [String: Any] {
        var fields: [String: Any] = [:]
        for key in Self.numbers {
            if let value = number(key) {
                fields[key] = NSDecimalNumber(string: String(value), locale: Locale(identifier: "en_US_POSIX"))
            }
        }
        if let tone { fields["tone"] = tone.rawValue }
        if let pace { fields["pace"] = pace.rawValue }
        return fields
    }

    static func parse(_ value: Any?) -> BotReadTuning? {
        guard let fields = value as? [String: Any] else { return nil }
        var tuning = BotReadTuning()
        for (key, raw) in fields {
            switch key {
            case "tone": guard let tone = (raw as? String).flatMap(BotVoiceTone.init) else { return nil }; tuning.tone = tone
            case "pace": guard let pace = (raw as? String).flatMap(BotVoicePace.init) else { return nil }; tuning.pace = pace
            case _ where numbers.contains(key): guard let number = BotVoiceJSON.number(raw) else { return nil }; tuning.set(key, number)
            default: return nil
            }
        }
        return tuning
    }
}

/// Who reads a Bot's replies: this iPhone's own voice or a provider with the person's key.
enum BotReadChoice: Equatable, Sendable {
    case device(voice: String?)
    case cloud(provider: String, model: String?, voice: String, tuning: BotReadTuning?)

    static let cloudProviders = ["google", "xai", "elevenlabs", "openai"]

    var provider: String {
        switch self {
        case .device: "device"
        case .cloud(let provider, _, _, _): provider
        }
    }

    var json: [String: Any] {
        switch self {
        case .device(let voice):
            var fields: [String: Any] = ["provider": "device"]
            if let voice { fields["voice"] = voice }
            return fields
        case .cloud(let provider, let model, let voice, let tuning):
            var fields: [String: Any] = ["provider": provider, "model": model ?? NSNull(), "voice": voice]
            if let tuning, !tuning.isEmpty { fields["tuning"] = tuning.json }
            return fields
        }
    }

    static func parse(_ value: Any?) -> BotReadChoice?? {
        if value is NSNull { return .some(nil) }
        guard let fields = value as? [String: Any], let provider = fields["provider"] as? String else { return nil }
        if provider == "device" {
            switch fields["voice"] {
            case nil, is NSNull: return .some(.device(voice: nil))
            case let voice as String where !voice.isEmpty: return .some(.device(voice: voice))
            default: return nil
            }
        }
        guard cloudProviders.contains(provider), let voice = fields["voice"] as? String, !voice.isEmpty else { return nil }
        let model: String?
        switch fields["model"] {
        case is NSNull: model = nil
        case let name as String where !name.isEmpty: model = name
        default: return nil
        }
        var tuning: BotReadTuning?
        if let raw = fields["tuning"], !(raw is NSNull) {
            guard let read = BotReadTuning.parse(raw) else { return nil }
            tuning = read
        }
        return .some(.cloud(provider: provider, model: model, voice: voice, tuning: tuning))
    }
}

struct BotReadAloud: Equatable, Sendable {
    var enabled: Bool
    /// Nil reads with the person's own choice on this account and device.
    var choice: BotReadChoice?
}

struct BotLiveChoice: Equatable, Sendable {
    static let providers = ["openai", "google"]
    var provider: String
    var model: String
    var voice: String
    var tone: BotVoiceTone?
    var pace: BotVoicePace?
}

struct BotLive: Equatable, Sendable {
    static let silenceChoices = [30, 60, 120, 300]
    var enabled: Bool
    /// Nil calls with the person's own pick.
    var choice: BotLiveChoice?
    var silenceSeconds: Int?

    /// This value with something picked on a call with `provider`; nil when the Bot's calls went off or to another
    /// provider meanwhile, so what was picked elsewhere is never overwritten.
    func picking(on provider: String, _ edit: (inout BotLiveChoice) -> Void) -> BotLive? {
        guard enabled, var choice, choice.provider == provider else { return nil }
        edit(&choice)
        var next = self
        next.choice = choice
        return next
    }
}

/// Saves of one Bot, one after the other: each reads the version the one before left, so a pace and a voice picked in
/// a row are both kept instead of one refusing the other.
@MainActor
final class SaveTurns {
    private var last: Task<Void, Error>?

    func run(_ save: @escaping @MainActor () async throws -> Void) async throws {
        let before = last
        let turn = Task { @MainActor in
            _ = await before?.result
            try await save()
        }
        last = turn
        try await turn.value
    }
}

struct BotToolsValue: Equatable, Sendable {
    var transcription: Bool
    var translation: Bool
}

/// One area's value, as the server sends and takes it.
enum BotVoiceValue: Equatable, Sendable {
    case readAloud(BotReadAloud)
    case live(BotLive)
    case tools(BotToolsValue)

    var area: BotVoiceArea {
        switch self {
        case .readAloud: .readAloud
        case .live: .live
        case .tools: .tools
        }
    }

    /// Whether the area does anything for the Bot: off reads and calls are explicit, never swapped.
    var enabled: Bool {
        switch self {
        case .readAloud(let read): read.enabled
        case .live(let live): live.enabled
        case .tools(let tools): tools.transcription || tools.translation
        }
    }

    var json: [String: Any] {
        switch self {
        case .readAloud(let read):
            return ["enabled": read.enabled, "choice": read.choice?.json ?? NSNull()]
        case .live(let live):
            var fields: [String: Any] = ["enabled": live.enabled]
            if let choice = live.choice {
                var picked: [String: Any] = ["provider": choice.provider, "model": choice.model, "voice": choice.voice]
                if let tone = choice.tone { picked["tone"] = tone.rawValue }
                if let pace = choice.pace { picked["pace"] = pace.rawValue }
                fields["choice"] = picked
            } else {
                fields["choice"] = NSNull()
            }
            if let silence = live.silenceSeconds { fields["silenceSeconds"] = silence }
            return fields
        case .tools(let tools):
            return ["transcription": tools.transcription, "translation": tools.translation]
        }
    }

    /// Only a value whole in this app's contract: anything it does not know fails, so it is shown as not editable
    /// here and never written back without what it carried.
    static func parse(_ area: BotVoiceArea, _ value: Any?) -> BotVoiceValue? {
        guard let fields = value as? [String: Any] else { return nil }
        switch area {
        case .readAloud:
            guard let enabled = BotVoiceJSON.flag(fields["enabled"]), let choice = BotReadChoice.parse(fields["choice"] ?? NSNull()) else { return nil }
            return .readAloud(BotReadAloud(enabled: enabled, choice: choice))
        case .live:
            guard let enabled = BotVoiceJSON.flag(fields["enabled"]) else { return nil }
            var choice: BotLiveChoice?
            switch fields["choice"] {
            case nil, is NSNull: choice = nil
            case let picked as [String: Any]:
                guard let provider = picked["provider"] as? String, BotLiveChoice.providers.contains(provider),
                      let model = picked["model"] as? String, !model.isEmpty,
                      let voice = picked["voice"] as? String, !voice.isEmpty else { return nil }
                var live = BotLiveChoice(provider: provider, model: model, voice: voice)
                if let raw = picked["tone"], !(raw is NSNull) {
                    guard let tone = (raw as? String).flatMap(BotVoiceTone.init) else { return nil }
                    live.tone = tone
                }
                if let raw = picked["pace"], !(raw is NSNull) {
                    guard let pace = (raw as? String).flatMap(BotVoicePace.init) else { return nil }
                    live.pace = pace
                }
                choice = live
            default: return nil
            }
            var silence: Int?
            if let raw = fields["silenceSeconds"], !(raw is NSNull) {
                guard let seconds = BotVoiceJSON.number(raw),
                      let choice = BotLive.silenceChoices.first(where: { Double($0) == seconds }) else { return nil }
                silence = choice
            }
            return .live(BotLive(enabled: enabled, choice: choice, silenceSeconds: silence))
        case .tools:
            guard let transcription = BotVoiceJSON.flag(fields["transcription"]),
                  let translation = BotVoiceJSON.flag(fields["translation"]) else { return nil }
            return .tools(BotToolsValue(transcription: transcription, translation: translation))
        }
    }
}

/// `View<A>`: the value for the screen, where it came from and the revision any change must name.
struct BotVoiceView: Equatable, Sendable {
    let value: BotVoiceValue
    let revision: String
    let inherited: Bool
    /// The read aloud backup (MEP-1449), read only when it was asked for with `reserveVersion=1`.
    var reserve: VoiceReserveView<ReadReserve>? = nil

    /// With `reserve`, a backup this app cannot read makes the view unreadable, as an unknown value does.
    static func parse(_ area: BotVoiceArea, _ raw: Any?, reserve: Bool = false) -> BotVoiceView? {
        guard let fields = raw as? [String: Any], let revision = fields["revision"] as? String, !revision.isEmpty,
              let inherited = BotVoiceJSON.flag(fields["inherited"]),
              let value = BotVoiceValue.parse(area, fields["value"]) else { return nil }
        var view = BotVoiceView(value: value, revision: revision, inherited: inherited)
        if reserve, area == .readAloud {
            guard case .some(let backup) = VoiceReserveView<ReadReserve>.parse(fields["reserve"] ?? NSNull()) else { return nil }
            view.reserve = backup
        }
        return view
    }

    static func parseOne(_ area: BotVoiceArea, _ data: Data, reserve: Bool = false) -> BotVoiceView? {
        parse(area, try? JSONSerialization.jsonObject(with: data), reserve: reserve)
    }

    /// `{bots: {id: View}}`: an ID the server left out is not reachable; a view this app cannot read is listed
    /// apart, so its Bot shows as not editable here instead of as missing.
    static func parseList(_ area: BotVoiceArea, _ data: Data, asked: [String], reserve: Bool = false) -> (views: [String: BotVoiceView], unreadable: Set<String>)? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let bots = root["bots"] as? [String: Any] else { return nil }
        var views: [String: BotVoiceView] = [:]
        var unreadable: Set<String> = []
        for id in asked {
            guard let raw = bots[id] else { continue }
            if let view = parse(area, raw, reserve: reserve) { views[id] = view } else { unreadable.insert(id) }
        }
        return (views, unreadable)
    }
}

/// `Saved<A>`: the new view and what the area was before, which undoing sends back.
struct BotVoiceSaved: Equatable, Sendable {
    let view: BotVoiceView
    /// Nil when the area had no personal setting.
    let before: BotVoiceValue?
    /// The backup before the change, read only with `reserveVersion=1`; undoing never turns it back on by itself.
    var beforeReserve: VoiceReserveView<ReadReserve>? = nil

    static func parse(_ area: BotVoiceArea, _ raw: Any?, reserve: Bool = false) -> BotVoiceSaved? {
        guard let fields = raw as? [String: Any], let view = BotVoiceView.parse(area, fields["view"], reserve: reserve), view.value.area == area else { return nil }
        var saved: BotVoiceSaved
        switch fields["before"] {
        case nil: return nil
        case is NSNull: saved = BotVoiceSaved(view: view, before: nil)
        case let before:
            guard let value = BotVoiceValue.parse(area, before) else { return nil }
            saved = BotVoiceSaved(view: view, before: value)
        }
        if reserve, area == .readAloud {
            guard case .some(let backup) = VoiceReserveView<ReadReserve>.parse(fields["beforeReserve"] ?? NSNull()) else { return nil }
            saved.beforeReserve = backup
        }
        return saved
    }

    static func parseOne(_ area: BotVoiceArea, _ data: Data, reserve: Bool = false) -> BotVoiceSaved? {
        parse(area, try? JSONSerialization.jsonObject(with: data), reserve: reserve)
    }
}

/// One Bot's answer in a batch: saved, or the reason it was not.
struct BotVoiceResult: Equatable, Sendable {
    static let codes = ["not_found", "bot_voice_conflict", "bot_voice_invalid", "voice_choice_invalid", "voice_key_missing",
                        "account_deletion_pending", "voice_reserve_invalid", "voice_reserve_notice_required", "failed"]
    let botId: String
    let outcome: Outcome

    enum Outcome: Equatable, Sendable {
        case saved(BotVoiceSaved)
        case refused(String)
    }

    /// `{results: Result[]}` in the order asked. A result for a Bot not asked, a repeated one, or a cut list fails
    /// the whole answer: what was saved is then read again, never guessed.
    static func parseBatch(_ area: BotVoiceArea, _ data: Data, asked: [String], reserve: Bool = false) -> [BotVoiceResult]? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let list = root["results"] as? [Any], list.count == asked.count else { return nil }
        var results: [BotVoiceResult] = []
        for (raw, id) in zip(list, asked) {
            guard let fields = raw as? [String: Any], fields["botId"] as? String == id, let ok = BotVoiceJSON.flag(fields["ok"]) else { return nil }
            if ok {
                guard let saved = BotVoiceSaved.parse(area, fields, reserve: reserve) else { return nil }
                results.append(BotVoiceResult(botId: id, outcome: .saved(saved)))
            } else {
                let code = fields["code"] as? String
                results.append(BotVoiceResult(botId: id, outcome: .refused(codes.contains(code ?? "") ? code! : "failed")))
            }
        }
        return results
    }
}

/// One control a model takes, as the server announces it.
enum BotVoiceControl: Equatable, Sendable {
    case range(min: Double, max: Double, step: Double)
    case values([String])
}

/// The controls of one provider and model in one area. `model` omitted (`.any`) holds for every model the
/// provider offers there; `.none` is a provider read without a model.
struct BotModelControls: Equatable, Sendable {
    enum Model: Equatable, Sendable { case any, none, named(String) }
    let provider: String
    let model: Model
    let controls: [String: BotVoiceControl]
}

/// `voice.botVoiceAreas`, version 1 only.
struct BotVoiceAreasOffer: Equatable, Sendable {
    static let version = 1
    static let maxBotsCap = 50
    let maxBots: Int
    let toolsAvailable: Bool
    let translation: Bool
    let readTuning: [BotModelControls]
    let liveTuning: [BotModelControls]

    /// Read from `GET /mexerica-voice/capabilities?teamId=`. No block, another version or a broken one is no
    /// offer: the new routes are then never called.
    static func parse(_ data: Data) -> BotVoiceAreasOffer? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let voice = root["voice"] as? [String: Any] else { return nil }
        return parse(block: voice["botVoiceAreas"])
    }

    static func parse(block: Any?) -> BotVoiceAreasOffer? {
        guard let block = block as? [String: Any], BotVoiceJSON.number(block["version"]) == Double(version),
              let max = BotVoiceJSON.number(block["maxBots"]), max >= 1, max == max.rounded() else { return nil }
        let tuning = block["tuning"] as? [String: Any]
        let translation = BotVoiceJSON.flag((block["tools"] as? [String: Any])?["translation"])
        return BotVoiceAreasOffer(maxBots: Swift.min(Int(Swift.min(max, 1000)), maxBotsCap), toolsAvailable: translation != nil, translation: translation == true,
                                  readTuning: controls(tuning?["readAloud"], keys: BotReadTuning.keys, providers: BotReadChoice.cloudProviders),
                                  liveTuning: controls(tuning?["live"], keys: ["tone", "pace"], providers: BotLiveChoice.providers))
    }

    /// Entries this app cannot read are skipped; a control it does not know is ignored.
    private static func controls(_ value: Any?, keys: [String], providers: [String]) -> [BotModelControls] {
        (value as? [Any] ?? []).compactMap { raw in
            guard let entry = raw as? [String: Any], let provider = entry["provider"] as? String, providers.contains(provider),
                  let fields = entry["controls"] as? [String: Any] else { return nil }
            let model: BotModelControls.Model
            switch entry["model"] {
            case nil: model = .any
            case is NSNull: model = .none
            case let name as String where !name.isEmpty: model = .named(name)
            default: return nil
            }
            var controls: [String: BotVoiceControl] = [:]
            for key in keys {
                guard let control = fields[key] as? [String: Any] else { continue }
                if let list = control["values"] as? [Any] {
                    let known = key == "tone" ? BotVoiceTone.allCases.map(\.rawValue) : key == "pace" ? BotVoicePace.allCases.map(\.rawValue) : []
                    let values = known.filter { name in list.contains { $0 as? String == name } }
                    if !values.isEmpty { controls[key] = .values(values) }
                } else if let min = BotVoiceJSON.number(control["min"]), let max = BotVoiceJSON.number(control["max"]),
                          let step = BotVoiceJSON.number(control["step"]), min < max, step > 0, BotReadTuning.numbers.contains(key) {
                    controls[key] = .range(min: min, max: max, step: step)
                }
            }
            return BotModelControls(provider: provider, model: model, controls: controls)
        }
    }

    /// The controls for one provider and model: what holds for every model first, then what the model names itself.
    static func controls(for provider: String, model: String?, in list: [BotModelControls]) -> [String: BotVoiceControl] {
        var merged: [String: BotVoiceControl] = [:]
        for entry in list where entry.provider == provider && entry.model == .any { merged.merge(entry.controls) { _, new in new } }
        for entry in list where entry.provider == provider {
            switch entry.model {
            case .none where model == nil, .named(model ?? "\u{0}"): merged.merge(entry.controls) { _, new in new }
            default: continue
            }
        }
        return merged
    }

    /// A value kept only within the control's range and on its steps, never past what the model takes.
    static func clamp(_ value: Double, to control: BotVoiceControl) -> Double {
        guard case .range(let min, let max, let step) = control else { return value }
        let stepped = (Swift.max(min, Swift.min(max, value)) - min) / step
        return Swift.min(max, min + stepped.rounded() * step)
    }
}

/// The bodies the new routes take, and how a change to several Bots is split.
enum BotVoiceChange {
    /// One part of a Bot's read aloud. Every part of a reading carries the read aloud revision read once before it,
    /// so a change made elsewhere meanwhile is refused by the server instead of read with other settings.
    static func speech(botId: String, text: String, ifRevision: String, reserveRevision: String?) -> [String: Any] {
        var fields: [String: Any] = ["botId": botId, "text": text, "ifRevision": ifRevision]
        fields.merge(VoiceReserve.jsonMarks(revision: reserveRevision, inForce: reserveRevision != nil)) { _, new in new }
        return fields
    }

    /// `Change<A>`: `value: null` removes the Bot's own setting for the area.
    /// With `keepValue`, only the read aloud backup changes (MEP-1449); a kept backup is left out and stays as saved.
    static func body(value: BotVoiceValue?, ifRevision: String, keepValue: Bool = false,
                     reserve: VoiceReserveEdit<ReadReserve> = .keep) -> [String: Any] {
        var fields: [String: Any] = ["ifRevision": ifRevision]
        if !keepValue { fields["value"] = value?.json ?? NSNull() }
        if let backup = reserve.wire { fields["reserve"] = backup }
        return fields
    }

    /// `Batch<A>`: the same value for each listed Bot, each with the revision it was read at.
    static func batchBody(value: BotVoiceValue?, bots: [(botId: String, ifRevision: String)], keepValue: Bool = false,
                          reserve: VoiceReserveEdit<ReadReserve> = .keep) -> [String: Any] {
        var fields: [String: Any] = ["bots": bots.map { ["botId": $0.botId, "ifRevision": $0.ifRevision] }]
        if !keepValue { fields["value"] = value?.json ?? NSNull() }
        if let backup = reserve.wire { fields["reserve"] = backup }
        return fields
    }

    /// The Bots shown, each once and in order, in parts of at most `max`; a Bot not shown is never sent.
    static func parts(shown: [String], views: [String: BotVoiceView], max: Int) -> [[(botId: String, ifRevision: String)]] {
        var seen: Set<String> = []
        let targets: [(botId: String, ifRevision: String)] = shown.compactMap { id in
            guard seen.insert(id).inserted, let view = views[id] else { return nil }
            return (id, view.revision)
        }
        let size = Swift.max(1, max)
        return stride(from: 0, to: targets.count, by: size).map { Array(targets[$0..<Swift.min($0 + size, targets.count)]) }
    }

    /// Undoing "All": each Bot goes back to its own `before` at the revision the save answered; Bots that were
    /// alike go back together.
    static func undoGroups(_ saved: [(botId: String, saved: BotVoiceSaved)]) -> [(value: BotVoiceValue?, bots: [(botId: String, ifRevision: String)])] {
        var groups: [(value: BotVoiceValue?, bots: [(botId: String, ifRevision: String)])] = []
        for (botId, result) in saved {
            let target = (botId: botId, ifRevision: result.view.revision)
            if let index = groups.firstIndex(where: { $0.value == result.before }) {
                groups[index].bots.append(target)
            } else {
                groups.append((result.before, [target]))
            }
        }
        return groups
    }
}

/// What a person reads when a change or a voice was refused: never the server's raw code.
enum BotVoiceWords {
    static func refusal(_ code: String?) -> String {
        switch code {
        case "not_found": String(localized: "This Bot is no longer yours or no longer exists.")
        case "bot_voice_conflict": String(localized: "This Bot changed somewhere else. The latest settings were loaded; try again.")
        case "bot_voice_invalid", "voice_choice_invalid": String(localized: "This choice is not available anymore. Pick another.")
        case "voice_key_missing": String(localized: "Add a working key for this voice in Settings > Voice.")
        case "account_deletion_pending": String(localized: "Your account is being deleted, so changes are paused.")
        case "bot_voice_off": String(localized: "Read aloud is off for this Bot. Turn it on in Voice > Bot voices.")
        case "bot_live_off": String(localized: "Calls are off for this Bot. Turn them on in Voice > Bot voices.")
        case "unreachable": String(localized: "Could not reach the server. Check your connection and try again.")
        case "upgrade": String(localized: "Update the app to use this Bot's voice settings.")
        case "voice_reserve_invalid", "voice_reserve_notice_required": VoiceReserve.message(code)
        default: String(localized: "Could not save. Try again.")
        }
    }
}

enum BotVoiceJSON {
    /// Only a JSON `true` or `false`.
    static func flag(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }

    /// A finite number, never a boolean.
    static func number(_ value: Any?) -> Double? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        return double.isFinite ? double : nil
    }
}
