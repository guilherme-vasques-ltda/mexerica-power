import XCTest

/// "Connect my storage" and "Upload file" in a Bot's files (MEP-1270), from fixtures with made-up data: the Files sheet
/// offers the upload where the person can write, "Connect my storage" opens a page (not a sheet) with the form, and a
/// connected bucket shows its service's logo, its bucket and only the end of its key, with Change and Disconnect. Each service is a
/// card with its logo and who it is good for; the chosen one shows three steps and the guide, which opens in Safari, and
/// where each value is in the service's panel stays closed under "Where do I find this?" until the person opens it.
final class MyStorageUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let services: [[String: Any]] = [
        ["id": "r2", "label": "Cloudflare R2", "endpoint": "required"],
        ["id": "aws", "label": "Amazon S3", "endpoint": "none"],
        ["id": "b2", "label": "Backblaze B2", "endpoint": "required"],
        ["id": "bunny", "label": "Bunny Storage", "endpoint": "required", "testing": true],
        ["id": "mamute", "label": "Mamute Cloud", "endpoint": "required"],
        ["id": "s3", "label": "S3", "endpoint": "required"],
    ]
    private static let connection: [String: Any] = [
        "id": "c1", "service": "r2", "bucket": "fotos-da-familia", "region": "auto",
        "endpoint": "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", "accessKeyIdTail": "7Q2K", "state": "ok",
        "createdAt": "2026-12-19T10:00:00.000Z", "updatedAt": "2026-12-19T10:00:00.000Z",
    ]

    func testFilesOfferTheUploadAndTheFormIsAPage() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] { try filesAndForm(style) }
    }

    private func filesAndForm(_ style: String) throws {
        let app = try launch(connected: false, style: style)
        XCTAssertTrue(item("mexerica-files-usage", in: app).waitForExistence(timeout: 15), "Files did not load")
        let upload = item("mexerica-files-upload", in: app)
        reach(upload, in: app)
        shot("files-upload-\(style)")

        let connect = connectLink(in: app)
        pullBelowBar(connect, in: app)
        connect.tap()
        XCTAssertTrue(item("mexerica-my-storage-service-r2", in: app).waitForExistence(timeout: 10), "The page lists no services")
        XCTAssertFalse(item("mexerica-my-storage-service-s3", in: app).exists, "The generic S3 entry is shown")
        XCTAssertTrue(app.navigationBars.buttons.firstMatch.exists, "The page has no Back: it is not a pushed page")
        let intro = item("mexerica-my-storage-intro", in: app)
        XCTAssertTrue(intro.exists, "The page has no introduction")
        XCTAssertTrue(intro.label.contains("Os arquivos novos dos seus Agentes vão para um espaço de armazenamento seu.")
                      && intro.label.contains("Você paga direto ao serviço."), "The introduction is not the short one: \(intro.label)")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Preço baixo por GB")).firstMatch.exists,
                      "A card does not say who the service is good for")
        shot("my-storage-cards-\(style)")
        let mamute = item("mexerica-my-storage-service-mamute", in: app)
        reach(mamute, in: app)
        mamute.tap()
        XCTAssertTrue(mamute.isSelected, "The chosen card is not marked as chosen")
        XCTAssertTrue(app.staticTexts["Como conectar o Mamute Cloud"].waitForExistence(timeout: 5), "The steps have no title")
        for step in 1...3 {
            let row = item("mexerica-my-storage-step-\(step)", in: app)
            for _ in 0..<4 where !row.exists { app.swipeUp() }
            XCTAssertTrue(row.exists, "Step \(step) is missing")
        }
        XCTAssertFalse(item("mexerica-my-storage-step-4", in: app).exists, "There are more than three steps")
        let guide = item("mexerica-my-storage-guide", in: app)
        reach(guide, in: app)
        XCTAssertEqual(guide.label, "Como conseguir as chaves")
        shot("my-storage-form-\(style)")
        let bucket = app.textFields.firstMatch
        reach(bucket, in: app)
        XCTAssertEqual(bucket.placeholderValue, "Exemplo: team-files", "The bucket has no example")
        let help = app.staticTexts["No painel da Mamute Cloud, abra Object Storage e copie o nome do espaço (“bucket”)."]
        XCTAssertFalse(help.exists, "Where to find the bucket is open before the person asks")
        let whereToFind = app.buttons["Onde acho isso?"].firstMatch
        reach(whereToFind, in: app)
        whereToFind.tap()
        XCTAssertTrue(help.waitForExistence(timeout: 5), "Where to find the bucket does not open")
        shot("my-storage-where-\(style)")
        whereToFind.tap()
        bucket.tap()
        bucket.typeText("fotos-da-familia\n")
        let save = item("mexerica-my-storage-save", in: app)
        reach(save, in: app)
        XCTAssertFalse(save.isEnabled, "Saving is offered without the keys")
        guard style == "Light" else { return }
        pullBelowBar(guide, in: app)
        guide.tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 15), "The guide does not open in Safari")
        app.activate()
    }

    func testAConnectedBucketShowsChangeAndDisconnect() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] { try connected(style) }
    }

    private func connected(_ style: String) throws {
        let app = try launch(connected: true, style: style)
        let connect = connectLink(in: app)
        XCTAssertTrue(connect.waitForExistence(timeout: 15))
        reach(connect, in: app)
        connect.tap()
        let change = item("mexerica-my-storage-change", in: app)
        XCTAssertTrue(change.waitForExistence(timeout: 10), "A connected bucket has no Change")
        XCTAssertTrue(item("mexerica-my-storage-disconnect", in: app).exists, "A connected bucket has no Disconnect")
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "7Q2K")).firstMatch.exists, "The key's end is not shown")
        XCTAssertTrue(item("mexerica-my-storage-connected", in: app).exists, "The connected card is missing")
        shot("my-storage-connected-\(style)")
        item("mexerica-my-storage-disconnect", in: app).tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5), "Disconnect does not ask first")
        let cancel = app.alerts.firstMatch.buttons["Cancelar"]
        XCTAssertTrue(cancel.waitForExistence(timeout: 5))
        cancel.tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForNonExistence(timeout: 5), "Cancel does not close the question")
        change.tap()
        XCTAssertTrue(item("mexerica-my-storage-service-r2", in: app).waitForExistence(timeout: 5), "Change does not open the form")
        let bucket = app.textFields.firstMatch
        for _ in 0..<6 where !bucket.exists { app.swipeUp() }
        XCTAssertTrue(bucket.exists, "The form has no bucket field")
        XCTAssertEqual(bucket.value as? String, "fotos-da-familia", "Change does not keep the bucket")
    }

    /// The section's own identifier covers its rows, so the link is found by its words.
    private func connectLink(in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label IN %@", ["Conectar meu armazenamento", "Trocar"])).firstMatch
    }

    private func item(_ id: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func reach(_ element: XCUIElement, in app: XCUIApplication) {
        let screen = app.windows.firstMatch.frame.insetBy(dx: 0, dy: 60)
        for _ in 0..<6 where !(element.exists && element.isHittable && screen.contains(element.frame)) { app.swipeUp() }
        XCTAssertTrue(element.isHittable, "\(element) cannot be reached")
    }

    /// Partly under the navigation bar an element still counts as hittable, and the tap goes to the bar.
    private func pullBelowBar(_ element: XCUIElement, in app: XCUIApplication) {
        let barEnd = app.navigationBars.allElementsBoundByIndex.map(\.frame.maxY).max() ?? 0
        for _ in 0..<6 where !(element.isHittable && element.frame.minY > barEnd) { app.swipeDown(velocity: .slow) }
    }

    private func launch(connected: Bool, style: String) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-header-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        func ok(_ body: Any) -> [String: Any] { ["status": 200, "body": body] }
        let file: (String, String, Int) -> [String: Any] = { id, name, size in
            ["id": id, "folder": "recebidos", "name": name, "size": size, "state": "ready",
             "createdAt": "2026-12-18T10:00:00.000Z", "updatedAt": "2026-12-18T10:00:00.000Z"]
        }
        responses["GET /agent/mexerica-storage/capabilities"] = ok(["botStorage": true, "botStorageMove": true, "botStorageS3": true])
        for bot in ["bot-trip", "chat-bot-trip"] {
            let root = "/agent/bots/\(bot)/mexerica-storage"
            responses["GET \(root)/usage"] = ok(["bytes": 2_400_000, "folders": ["recebidos": ["bytes": 2_400_000, "files": 2]],
                                                 "trash": ["bytes": 0, "files": 0]])
            responses["GET \(root)/deletions"] = ok(["deletions": []])
            responses["GET \(root)/files"] = ok(["files": [], "folders": [], "canWrite": true])
            responses["GET \(root)/files?folder=recebidos"] = ok(["files": [file("f1", "roteiro-lisboa.pdf", 400_000),
                                                                         file("f2", "praia.jpg", 2_000_000)],
                                                               "folders": [], "canWrite": true])
        }
        let teamRoot = "/agent/teams/\(Self.team)/mexerica-storage"
        responses["GET \(teamRoot)/moves"] = ok(["moves": []])
        responses["GET \(teamRoot)/connection"] = ok(["connection": connected ? Self.connection as Any : NSNull(), "services": Self.services])
        responses["DELETE \(teamRoot)/connection"] = ok(["ok": true])
        let live = URL.temporaryDirectory.appending(path: "my-storage-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        XCUIDevice.shared.appearance = style == "Dark" ? .dark : .light
        addTeardownBlock { XCUIDevice.shared.appearance = .light }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-no-animations", "-page", "chats",
                               "-mexerica.appearance", style.lowercased(), "-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let row = app.staticTexts["Trip planner"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 15), "The Bots page does not list the Bot")
        row.tap()
        let capsule = app.buttons["bot-details-entry"]
        XCTAssertTrue(capsule.waitForExistence(timeout: 15), "The chat has no Bot capsule")
        capsule.tap()
        let files = item("mexerica-files-entry", in: app)
        XCTAssertTrue(files.waitForExistence(timeout: 15), "Bot details has no Files")
        reach(files, in: app)
        files.tap()
        return app
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
