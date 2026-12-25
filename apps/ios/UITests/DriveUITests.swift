import XCTest

/// The personal and team Drive (MEP-1833), from fixtures with made-up data: it opens from the shortcuts, shows folders, documents
/// and files, an empty folder, a file's menu and, to someone who only reads, nothing that changes it.
final class DriveUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let user = "507f1f77bcf86cd799439011"

    func testThePersonalDriveShowsFoldersDocumentsAndActions() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] { try personal(style) }
    }

    private func personal(_ style: String) throws {
        let app = try launch(style: style)
        XCTAssertTrue(app.buttons["Plano da loja"].waitForExistence(timeout: 15), "The Drive lists no document")
        XCTAssertTrue(item("mexerica-drive-new-document", in: app).exists, "There is no New document")
        XCTAssertTrue(item("mexerica-folders-new", in: app).exists, "There is no New folder")
        XCTAssertFalse(app.buttons["Metas da equipe"].exists, "A team document is in the personal Drive")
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

        let document = app.buttons["Plano da loja"].firstMatch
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
            let document = app.buttons["Plano da loja"].firstMatch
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
            XCTAssertTrue(app.buttons["Metas da equipe"].waitForExistence(timeout: 10), "The team Drive lists no document")
            for id in ["mexerica-drive-new-document", "mexerica-folders-new", "mexerica-files-upload"] {
                XCTAssertFalse(item(id, in: app).exists, "\(id) is shown to someone who only reads")
            }
            shot("drive-read-only-\(style)")
        }
    }

    /// MEP-2204: the lock, what a locked folder offers, the list, details, sorting, moving two with one refused, and copying a link.
    func testTheLockedFoldersTheListDetailsAndMovingSeveral() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] {
            let app = try launch(style: style)
            let locked = app.buttons["Documentos"].firstMatch
            XCTAssertTrue(locked.waitForExistence(timeout: 15))
            XCTAssertTrue((locked.value as? String)?.contains("Pasta bloqueada") == true, "A starting folder shows no lock")
            shot("drive-grid-\(style)")
            menu(of: "Documentos", in: app).tap()
            XCTAssertTrue(app.buttons["Copiar link"].waitForExistence(timeout: 5), "A folder has no Copy link")
            for action in ["Renomear", "Mover", "Apagar"] { XCTAssertFalse(app.buttons[action].exists, "A locked folder offers \(action)") }
            shot("drive-locked-menu-\(style)")
            app.buttons["Copiar link"].tap()
            XCTAssertTrue(app.staticTexts["Link copiado"].waitForExistence(timeout: 5), "Copying says nothing")
            shot("drive-link-copied-\(style)")

            item("mexerica-drive-list", in: app).tap()
            XCTAssertTrue(app.buttons["Clientes"].waitForExistence(timeout: 5))
            shot("drive-list-\(style)")
            item("mexerica-drive-sort", in: app).tap()
            XCTAssertTrue(app.buttons["Nome (Z–A)"].waitForExistence(timeout: 5), "There is no order to choose")
            shot("drive-sort-\(style)")
            app.buttons["Nome (Z–A)"].tap()

            menu(of: "contrato.pdf", in: app).tap()
            app.buttons["Detalhes"].tap()
            XCTAssertTrue(app.staticTexts["Tamanho"].waitForExistence(timeout: 10), "The details have no size")
            shot("drive-details-\(style)")
            app.buttons["Fechar"].firstMatch.tap()

            item("mexerica-drive-select", in: app).tap()
            app.buttons["Clientes"].firstMatch.tap()
            app.buttons["contrato.pdf"].firstMatch.tap()
            XCTAssertTrue(app.staticTexts["2 selecionados"].waitForExistence(timeout: 5), "The selection is not counted")
            shot("drive-selection-\(style)")
            item("mexerica-drive-move-selected", in: app).tap()
            let destination = app.buttons["Imagens"].firstMatch
            XCTAssertTrue(destination.waitForExistence(timeout: 10))
            destination.tap()
            shot("drive-move-\(style)")
            item("mexerica-folders-confirm", in: app).tap()
            let failure = item("mexerica-drive-failure", in: app)
            XCTAssertTrue(failure.waitForExistence(timeout: 10), "A refused item is not named")
            XCTAssertTrue(failure.label.hasPrefix("Clientes:"), failure.label)
            XCTAssertTrue(app.staticTexts["1 selecionados"].exists, "Only what failed stays picked")
            shot("drive-move-partial-\(style)")
        }
    }

    func testAnInternalLinkOpensTheFileAndAnothersPersonalOneDoesNot() throws {
        continueAfterFailure = false
        for style in ["Light", "Dark"] {
            func link(owner: String) -> String {
                "https://web.mexerica.app/teams/\(Self.team)/drive/browse%3Alink%3A%5B%22personal%22%2C%22\(owner)%22%2Cnull%2C%22f1%22%5D"
            }
            let mine = try launch(style: style, link: link(owner: Self.user))
            XCTAssertTrue(mine.buttons["Baixar"].waitForExistence(timeout: 20), "The link opens no file")
            shot("drive-link-\(style)")
            let theirs = try launch(style: style, link: link(owner: "507f1f77bcf86cd799439099"))
            XCTAssertTrue(item("mexerica-drive-link-unavailable", in: theirs).waitForExistence(timeout: 20), "Someone else's link opens")
            shot("drive-link-unavailable-\(style)")
        }
    }

    private func menu(of name: String, in app: XCUIApplication) -> XCUIElement {
        let menu = app.buttons.matching(NSPredicate(format: "identifier IN %@ AND label ENDSWITH %@",
                                                    ["mexerica-item-menu", "mexerica-files-menu"], " " + name)).firstMatch
        reach(menu, in: app)
        return menu
    }

    private func item(_ id: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func reach(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<6 where !(element.exists && element.isHittable) { app.swipeUp() }
        XCTAssertTrue(element.isHittable, "\(element) cannot be reached")
    }

    private func launch(style: String, conflict: Bool = false, link: String? = nil) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-header-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        func ok(_ body: Any) -> [String: Any] { ["status": 200, "body": body] }
        func document(_ id: String, _ title: String, scope: String, edits: Bool) -> [String: Any] {
            ["id": id, "title": title, "folder": "", "scope": scope, "ownerId": edits ? Self.user : "bia", "version": 3,
             "updatedAt": "2026-12-20T10:00:00.000Z", "template": false, "archived": false, "canEdit": edits, "canManage": edits, "canPublish": false]
        }
        let file: [String: Any] = ["id": "f1", "folder": "", "name": "contrato.pdf", "size": 48_213, "state": "ready",
                                   "createdAt": "2026-12-20T10:00:00.000Z", "updatedAt": "2026-12-20T10:00:00.000Z"]
        let folders = ["Clientes", "Documentos", "Imagens", "Planilhas"]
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
        responses["GET \(root)/personal/mexerica-storage/files?folder=Imagens"] = ok(["files": [], "folders": [], "canWrite": true])
        responses["GET \(root)/personal/mexerica-storage/files/f1"] = ok(file)
        responses["PATCH \(root)/personal/mexerica-storage/files/f1"] = ok([:] as [String: Any])
        responses["PATCH \(root)/personal/mexerica-storage/folders"] = ["status": 403, "body": ["error": ["code": "storage_read_only"]]]
        if conflict {
            responses["PATCH \(root)/drive/documents/d1"] = ["status": 409, "body": ["error": ["code": "drive_version_conflict"]]]
        }
        let live = URL.temporaryDirectory.appending(path: "drive-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }

        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-no-animations", "-page", "chats",
                               "-mexerica.appearance", style.lowercased(), "-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"]
        if let link { app.launchArguments += ["-open-links", link] }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        if link != nil { return app }
        let shortcuts = app.buttons["home.shortcuts.button"]
        XCTAssertTrue(shortcuts.waitForExistence(timeout: 15), "The home has no shortcuts")
        shortcuts.tap()
        let drive = app.buttons["home.shortcut.drive"]
        XCTAssertTrue(drive.waitForExistence(timeout: 15), "The shortcuts have no Drive")
        drive.tap()
        // The choice between grid and list is remembered from one launch to the next.
        let grid = item("mexerica-drive-grid", in: app)
        XCTAssertTrue(grid.waitForExistence(timeout: 15), "There is no grid")
        grid.tap()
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
