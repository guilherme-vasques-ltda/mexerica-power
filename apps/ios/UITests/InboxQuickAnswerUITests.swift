import XCTest

/// Two quick taps on an answer in the Inbox's list answer that question only, not the next question or Berga's
/// proposal, which take its place. Offline, in Brazilian Portuguese, with fictional questions.
final class InboxQuickAnswerUITests: XCTestCase {
    private var live: URL!
    private var sent: URL!
    private var responses: [String: Any] = [:]
    private let pending = "GET /agent/conversations?pendingDecision=true"

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The list answers on the iPhone only")
        let id = UUID().uuidString
        live = FileManager.default.temporaryDirectory.appending(path: "inbox-quick-\(id).json")
        sent = FileManager.default.temporaryDirectory.appending(path: "inbox-quick-sent-\(id).jsonl")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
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
    }

    override func tearDown() {
        for file in [live, sent].compactMap(\.self) { try? FileManager.default.removeItem(at: file) }
    }

    func testTwoQuickTapsAnswerOneQuestion() throws {
        let app = try openInbox()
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

    /// The last question's answer sits where "Approve handoff" lands once the question leaves the list.
    func testTwoQuickTapsDoNotApproveAHandoff() throws {
        try change(pending) { body in
            let rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
            body["conversations"] = Array(rows.prefix(1))
        }
        try change("GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/tower") { body in
            var proposal = try XCTUnwrap((body["proposals"] as? [[String: Any]])?.first)
            proposal["role"] = ""
            body["proposals"] = [proposal]
        }
        let app = try openInbox()
        let approve = app.buttons["inbox.approve.p-repor"]
        XCTAssertTrue(approve.waitForExistence(timeout: 10), "Berga's handoff is not in the list")
        let quick = app.buttons.matching(identifier: "inbox.quick").firstMatch
        XCTAssertTrue(quick.waitForExistence(timeout: 10), "The question is not answered in the list")
        let place = quick.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.5))
        let point = place.screenPoint

        place.doubleTap()
        XCTAssertTrue(quick.waitForNonExistence(timeout: 5), "The answered question stays in the list")
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        XCTAssertEqual(answers(), 1)
        XCTAssertEqual(sentCount("p-repor"), 0, "The second tap approved the handoff")
        XCTAssertTrue(approve.frame.contains(point), "The handoff's button is not under the second tap: \(approve.frame), \(point)")

        approve.tap()
        let approved = expectation(for: NSPredicate { _, _ in self.sentCount("p-repor") == 1 }, evaluatedWith: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [approved], timeout: 5), .completed, "A tap after the pause approves nothing")
    }

    private func change(_ key: String, _ edit: (inout [String: Any]) throws -> Void) throws {
        var response = try XCTUnwrap(responses[key] as? [String: Any])
        var body = try XCTUnwrap(response["body"] as? [String: Any])
        try edit(&body)
        response["body"] = body
        responses[key] = response
    }

    private func openInbox() throws -> XCUIApplication {
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launchArguments += ["-mexerica.home.bar.order", "berga,bots,tasks,inbox,areas"]
        app.launch()
        let inbox = app.homeTab("inbox")
        XCTAssertTrue(inbox.waitForExistence(timeout: 25), "No Inbox")
        inbox.tap()
        return app
    }

    private func answers() -> Int { sentCount("answeredIn") }

    private func sentCount(_ text: String) -> Int {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").components(separatedBy: "\n").filter { $0.contains(text) }.count
    }
}
