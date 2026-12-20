import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ text: String) -> Data { Data(text.utf8) }

private func wire(_ object: Any) -> String {
    String(decoding: (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data(), as: UTF8.self)
}

/// The optional backup of read aloud and dictation (MEP-1449): the offer, the account's and the Bots' backups, the
/// notice, the marks a read or dictation carries and the server's "used", against servers with and without it.
@main
enum VoiceReserveTests {
    static func main() {
        offer()
        views()
        rules()
        bodies()
        bots()
        marks()
        notice()
        restore()
        print("voice reserve: ok")
    }

    static let voiceBase = #""version":1,"limits":{"maxCallSeconds":600,"silenceSeconds":60},"tts":["openai","google","xai"],"stt":["openai","google"],"speechVoices":["openai","google","xai"]"#

    static func capabilities(_ reserve: String) -> VoiceCapabilities? {
        VoiceCapabilities.parse(data("{\"voice\":{\(voiceBase)\(reserve.isEmpty ? "" : ",\"reserve\":" + reserve)}}"))
    }

    static func offer() {
        check(capabilities("")?.reserve == nil, "a server before the backup offers none, and the flow stays as it is")
        let full = capabilities(#"{"version":1,"noticeVersion":1,"readAloud":{"primary":["openai","meta","acme"],"secondary":["google","xai"]},"dictation":{"primary":["openai"],"secondary":["deepgram","google","meta"]}}"#)?.reserve
        check(full?.noticeVersion == 1, "the notice version comes from the offer")
        check(capabilities(#"{"version":1,"noticeVersion":2,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)?.reserve == nil, "an unknown notice cannot be accepted")
        check(full?.readAloud == VoiceReserveOffer.Pair(primary: ["openai"], secondary: ["google", "xai"]), "unknown providers and meta are left out of read aloud")
        check(full?.dictation == VoiceReserveOffer.Pair(primary: ["openai"], secondary: ["google", "deepgram"]), "dictation keeps the providers this app knows, never meta")
        check(capabilities(#"{"version":2,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)?.reserve == nil, "another version is no offer")
        check(capabilities(#"{"version":1,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)?.reserve == nil, "an offer without its notice version is no offer")
        check(capabilities(#"{"version":1,"noticeVersion":true,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)?.reserve == nil, "a notice version must be a number")
        check(capabilities(#"{"version":1,"noticeVersion":1.5,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)?.reserve == nil, "a notice version must be whole")
        let onlyRead = capabilities(#"{"version":1,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]},"dictation":{"primary":["openai"],"secondary":[3]}}"#)?.reserve
        check(onlyRead?.readAloud != nil && onlyRead?.dictation == nil, "a broken part is dropped alone; the other stays")
        check(capabilities(#"{"version":1,"noticeVersion":1,"readAloud":{"primary":["meta"],"secondary":["google"]}}"#)?.reserve == nil, "a part with no main provider this app knows is no offer")
        check(capabilities(#"{"version":1,"noticeVersion":1}"#)?.reserve == nil, "no part offered is no offer")
        let plain = capabilities(#"{"version":1,"noticeVersion":1,"readAloud":{"primary":["openai"],"secondary":["google"]}}"#)
        check(plain?.forOrigin(URL(string: "http://example.test")!).reserve == nil, "a server on plain HTTP offers no backup")
        check(plain?.forOrigin(URL(string: "https://example.test")!).reserve != nil, "a server on HTTPS keeps it")
    }

    static func views() {
        let read = #"{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"kore"},"noticeVersion":1,"active":true}"#
        let parsed = VoiceReserveView<ReadReserve>.parse(try? JSONSerialization.jsonObject(with: data(read)))
        guard case .some(.some(let view)) = parsed else { return check(false, "a read aloud backup is read") }
        check(view.reserve.primaryProvider == "openai" && view.reserve.destination == "google" && view.active && view.noticeVersion == 1, "its fields are kept")
        if case .some(.some) = VoiceReserveView<ReadReserve>.parse(NSNull()) { check(false, "null is no backup") }
        check(VoiceReserveView<ReadReserve>.parse(NSNull()) != nil, "null is read as no backup, not as a broken answer")
        for broken in [
            #"{"primaryProvider":"openai","choice":{"provider":"openai","model":null,"voice":"alloy"},"noticeVersion":1,"active":true}"#,
            #"{"primaryProvider":"openai","choice":{"provider":"device"},"noticeVersion":1,"active":true}"#,
            #"{"primaryProvider":"meta","choice":{"provider":"google","model":null,"voice":"kore"},"noticeVersion":1,"active":true}"#,
            #"{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"kore"},"noticeVersion":1,"active":"yes"}"#,
            #"{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"kore"},"active":true}"#,
        ] {
            check(VoiceReserveView<ReadReserve>.parse(try? JSONSerialization.jsonObject(with: data(broken))) == nil, "refused: \(broken)")
        }
        let dictation = #"{"primaryProvider":"openai","choice":{"provider":"deepgram"},"noticeVersion":1,"active":false}"#
        guard case .some(.some(let taken)) = VoiceReserveView<DictationReserve>.parse(try? JSONSerialization.jsonObject(with: data(dictation))) else {
            return check(false, "a dictation backup is read")
        }
        check(taken.reserve.provider == "deepgram" && !taken.active, "a dictation backup keeps its provider and state")
        check(VoiceReserveView<DictationReserve>.parse(try? JSONSerialization.jsonObject(with: data(#"{"primaryProvider":"openai","choice":{"provider":"meta"},"noticeVersion":1,"active":true}"#))) == nil,
              "meta is never a dictation backup")

        let account = AccountReserve<ReadReserve>.parse(data("{\"value\":\(read),\"revision\":\"r7\"}"))
        check(account?.revision == "r7" && account?.value == view, "the account's backup and its revision are read")
        check(AccountReserve<DictationReserve>.parse(data(#"{"value":null,"revision":"r1"}"#)) == AccountReserve(value: nil, revision: "r1"), "no backup is read with its revision")
        check(AccountReserve<DictationReserve>.parse(data(#"{"value":null}"#)) == nil, "an answer without a revision is refused")
        check(AccountReserve<DictationReserve>.parse(data(#"<html>"#)) == nil, "a page is refused")
    }

    static func rules() {
        let offer = VoiceReserveOffer(noticeVersion: 2, readAloud: .init(primary: ["openai"], secondary: ["google"]),
                                      dictation: .init(primary: ["openai"], secondary: ["google"]))
        let reserve = ReadReserve(primaryProvider: "openai", choice: .cloud(provider: "google", model: nil, voice: "kore", tuning: nil))
        let current = VoiceReserveView(reserve: reserve, noticeVersion: 2, active: true)
        check(current.inForce(primary: "openai", offer: offer, area: .readAloud), "in force for the same pair under the current notice")
        check(!current.inForce(primary: "xai", offer: offer, area: .readAloud), "another main provider never uses it")
        check(!current.inForce(primary: nil, offer: offer, area: .readAloud), "the phone's voice never uses it")
        check(!current.inForce(primary: "openai", offer: nil, area: .readAloud), "without the offer it is not used")
        check(!VoiceReserveView(reserve: reserve, noticeVersion: 1, active: true).inForce(primary: "openai", offer: offer, area: .readAloud),
              "a notice accepted before the current one is not in force")
        check(!VoiceReserveView(reserve: reserve, noticeVersion: 2, active: false).inForce(primary: "openai", offer: offer, area: .readAloud),
              "an inactive backup is not in force")
        let narrowed = VoiceReserveOffer(noticeVersion: 2, readAloud: .init(primary: ["openai"], secondary: ["xai"]), dictation: nil)
        check(!current.inForce(primary: "openai", offer: narrowed, area: .readAloud), "a destination no longer offered is not in force")

        let keys = [VoiceKey(provider: "google", last4: "AAAA", working: true), VoiceKey(provider: "xai", last4: "BBBB", working: false),
                    VoiceKey(provider: "openai", last4: "CCCC", working: true)]
        let pair = VoiceReserveOffer.Pair(primary: ["openai", "google"], secondary: ["google", "xai", "openai"])
        check(VoiceReserve.destinations(primary: "openai", pair: pair, offered: ["openai", "google", "xai"], keys: keys) == ["google"],
              "only another provider offered, with a working key of the person's own")
        check(VoiceReserve.destinations(primary: "google", pair: pair, offered: ["openai", "google", "xai"], keys: keys) == ["openai"], "never the main provider itself")
        check(VoiceReserve.destinations(primary: "xai", pair: pair, offered: ["openai", "google", "xai"], keys: keys).isEmpty, "a main provider not offered has none")
        check(VoiceReserve.destinations(primary: nil, pair: pair, offered: ["openai", "google"], keys: keys).isEmpty, "this phone or standard dictation has none")
        check(VoiceReserve.destinations(primary: "openai", pair: pair, offered: ["openai"], keys: keys).isEmpty, "a provider the operation does not use is left out")
    }

    static func bodies() {
        let reserve = ReadReserve(primaryProvider: "openai", choice: .cloud(provider: "google", model: "m1", voice: "kore", tuning: BotReadTuning(speed: 1.1)))
        check(VoiceReserveEdit<ReadReserve>.keep.wire == nil, "a kept backup is left out")
        check(VoiceReserveEdit<ReadReserve>.clear.wire is NSNull, "clearing sends null, without a notice")
        check(wire(VoiceReserveEdit.accept(reserve, notice: 3).wire!)
              == #"{"acceptedNoticeVersion":3,"choice":{"model":"m1","provider":"google","tuning":{"speed":1.1},"voice":"kore"},"primaryProvider":"openai"}"#,
              "turning it on names the notice accepted")
        check(wire(VoiceReserve.accountBody(VoiceReserveEdit<DictationReserve>.accept(DictationReserve(primaryProvider: "openai", provider: "deepgram"), notice: 1), ifRevision: "r2"))
              == #"{"ifRevision":"r2","value":{"acceptedNoticeVersion":1,"choice":{"provider":"deepgram"},"primaryProvider":"openai"}}"#, "the account's dictation body")
        check(wire(VoiceReserve.accountBody(VoiceReserveEdit<ReadReserve>.clear, ifRevision: "r2")) == #"{"ifRevision":"r2","value":null}"#, "the account's removal")
    }

    static func bots() {
        let read = #"{"revision":"r1","inherited":false,"value":{"enabled":true,"choice":{"provider":"openai","model":null,"voice":"alloy"}},"reserve":{"primaryProvider":"openai","choice":{"provider":"google","model":null,"voice":"kore"},"noticeVersion":1,"active":true}}"#
        check(BotVoiceView.parseOne(.readAloud, data(read))?.reserve == nil, "without asking for it, the backup is not read")
        let view = BotVoiceView.parseOne(.readAloud, data(read), reserve: true)
        check(view?.reserve?.reserve.destination == "google" && view?.revision == "r1", "asked with reserveVersion=1, the Bot's backup is read")
        let none = BotVoiceView.parseOne(.readAloud, data(#"{"revision":"r1","inherited":true,"value":{"enabled":true,"choice":null},"reserve":null}"#), reserve: true)
        check(none != nil && none?.reserve == nil, "a Bot without a backup")
        let broken = #"{"bots":{"a":{"revision":"r1","inherited":true,"value":{"enabled":true,"choice":null},"reserve":{"primaryProvider":"openai"}}}}"#
        let list = BotVoiceView.parseList(.readAloud, data(broken), asked: ["a"], reserve: true)
        check(list?.unreadable == ["a"] && list?.views.isEmpty == true, "a backup this app cannot read leaves the Bot not editable here")
        check(BotVoiceView.parseList(.readAloud, data(broken), asked: ["a"])?.views["a"] != nil, "the earlier route stays as it was")

        let saved = #"{"view":\#(read),"before":{"enabled":true,"choice":null},"beforeReserve":null}"#
        let parsed = BotVoiceSaved.parseOne(.readAloud, data(saved), reserve: true)
        check(parsed?.view.reserve != nil && parsed?.beforeReserve == nil && parsed?.before != nil, "a save keeps the backup before it for undoing")

        let reserve = ReadReserve(primaryProvider: "openai", choice: .cloud(provider: "google", model: nil, voice: "kore", tuning: nil))
        check(wire(BotVoiceChange.body(value: nil, ifRevision: "r1", keepValue: true, reserve: .accept(reserve, notice: 1)))
              == #"{"ifRevision":"r1","reserve":{"acceptedNoticeVersion":1,"choice":{"model":null,"provider":"google","voice":"kore"},"primaryProvider":"openai"}}"#,
              "a Bot's backup alone leaves its voice out")
        check(wire(BotVoiceChange.body(value: nil, ifRevision: "r1", keepValue: true, reserve: .clear)) == #"{"ifRevision":"r1","reserve":null}"#,
              "turning a Bot's backup off sends null, without a notice")
        check(wire(BotVoiceChange.body(value: nil, ifRevision: "r1")) == #"{"ifRevision":"r1","value":null}"#, "without a backup the body is the earlier one")
        check(wire(BotVoiceChange.batchBody(value: nil, bots: [("a", "ra")], keepValue: true, reserve: .clear)) == #"{"bots":[{"botId":"a","ifRevision":"ra"}],"reserve":null}"#,
              "All turns the backup off for each Bot listed")
        let value = BotVoiceValue.readAloud(BotReadAloud(enabled: true, choice: .cloud(provider: "openai", model: nil, voice: "alloy", tuning: nil)))
        check(wire(BotVoiceChange.batchBody(value: value, bots: [("a", "ra")], reserve: .accept(reserve, notice: 1)))
              .contains(#""reserve":{"acceptedNoticeVersion":1"#), "All sends the backup with the value")

        let results = BotVoiceResult.parseBatch(.readAloud, data(#"{"results":[{"botId":"a","ok":false,"code":"voice_reserve_invalid"},{"botId":"b","ok":false,"code":"voice_reserve_notice_required"}]}"#),
                                                asked: ["a", "b"], reserve: true)
        check(results?.map(\.outcome) == [.refused("voice_reserve_invalid"), .refused("voice_reserve_notice_required")], "each Bot is refused alone with the backup's codes")
        check(BotVoiceWords.refusal("voice_reserve_notice_required") == VoiceReserve.message("voice_reserve_notice_required"), "the codes read in plain words")
    }

    static func marks() {
        check(VoiceReserve.marks(revision: "r1", inForce: true) == ["reserveVersion": "1", "reserveRevision": "r1"], "dictation carries both marks")
        check(VoiceReserve.marks(revision: "r1", inForce: false).isEmpty, "a backup not in force sends no mark")
        check(VoiceReserve.marks(revision: nil, inForce: true).isEmpty, "no revision, no mark")
        check(wire(VoiceReserve.jsonMarks(revision: "r1", inForce: true)) == #"{"reserveRevision":"r1","reserveVersion":1}"#, "a read carries the version as a number")
        check(VoiceReserve.jsonMarks(revision: "", inForce: true).isEmpty, "an empty revision sends nothing")
        check(VoiceReserve.used("used") && VoiceReserve.used(" Used "), "the server's mark says the backup answered")
        check(!VoiceReserve.used(nil) && !VoiceReserve.used("no") && !VoiceReserve.used(""), "anything else does not")

        let plain = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "", audio: Data("A".utf8)), as: UTF8.self)
        check(!plain.contains("reserve"), "without a backup the form is the earlier one")
        let marked = String(decoding: VoiceToTextChoice.form(boundary: "B", provider: "openai", prompt: "Mexerica", audio: Data("A".utf8),
                                                             extra: VoiceReserve.marks(revision: "r9", inForce: true)), as: UTF8.self)
        check(marked.contains("name=\"reserveVersion\"\r\n\r\n1\r\n") && marked.contains("name=\"reserveRevision\"\r\n\r\nr9\r\n"), "the form carries both marks")
        check(marked.range(of: "reserveRevision")!.lowerBound < marked.range(of: "filename")!.lowerBound, "the marks come before the recording")
    }

    static func notice() {
        let read = VoiceReserve.notice(.readAloud, primary: "OpenAI", destination: "Google")
        check(read.first?.contains("Google") == true && read.first?.contains("OpenAI") == true && read.first?.contains("text of the reply") == true,
              "the notice names the main provider, who else gets the data and what")
        check(read.contains { $0.contains("certain the first try sent nothing") }, "it says when the switch happens")
        check(read.contains { $0.contains("billed to your Google key") }, "it says who pays")
        check(!read.contains { $0.hasPrefix("Bots:") }, "a single Bot or the account lists no Bots")
        let all = VoiceReserve.notice(.readAloud, primary: "OpenAI", destination: "Google", bots: ["Ana", "Bia"])
        check(all.last == "Bots: Ana, Bia", "All names the Bots it covers")
        let dictation = VoiceReserve.notice(.dictation, primary: "OpenAI", destination: "Deepgram")
        check(dictation.first?.contains("microphone recording") == true && dictation.first?.contains("term hints") == true, "dictation says the recording and hints go")
    }

    /// After an undo, an earlier Bot backup is only offered back: grouped by destination, never turned on by itself.
    static func restore() {
        let offer: VoiceReserveOffer? = VoiceReserveOffer(noticeVersion: 2, readAloud: .init(primary: ["openai", "google"], secondary: ["google", "xai"]), dictation: nil)
        func before(_ primary: String, _ destination: String) -> VoiceReserveView<ReadReserve>? {
            VoiceReserveView(reserve: ReadReserve(primaryProvider: primary, choice: .cloud(provider: destination, model: nil, voice: "v", tuning: nil)),
                             noticeVersion: 1, active: true)
        }
        let groups = VoiceReserveRestore.groups([
            (botId: "a", before: before("openai", "google"), primary: "openai"),
            (botId: "b", before: nil, primary: "openai"),
            (botId: "c", before: before("openai", "google"), primary: "openai"),
            (botId: "d", before: before("openai", "xai"), primary: "openai"),
            (botId: "e", before: before("openai", "google"), primary: "google"),
            (botId: "f", before: before("openai", "elevenlabs"), primary: "openai"),
            (botId: "a", before: before("openai", "google"), primary: "openai"),
        ], offer: offer)
        check(groups.map(\.bots) == [["a", "c"], ["d"]], "alike backups go together, in order, once per Bot")
        check(groups.first?.reserve.destination == "google", "each group names its destination for the notice")
        check(VoiceReserveRestore.groups([(botId: "a", before: before("openai", "google"), primary: "openai")], offer: nil).isEmpty,
              "without the offer nothing is offered back")
        check(VoiceReserveRestore.groups([(botId: "a", before: before("openai", "google"), primary: nil)], offer: offer).isEmpty,
              "a Bot no longer on a provider voice gets nothing back")
        guard let first = groups.first, let notice = offer?.noticeVersion else { return check(false, "a group to restore") }
        let body = BotVoiceChange.body(value: nil, ifRevision: "r2", keepValue: true, reserve: .accept(first.reserve, notice: notice))
        check(body["value"] == nil && (body["reserve"] as? [String: Any])?["acceptedNoticeVersion"] as? Int == 2,
              "restoring changes only the backup, under the notice offered now")
    }
}
