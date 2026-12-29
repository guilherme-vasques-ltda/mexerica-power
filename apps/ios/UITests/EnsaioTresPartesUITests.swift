import XCTest

/// Trial only: the three parts that came in from main, on the current server's answers.
final class EnsaioTresPartesUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let session = "agent-ops"
    private var app: XCUIApplication!
    private var files: [URL] = []

    override func setUp() { continueAfterFailure = true }
    override func tearDown() { for file in files { try? FileManager.default.removeItem(at: file) } }

    private func shot(_ name: String) throws {
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        let folder = URL(filePath: try XCTUnwrap(ProcessInfo.processInfo.environment["NUPHOS_SHOTS"]))
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
    }

    private func launch(_ offers: [String: (Int, Any)], chat: Bool) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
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
        let live = URL.temporaryDirectory.appending(path: "tres-\(UUID()).json")
        files.append(live)
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-no-animations"]
        app.launchArguments += chat ? ["-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(session)"] : ["-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        if chat {
            XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 25), "The chat did not load")
        }
    }

    func testCallRequests() throws {
        for (name, offered) in [("hoje", false), ("controle", true)] {
            // The shape `voiceCapabilities` gives at c778008f; the control adds only `requests`.
            var relay: [String: Any] = ["protocol": 1, "providers": ["google"], "audio": ["pcm16-24k"], "maxCallSeconds": 1800,
                                        "silenceChoices": [30, 60], "geminiTerms": 1, "berga": 1, "cards": 1, "places": 1]
            if offered { relay["requests"] = 1 }
            let voice: [String: Any] = [
                "version": 1, "call": ["speech", "realtime"], "keys": ["openai", "google"], "realtime": ["google"], "stt": ["openai"],
                "tts": ["openai", "google"], "speechVoices": ["openai", "google"], "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60], "relay": relay,
            ]
            var offers: [String: (Int, Any)] = [
                "GET /mexerica-voice/capabilities": (200, ["voice": voice]),
                "GET /mexerica-voice/keys": (200, ["keys": ["openai", "google"].map {
                    ["provider": $0, "last4": "AB12", "status": "ok", "checkedAt": "2026-12-01T00:00:00.000Z"]
                }]),
            ]
            if offered {
                offers["GET /mexerica-voice/relay/requests/\(session)"] = (200, ["requests": [
                    ["id": "r1", "callId": "c1", "at": "2026-12-28T12:00:00.000Z", "preview": "Check the upload", "state": "received"],
                ]])
            }
            try launch(offers, chat: true)
            let button = app.buttons["Requests from the call"]
            XCTAssertEqual(button.waitForExistence(timeout: 10), offered, "\(name): the call's requests")
            XCTAssertFalse(app.staticTexts["Not available"].exists)
            try shot("pedidos-\(name)")
            if offered, button.exists {
                button.tap()
                XCTAssertTrue(app.staticTexts["Check the upload"].waitForExistence(timeout: 10), "The list did not open")
                try shot("pedidos-controle-lista")
            }
            app.terminate()
        }
    }

    func testQueuedMessage() throws {
        try launch([
            "GET /agent/mexerica-queue/capabilities": (200, ["offlineSend": ["version": 1, "resumeUploads": true]]),
            "POST /agent/chat": (503, ["error": ["code": "unavailable", "message": "Unavailable"]]),
        ], chat: true)
        let text = "Please check the release notes, then the signed package, then the upload, and tell me in one list what is still missing before we ship it to the testers today"
        let composer = app.textViews.firstMatch
        composer.tap()
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        composer.typeText(text)
        let send = app.buttons["Send"].firstMatch
        XCTAssertTrue(send.wait(for: \.isEnabled, toEqual: true, timeout: 15))
        send.tap()
        let header = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Queued on this device'")).firstMatch
        XCTAssertTrue(header.waitForExistence(timeout: 30), "The message is not in the queue")
        let kept = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Please check the release notes'")).firstMatch
        XCTAssertTrue(kept.waitForExistence(timeout: 5))
        let short = kept.frame.height
        try shot("fila-fechada")
        for opener in ["View message", "View first pending message"] {
            let open = app.buttons[opener].firstMatch
            XCTAssertTrue(open.waitForExistence(timeout: 5) && open.isHittable, "No \(opener)")
            open.tap()
            let close = app.buttons["Close"].firstMatch
            XCTAssertTrue(close.waitForExistence(timeout: 5), "\(opener) did not open it")
            XCTAssertGreaterThan(kept.frame.height, short, "\(opener) did not show the whole message")
            try shot("fila-aberta-\(opener == "View message" ? "ver" : "primeira")")
            close.tap()
            XCTAssertTrue(app.buttons["View message"].firstMatch.waitForExistence(timeout: 5))
        }
        XCTAssertTrue(kept.exists, "Reading took the message away")
        app.buttons["Cancel"].firstMatch.tap()
    }

    func testSupportLink() throws {
        try launch([:], chat: false)
        app.openSettings("about")
        let link = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Contact support'")).firstMatch
        for _ in 0..<6 where !(link.exists && link.isHittable) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(link.exists && link.isHittable, "No support link in About")
        try shot("sobre-suporte")
        link.tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20), "The link did not open the browser")
        RunLoop.current.run(until: Date().addingTimeInterval(8))
        try shot("suporte-aberto")
    }
}
