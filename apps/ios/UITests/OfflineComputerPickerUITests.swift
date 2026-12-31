// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// Desktop's runtime picker shows a computer whose agents are all offline as one row, after the
/// rest, with nothing to open. The New Task picker does the same.
final class OfflineComputerPickerUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"

    func testOfflineComputerIsOneRowAfterTheRest() throws {
        let app = try launch()
        let create = app.buttons["New Job"]
        XCTAssertTrue(create.waitForExistence(timeout: 15))
        XCTAssertTrue(create.wait(for: \.isEnabled, toEqual: true, timeout: 10))
        create.tap()
        let choose = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Choose runtime'")).firstMatch
        XCTAssertTrue(choose.waitForExistence(timeout: 5))
        choose.tap()
        XCTAssertTrue(app.navigationBars["Choose runtime"].waitForExistence(timeout: 5))

        let team = box(app, "runtime:rt_team"), online = box(app, "device:demo-macbook"), offline = box(app, "device:studio-mac")
        XCTAssertTrue(offline.waitForExistence(timeout: 5))
        XCTAssertLessThan(team.frame.minY, offline.frame.minY)
        XCTAssertLessThan(online.frame.minY, offline.frame.minY, "The offline computer goes after the online one")
        XCTAssertTrue(app.staticTexts["Offline · open Mexerica on that computer"].exists)
        keep(app, "picker")

        offline.tap()
        XCTAssertFalse(app.buttons["agent-local_preview_studio-mac_claude-code"].waitForExistence(timeout: 1), "An offline computer has nothing to open")
        online.tap()
        XCTAssertTrue(app.buttons["agent-local_preview_demo-macbook_claude-code"].waitForExistence(timeout: 3))
        keep(app, "picker-online-computer")
    }

    /// A paused Box wakes with the message, so it is offered, and the first message goes to it.
    func testAPausedBoxIsPickedAndTakesTheFirstMessage() throws {
        let app = try launch(paused: true)
        let create = app.buttons["New Job"]
        XCTAssertTrue(create.waitForExistence(timeout: 15))
        XCTAssertTrue(create.wait(for: \.isEnabled, toEqual: true, timeout: 10))
        create.tap()
        let choose = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Choose runtime'")).firstMatch
        XCTAssertTrue(choose.waitForExistence(timeout: 5))
        choose.tap()

        let paused = box(app, "device:work-box")
        XCTAssertTrue(paused.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Paused"].firstMatch.waitForExistence(timeout: 5))
        let agent = app.buttons["agent-local_preview_work-box_claude-code"]
        if !agent.waitForExistence(timeout: 2) { paused.tap() }
        XCTAssertTrue(agent.waitForExistence(timeout: 3), "A paused Box opens")
        XCTAssertTrue(agent.isEnabled, "Its agent can be picked")
        keep(app, "picker-paused-box")
        agent.tap()

        let composer = app.textViews.firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 5))
        composer.tap()
        composer.typeText("Wake up")
        let send = app.buttons["Send"].firstMatch
        XCTAssertTrue(send.wait(for: \.isEnabled, toEqual: true, timeout: 5), "The message can go to a paused Box")
        keep(app, "paused-box-ready-to-send")
        send.tap()

        // The server queues it while the Box wakes; the answer comes from the queued turn.
        var sent: String?
        for _ in 0..<40 where sent == nil {
            sent = firstMessageSession()
            if sent == nil { Thread.sleep(forTimeInterval: 0.25) }
        }
        let session = try XCTUnwrap(sent, "The message was not sent")
        try answer(session, messages: [], waiting: true)
        XCTAssertTrue(app.staticTexts["Wake up"].firstMatch.waitForExistence(timeout: 10))
        keep(app, "paused-box-waking")
        try answer(session, messages: [
            ["id": "m0", "role": "user", "createdAt": "2026-12-31T09:00:00.000Z", "parts": [["type": "text", "text": "Wake up"]]],
            ["id": "m1", "role": "assistant", "createdAt": "2026-12-31T09:00:05.000Z", "parts": [["type": "text", "text": "The Box is awake.", "state": "done"]]],
        ], waiting: false)
        let reply = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'The Box is awake.' OR value CONTAINS 'The Box is awake.'")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 20), "The answer to a queued first message does not show")
        keep(app, "paused-box-answer")
    }

    private var responses: [String: Any] = [:]
    private var live: URL!
    private var requests: URL!

    private func firstMessageSession() -> String? {
        let lines = ((try? String(contentsOf: requests, encoding: .utf8)) ?? "").split(separator: "\n")
        for line in lines {
            guard let entry = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  entry["request"] as? String == "POST /agent/chat" else { continue }
            return (entry["body"] as? [String: Any])?["id"] as? String
        }
        return nil
    }

    private func answer(_ session: String, messages: [[String: Any]], waiting: Bool) throws {
        responses["GET /agent/conversations/\(session)"] = ["status": 200, "body": [
            "sessionId": session, "title": "Wake up", "messages": messages, "messagesFirstIndex": 0, "messageCount": messages.count,
            "transcriptUpdatedAt": waiting ? "2026-12-31T09:00:00.000Z" : "2026-12-31T09:00:05.000Z",
            "isOwner": true, "canManage": true, "readOnly": false,
            "agentRuntime": "claude-code", "runtimeId": "local_preview_work-box_claude-code",
        ] as [String: Any]]
        let queue: [[String: Any]] = waiting ? [["id": "m0", "mine": true, "text": "Wake up"]] : []
        responses["GET /agent/conversations/\(session)/queue"] = ["status": 200, "body": ["messages": queue]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func box(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any)["box-\(id)"].firstMatch
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func local(_ device: String, _ label: String, _ provider: String, online: Bool, signedIn: Bool) -> [String: Any] {
        ["id": "local_preview_\(device)_\(provider)", "provider": provider, "label": "\(provider == "codex" ? "Codex" : "Claude Code") in \(label)",
         "status": "active", "kind": "local",
         "local": ["ownerUserId": "preview", "deviceId": device, "deviceLabel": label, "online": online, "signedIn": signedIn]]
    }

    private func launch(paused: Bool = false) throws -> XCUIApplication {
        let here = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: here.appending(path: "tests/fixtures/channel-responses.json"))) as? [String: Any])
        var runtimes: [[String: Any]] = [
            ["id": "rt_team", "provider": "claude-code", "label": "Team Claude", "status": "active", "kind": "external"],
            local("studio-mac", "Studio Mac", "claude-code", online: false, signedIn: true),
            local("studio-mac", "Studio Mac", "codex", online: false, signedIn: false),
            local("demo-macbook", "Demo MacBook", "claude-code", online: true, signedIn: true),
        ]
        var devices: [[String: Any]] = [
            ["deviceId": "studio-mac", "label": "Studio Mac", "access": "owner", "online": false, "metricsStatus": "offline", "metrics": NSNull()],
            ["deviceId": "demo-macbook", "label": "Demo MacBook", "access": "owner", "online": true, "metricsStatus": "offline", "metrics": NSNull()],
        ]
        if paused {
            runtimes = [local("work-box", "Work Box", "claude-code", online: false, signedIn: true), runtimes[1]]
            devices = [["deviceId": "work-box", "label": "Work Box", "access": "owner", "online": false, "metricsStatus": "offline",
                        "metrics": NSNull(), "box": ["state": "paused", "provider": "instabox"]], devices[0]]
        }
        responses["GET /agent/conversations"] = ["status": 200, "body": ["conversations": [], "hasMore": false, "nextCursor": NSNull()]]
        responses["GET /teams/\(team)/agent-runtimes"] = ["status": 200, "body": ["runtimes": runtimes]]
        responses["GET /agent/devices"] = ["status": 200, "body": ["devices": devices]]
        responses["POST /agent/chat"] = ["status": 202, "body": ["queued": true]]
        live = URL.temporaryDirectory.appending(path: "offline-computer-\(UUID().uuidString).json")
        requests = live.appendingPathExtension("log")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { [live, requests] in for file in [live, requests] { try? FileManager.default.removeItem(at: file!) } }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "agent"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.launch()
        return app
    }
}
