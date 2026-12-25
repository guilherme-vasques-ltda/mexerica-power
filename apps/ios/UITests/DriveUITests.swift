import XCTest

/// The personal and team Drive (MEP-1833), from fixtures with made-up data: it opens from the shortcuts, shows folders, documents
/// and files, an empty folder, a file's menu and, to someone who only reads, nothing that changes it.
final class DriveUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"

    func testThePersonalDriveShowsFoldersDocumentsAndActions() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] { try personal(style) }
    }

    private func personal(_ style: String) throws {
        let app = try launch(style: style)
        XCTAssertTrue(app.staticTexts["Plano da loja"].waitForExistence(timeout: 15), "The Drive lists no document")
        XCTAssertTrue(item("mexerica-drive-new-document", in: app).exists, "There is no New document")
        XCTAssertTrue(item("mexerica-folders-new", in: app).exists, "There is no New folder")
        XCTAssertFalse(app.staticTexts["Metas da equipe"].exists, "A team document is in the personal Drive")
        shot("drive-personal-\(style)")

        let menu = item("mexerica-files-menu", in: app)
        reach(menu, in: app)
        menu.tap()
        XCTAssertTrue(app.buttons["Renomear"].waitForExistence(timeout: 5), "A file's menu has no Rename")
        shot("drive-file-menu-\(style)")
        app.buttons["Mover para a lixeira"].firstMatch.tap()
        XCTAssertTrue(item("mexerica-folders-confirm", in: app).waitForExistence(timeout: 5), "The trash does not ask first")
        shot("drive-trash-\(style)")
        app.buttons["Cancelar"].firstMatch.tap()

        let folder = app.buttons["Documentos"].firstMatch
        for _ in 0..<4 where !folder.isHittable { app.swipeDown() }
        folder.tap()
        XCTAssertTrue(item("mexerica-drive-empty", in: app).waitForExistence(timeout: 10), "An empty folder says nothing")
        shot("drive-empty-\(style)")
        item("mexerica-drive-up", in: app).tap()

        let document = app.staticTexts["Plano da loja"].firstMatch
        XCTAssertTrue(document.waitForExistence(timeout: 10))
        document.tap()
        let edit = item("mexerica-drive-edit", in: app)
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "The document has no Edit")
        shot("drive-document-\(style)")
        edit.tap()
        XCTAssertTrue(item("mexerica-drive-write-title", in: app).waitForExistence(timeout: 5), "The document cannot be written")
        XCTAssertFalse(item("mexerica-drive-save", in: app).isEnabled, "Save is offered with nothing changed")
        shot("drive-edit-\(style)")
    }

    func testAConflictStaysInSightAndDiscardAsksFirst() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] {
            let app = try launch(style: style, conflict: true)
            let document = app.staticTexts["Plano da loja"].firstMatch
            XCTAssertTrue(document.waitForExistence(timeout: 15))
            document.tap()
            let edit = item("mexerica-drive-edit", in: app)
            XCTAssertTrue(edit.waitForExistence(timeout: 10))
            edit.tap()
            let title = item("mexerica-drive-write-title", in: app)
            XCTAssertTrue(title.waitForExistence(timeout: 5))
            title.tap()
            title.typeText(" 2027")
            for _ in 0..<3 { app.swipeUp() }
            item("mexerica-drive-save", in: app).tap()
            let mine = item("mexerica-drive-save-mine", in: app)
            XCTAssertTrue(mine.waitForExistence(timeout: 10), "The conflict offers no way to keep what was written")
            XCTAssertTrue(mine.isHittable, "Save my version is out of sight in a long document")
            shot("drive-conflict-\(style)")
            item("mexerica-drive-discard-mine", in: app).tap()
            XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5), "Discard does not ask first")
            shot("drive-conflict-discard-\(style)")
            app.alerts.buttons["Continuar editando"].firstMatch.tap()
            XCTAssertTrue(mine.waitForExistence(timeout: 5), "What was written is gone")
        }
    }

    func testSomeoneWhoOnlyReadsTheTeamDriveChangesNothing() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] {
            let app = try launch(style: style)
            let team = item("mexerica-drive-team", in: app)
            XCTAssertTrue(team.waitForExistence(timeout: 15))
            team.tap()
            XCTAssertTrue(app.staticTexts["Metas da equipe"].waitForExistence(timeout: 10), "The team Drive lists no document")
            for id in ["mexerica-drive-new-document", "mexerica-folders-new", "mexerica-files-upload"] {
                XCTAssertFalse(item(id, in: app).exists, "\(id) is shown to someone who only reads")
            }
            shot("drive-read-only-\(style)")
        }
    }

    private func item(_ id: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func reach(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<6 where !(element.exists && element.isHittable) { app.swipeUp() }
        XCTAssertTrue(element.isHittable, "\(element) cannot be reached")
    }

    private func launch(style: String, conflict: Bool = false) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-header-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        func ok(_ body: Any) -> [String: Any] { ["status": 200, "body": body] }
        func document(_ id: String, _ title: String, scope: String, edits: Bool) -> [String: Any] {
            ["id": id, "title": title, "folder": "", "scope": scope, "ownerId": edits ? "507f1f77bcf86cd799439011" : "bia", "version": 3,
             "updatedAt": "2026-12-20T10:00:00.000Z", "template": false, "archived": false, "canEdit": edits, "canManage": edits, "canPublish": false]
        }
        let file: [String: Any] = ["id": "f1", "folder": "", "name": "contrato.pdf", "size": 48_213, "state": "ready",
                                   "createdAt": "2026-12-20T10:00:00.000Z", "updatedAt": "2026-12-20T10:00:00.000Z"]
        let folders = ["Documentos", "Imagens", "Planilhas"]
        responses["GET /agent/mexerica-storage/capabilities"] =
            ok(["botStorage": true, "botStorageShared": true, "botStorageDocuments": true, "driveFolders": true])
        let root = "/agent/teams/\(Self.team)"
        responses["GET \(root)/personal/mexerica-storage/files?folder="] = ok(["files": [file], "folders": folders, "canWrite": true])
        responses["GET \(root)/personal/mexerica-storage/files?folder=Documentos"] = ok(["files": [], "folders": [], "canWrite": true])
        responses["GET \(root)/mexerica-storage/files?folder="] = ok(["files": [file], "folders": folders, "canWrite": false])
        let plan = document("d1", "Plano da loja", scope: "personal", edits: true)
        responses["GET \(root)/drive/documents"] = ok([plan, document("d2", "Metas da equipe", scope: "team", edits: false)])
        responses["GET \(root)/drive/documents/d1"] =
            ok(plan.merging(["sequence": 7, "content": "# Plano\n\nAbrir a loja em **março**.\n\n- Escolher o ponto\n- Contratar"
                + (conflict ? String(repeating: "\n\nMais um passo do plano da loja.", count: 60) : "")]) { $1 })
        if conflict {
            responses["PATCH \(root)/drive/documents/d1"] = ["status": 409, "body": ["error": ["code": "drive_version_conflict"]]]
        }
        let live = URL.temporaryDirectory.appending(path: "drive-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        XCUIDevice.shared.appearance = style == "Dark" ? .dark : .light
        addTeardownBlock { XCUIDevice.shared.appearance = .light }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-no-animations", "-page", "chats",
                               "-AppleInterfaceStyle", style, "-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        XCUIDevice.shared.appearance = style == "Dark" ? .dark : .light
        let shortcuts = app.buttons["home.shortcuts.button"]
        XCTAssertTrue(shortcuts.waitForExistence(timeout: 15), "The home has no shortcuts")
        shortcuts.tap()
        let drive = app.buttons["home.shortcut.drive"]
        XCTAssertTrue(drive.waitForExistence(timeout: 15), "The shortcuts have no Drive")
        drive.tap()
        return app
    }

    /// Keeps the picture and fails when it is not in the theme its name ends with.
    private func shot(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        guard let bitmap = screenshot.image.cgImage else { return XCTFail("No image for \(name)") }
        var samples = [UInt8](repeating: 0, count: 16 * 16)
        samples.withUnsafeMutableBytes { bytes in
            let context = CGContext(data: bytes.baseAddress, width: 16, height: 16, bitsPerComponent: 8,
                                    bytesPerRow: 16, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)
            context?.draw(bitmap, in: CGRect(x: 0, y: 0, width: 16, height: 16))
        }
        let dark = samples.filter { $0 < 128 }.count
        XCTAssertEqual(dark > samples.count / 2, name.hasSuffix("Dark"), "\(name) is not in its theme: \(dark) of \(samples.count) samples are dark")
    }
}
