import XCTest

final class ModerationUITests: XCTestCase {
    private var app: XCUIApplication!
    private var fixture: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let original = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/tool-card-responses.json")
        let temp = FileManager.default.temporaryDirectory
        fixture = temp.appending(path: "moderation-\(UUID().uuidString).json")
        sent = temp.appending(path: "moderation-\(UUID().uuidString).jsonl")
        var entries = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: original)) as? [String: Any])
        entries["GET /agent/mexerica-moderation/capabilities"] = response(["reports": true, "pages": true, "blocks": true])
        entries["POST /agent/mexerica-moderation/reports"] = response(["received": true], status: 201)
        try write(entries)
    }

    override func tearDownWithError() throws {
        app?.terminate()
        for url in [fixture, sent].compactMap({ $0 }) { try? FileManager.default.removeItem(at: url) }
    }

    func testOlderServerKeepsChatMenuWithoutReport() throws {
        var entries = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        entries.removeValue(forKey: "GET /agent/mexerica-moderation/capabilities")
        try write(entries)
        open("chat-hike")
        let reply = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Rain is unlikely before 3 pm")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 15))
        reply.press(forDuration: 1)
        let menu = app.descendants(matching: .any)
        XCTAssertTrue(menu.matching(NSPredicate(format: "label == %@", "Copy")).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(menu.matching(NSPredicate(format: "label == %@", "Report message")).firstMatch.exists)
        keep("older-server-menu")
    }

    func testReportBotReply() throws {
        open("chat-hike")
        let reply = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Rain is unlikely before 3 pm")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 15))
        reply.press(forDuration: 1)
        let report = app.buttons.matching(NSPredicate(format: "label == %@", "Report message")).firstMatch
        XCTAssertTrue(report.waitForExistence(timeout: 5))
        report.tap()
        let reason = element("moderation.reason")
        XCTAssertTrue(reason.waitForExistence(timeout: 5))
        keep("report-reason")
        reason.tap()
        reason.typeText("Fixture report")
        element("moderation.submit").tap()
        XCTAssertTrue(element("moderation.received").waitForExistence(timeout: 5))
        let submissions = try requests("/agent/mexerica-moderation/reports")
        XCTAssertEqual(submissions.count, 1)
        XCTAssertEqual(submissions.first?["reason"] as? String, "Fixture report")
        XCTAssertEqual(submissions.first?["target"] as? [String: String], [
            "kind": "message", "conversationId": "chat-hike", "messageId": "m4",
        ])
        keep("report-received")
    }

    func testBlockAndUnblockFromTheDirectChatMenu() throws {
        var entries = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let details = "GET /agent/conversations/chat-hike"
        let original = try XCTUnwrap((entries[details] as? [String: Any])?["body"] as? [String: Any])
        var direct = original
        let faces = [["id": "peer", "name": "Peer"]]
        direct["group"] = false
        direct["title"] = "Direct"
        direct["faces"] = faces
        direct["agents"] = []
        direct["messages"] = []
        direct["messageCount"] = 0
        entries[details] = response(direct)
        let channelList = "GET /agent/conversations?kind=channel"
        var listing = try XCTUnwrap((entries[channelList] as? [String: Any])?["body"] as? [String: Any])
        if let rows = listing["conversations"] as? [[String: Any]] {
            listing["conversations"] = rows.map { row in
                guard row["sessionId"] as? String == "chat-hike" else { return row }
                return row.merging(["title": "Direct", "group": false, "faces": faces]) { _, new in new }
            }
        }
        entries[channelList] = response(listing)
        entries["GET /agent/conversations/chat-hike/agents"] = response(["agents": []])
        entries["GET /agent/mexerica-moderation/direct/chat-hike"] = response(["memberId": "peer", "blocked": false])
        let put = "PUT /agent/mexerica-moderation/direct/chat-hike"
        entries[put] = response(["memberId": "peer", "blocked": true])
        try write(entries)
        open("chat-hike")
        let bar = app.navigationBars["Direct"]
        XCTAssertTrue(bar.waitForExistence(timeout: 45))
        let menu = bar.buttons["chat.more"]
        XCTAssertTrue(menu.waitForExistence(timeout: 45))
        menu.tap()
        let block = app.buttons["Block member"]
        XCTAssertTrue(block.waitForExistence(timeout: 20))
        block.tap()
        XCTAssertTrue(element("moderation.submit").waitForExistence(timeout: 5))
        keep("block-confirmation")
        element("moderation.submit").tap()
        let blocked = app.staticTexts["Direct contact is blocked in this team."]
        XCTAssertTrue(blocked.waitForExistence(timeout: 5))

        entries[put] = response(["memberId": "peer", "blocked": false])
        try write(entries)
        menu.tap()
        let unblock = app.buttons["Unblock member"]
        XCTAssertTrue(unblock.waitForExistence(timeout: 20))
        unblock.tap()
        XCTAssertTrue(element("moderation.submit").waitForExistence(timeout: 5))
        element("moderation.submit").tap()
        XCTAssertTrue(blocked.waitForNonExistence(timeout: 5))
        XCTAssertEqual(try requests("/agent/mexerica-moderation/direct/chat-hike").compactMap { $0["blocked"] as? Bool }, [true, false])
    }

    private func response(_ body: [String: Any], status: Int = 200) -> [String: Any] {
        ["status": status, "body": body]
    }

    private func write(_ entries: [String: Any]) throws {
        try JSONSerialization.data(withJSONObject: entries).write(to: fixture, options: .atomic)
    }

    private func open(_ session: String) {
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links",
                               "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/\(session)",
                               "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func requests(_ path: String) throws -> [[String: Any]] {
        try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").compactMap { line in
            let entry = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
            guard let request = entry?["request"] as? String, request.hasSuffix(" " + path) else { return nil }
            return entry?["body"] as? [String: Any]
        }
    }

    private func keep(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "moderation-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
