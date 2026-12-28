// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// MEP-1285: "Tirar foto" in the composer's attachment menu, and a photo sent in a chat with the Bot's
/// answer, in Brazilian Portuguese, light and dark, on the offline fixture `mexerica-home-responses.json`.
/// Nothing here reaches a server. Skipped unless `NUPHOS_SHOTS` names the folder that receives them.
final class MexericaCameraCapturasUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let chat = "chat-financeiro"
    private var app: XCUIApplication!
    private var folder: URL!
    /// The Simulator's appearance, set by the script that runs this (\`simctl ui appearance\`): "claro" or "escuro".
    private var style = "claro"

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    }

    func testTakePhotoInTheAttachmentMenu() throws {
        try launch(["-focus-composer"])
        let attach = app.buttons["composer.attach"]
        XCTAssertTrue(attach.waitForExistence(timeout: 25))
        // The system keyboard's first-use tip covers the screen; it is not the app's.
        let tip = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Continue"]
        if tip.waitForExistence(timeout: 3) { tip.tap() }
        if app.buttons["Continuar"].exists { app.buttons["Continuar"].tap() }
        attach.tap()
        let take = app.buttons["Tirar foto"]
        shot("ios-menu-tirar-foto-\(style)", after: take)
        XCTAssertTrue(app.buttons["Fotos"].exists, "Photos left the attachment menu")
    }

    func testPhotoSentWithTheBotsAnswer() throws {
        try launch([])
        shot("ios-foto-com-resposta-\(style)", after: app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Foto.jpg")).firstMatch)
    }

    /// Opens the Financeiro chat on a copy of the fixture where Ana has just sent a photo and the Bot answered.
    private func launch(_ arguments: [String]) throws {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures")
        let live = fixtures.appending(path: "mexerica-camera-live.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "mexerica-home-responses.json"))) as? [String: Any])
        let key = "GET /agent/conversations/\(Self.chat)"
        var detail = try XCTUnwrap(responses[key] as? [String: Any])
        var body = try XCTUnwrap(detail["body"] as? [String: Any])
        let ana: [String: Any] = ["type": "user", "id": "507f1f77bcf86cd799439011", "displayName": "Ana Souza", "avatarURL": ""]
        let bot: [String: Any] = ["type": "agent", "id": "financeiro", "displayName": "Financeiro", "agentRuntime": "claude-code"]
        func post(_ id: String, _ minute: Int, _ sender: [String: Any], _ parts: [[String: Any]]) -> [String: Any] {
            let at = String(format: "2026-12-11T11:%02d:00.000Z", minute)
            return ["id": id, "role": "user", "parts": parts, "createdAt": at,
                    "metadata": ["version": 1, "sender": sender, "sentAt": at]]
        }
        var messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        messages += [
            post("foto", 50, ana, [["type": "transfer-upload", "groupId": "g-foto", "status": "ready",
                                    "files": [["fileName": "Foto.jpg", "size": 24243]]],
                                   ["type": "text", "text": "Quantos mg tem cada comprimido?"]]),
            post("foto-resposta", 51, bot, [["type": "text", "text":
                "Cada comprimido tem **10 mg** de biotina (10.000 mcg). O frasco vem com 60 comprimidos."]]),
        ]
        body["messages"] = messages
        body["messageCount"] = messages.count
        body["transcriptUpdatedAt"] = "2026-12-11T11:52:00.000Z"
        detail["body"] = body
        responses[key] = detail
        responses["GET /agent/conversations/\(Self.chat)/attachments/g-foto"] = [
            "status": 200,
            "body": ["groupId": "g-foto", "createdAt": "2026-12-11T11:50:00.000Z", "expiresAt": "2027-12-31T00:00:00.000Z",
                     "files": [["id": "f-foto", "fileName": "Foto.jpg", "contentType": "image/jpeg", "status": "ready",
                                "downloadUrl": "file://$FIXTURE_DIR/media/vitamina.jpg"]]],
        ]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations",
                               "-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/\(Self.chat)"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }

    /// Saves the screen once `element` shows; without it the screen is saved all the same, with what was on it.
    private func shot(_ name: String, after element: XCUIElement) {
        let shown = element.waitForExistence(timeout: 25)
        XCTAssertTrue(shown, "\(name): the screen did not show what it should")
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        if !shown { try? app.debugDescription.write(to: folder.appending(path: "\(name).txt"), atomically: true, encoding: .utf8) }
    }
}
