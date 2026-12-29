import XCTest

/// An answer to a Bot's question that could not be sent comes back on its question, in the Inbox and in the sheet a
/// question's card opens, and is never sent again by itself. An approval comes back as it was asked. Offline, with made-up data.
final class UnsentAnswerUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var answer: String { "POST /agent/conversations/task-guide/decisions/ask-title/answer" }
    private var app: XCUIApplication!
    private var live: URL!
    private var sent: URL!
    private var responses: [String: Any] = [:]
    private var words: XCUIElement { app.textFields["Your answer"].firstMatch }

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "unsent-\(UUID().uuidString).json")
        sent = live.deletingPathExtension().appendingPathExtension("jsonl")
    }

    override func tearDown() {
        for file in [live, sent].compactMap(\.self) { try? FileManager.default.removeItem(at: file) }
    }

    func testTheSheetStaysWithTheAnswerUntilItLands() throws {
        try openSheet(category: "preference")
        write("Pomar in spring")
        XCTAssertTrue(app.descendants(matching: .any)["botQuestion.failure"].firstMatch.waitForExistence(timeout: 10), screen)
        XCTAssertTrue(app.buttons["entity.openTask"].exists, "The sheet closed on an answer that was not sent")
        XCTAssertEqual(words.value as? String, "Pomar in spring")
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        XCTAssertEqual(answers(), ["Pomar in spring"], "It was sent again by itself")

        try respond(status: 200)
        tap(app.buttons["Send answer"])
        XCTAssertTrue(app.buttons["entity.openTask"].waitForNonExistence(timeout: 10), "The sheet stays after the answer landed")
        XCTAssertEqual(answers(), ["Pomar in spring", "Pomar in spring"])
    }

    func testAnApprovalInTheSheetClosesItAtOnce() throws {
        try openSheet(category: "approval")
        write("Not yet")
        XCTAssertTrue(app.buttons["entity.openTask"].waitForNonExistence(timeout: 5), "An approval keeps the sheet open")
        tap(app.buttons["entity.decision.ask-title"])
        XCTAssertTrue(app.buttons["Other…"].waitForExistence(timeout: 10), screen)
        XCTAssertFalse(words.exists, "An approval came back filled in")
    }

    func testTheInboxBringsTheAnswerBack() throws {
        try openInbox(category: "preference")
        write("Pomar in spring")
        XCTAssertTrue(app.descendants(matching: .any)["inbox.failure"].firstMatch.waitForExistence(timeout: 15), screen)
        XCTAssertEqual(words.value as? String, "Pomar in spring")
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        XCTAssertEqual(answers(), ["Pomar in spring"], "It was sent again by itself")
    }

    func testTheInboxBringsAnApprovalBackEmpty() throws {
        try openInbox(category: "approval")
        write("Not yet")
        XCTAssertTrue(app.descendants(matching: .any)["inbox.failure"].firstMatch.waitForExistence(timeout: 15), screen)
        XCTAssertTrue(app.buttons["Other…"].exists)
        XCTAssertFalse(words.exists, "An approval came back filled in")
    }

    private func openSheet(category: String) throws {
        try load("channel-responses.json", category: category)
        var detail = try XCTUnwrap(responses["GET /agent/conversations/chat-release"] as? [String: Any])
        var body = try XCTUnwrap(detail["body"] as? [String: Any])
        body["messages"] = [[
            "id": "p1", "role": "user", "createdAt": "2026-11-03T09:23:00.000Z",
            "parts": [["type": "text", "text": "One thing for you:"], ["type": "entity-ref", "kind": "decision", "id": "ask-title"]],
            "metadata": ["version": 1, "sentAt": "2026-11-03T09:23:00.000Z", "sourceSessionId": "agent-ops",
                         "sender": ["type": "agent", "id": "agent-ops", "displayName": "Release ops", "agentRuntime": "codex"]],
        ] as [String: Any]]
        body["messageCount"] = 1
        body["timelineEvents"] = [Any]()
        detail["body"] = body
        responses["GET /agent/conversations/chat-release"] = detail
        responses["POST /teams/\(team)/entity-refs/resolve"] = ["status": 200, "body": ["refs": [
            ["kind": "decision", "id": "ask-title", "accessible": true, "title": "Which title?", "status": "pending",
             "target": ["sessionId": "task-guide"]] as [String: Any],
        ]]]
        try launch(["-page", "agent", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/chat-release"])
        // The app starts and opens the chat first, which takes a slow Mac longer than a tap's own wait.
        XCTAssertTrue(app.buttons["entity.decision.ask-title"].waitForExistence(timeout: 90), screen)
        tap(app.buttons["entity.decision.ask-title"])
    }

    private func openInbox(category: String) throws {
        try load("mexerica-home-responses.json", category: category)
        try launch(["-page", "chats"])
        tap(app.homeTab("inbox"))
        tap(app.descendants(matching: .any).matching(identifier: "inbox.row").firstMatch)
    }

    /// The fixture, with one open question.
    private func load(_ name: String, category: String) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/\(name)")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /agent/conversations?pendingDecision=true"] = ["status": 200, "body": ["conversations": [[
            "sessionId": "task-guide", "teamId": team, "title": "Prepare the guide", "firstMessage": "Prepare the guide",
            "messageCount": 2, "createdAt": "2026-11-03T08:00:00Z", "lastActiveAt": "2026-11-03T09:40:00Z",
            "isOwner": true, "readOnly": false, "agentRuntime": "codex",
            "inputRequests": [["id": "ask-title", "question": "Which title?", "options": ["Fair", "Market"], "category": category,
                               "askedAt": "2026-11-03T09:30:00Z", "status": "open"]],
        ] as [String: Any]], "parents": [Any](), "nextCursor": NSNull(), "hasMore": false] as [String: Any]]
    }

    private func respond(status: Int) throws {
        responses[answer] = ["status": status, "delayMs": 1000, "body": status == 200 ? ["ok": true] : ["error": ["message": "Not now"]]] as [String: Any]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    /// The server refuses the answer from the start.
    private func launch(_ arguments: [String]) throws {
        try respond(status: 500)
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launchArguments += ["-mexerica.home.bar.order", "berga,bots,tasks,inbox,areas"]
        app.launch()
    }

    /// Answers in words, with "Other…".
    private func write(_ text: String) {
        tap(app.buttons["Other…"])
        XCTAssertTrue(words.waitForExistence(timeout: 10), screen)
        words.typeText(text)
        tap(app.buttons["Send answer"])
    }

    private func answers() -> [String?] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]
        }.filter { $0["request"] as? String == answer }.map { ($0["body"] as? [String: Any])?["text"] as? String }
    }

    /// What is on screen, on one line: a run's log keeps the first line of a failure.
    private var screen: String { app.debugDescription.replacingOccurrences(of: "\n", with: " ") }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 25), "\(element) is not in \(screen)")
        element.firstMatch.tap()
    }
}
