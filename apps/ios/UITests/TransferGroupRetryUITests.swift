// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

final class TransferGroupRetryUITests: XCTestCase {
    private let detailKey = "GET /agent/conversations/chat-release"
    private let groupA = "retry-group-a"
    private let groupB = "retry-group-b"
    private let fixtures = URL(filePath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()
        .appending(path: "tests/fixtures")
    private let live = FileManager.default.temporaryDirectory
        .appending(path: "transfer-group-retry-\(UUID()).json")
    private var responses: [String: Any] = [:]

    func testPartialFailureKeepsTheGoodAttachmentAndRetriesTheMissingGroup() throws {
        let app = try launch(firstStatus: 200)
        let good = app.buttons["Open first.pdf"]
        let missing = app.staticTexts["second.pdf"]
        let retries = app.buttons.matching(identifier: "Retry")
        let retry = retries.firstMatch
        XCTAssertTrue(good.waitForExistence(timeout: 30))
        XCTAssertTrue(retry.waitForExistence(timeout: 15))
        XCTAssertEqual(retries.count, 1)
        XCTAssertTrue(missing.exists)
        XCTAssertFalse(app.staticTexts["File expired — no longer available."].exists)
        shot("partial-failure")

        Thread.sleep(forTimeInterval: 9)
        setGroup(groupA, file: "unexpected.pdf", status: 200)
        setGroup(groupB, file: "second.pdf", status: 200, delay: 8_000)
        try writeResponses()
        retry.tap()
        XCTAssertTrue(good.exists)
        XCTAssertTrue(missing.exists)
        XCTAssertTrue(retry.exists)
        XCTAssertFalse(retry.isEnabled)
        shot("partial-retry-pending")

        XCTAssertTrue(app.buttons["Open second.pdf"].waitForExistence(timeout: 15))
        XCTAssertTrue(good.exists)
        XCTAssertFalse(app.buttons["Open unexpected.pdf"].exists)
        XCTAssertFalse(retry.exists)
        shot("partial-recovered")
    }

    func testTotalFailureKeepsBothNamesAndLetsEachGroupRecover() throws {
        let app = try launch(firstStatus: 503)
        let retries = app.buttons.matching(identifier: "Retry")
        let firstName = app.staticTexts["first.pdf"]
        let secondName = app.staticTexts["second.pdf"]
        XCTAssertTrue(secondName.waitForExistence(timeout: 30))
        XCTAssertTrue(firstName.exists)
        XCTAssertEqual(retries.count, 2)
        XCTAssertFalse(app.staticTexts["File expired — no longer available."].exists)

        Thread.sleep(forTimeInterval: 9)
        setGroup(groupA, file: "first.pdf", status: 200, delay: 8_000)
        try writeResponses()
        retries.element(boundBy: 0).tap()
        XCTAssertTrue(firstName.exists)
        XCTAssertTrue(secondName.exists)
        XCTAssertFalse(retries.element(boundBy: 0).isEnabled)
        XCTAssertTrue(retries.element(boundBy: 1).isEnabled)
        shot("total-retry-pending")

        let recovered = app.buttons["Open first.pdf"]
        XCTAssertTrue(recovered.waitForExistence(timeout: 15))
        XCTAssertTrue(secondName.exists)
        XCTAssertEqual(retries.count, 1)
        setGroup(groupB, file: "second.pdf", status: 200, delay: 8_000)
        try writeResponses()
        retries.firstMatch.tap()
        XCTAssertTrue(recovered.exists)
        XCTAssertTrue(secondName.exists)
        XCTAssertTrue(app.buttons["Open second.pdf"].waitForExistence(timeout: 15))
        XCTAssertTrue(recovered.exists)
        XCTAssertEqual(retries.count, 0)
        shot("total-recovered")
    }

    private func launch(firstStatus: Int) throws -> XCUIApplication {
        responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "channel-responses.json"))) as? [String: Any])
        var detail = try XCTUnwrap(responses[detailKey] as? [String: Any])
        var body = try XCTUnwrap(detail["body"] as? [String: Any])
        let messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        var post = try XCTUnwrap(messages.first { $0["id"] as? String == "m5" })
        post["parts"] = [
            ["type": "text", "text": "Two documents"],
            upload(groupA, file: "first.pdf"),
            upload(groupB, file: "second.pdf"),
        ]
        body["messages"] = [post]
        body["messageCount"] = 1
        detail["body"] = body
        responses[detailKey] = detail
        setGroup(groupA, file: "first.pdf", status: firstStatus)
        setGroup(groupB, file: "second.pdf", status: 503)
        try writeResponses()
        let live = live
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-AppleInterfaceStyle",
                               ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] == "escuro" ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let channel = app.staticTexts["release-planning"].firstMatch
        XCTAssertTrue(channel.waitForExistence(timeout: 20))
        channel.tap()
        return app
    }

    private func upload(_ id: String, file: String) -> [String: Any] {
        ["type": "transfer-upload", "groupId": id, "status": "ready", "files": [["fileName": file]]]
    }

    private func setGroup(_ id: String, file: String, status: Int, delay: Int = 0) {
        responses["\(detailKey)/attachments/\(id)"] = [
            "status": status, "delayMs": delay,
            "body": [
                "groupId": id,
                "createdAt": "2026-11-03T09:00:00.000Z",
                "expiresAt": "2027-12-31T00:00:00.000Z",
                "files": [["id": "\(id)-file", "fileName": file, "contentType": "application/pdf", "status": "ready"]],
            ],
        ]
    }

    private func writeResponses() throws {
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
