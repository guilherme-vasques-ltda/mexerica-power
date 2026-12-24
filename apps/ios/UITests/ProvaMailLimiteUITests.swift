import UIKit
import XCTest

/// Proof only (MEP-1812): a message at the drawing limit, and one byte past it, opened in the app on made-up data.
final class ProvaMailLimiteUITests: XCTestCase {
    private static let limit = 8_000_000
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var app: XCUIApplication!

    func testAtTheLimitItIsDrawn() throws {
        try open(bytes: Self.limit)
        let start = Date()
        let first = app.webViews.staticTexts["Primeira linha da mensagem"]
        XCTAssertTrue(first.waitForExistence(timeout: 90), "The message at the limit was not drawn")
        print("PROVA-MAIL desenhada em \(Date().timeIntervalSince(start)) s")
        XCTAssertFalse(app.staticTexts["mail-text"].exists, "It fell back to text")
        XCTAssertTrue(app.webViews.images.firstMatch.waitForExistence(timeout: 30), "The image inside it is missing")
        keep("mail-8000000-topo")
        let last = app.webViews.staticTexts["Fim da mensagem"]
        XCTAssertTrue(last.waitForExistence(timeout: 10), "Its end is missing")
        for _ in 0..<8 where !last.isHittable { app.webViews.firstMatch.swipeUp() }
        XCTAssertTrue(last.isHittable, "Its end cannot be reached")
        keep("mail-8000000-fim")
    }

    func testOneBytePastItIsText() throws {
        try open(bytes: Self.limit + 1)
        let text = app.staticTexts["mail-text"]
        XCTAssertTrue(text.waitForExistence(timeout: 90), "The message past the limit shows no text")
        XCTAssertEqual(text.label, "Texto simples da mensagem")
        XCTAssertFalse(app.webViews.firstMatch.exists, "It was drawn all the same")
        keep("mail-8000001-texto")
    }

    private func open(bytes: Int) throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let base = "GET /mexerica-mail/v1/\(Self.team)"
        let ana: [String: Any] = ["name": "Ana Souza", "address": "ana@example.com"], shop: [String: Any] = ["name": "Papelaria Central", "address": "vendas@example.com"]
        func answer(_ body: [String: Any]) -> [String: Any] { ["status": 200, "body": body] }
        all["\(base)/state"] = answer(["mail": ["version": 1, "providers": ["imap"], "features": [String]()], "active": true])
        all["\(base)/accounts"] = answer(["accounts": [["id": "acc1", "provider": "imap", "address": "ana@example.com", "displayName": "Ana", "color": "#B4530A", "status": "ok"]]])
        all["\(base)/accounts/acc1/folders"] = answer(["folders": [["path": "INBOX", "name": "INBOX", "role": "inbox", "unread": 1]]])
        all["\(base)/drafts"] = answer(["drafts": [[String: Any]]()])
        let row: [String: Any] = ["id": "m1", "accountId": "acc1", "from": [shop], "to": [ana], "subject": "Catálogo de dezembro", "date": "2026-12-23T09:00:00.000Z",
                                  "read": true, "starred": false, "answered": false, "hasAttachments": false]
        all["\(base)/accounts/acc1/messages"] = answer(["messages": [row], "nextCursor": NSNull()])
        var message = row
        message["cc"] = [Any](); message["replyTo"] = [Any](); message["attachments"] = [Any]()
        message["text"] = "Texto simples da mensagem"; message["blockedImages"] = 0; message["truncated"] = false
        message["html"] = try html(bytes: bytes)
        all["\(base)/accounts/acc1/messages/m1"] = answer(["message": message])
        let live = URL.temporaryDirectory.appending(path: "mail-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: all, options: [.withoutEscapingSlashes]).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza", "-preview-home", "-preview-no-push", "-no-animations", "-page", "chats",
                               "-AppleInterfaceStyle", ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] == "escuro" ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        XCTAssertTrue(app.accountEntry.waitForExistence(timeout: 60), "No way to the areas")
        app.accountEntry.tap()
        let mail = app.buttons["E-mail"].firstMatch
        XCTAssertTrue(mail.waitForExistence(timeout: 60), "E-mail is not offered")
        mail.tap()
        let first = app.descendants(matching: .any).matching(identifier: "mail-row").firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 60), "The message is not in the list")
        first.tap()
    }

    /// A real picture of noise, which does not compress, then text, filled to exactly the size asked.
    private func html(bytes: Int) throws -> String {
        let side = 1200
        var noise = [UInt8](repeating: 255, count: side * side * 4)
        for i in noise.indices where i % 4 != 3 { noise[i] = UInt8.random(in: 0...255) }
        let context = try XCTUnwrap(CGContext(data: &noise, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        let png = try XCTUnwrap(UIImage(cgImage: XCTUnwrap(context.makeImage())).pngData())
        let head = "<p>Primeira linha da mensagem</p><p><img alt=\"Foto do catálogo\" src=\"data:image/png;base64,\(png.base64EncodedString())\"></p>"
        let tail = "<p>Fim da mensagem</p>"
        let line = "<p>Papel, caneta e caderno para a loja.</p>"
        // Text takes a little; the rest is a comment, as mail programs leave behind.
        let middle = String(repeating: line, count: 15)
        let room = bytes - head.utf8.count - middle.utf8.count - tail.utf8.count - 7
        XCTAssertGreaterThan(room, 0, "The picture alone is past the limit")
        let html = head + middle + "<!--" + String(repeating: "a", count: room) + "-->" + tail
        XCTAssertEqual(html.utf8.count, bytes)
        print("PROVA-MAIL html \(html.utf8.count) bytes, imagem \(png.count) bytes")
        return html
    }

    private func keep(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
