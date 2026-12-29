import XCTest

/// Trial only: the Tower on the answers of the server at 88324a9b, and one that has the feature.
final class EnsaioCompromissosUITests: XCTestCase {
    func testTheTowerWithTheServerInProduction() throws {
        continueAfterFailure = true
        let shots = try XCTUnwrap(ProcessInfo.processInfo.environment["NUPHOS_SHOTS"])
        let folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        let base = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let team = "64b5f1c2e4b0a1d2c3e4f5a6"
        let mail = "mexerica-mail/v1/\(team)"
        // Printed by the mail routes at 88324a9b.
        let off = #"{"error":{"code":"not_found","message":"Not found"}}"#
        func state(_ active: Bool, extra: String = "") -> String {
            #"{"mail":{"version":1,"providers":["imap"],"features":["forward","search"],"followUps":true\#(extra),"signIn":[]},"active":\#(active)}"#
        }
        let watch = #"{"items":[{"accountId":"a1","messageId":"m1","version":"v1","mode":"theirs","state":"scheduled","dueAt":"2026-12-30T12:00:00.000Z","timeZone":"America/Sao_Paulo","address":"fornecedor@example.com","nextAt":"2026-12-30T12:00:00.000Z"}],"emailNotices":true}"#
        let cases: [(name: String, status: Int, state: String, shown: Bool)] = [
            ("desligado", 404, off, false),
            ("ativo-88324a9b", 200, state(true), false),
            ("inativo-88324a9b", 200, state(false), false),
            ("controle-novo", 200, state(true, extra: #","managedFollowUps":true"#), true),
        ]
        for one in cases {
            try XCTContext.runActivity(named: "ENSAIO \(one.name)") { _ in
                var all = base
                func json(_ text: String) throws -> Any { try JSONSerialization.jsonObject(with: Data(text.utf8)) }
                all["GET /\(mail)/state"] = ["status": one.status, "body": try json(one.state)]
                if one.shown { all["POST /\(mail)/follow-ups"] = ["status": 200, "body": try json(watch)] }
                all["GET /teams/\(team)/berga/brief"] = ["status": 200, "body": try json(
                    #"{"items":[{"id":"n1","title":"Pedido 4820 parado","detail":"Falta conferir o endereço","answers":[]}],"later":[]}"#)]
                let live = URL.temporaryDirectory.appending(path: "ensaio-\(UUID()).json")
                let log = URL.temporaryDirectory.appending(path: "ensaio-\(UUID()).log")
                try JSONSerialization.data(withJSONObject: all).write(to: live)
                let app = XCUIApplication()
                app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                                       "-preview-home", "-preview-no-push", "-no-animations", "-preview-saved-account", "-page", "chats",
                                       "-mexerica.home.bar.order", "berga,bots,areas"]
                app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": log.path]
                app.launch()
                let tab = app.buttons["home.dock.berga"]
                XCTAssertTrue(tab.waitForExistence(timeout: 25))
                tab.tap()
                XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 10))
                app.swipeLeft()
                let expand = app.buttons["tower.expand"]
                XCTAssertTrue(expand.waitForExistence(timeout: 8))
                expand.tap()
                XCTAssertTrue(app.buttons["tower.refresh"].waitForExistence(timeout: 8))
                XCTAssertTrue(app.staticTexts["Pedido 4820 parado"].waitForExistence(timeout: 10), "\(one.name): the notices did not load")
                let title = app.staticTexts["Compromissos por e-mail"]
                XCTAssertEqual(title.waitForExistence(timeout: 6), one.shown, "\(one.name): the email part")
                XCTAssertFalse(app.staticTexts["Não foi possível carregar seus avisos."].exists, "\(one.name): an error is on screen")
                XCTAssertFalse(app.staticTexts["Nenhum compromisso por e-mail"].exists)
                if one.shown { XCTAssertTrue(app.staticTexts["fornecedor@example.com"].exists) }
                let sent = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
                XCTAssertEqual(sent.contains("follow-ups"), one.shown, "\(one.name): what was asked of the server")
                try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "compromissos-\(one.name).png"))
                app.terminate()
                try? FileManager.default.removeItem(at: live)
                try? FileManager.default.removeItem(at: log)
            }
        }
    }
}
