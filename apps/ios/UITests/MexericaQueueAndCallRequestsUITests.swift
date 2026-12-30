import XCTest

/// A message kept in the device's queue, read in full, and the call's requests button over the chat. Offline fixtures.
final class MexericaQueueAndCallRequestsUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let session = "agent-ops"
    private let app = XCUIApplication()
    private var live: URL!

    override func setUp() { continueAfterFailure = false }
    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testAQueuedMessageOpensInFullWithNoGapUnderIt() throws {
        try launch([
            "GET /agent/mexerica-queue/capabilities": (200, ["offlineSend": ["version": 1, "resumeUploads": true]]),
            "POST /agent/chat": (503, ["error": ["code": "unavailable", "message": "Unavailable"]]),
        ])
        let composer = app.textViews.firstMatch
        composer.tap()
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        composer.typeText("Please check the release notes, then the signed package, then the upload, and tell me in one list what we still need before we ship it")
        let send = app.buttons["Send"].firstMatch
        XCTAssertTrue(send.wait(for: \.isEnabled, toEqual: true, timeout: 15))
        send.tap()
        let text = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Please check'")).firstMatch
        XCTAssertTrue(text.waitForExistence(timeout: 30), "The message is not in the queue")
        let cancel = app.buttons["Cancel"].firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 5))
        let short = text.frame.height
        let gap = composer.frame.minY - cancel.frame.maxY
        app.buttons["View message"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Close"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertGreaterThan(text.frame.height, short, "The whole message is not shown")
        XCTAssertEqual(composer.frame.minY - cancel.frame.maxY, gap, accuracy: 4, "A gap opened under the message")
        attach("queue-open")
        cancel.tap()
        XCTAssertTrue(text.waitForNonExistence(timeout: 5))
    }

    /// Typed fast, words came out with letters missing or out of order in most tries.
    func testFastTypingKeepsEveryLetter() throws { try typeFast(group: false) }
    func testFastTypingInAGroupKeepsEveryLetter() throws { try typeFast(group: true) }

    private func typeFast(group: Bool) throws {
        let phrase = "Please check the release notes, then the signed package, then the upload, and tell me in one list what is still missing before we ship it to the testers today"
        for _ in 1...4 {
            try launch([:], group: group)
            let composer = app.textViews.firstMatch
            composer.tap()
            if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
            composer.typeText(phrase)
            let whole = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", phrase), object: composer)
            XCTAssertEqual(XCTWaiter().wait(for: [whole], timeout: 30), .completed, "Typed: \(composer.value ?? "")")
            app.terminate()
        }
    }

    func testTheCallsRequestsStayClearOfTheMessages() throws {
        let relay: [String: Any] = ["protocol": 1, "providers": ["google"], "audio": ["pcm16-24k"], "maxCallSeconds": 1800, "requests": 1]
        try launch([
            "GET /mexerica-voice/capabilities": (200, ["voice": [
                "version": 1, "call": ["speech", "realtime"], "keys": ["google"], "realtime": ["google"], "stt": [String](), "tts": ["google"],
                "speechVoices": ["google"], "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60], "relay": relay,
            ] as [String: Any]]),
            "GET /mexerica-voice/keys": (200, ["keys": [["provider": "google", "last4": "AB12", "status": "ok", "checkedAt": "2026-12-01T00:00:00.000Z"]]]),
            "GET /mexerica-voice/relay/requests/\(session)": (200, ["requests": [
                ["id": "r1", "callId": "c1", "at": "2026-12-28T12:00:00.000Z", "preview": "Check the upload", "state": "received"],
            ]]),
        ])
        let button = app.buttons["Requests from the call"]
        XCTAssertTrue(button.waitForExistence(timeout: 15), "The server offers the requests, yet their button is missing")
        attach("call-requests")
        let first = app.collectionViews["chat.transcript"].cells.firstMatch
        XCTAssertGreaterThanOrEqual(first.frame.minY, button.frame.maxY - 8, "The button covers the first message")
        button.tap()
        XCTAssertTrue(app.staticTexts["Check the upload"].waitForExistence(timeout: 10), "The list did not open")
    }

    private func attach(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func launch(_ offers: [String: (Int, Any)], group: Bool = false) throws {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "channel-responses.json"))) as? [String: Any])
        responses["GET /agent/conversations/\(session)"] = ["status": 200, "body": [
            "sessionId": session, "title": "Release ops",
            "messages": [
                ["id": "m0", "role": "user", "parts": [["type": "text", "text": "Is the release ready?"]], "createdAt": "2026-11-03T09:00:00.000Z"],
                ["id": "m1", "role": "assistant", "parts": [["type": "text", "text": "Signing is done. The upload is next."]], "createdAt": "2026-11-03T09:01:00.000Z"],
            ],
            "messagesFirstIndex": 0, "messageCount": 2, "transcriptUpdatedAt": "2026-11-03T09:01:00.000Z",
            "isOwner": true, "canManage": true, "readOnly": false, "agentRuntime": "claude-code",
            "runtimeState": ["schemaVersion": 2, "epoch": "test", "revision": 3, "state": "idle", "phase": "idle", "label": "Ready",
                             "actions": ["send": true, "cancel": false, "reply": false, "steer": false]],
        ] as [String: Any]]
        for (route, answer) in offers { responses[route] = ["status": answer.0, "body": answer.1] }
        live = URL.temporaryDirectory.appending(path: "queue-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        app.launchArguments = ["-preview-home", "-preview-no-push", "-no-animations"]
            + (group ? [] : ["-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(session)"])
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        if group {
            let row = app.staticTexts["release-planning"].firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 20), "The group is not listed")
            row.tap()
        }
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 25), "The chat did not load")
    }
}
