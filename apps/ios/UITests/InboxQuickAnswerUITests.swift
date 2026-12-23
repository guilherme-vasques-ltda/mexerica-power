import XCTest

/// Two quick taps on an answer in the Inbox's list answer that question only, not the next one, whose answers
/// take its place. Offline, in Brazilian Portuguese, with fictional questions.
final class InboxQuickAnswerUITests: XCTestCase {
    private var live: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The list answers on the iPhone only")
        let id = UUID().uuidString
        live = FileManager.default.temporaryDirectory.appending(path: "inbox-quick-\(id).json")
        sent = FileManager.default.temporaryDirectory.appending(path: "inbox-quick-sent-\(id).jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let pending = "GET /agent/conversations?pendingDecision=true"
        var listing = try XCTUnwrap(responses[pending] as? [String: Any])
        var body = try XCTUnwrap(listing["body"] as? [String: Any])
        var rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
        for i in rows.indices {
            let session = try XCTUnwrap(rows[i]["sessionId"] as? String)
            var requests = try XCTUnwrap(rows[i]["inputRequests"] as? [[String: Any]])
            for j in requests.indices {
                // With nothing more to read, the list itself takes the answer.
                requests[j]["body"] = nil
                let request = try XCTUnwrap(requests[j]["id"] as? String)
                responses["POST /agent/conversations/\(session)/decisions/\(request)/answer"] = ["status": 200, "body": ["ok": true]]
            }
            rows[i]["inputRequests"] = requests
        }
        body["conversations"] = rows
        listing["body"] = body
        responses[pending] = listing
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
    }

    override func tearDown() {
        for file in [live, sent].compactMap(\.self) { try? FileManager.default.removeItem(at: file) }
    }

    func testTwoQuickTapsAnswerOneQuestion() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
        let inbox = app.homeTab("inbox")
        XCTAssertTrue(inbox.waitForExistence(timeout: 25), "No Inbox")
        inbox.tap()
        let quick = app.buttons.matching(identifier: "inbox.quick")
        XCTAssertTrue(quick.firstMatch.waitForExistence(timeout: 10), "The first question is not answered in the list: \(app.debugDescription)")
        let first = quick.firstMatch.label

        quick.firstMatch.doubleTap()
        let next = quick.matching(NSPredicate(format: "label != %@", first)).firstMatch
        XCTAssertTrue(next.waitForExistence(timeout: 5), "The next question does not offer its answers")
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        XCTAssertEqual(answers(), 1, "The second tap answered another question")

        next.tap()
        let both = expectation(for: NSPredicate { _, _ in self.answers() == 2 }, evaluatedWith: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [both], timeout: 5), .completed, "A tap after the pause answers nothing")
    }

    private func answers() -> Int {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").components(separatedBy: "\n").filter { $0.contains("answeredIn") }.count
    }
}
