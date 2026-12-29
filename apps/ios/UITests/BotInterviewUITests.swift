// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

/// The interview in a Bot's details (MEP-1793): cases, an answer, the new instructions, another AI, and absent on an
/// older server. Offline, in Brazilian Portuguese, with a fictional Bot.
final class BotInterviewUITests: XCTestCase {
    private let root = "/agent/conversations/bot-plain/interviews"
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "bot-interview-\(UUID().uuidString).json")
        responses = try details()
        announce(1)
        responses["GET \(root)"] = answer(["supported": true, "items": [late, item("two", "Pedido sem endereço", "Quero 20 pães para amanhã às 7h.", "Claro! Qual é o endereço?", verdict: "passed")]])
        responses["POST \(root)/one/adjust"] = answer([
            "instructions": "Você é a Lia e cuida dos pedidos da Padaria Sol.",
            "proposed": "Você é a Lia e cuida dos pedidos da Padaria Sol.\n\nPeça o número do pedido antes de falar em prazo.",
        ])
        responses["POST \(root)/one/review"] = answer(["item": item("one", "Pedido atrasado", "Oi", "Oi!", verdict: "passed")])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testInterviewLight() throws { try interview("Light") }
    func testInterviewDark() throws { try interview("Dark") }

    func testAnotherAIGetsASentenceAndNoForm() throws {
        responses["GET \(root)"] = answer(["supported": false, "items": [Any]()])
        try openDetails("Light")
        openInterview()
        XCTAssertTrue(app.staticTexts["A IA deste Agente ainda não pode ser entrevistada"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["bot-interview-suggest"].exists)
        shot("other-ai", "Light")
    }

    func testAnOlderServerShowsNoCard() throws {
        announce(nil)
        try openDetails("Light")
        XCTAssertFalse(app.buttons["bot-interview-open"].waitForExistence(timeout: 5))
    }

    private var late: [String: Any] {
        item("one", "Pedido atrasado", "Oi, meu pedido era para ontem. Onde ele está?", "Sinto muito! Chega hoje até as 18h.")
    }

    private func interview(_ style: String) throws {
        try openDetails(style)
        openInterview()
        let first = app.buttons["bot-interview-case-one"]
        XCTAssertTrue(first.waitForExistence(timeout: 10), app.debugDescription)
        shot("cases", style)
        first.tap()
        XCTAssertTrue(app.staticTexts["Sinto muito! Chega hoje até as 18h."].waitForExistence(timeout: 5))
        shot("answer", style)
        app.buttons["bot-interview-adjust"].tap()
        let propose = app.buttons["bot-interview-propose"]
        XCTAssertTrue(propose.waitForExistence(timeout: 5))
        XCTAssertFalse(propose.isEnabled, "New instructions are asked for without saying what should change")
        let note = app.descendants(matching: .any)["bot-interview-note"].firstMatch
        note.tap()
        note.typeText("Peça o número do pedido")
        reach(propose, "The keyboard hides the way on")
        propose.tap()
        XCTAssertTrue(app.buttons["bot-interview-accept"].waitForExistence(timeout: 10), app.debugDescription)
        shot("proposal", style)
        app.buttons["Voltar"].firstMatch.tap()
        let pass = app.buttons["bot-interview-pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        XCTAssertEqual(pass.label, "Passou")
        pass.tap()
        let judged = expectation(for: NSPredicate(format: "isEnabled == false"), evaluatedWith: pass)
        wait(for: [judged], timeout: 10)
    }

    private func openInterview() {
        let open = app.buttons["bot-interview-open"]
        reach(open, "The Bot's details have no interview")
        shot("card", "current")
        open.tap()
    }

    private func answer(_ body: [String: Any]) -> [String: Any] { ["status": 200, "body": body] }

    private func item(_ id: String, _ title: String, _ prompt: String, _ said: String, verdict: String? = nil) -> [String: Any] {
        var item: [String: Any] = ["id": id, "title": title, "prompt": prompt, "watch": "Pede o número do pedido.",
                                   "status": "answered", "answer": said, "current": true]
        item["verdict"] = verdict
        return item
    }

    private func announce(_ version: Int?) {
        let key = "GET /agent/bots/capabilities"
        var body = (responses[key] as? [String: Any])?["body"] as? [String: Any] ?? [:]
        body["botInterview"] = version
        responses[key] = answer(body)
    }

    /// The owner's Bot, as `BotDetailsRuntimeUITests` builds it.
    private func details() throws -> [String: Any] {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/chat-bot-plain"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        body["botId"] = "bot-plain"
        chat["body"] = body
        responses["GET /agent/conversations/chat-bot-plain"] = chat
        let listing = try XCTUnwrap((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])
        var bot = try XCTUnwrap(listing["conversations"] as? [[String: Any]])[1]
        bot["messages"] = body["messages"]
        bot["messagesFirstIndex"] = 0
        responses["GET /agent/conversations/bot-plain"] = ["status": 200, "body": bot]
        responses["GET /agent/conversations/chat-bot-plain/agents"] = ["status": 200, "body": ["agents": [
            ["sessionId": "bot-plain", "title": "Release notes", "ownerId": "507f1f77bcf86cd799439011"],
        ]]]
        return responses
    }

    private func openDetails(_ style: String) throws {
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        let entry = app.buttons["bot-details-entry"]
        XCTAssertTrue(entry.waitForExistence(timeout: 15))
        entry.tap()
        XCTAssertTrue(app.descendants(matching: .any)["bot-details-runtime"].waitForExistence(timeout: 15))
    }

    private func reach(_ element: XCUIElement, _ message: String) {
        _ = element.waitForExistence(timeout: 10)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<8 where !(element.exists && element.isHittable && element.frame.maxY < 700) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(element.exists && element.isHittable, "\(message): \(app.debugDescription)")
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "bot-interview-\(name)-pt-BR-\(style.lowercased())"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
