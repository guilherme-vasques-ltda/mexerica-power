import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private typealias Settings = MexericaChatSettings

private let id = "0123456789abcdef01234567"
private let other = "fedcba9876543210fedcba98"

private func proposalJSON(_ fields: [String: Any] = [:], drop: [String] = []) -> JSONValue? {
    var body: [String: Any] = [
        "id": id, "sessionId": "chat-1", "setting": "bot.name", "label": "Nome do Bot", "target": "Mexeriquinha",
        "before": "Mexeriquinha", "after": "Laranjinha", "status": "open", "expiresAt": "2030-01-01T12:00:00.000Z",
    ]
    for (key, value) in fields { body[key] = value }
    for key in drop { body.removeValue(forKey: key) }
    return JSONValue.from(body)
}

private func proposal(_ fields: [String: Any] = [:]) -> Settings.Proposal { Settings.parseProposal(proposalJSON(fields))! }

/// A server that answers as a test asks and records every call.
private final class FakeServer: Settings.Server {
    var announced = 1
    var current: Result<Settings.Proposal, Error>
    var decision: Result<Settings.Proposal, Error>
    var calls: [String] = []
    /// Runs as the server answers a call, as the card would see it change meanwhile.
    var during: () -> Void = {}

    init(_ proposal: Settings.Proposal) {
        current = .success(proposal)
        decision = .success(proposal)
    }

    func capabilities() async -> Int { calls.append("capabilities"); return announced }
    func proposal(_ id: String) async throws -> Settings.Proposal { calls.append("GET \(id)"); during(); return try current.get() }
    func decide(_ id: String, _ choice: Settings.Choice, sessionId: String, requestId: String) async throws -> Settings.Proposal {
        calls.append("POST \(id)/\(choice.rawValue) \(sessionId) \(requestId)")
        during()
        return try decision.get()
    }
}

@main
struct MexericaChatSettingsTests {
    static func main() async {
        // The server announces the card; an old server (404 reads as nothing), a flag turned off or
        // any other shape is no card, and the question stays plain.
        check(Settings.parseCapabilities(json(#"{"chatSettings":1}"#)) == 1, "the card version")
        check(Settings.parseCapabilities(json(#"{"chatSettings":2}"#)) == 2, "a newer version still draws")
        for body in [nil, json("null"), json(#"{}"#), json(#"{"chatSettings":0}"#), json(#"{"chatSettings":"1"}"#),
                     json(#"{"chatSettings":true}"#), json(#"{"chatSettings":1.5}"#), json(#"{"chatSettings":-1}"#),
                     json(#"{"chatSettings":1e300}"#), json(#"{"error":{"code":"route_not_found"}}"#), json("[1]")] {
            check(Settings.parseCapabilities(body) == 0, "no card from \(String(describing: body))")
        }
        check(Settings.ready(1) && !Settings.ready(0), "ready only with the card")

        // Kept five minutes per server and account.
        var cache = Settings.CapabilitiesCache()
        let start = Date(timeIntervalSince1970: 1_000_000)
        check(cache.version(for: "a", now: start) == nil, "nothing kept yet")
        cache.store(1, for: "a", now: start)
        check(cache.version(for: "a", now: start.addingTimeInterval(299)) == 1, "kept under five minutes")
        check(cache.version(for: "a", now: start.addingTimeInterval(300)) == nil, "asked again after five minutes")
        check(cache.version(for: "b", now: start) == nil, "another account asks its own server")

        // The card: a preference question with mexericaSettings holding only a proposal id.
        let card = Settings.Card(proposalId: id)
        check(Settings.parseCard(category: "preference", mexericaSettings: json(#"{"proposalId":"\#(id)"}"#)) == card, "the card")
        let odd: [(String?, JSONValue?)] = [
            ("decision", json(#"{"proposalId":"\#(id)"}"#)),
            (nil, json(#"{"proposalId":"\#(id)"}"#)),
            ("preference", nil),
            ("preference", json("null")),
            ("preference", json(#"{}"#)),
            ("preference", json(#"[{"proposalId":"\#(id)"}]"#)),
            ("preference", json(#""\#(id)""#)),
            ("preference", json(#"{"proposalId":"\#(id)","setting":"bot.name"}"#)),
            ("preference", json(#"{"proposalId":"0123456789ABCDEF01234567"}"#)),
            ("preference", json(#"{"proposalId":"0123456789abcdef0123456"}"#)),
            ("preference", json(#"{"proposalId":"0123456789abcdef012345678"}"#)),
            ("preference", json(#"{"proposalId":"0123456789abcdef0123456g"}"#)),
            ("preference", json(#"{"proposalId":12345}"#)),
        ]
        for (category, field) in odd {
            check(Settings.parseCard(category: category, mexericaSettings: field) == nil,
                  "a strange card is a plain question: \(String(describing: category)) \(String(describing: field))")
        }

        // Contract both ways: the card waits for the server, never showing the plain answers first.
        check(Settings.display(nil, sameTeam: true, announced: nil) == .plain, "a plain question does not wait")
        check(Settings.display(nil, sameTeam: true, announced: 1) == .plain, "a plain question stays plain on a new server")
        check(Settings.display(card, sameTeam: true, announced: nil) == .loading, "a card waits while the server is asked")
        check(Settings.display(card, sameTeam: true, announced: 0) == .plain, "a server without the card gets the plain question")
        check(Settings.display(card, sameTeam: true, announced: 1) == .card(card), "a server with the card draws it")
        check(Settings.display(card, sameTeam: false, announced: 1) == .hidden, "another team's card shows nothing")
        check(Settings.display(card, sameTeam: false, announced: nil) == .hidden, "another team's card reads nothing")
        check(Settings.display(card, sameTeam: true, announced: 1, gone: true) == .hidden, "a gone card hides its question")
        check(Settings.display(nil, sameTeam: true, announced: 1, gone: true) == .plain, "a plain question is never hidden")
        check(Settings.display(nil, sameTeam: false, announced: nil) == .plain, "another team's plain question stays as it is")

        // The proposal, read strictly.
        let open = proposal()
        check(open.id == id && open.sessionId == "chat-1" && open.setting == "bot.name" && open.target == "Mexeriquinha"
              && open.before == "Mexeriquinha" && open.after == "Laranjinha" && open.status == .open && open.decidedAt == nil,
              "a proposal reads as sent")
        check(Settings.parseProposal(proposalJSON(["expiresAt": "2030-01-01T12:00:00Z"])) != nil, "a deadline without milliseconds")
        check(Settings.parseProposal(proposalJSON(["decidedAt": "2030-01-01T11:00:00.000Z", "status": "done"]))?.decidedAt != nil,
              "decidedAt reads")
        check(Settings.parseProposal(proposalJSON(["result": ["status": 200], "answered": true])) != nil, "extra fields are ignored")
        check(Settings.parseProposal(proposalJSON(["before": "", "after": ""])) != nil, "an empty value is a value")
        check(Settings.parseProposal(proposalJSON(["before": String(repeating: "a", count: 8000)]))?.before.count == 8000,
              "a long value is kept whole")
        for status in Settings.Status.allCases {
            check(Settings.parseProposal(proposalJSON(["status": status.rawValue]))?.status == status, "status \(status)")
        }
        let invalid: [(String, JSONValue?)] = [
            ("no body", nil),
            ("an array", json("[]")),
            ("an unknown status", proposalJSON(["status": "approved"])),
            ("a short id", proposalJSON(["id": "abc"])),
            ("an upper-case id", proposalJSON(["id": "0123456789ABCDEF01234567"])),
            ("a long sessionId", proposalJSON(["sessionId": String(repeating: "s", count: 201)])),
            ("an empty sessionId", proposalJSON(["sessionId": ""])),
            ("a long setting", proposalJSON(["setting": String(repeating: "s", count: 101)])),
            ("a long label", proposalJSON(["label": String(repeating: "l", count: 201)])),
            ("a long target", proposalJSON(["target": String(repeating: "t", count: 201)])),
            ("a long before", proposalJSON(["before": String(repeating: "b", count: 8001)])),
            ("a long after", proposalJSON(["after": String(repeating: "a", count: 8001)])),
            ("a long expiresAt", proposalJSON(["expiresAt": "2030-01-01T12:00:00.000Z" + String(repeating: " ", count: 20)])),
            ("a deadline that is no date", proposalJSON(["expiresAt": "tomorrow"])),
            ("a number deadline", proposalJSON(["expiresAt": 1_893_499_200_000])),
            ("a bad decidedAt", proposalJSON(["decidedAt": "yesterday"])),
            ("a number value", proposalJSON(["after": 3])),
        ]
        for (name, body) in invalid { check(Settings.parseProposal(body) == nil, "\(name) is refused") }
        for key in ["id", "sessionId", "setting", "label", "target", "before", "after", "status", "expiresAt"] {
            check(Settings.parseProposal(proposalJSON(drop: [key])) == nil, "a proposal without \(key) is refused")
        }

        // The card's states: buttons only while open and before the deadline.
        let before = open.expiresAt.addingTimeInterval(-60)
        check(Settings.shown(open, now: before) == .open && Settings.canDecide(open, now: before), "open: decide")
        check(Settings.shown(open, now: open.expiresAt) == .expired && !Settings.canDecide(open, now: open.expiresAt),
              "past the deadline: expired, nothing to decide")
        check(Settings.outcome(.open) == nil, "an open card has no outcome")
        for status in [Settings.Status.executing, .done, .failed, .refused, .expired] {
            let shown = proposal(["status": status.rawValue])
            check(!Settings.canDecide(shown, now: before), "\(status): no buttons")
            check(Settings.outcome(status) != nil, "\(status) says how it ended")
        }
        check(Settings.outcome(.executing) == "Making the change…", "executing")
        check(Settings.outcome(.done) == "Done. The setting was changed.", "done")
        check(Settings.outcome(.failed) == "The change was not made.", "failed")

        // The item's name comes from the app; an unknown setting keeps the server's label.
        check(Settings.settingLabel(open) == "Bot name", "bot.name")
        check(Settings.settingLabel(proposal(["setting": "bot.avatar"])) == "Bot face", "bot.avatar")
        check(Settings.settingLabel(proposal(["setting": "bot.model_config"])) == "Model settings", "bot.model_config")
        check(Settings.settingLabel(proposal(["setting": "team.other", "label": "Outro"])) == "Outro", "unknown: the server's label")

        // Loading: a failure, or a proposal for another conversation or id, shows the failure.
        let server = FakeServer(open)
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .proposal(open), "loads the proposal")
        check(server.calls == ["GET \(id)"], "asks for that proposal")
        check(await Settings.load(server: server, card: card, sessionId: "chat-2") == .failed, "another chat's proposal fails")
        check(await Settings.load(server: server, card: Settings.Card(proposalId: other), sessionId: "chat-1") == .failed,
              "a different proposal fails")
        server.current = .failure(Settings.Unreadable())
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .failed, "an invalid proposal fails")
        server.current = .failure(Settings.Refusal(status: 404, code: "not_found"))
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .gone, "a missing proposal hides the question")
        server.current = .failure(Settings.Refusal(status: 403, code: "chat_settings_not_member"))
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .gone, "out of the team hides the question")
        server.current = .failure(URLError(.notConnectedToInternet))
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .failed, "no connection is a failure to read")

        // Cancellation and context: a cancelled read shows nothing, and nothing is asked once the
        // card's team, account or proposal changed, before or during the call.
        server.current = .failure(CancellationError())
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == nil, "a cancelled read is not a failure")
        server.current = .failure(URLError(.cancelled))
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == nil, "a cancelled request is not a failure")
        server.current = .success(open)
        server.calls = []
        check(await Settings.load(server: server, card: card, sessionId: "chat-1", valid: { false }) == nil, "another context reads nothing")
        check(server.calls.isEmpty, "not even one call")
        var here = true
        server.during = { here = false }
        check(await Settings.load(server: server, card: card, sessionId: "chat-1", valid: { here }) == nil, "a context that changed meanwhile shows nothing")
        server.during = {}

        // Deciding: the server's 200 is the outcome; done only when it says done.
        let done = proposal(["status": "done"])
        server.current = .success(done)
        server.decision = .success(done)
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .decided(done), "authorized and done")
        check(server.calls == ["POST \(id)/approve chat-1 req-1"], "sends the chat and the question, nothing more")
        let failed = proposal(["status": "failed"])
        server.decision = .success(failed)
        let failedResult = await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
        check(failedResult == .decided(failed), "authorized but refused by the setting's route: failed, not done")
        let refused = proposal(["status": "refused"])
        server.decision = .success(refused)
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .refuse, sessionId: "chat-1", requestId: "req-1")
              == .decided(refused), "kept as it is")
        check(server.calls == ["POST \(id)/refuse chat-1 req-1"], "refuse goes to refuse")
        server.decision = .success(proposal(["id": other, "status": "done"]))
        if case .refused(.uncertain, _) = await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1") {
        } else { check(false, "an answer for another proposal is not done") }

        // A cancelled decision, or one whose context changed, shows nothing and reads nothing again.
        server.current = .success(open)
        server.decision = .failure(CancellationError())
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1") == .cancelled,
              "a cancelled decision")
        check(server.calls == ["POST \(id)/approve chat-1 req-1"], "a cancelled decision is not read again")
        server.decision = .failure(URLError(.cancelled))
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1") == .cancelled,
              "a cancelled request")
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1",
                                    valid: { false }) == .cancelled, "another context decides nothing")
        check(server.calls.isEmpty, "no call at all")
        server.decision = .failure(URLError(.timedOut))
        server.calls = []
        var still = true
        server.during = { still = false }
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1",
                                    valid: { still }) == .cancelled, "a context that changed during the call")
        check(server.calls == ["POST \(id)/approve chat-1 req-1"], "is not read again")
        server.during = {}

        // No answer is not a refusal: the result is uncertain, the card is read again and its buttons stay off.
        server.decision = .failure(URLError(.networkConnectionLost))
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.uncertain, .proposal(open)), "a lost connection is uncertain")
        check(server.calls == ["POST \(id)/approve chat-1 req-1", "GET \(id)"], "and reads the card again")
        check(Settings.notice(.uncertain, .proposal(open)) == "We could not confirm what happened to this change.", "says so")
        check(Settings.staysUncertain(.uncertain, .proposal(open)), "an open card keeps its buttons off")
        check(Settings.staysUncertain(.uncertain, .failed), "so does a card that could not be read")
        check(!Settings.staysUncertain(.uncertain, .proposal(proposal(["status": "done"]))), "a settled card is no longer uncertain")
        check(!Settings.staysUncertain(.failed, .proposal(open)), "a refusal is not uncertain")
        // Only a reading no longer open ends it; open again or unreadable keeps the buttons off.
        check(!Settings.settles(.proposal(open)) && !Settings.settles(.failed) && !Settings.settles(.loading), "open or unreadable does not settle")
        for status in ["executing", "done", "failed", "refused", "expired"] {
            check(Settings.settles(.proposal(proposal(["status": status]))), "\(status) settles an unanswered decision")
        }
        check(Settings.settles(.proposal(proposal(["expiresAt": "2001-01-01T00:00:00.000Z"]))), "an open card past its deadline settles")
        check(Settings.settles(.gone), "a gone card settles")
        check(Settings.staysUncertain(.uncertain, .proposal(open)) && !Settings.staysUncertain(.uncertain, .proposal(proposal(["status": "refused"]))),
              "the decision's first reread follows the same rule")

        // The announced version belongs to the server and account it was asked for.
        let announcement = Settings.Announcement(key: Settings.capabilitiesKey(server: "https://s", account: "hash-a"), version: 1)
        check(Settings.announced(announcement, key: Settings.capabilitiesKey(server: "https://s", account: "hash-a")) == 1, "same server and account")
        check(Settings.announced(announcement, key: Settings.capabilitiesKey(server: "https://s", account: "hash-b")) == nil, "another account waits")
        check(Settings.announced(announcement, key: Settings.capabilitiesKey(server: "https://t", account: "hash-a")) == nil, "another server waits")
        check(Settings.announced(nil, key: "k") == nil, "nothing announced yet")
        check(Settings.notice(.uncertain, .proposal(proposal(["status": "done"]))) == nil, "no failure next to Done")
        check(Settings.notice(.failed, .proposal(proposal(["status": "done"]))) == nil, "not even a refusal's")
        check(Settings.notice(.failed, .proposal(proposal(["status": "executing"]))) == nil, "nor next to Making the change")
        check(Settings.notice(.notMember, .gone) == nil, "a hidden question says nothing")
        check(Settings.notice(.busy, .proposal(open)) == Settings.message(.busy), "a refusal on an open card says why")
        check(Settings.decideError(Settings.Refusal(status: 502, code: nil)) == .uncertain, "a gateway error is uncertain")
        check(Settings.decideError(Settings.Unreadable()) == .uncertain, "an unreadable answer is uncertain")

        // Only exactly 200 is an answer: a redirect or another success code is unreadable, never a refusal.
        check(Settings.answer(status: 200) == .ok, "200")
        for status in [201, 202, 204, 301, 302, 303, 307, 308] { check(Settings.answer(status: status) == .unreadable, "\(status) is not an answer") }
        for status in [400, 403, 404, 409, 410, 500, 503] { check(Settings.answer(status: status) == .refused, "\(status) is a refusal") }

        // Following a running change: a delay per try, up to a limit.
        check(Settings.followDelay(0) == .seconds(2) && Settings.followDelay(5) == .seconds(5), "the delays")
        check(Settings.followDelay(Settings.followLimit - 1) != nil && Settings.followDelay(Settings.followLimit) == nil, "the limit")
        check(Settings.followDelay(-1) == nil, "no negative try")

        // Each refusal: its message, and the card read again as the server now has it.
        let errors: [(Int, String?, Settings.DecideError)] = [
            (403, "session_required", .signIn),
            (403, "chat_settings_not_member", .notMember),
            (404, "not_found", .notFound),
            (404, nil, .notFound),
            (409, "chat_settings_decided", .decided),
            (409, "chat_settings_busy", .busy),
            (409, "chat_settings_not_open", .notOpen),
            (409, "chat_settings_changed", .changed),
            (410, "chat_settings_expired", .expired),
            (410, nil, .expired),
            (500, nil, .uncertain),
            (400, "validation_error", .failed),
        ]
        let reloaded = proposal(["status": "failed"])
        server.current = .success(reloaded)
        for (status, code, expected) in errors {
            server.decision = .failure(Settings.Refusal(status: status, code: code))
            server.calls = []
            let result = await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
            let hides = expected == .notMember || expected == .notFound
            check(result == .refused(expected, hides ? .gone : .proposal(reloaded)),
                  "\(status) \(code ?? "-") is \(expected), and the card reloads")
            check(server.calls == (hides ? ["POST \(id)/approve chat-1 req-1"] : ["POST \(id)/approve chat-1 req-1", "GET \(id)"]),
                  hides ? "\(status) \(code ?? "-") hides the question at once, with no reread" : "\(status) \(code ?? "-") reads the card again")
            check(!Settings.message(expected).isEmpty, "\(expected) has a message")
        }
        server.decision = .failure(Settings.Unreadable())
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.uncertain, .proposal(reloaded)), "an unreadable answer is not done")
        server.current = .failure(Settings.Unreadable())
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.uncertain, .failed), "a reload that fails shows the failure")
        server.decision = .failure(Settings.Refusal(status: 409, code: "chat_settings_busy"))
        server.current = .failure(Settings.Refusal(status: 404, code: nil))
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.busy, .gone), "a 404 on the reread hides the question")
        server.decision = .failure(Settings.Refusal(status: 404, code: nil))
        server.current = .success(open)
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.notFound, .gone) && server.calls == ["POST \(id)/approve chat-1 req-1"], "a 404 on the POST hides it at once")
        server.decision = .failure(Settings.Refusal(status: 403, code: "chat_settings_not_member"))
        server.calls = []
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.notMember, .gone) && server.calls == ["POST \(id)/approve chat-1 req-1"], "so does leaving the team")
        check(Settings.message(.expired) == "This proposal expired. Nothing changed.", "expired message")
        let messages = [Settings.DecideError.signIn, .notMember, .notFound, .decided, .busy, .notOpen, .changed, .expired, .failed, .uncertain]
            .map(Settings.message)
        check(Set(messages).count == messages.count, "every error says something of its own")
        check(!messages.contains { $0.lowercased().contains("done") }, "no error says done")

        // Tool calls: a label in the app's language, never the raw name or its prefix.
        check(Settings.toolLabel("mexerica_settings_read") == "Reading the Mexerica settings", "read")
        check(Settings.toolLabel("mexerica_settings_propose") == "Preparing a settings change", "propose")
        check(Settings.toolLabel("mcp__mexerica__mexerica_settings_read") == "Reading the Mexerica settings", "an MCP prefix")
        check(Settings.toolLabel("mcp__nuphos__mexerica_settings_propose") == "Preparing a settings change", "another prefix")
        check(Settings.toolLabel("mexerica_settings_delete") == nil && Settings.toolLabel("Bash") == nil, "other tools keep theirs")

        // The hooks: the chat and the Inbox reach the card through the Mexerica Plugins card's Or, the
        // listing carries the field, and a tool call's label asks first.
        let source = { (path: String) in (try? String(contentsOfFile: path, encoding: .utf8)) ?? "" }
        check(source("nuphos-ios/Mexerica/MexericaChatConnectCard.swift")
            .contains("case .plain: MexericaChatSettingsOr(question: question, teamId: teamId, sameTeam: questions.teamId == teamId, page: page, fallback: fallback)"), "the card's hook")
        check(source("nuphos-ios/Models/AgentConversation.swift").contains("var mexericaSettings: JSONValue? = nil"), "the field")
        let models = source("nuphos-ios/Services/Chat/ChatModels.swift")
        check(models.contains("if let label = MexericaChatSettings.toolLabel(toolName) { return label }"), "settings first")
        check(models.contains("if let t = title, !t.isEmpty, let shown = MexericaToolLabels.shown(t, toolName: toolName) { return shown }"),
              "a title that is a tool's name is not shown")
        check(models.contains("let shown = MexericaToolLabels.shownInput(key, v, toolName: toolName) { return shown }"), "nor an input")
        check(models.contains("return MexericaToolLabels.label(toolName)") && !models.contains("            return toolName\n"),
              "the tool name is never the last word")
        check(models.contains(": MexericaToolLabels.label(toolName)") && !models.contains(#"String(localized: "Tool") : toolName"#),
              "nor the kind's title")
        let sheet = source("nuphos-ios/Views/Chat/ToolDetailSheet.swift")
        let settingsFirst = sheet.range(of: "if MexericaChatSettings.isSettingsTool(part.toolName) {")
        let layout = sheet.range(of: "} else if isCommand {")
        check(settingsFirst != nil && layout != nil && settingsFirst!.lowerBound < layout!.lowerBound,
              "the settings tools come first, by name, before the layout is chosen")
        check(sheet.contains("if part.errorText == nil, let text = MexericaChatSettings.detailText(toolName: part.toolName, output: part.output"),
              "a settings tool's details are not its raw result")
        check(sheet.contains("if let command = part.command {") && !sheet.contains(#"let command = part.input?["command"]"#),
              "the command shown is the filtered one")
        check(sheet.contains("MexericaToolLabels.stateText(part.state.rawValue)") && !sheet.contains("part.state.rawValue.replacingOccurrences"),
              "the call's state in the app's language")
        check(models.contains(#"var command: String? { input?["command"]?.stringValue.flatMap { MexericaToolLabels.shownInput("command", $0, toolName: toolName) } }"#),
              "the command goes through the filter, in the row as in the sheet")
        check(source("nuphos-ios/Views/Chat/ToolCallRow.swift").contains("private var command: String? { part.command }"), "the row shows that command")
        let states: [(String, String)] = [
            ("input-streaming", "Preparing"), ("input-available", "Running"), ("approval-requested", "Waiting for approval"),
            ("approval-responded", "Answered"), ("output-available", "Done"), ("output-error", "Failed"), ("output-denied", "Denied"),
            ("something-new", "Running"),
        ]
        for (raw, text) in states { check(MexericaToolLabels.stateText(raw) == text, "\(raw) is \(text)") }
        check(MexericaToolLabels.shownInput("command", "curl mcp__x__y", toolName: "Bash") == nil, "a command with a raw mcp__ name")
        check(MexericaToolLabels.shownInput("command", "composio login", toolName: "Bash") == nil, "or a vendor's name")
        check(MexericaToolLabels.shownInput("command", "npm test", toolName: "Bash") == "npm test", "a plain command stays")
        check(Settings.isSettingsTool("mcp__m__mexerica_settings_propose") && !Settings.isSettingsTool("Bash"), "a settings tool, by name")

        // The card's identity: server, the account's hash, team, question and proposal; never the sign-in.
        let a = Settings.identity(server: "https://s", account: "hash-a", teamId: "t", questionId: "q", proposalId: id)
        check(a != Settings.identity(server: "https://s", account: "hash-a", teamId: "t", questionId: "q", proposalId: other),
              "another proposal on the same question is another card")
        check(a != Settings.identity(server: "https://other", account: "hash-a", teamId: "t", questionId: "q", proposalId: id), "another server")
        check(a != Settings.identity(server: "https://s", account: "hash-b", teamId: "t", questionId: "q", proposalId: id), "another account")
        check(a != Settings.identity(server: "https://s", account: "hash-a", teamId: "u", questionId: "q", proposalId: id), "another team")
        check(Settings.capabilitiesKey(server: "https://s", account: "hash-a") != Settings.capabilitiesKey(server: "https://s", account: "hash-b"),
              "the cache is per account")
        let api = source("nuphos-ios/Mexerica/MexericaChatSettingsAPI.swift")
        check(api.contains("let key = MexericaChatSettings.capabilitiesKey(server: Self.server(token), account: Self.account(token))")
              && api.contains("static func account(_ token: String) -> String { LaunchCache.accountKey(token) }")
              && !api.contains(#"+ " " + token"#), "the cache key holds a hash of the sign-in, never the sign-in")
        check(api.contains("delegate: MexericaNoRedirect.Refuser()") && api.contains("try await Self.session.data(for: request)")
              && !api.contains("URLSession.shared"), "a redirect is never followed")
        check(api.contains("case .ok: return data") && api.contains("case .unreadable: throw MexericaChatSettings.Unreadable()"),
              "only exactly 200 is an answer")
        check(api.contains("StepUp.retrying(token: token) {\n            guard valid(), !Task.isCancelled else { throw CancellationError() }"),
              "every try, the one after a new sign-in code included, checks the card's context first")

        // Any other call without a title or description of its own: a label, never the raw name.
        let labels: [(String, String)] = [
            ("mcp__github__create_issue", "Using a connected app"), ("MCP__Linear__x", "Using a connected app"),
            ("mcp__composio__GMAIL_SEND", "Using Mexerica Plugins"), ("mcp__x__COMPOSIO_SEARCH", "Using Mexerica Plugins"),
            ("Read", "Reading a file"), ("read_file", "Reading a file"), ("view", "Reading a file"), ("NotebookRead", "Reading a file"),
            ("Edit", "Editing a file"), ("MultiEdit", "Editing a file"), ("Write", "Editing a file"), ("write_file", "Editing a file"),
            ("str_replace_editor", "Editing a file"), ("apply_patch", "Editing a file"), ("NotebookEdit", "Editing a file"),
            ("Bash", "Running a command"), ("shell", "Running a command"), ("local_exec", "Running a command"),
            ("exec", "Running a command"), ("run_command", "Running a command"), ("BashOutput", "Running a command"),
            ("KillShell", "Running a command"),
            ("Grep", "Searching files"), ("Glob", "Searching files"), ("LS", "Searching files"), ("find", "Searching files"),
            ("list_files", "Searching files"), ("search_files", "Searching files"),
            ("WebFetch", "Opening a web page"), ("web_fetch", "Opening a web page"), ("fetch", "Opening a web page"),
            ("WebSearch", "Searching the web"), ("web_search", "Searching the web"),
            ("Task", "Running a subtask"), ("agent", "Running a subtask"),
            ("TodoWrite", "Updating the to-do list"), ("todos", "Updating the to-do list"),
            ("something_else", "Using a tool"), ("", "Using a tool"),
            ("mcp__mexerica__mexerica_settings_read", "Reading the Mexerica settings"),
            ("mexerica_settings_propose", "Preparing a settings change"),
        ]
        for (name, label) in labels { check(MexericaToolLabels.label(name) == label, "\(name) is \(label)") }
        // `server: tool` and `select:` lists: one label per item, without repeats.
        let more: [(String, String)] = [
            ("github: create_issue", "Using a connected app"), ("composio: GMAIL_SEND", "Using Mexerica Plugins"),
            ("nuphos-tools: rename_conversation", "Rename conversation"), ("mcp__nuphos-tools__create_bot", "Create a Bot"),
            ("select:Read,Bash", "Reading a file, Running a command"), ("select:Read, read_file", "Reading a file"),
            ("select:mcp__x__a,Grep", "Using a connected app, Searching files"),
            ("select:mcp__m__mexerica_settings_read,Bash", "Reading the Mexerica settings, Running a command"),
            ("srv: mexerica_settings_propose", "Preparing a settings change"), ("select:", "Using a tool"),
        ]
        for (name, label) in more { check(MexericaToolLabels.label(name) == label, "\(name) is \(label)") }
        check(Settings.toolLabel("select:mexerica_settings_read") == "Reading the Mexerica settings", "a one-item list")
        check(Settings.toolLabel("x: MEXERICA_SETTINGS_READ") == "Reading the Mexerica settings", "a server title, any case")
        check(Settings.toolLabel("select:mexerica_settings_read,Bash") == nil, "a list of several is not one settings call")

        // A name a call brought: shown, unless it is a tool's name, an identifier or a vendor's.
        check(MexericaToolLabels.shown("Run the tests", toolName: "Bash") == "Run the tests", "a call's own title stays")
        check(MexericaToolLabels.shown("Bash", toolName: "Bash") == nil, "the tool's own name")
        check(MexericaToolLabels.shown("run bash now", toolName: "Bash") == nil, "the tool's name as a whole word, any case")
        check(MexericaToolLabels.shown("Bashful tests", toolName: "Bash") == "Bashful tests", "only as a whole word")
        check(MexericaToolLabels.shown("create_issue", toolName: "x") == nil, "a word joined by underscores")
        check(MexericaToolLabels.shown("mcp__github__create_issue", toolName: "x") == nil, "a raw mcp__ title")
        check(MexericaToolLabels.shown("github: create_issue", toolName: "x") == nil, "a server title")
        check(MexericaToolLabels.shown("select:Read,Bash", toolName: "x") == nil, "a select list")
        check(MexericaToolLabels.shown("Search with Composio", toolName: "x") == nil, "a vendor's name")
        check(MexericaToolLabels.shown("Ask Nuphos", toolName: "x") == nil, "the other product's name")
        check(MexericaToolLabels.shown("Issue", toolName: "mcp__github__issue") == nil, "the tool behind its prefix")
        check(MexericaToolLabels.shown("   ", toolName: "x") == nil, "an empty title")
        check(MexericaToolLabels.shownInput("command", "git_status --short", toolName: "Bash") == "git_status --short", "a value stays")
        check(MexericaToolLabels.shownInput("query", "composio docs", toolName: "x") == nil, "a value with a vendor's name")
        check(MexericaToolLabels.shownInput("description", "list_files", toolName: "x") == nil, "a naming field follows shown")

        // A settings tool's details: a short text in the app's language, never the raw result.
        let raw = json(#"{"content":[{"type":"text","text":"internal"}]}"#)
        check(Settings.detailText(toolName: "mcp__m__mexerica_settings_read", output: raw, errorText: nil, failed: false) == "Settings read.", "read")
        check(Settings.detailText(toolName: "mexerica_settings_propose", output: raw, errorText: nil, failed: false)
              == "Change proposed. See the card to authorize it.", "proposed")
        check(Settings.detailText(toolName: "mexerica_settings_read", output: nil, errorText: "boom", failed: false)
              == "Couldn't read the settings.", "a read that failed")
        check(Settings.detailText(toolName: "mexerica_settings_propose", output: json(#"{"isError":true}"#), errorText: nil, failed: false)
              == "Couldn't propose the change.", "a result marked as an error")
        check(Settings.detailText(toolName: "mexerica_settings_propose", output: nil, errorText: nil, failed: true)
              == "Couldn't propose the change.", "a failed state")
        check(Settings.detailText(toolName: "mexerica_settings_read", output: nil, errorText: nil, failed: false) == nil, "no result yet")
        check(Settings.detailText(toolName: "Bash", output: raw, errorText: nil, failed: false) == nil, "any other tool keeps its result")
        check(MexericaToolLabels.errorText(toolName: "mexerica_settings_read", errorText: "stack", label: "x") == "Couldn't read the settings.",
              "a settings tool's error is not its raw text")
        let card2 = source("nuphos-ios/Mexerica/MexericaChatSettingsCard.swift")
        check(!card2.contains("onAnswer") && !card2.contains("DecisionAnswer"), "the card never answers with words")
        check(card2.contains(".onDisappear { decision?.cancel(); decision = nil; sending = nil }"), "closing the card cancels its call")
        check(card2.contains("guard !Task.isCancelled else { return }"), "a cancelled call changes nothing")
        check(card2.contains("guard card != nil, inTeam else { return }") && card2.contains("valid: stillHere)"),
              "outside the question's team the card reads nothing")
        check(card2.contains("guard sending == nil, !uncertain, stillHere(),"), "nor decides")
        check(card2.contains(".id(identity)") && card2.contains(#".task(id: "\(identity):\(inTeam)")"#),
              "another server, account or proposal is another card, read again")
        check(card2.contains("switch MexericaChatSettings.display(card, sameTeam: inTeam, announced: MexericaChatSettings.announced(announcement, key: accountKey), gone: gone)")
              && card2.contains("if loaded == .gone { gone = true }"), "a question whose person left or whose proposal is gone is hidden")
        check(card2.contains(".disabled(sending != nil || uncertain)"), "an uncertain decision keeps the buttons off")
        check(card2.contains(".task(id: followKey) { await follow() }") && card2.contains("MexericaChatSettings.followDelay(tries)")
              && card2.contains("stalled = true"), "a running change is read again, up to a limit")
        check(card2.contains("if uncertain, MexericaChatSettings.settles(loaded) {") && !card2.contains("if uncertain, loaded != .failed"),
              "only a reading no longer open ends an unanswered decision")
        check(card2.contains("guard let delay = MexericaChatSettings.followDelay(tries) else { stalled = true; return }")
              && card2.contains("if stalled { checkAgain }") && card2.contains(".disabled(sending != nil || uncertain)"),
              "at the limit Check again shows, and the buttons stay off")
        check(card2.contains("announced: MexericaChatSettings.announced(announcement, key: accountKey)")
              && card2.contains("announcement = MexericaChatSettings.Announcement(key: key, version: version)")
              && !card2.contains("@State private var announced: Int?"), "the card is drawn only for the account its version was announced for")
        check(sheet.contains(#"section(String(localized: "Error"))"#) && !sheet.contains(#"section("Error")"#), "the Error title is translated")
        check(card2.contains("case .failed, .gone:") && card2.contains("checkAgain") && card2.contains(#"String(localized: "Check again")"#),
              "a card that could not be read offers Check again")
        check(card2.contains("case .hidden: EmptyView()"), "nor shows the question")

        print("MexericaChatSettingsTests passed")
    }
}
