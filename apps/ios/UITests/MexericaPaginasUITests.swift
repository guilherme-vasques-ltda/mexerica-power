import CryptoKit
import XCTest

/// A Bot's page published, updated and shared from its card in the chat, and Settings → My pages, on the offline
/// fixture with made-up data. The pictures are written only when `NUPHOS_SHOTS` names their folder.
final class MexericaPaginasUITests: XCTestCase {
    private var app: XCUIApplication!
    private var requests: URL!
    private var language = "pt-BR"
    private let html = "<!doctype html><html><head><meta name='viewport' content='width=device-width'></head><body><h1>Cardápio de Natal</h1></body></html>"
    private let card = "/agent/mexerica-pages/bots/bot-trip/prototypes/cardapio"

    func testPublishAsksFirst() throws {
        try publish()
    }

    func testPublishInUrdu() throws {
        language = "ur"
        try publish()
    }

    private func publish() throws {
        try openCard(online: nil, refusal: "pages_storage_limit")
        let publish = item("mexerica-page-publish")
        XCTAssertTrue(publish.waitForExistence(timeout: 20), "The card has no Publish")
        XCTAssertFalse(item("mexerica-page-share").exists, "A page that is not online cannot be shared")
        shot("card")
        publish.tap()
        let confirm = item("mexerica-page-confirm")
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), "Nothing asks before publishing")
        XCTAssertTrue(sent().isEmpty, "Something went online unconfirmed")
        shot("card-publish")
        for attempt in 1...2 {
            confirm.tap()
            let alert = app.alerts.firstMatch
            XCTAssertTrue(alert.waitForExistence(timeout: 10), "The refusal is not told")
            if attempt == 1 { shot("card-refused") }
            alert.buttons.firstMatch.tap()
            XCTAssertTrue(confirm.waitForExistence(timeout: 5), "The question closed before a new try")
        }
        let bodies = sent()
        XCTAssertEqual(bodies.count, 2)
        XCTAssertEqual(bodies.first?["requestId"] as? String, bodies.last?["requestId"] as? String, "A new try is another request")
        XCTAssertEqual(bodies.first?["version"] as? Int, 2)
    }

    func testAConflictClosesTheQuestion() throws {
        try openCard(online: page("cardapio", "Cardápio de Natal", "link", shows: 1, latest: 2), refusal: "pages_conflict")
        XCTAssertTrue(item("mexerica-page-share").waitForExistence(timeout: 20), "A page online cannot be shared")
        shot("card-outdated")
        item("mexerica-page-publish").tap()
        let confirm = item("mexerica-page-confirm")
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), "Nothing asks before updating")
        shot("card-update")
        confirm.tap()
        XCTAssertTrue(item("mexerica-page-problem").waitForExistence(timeout: 10), "The card does not say the page changed")
        XCTAssertFalse(confirm.exists, "The old question is still open")
        XCTAssertEqual((sent().first?["replaces"] as? [String: Any])?["id"] as? String, "p-cardapio")
        shot("card-changed")
    }

    func testThePublishedPageIsShared() throws {
        try openCard(online: page("cardapio", "Cardápio de Natal", "private", shows: 2, latest: 2))
        let share = item("mexerica-page-share")
        XCTAssertTrue(share.waitForExistence(timeout: 20), "A page online cannot be shared")
        XCTAssertFalse(item("mexerica-page-publish").exists, "There is nothing new to publish")
        shot("card-published")
        share.tap()
        XCTAssertTrue(item("mexerica-pages-access-link").waitForExistence(timeout: 10), "Share does not say who can open it")
        shot("card-share")
    }

    func testMyPages() throws {
        try openMyPages([page("cardapio", "Cardápio de Natal", "link", shows: 1, latest: 2),
                         page("orcamento-festa", "Orçamento da festa", "private", shows: 1, latest: 1)])
        XCTAssertTrue(item("mexerica-page-p-cardapio").waitForExistence(timeout: 15), "The pages are not listed")
        shot("list")
    }

    func testMyPagesInUrdu() throws {
        language = "ur"
        try testMyPages()
    }

    func testMyPagesWithNothingOnline() throws {
        try openMyPages([])
        XCTAssertTrue(item("mexerica-pages-empty").waitForExistence(timeout: 15), "The empty list says nothing")
        shot("empty")
    }

    func testMyPagesThatFailed() throws {
        try openMyPages(nil)
        XCTAssertTrue(app.buttons["Tentar de novo"].waitForExistence(timeout: 15), "The failure offers no new try")
        shot("error")
    }

    private func page(_ slug: String, _ title: String, _ visibility: String, shows: Int, latest: Int) -> [String: Any] {
        ["id": "p-\(slug)", "slug": slug, "url": "https://\(slug).mexerica.page/", "title": title, "visibility": visibility, "version": 1, "shows": shows,
         "updatedAt": "2026-12-20T12:56:00.000Z", "origin": ["latest": latest] as [String: Any]]
    }

    private func openCard(online: [String: Any]?, refusal: String = "") throws {
        let sha256 = SHA256.hash(data: Data(html.utf8)).map { String(format: "%02x", $0) }.joined()
        try launch([
            "GET /agent/bots/bot-trip/mexerica-storage/prototypes/cardapio": (200, ["versions": [["version": 2, "sha256": sha256] as [String: Any]]]),
            "GET \(card)": (200, ["used": 3, "limit": 10, "page": online ?? NSNull()] as [String: Any]),
            "GET \(card)/versions/2/check": (200, ["missing": ["https://fotos.example/natal.png", "live_data"], "tooLarge": false] as [String: Any]),
            "POST \(card)": (409, ["error": ["code": refusal, "message": refusal]]),
        ])
        let row = app.staticTexts["Trip planner"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "The chat is not listed")
        row.tap()
    }

    private func openMyPages(_ pages: [[String: Any]]?) throws {
        let list: [String: Any] = ["used": 3, "limit": 10, "renewsAt": "2027-01-01T03:00:00.000Z", "pages": pages ?? []]
        try launch(["GET /agent/mexerica-pages": pages == nil ? (503, [:]) : (200, list)])
        app.openSettings("pages")
    }

    private func launch(_ answers: [String: (Int, Any)]) throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/tool-card-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        for (route, answer) in answers { responses[route] = ["status": answer.0, "body": answer.1] as [String: Any] }
        responses["GET /agent/mexerica-storage/capabilities"] = ["status": 200, "body": ["botStorage": true, "botPages": true, "botPagesAssemble": true]] as [String: Any]
        let bot = "GET /agent/conversations/bot-trip"
        var conversation = try XCTUnwrap(responses[bot] as? [String: Any])
        var body = try XCTUnwrap(conversation["body"] as? [String: Any])
        let made: [String: Any] = ["artifactId": "cardapio", "title": "Cardápio de Natal", "kind": "html"]
        body["messages"] = [["id": "a1", "role": "assistant", "createdAt": "2026-11-08T09:39:00.000Z", "parts": [
            ["type": "tool-render_artifact", "toolCallId": "t-art", "state": "output-available", "completedAt": 1_794_131_730_000.0,
             "input": made.merging(["content": html]) { $1 }, "output": made.merging(["drive": ["botId": "bot-trip"]]) { $1 }] as [String: Any],
        ]] as [String: Any]]
        conversation["body"] = body
        responses[bot] = conversation

        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appending(path: "responses.json")
        try JSONSerialization.data(withJSONObject: responses).write(to: file)
        requests = folder.appending(path: "requests.jsonl")
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", language == "ur" ? "ur_PK" : "pt_BR", "-preview-home", "-preview-no-push",
                               "-no-animations", "-page", "chats", "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.launch()
    }

    /// What the app asked to put online.
    private func sent() -> [[String: Any]] {
        ((try? String(contentsOf: requests, encoding: .utf8)) ?? "").split(separator: "\n").compactMap { line in
            let entry = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any]
            return entry?["request"] as? String == "POST \(card)" ? entry?["body"] as? [String: Any] : nil
        }
    }

    private func item(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }

    private var style: String { ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro" }

    private func shot(_ name: String) {
        guard let folder = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else { return }
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(filePath: folder).appending(path: "\(name)-\(language)-\(style).png"))
    }
}
