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

    init(_ proposal: Settings.Proposal) {
        current = .success(proposal)
        decision = .success(proposal)
    }

    func capabilities() async -> Int { calls.append("capabilities"); return announced }
    func proposal(_ id: String) async throws -> Settings.Proposal { calls.append("GET \(id)"); return try current.get() }
    func decide(_ id: String, _ choice: Settings.Choice, sessionId: String, requestId: String) async throws -> Settings.Proposal {
        calls.append("POST \(id)/\(choice.rawValue) \(sessionId) \(requestId)")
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
        check(await Settings.load(server: server, card: card, sessionId: "chat-1") == .failed, "a missing proposal fails")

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
        if case .refused(.failed, _) = await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1") {
        } else { check(false, "an answer for another proposal is not done") }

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
            (500, nil, .failed),
            (400, "validation_error", .failed),
        ]
        let reloaded = proposal(["status": "failed"])
        server.current = .success(reloaded)
        for (status, code, expected) in errors {
            server.decision = .failure(Settings.Refusal(status: status, code: code))
            server.calls = []
            let result = await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
            check(result == .refused(expected, .proposal(reloaded)), "\(status) \(code ?? "-") is \(expected), and the card reloads")
            check(server.calls == ["POST \(id)/approve chat-1 req-1", "GET \(id)"], "\(status) \(code ?? "-") reads the card again")
            check(!Settings.message(expected).isEmpty, "\(expected) has a message")
        }
        server.decision = .failure(Settings.Unreadable())
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.failed, .proposal(reloaded)), "an unreadable answer is not done")
        server.current = .failure(Settings.Unreadable())
        check(await Settings.decide(server: server, proposal: open, choice: .approve, sessionId: "chat-1", requestId: "req-1")
              == .refused(.failed, .failed), "a reload that fails shows the failure")
        check(Settings.message(.expired) == "This proposal expired. Nothing changed.", "expired message")
        let messages = [Settings.DecideError.signIn, .notMember, .notFound, .decided, .busy, .notOpen, .changed, .expired, .failed]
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
        check(sheet.contains("code(MexericaChatSettings.detailText(toolName: part.toolName, output: output, errorText: part.errorText, failed: part.state == .outputError) ?? output.prettyPrinted)"),
              "a settings tool's details are not its raw result")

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
        check(card2.contains("guard card != nil, inTeam else { return }") && card2.contains("guard inTeam else { return }"),
              "outside the question's team the card reads nothing")
        check(card2.contains("guard sending == nil, inTeam,"), "nor decides")
        check(card2.contains("case .hidden: EmptyView()"), "nor shows the question")

        print("MexericaChatSettingsTests passed")
    }
}
