// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// A server that limits the AI models on iPhone and iPad: the AI it cannot name is not offered, and a
/// message to a model that stays out is refused with the reason, kept to be sent again. Offline fixtures.
final class ModelLimitsUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let session = "agent-staging"
    private let app = XCUIApplication()
    private var live: URL!

    override func setUp() { continueAfterFailure = false }
    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testTheAIItCannotNameIsNotOffered() throws {
        try openCards(limits: 1)
        XCTAssertTrue(app.buttons["connect-ai-card-other"].waitForNonExistence(timeout: 10), "An AI with no known model is offered")
        shot("model-limits-cards")
    }

    func testAServerWithoutLimitsOffersEveryAI() throws {
        try openCards(limits: nil)
        reveal(app.buttons["connect-ai-card-other"])
        XCTAssertTrue(app.buttons["connect-ai-card-other"].exists)
    }

    func testARefusedModelSaysWhyAndKeepsTheMessage() throws {
        try launch("channel-responses", [
            "GET /agent/conversations/\(session)": ["status": 200, "body": conversation],
            "POST /agent/chat": ["status": 409, "body": ["error": ["code": "model_not_on_ios", "message": "raw"]]],
        ], ["-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(session)"])
        let transcript = app.collectionViews["chat.transcript"]
        XCTAssertTrue(transcript.cells.firstMatch.waitForExistence(timeout: 60), "The conversation did not load")
        let composer = app.textViews.firstMatch
        composer.tap()
        let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: composer)
        if XCTWaiter.wait(for: [focused], timeout: 5) != .completed { composer.tap() }
        composer.typeText("Revise o texto")
        app.buttons["Enviar"].firstMatch.tap()
        let why = transcript.staticTexts.matching(NSPredicate(format: "label CONTAINS 'iPhone e no iPad' OR label CONTAINS 'iPhone nem no iPad' OR label CONTAINS 'iPhone e iPad'")).firstMatch
        let shown = why.waitForExistence(timeout: 10)
        shot("model-limits-refused")
        XCTAssertTrue(shown, "The refusal does not say why: \(app.debugDescription.replacingOccurrences(of: "\n", with: " "))")
        let kept = transcript.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Revise o texto' OR value CONTAINS 'Revise o texto'")).firstMatch
        XCTAssertTrue(kept.exists, "The message was lost")
        XCTAssertFalse(transcript.staticTexts["raw"].exists)
    }

    private func openCards(limits: Int?) throws {
        try launch("new-runtime-responses",
                   ["GET /agent/bots/capabilities": ["status": 200, "body": limits.map { ["iosModelLimits": $0] } ?? [:]] as [String: Any]],
                   ["-page", "runtimes"])
        let menu = app.buttons["actions-device:macbook"]
        XCTAssertTrue(menu.waitForExistence(timeout: 60), "The Runtimes page did not load")
        menu.tap()
        let add = app.buttons["new-runtime-device:macbook"]
        XCTAssertTrue(add.waitForExistence(timeout: 5))
        for _ in 0..<3 where add.exists {
            add.tap()
            _ = add.waitForNonExistence(timeout: 3)
        }
        XCTAssertTrue(app.buttons["provider-claude-code"].waitForExistence(timeout: 15))
        reveal(app.buttons["connect-ai-card-openrouter"])
        XCTAssertTrue(app.buttons["connect-ai-card-openrouter"].exists, "OpenRouter is gone")
    }

    private func reveal(_ element: XCUIElement) {
        for _ in 0..<5 where !element.exists { app.swipeUp() }
    }

    private func launch(_ fixture: String, _ answers: [String: Any], _ arguments: [String]) throws {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        let data = try Data(contentsOf: fixtures.appending(path: "\(fixture).json"))
        let responses = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any]).merging(answers) { $1 }
        live = fixtures.appending(path: "model-limits-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    private var conversation: [String: Any] {
        [
            "sessionId": session, "title": "Texto do site", "messagesFirstIndex": 0, "messageCount": 2,
            "messages": [
                ["id": "m0", "role": "user", "createdAt": "2026-11-03T09:00:00.000Z", "parts": [["type": "text", "text": "Leia o texto do site."]]],
                ["id": "m1", "role": "assistant", "createdAt": "2026-11-03T09:00:05.000Z",
                 "parts": [["type": "text", "text": "Li o texto. O que mudo?", "state": "done"]]],
            ],
            "transcriptUpdatedAt": "2026-11-03T09:02:00.000Z", "isOwner": true, "canManage": true, "readOnly": false,
            "agentRuntime": "claude-code", "runtimeId": "11111111-1111-4111-8111-111111111111", "runtimeLabel": "Preview Codex",
            "runtimeState": [
                "schemaVersion": 2, "epoch": "test", "revision": 3, "state": "idle", "phase": "idle", "label": "Ready",
                "actions": ["send": true, "cancel": false, "reply": false, "steer": false],
            ] as [String: Any],
        ]
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
