import XCTest

/// The "Save a secret to the Vault" card (MEP-529): an agent's request for one secret, marked for
/// the Vault, is sealed on the phone for the computer the Bot runs on. Only ciphertext reaches the
/// server and only the secret's name reaches the chat. Offline fixture; nothing leaves the simulator.
final class MexericaVaultSecretCardUITests: XCTestCase {
    private let secret = "boat-preview-value-0123456789"
    private var responses: URL!
    private var sent: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/vault-secret-responses.json")
        responses = FileManager.default.temporaryDirectory.appending(path: "vault-card-\(UUID().uuidString).json")
        try FileManager.default.copyItem(at: fixture, to: responses)
        sent = FileManager.default.temporaryDirectory.appending(path: "vault-card-sent-\(UUID().uuidString).jsonl")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: responses)
        try? FileManager.default.removeItem(at: sent)
    }

    func testANewSecretIsSealedForTheBotsComputerAndOnlyItsNameIsSent() throws {
        let app = launch()
        XCTAssertTrue(app.staticTexts["Save a secret to the Vault"].waitForExistence(timeout: 15), "The Vault card did not appear")
        XCTAssertTrue(app.staticTexts["Who can use it: you, and Bots on Preview Mac."].waitForExistence(timeout: 10), "It does not name the Bot's computer")
        XCTAssertTrue(app.staticTexts["Never shown in the chat or to the AI."].exists)
        XCTAssertFalse(app.staticTexts["Secret needed: "].exists, "The file card is drawn too")
        let save = app.buttons["vaultSecret.save"]
        XCTAssertEqual(save.label, "Save")
        XCTAssertFalse(save.isEnabled, "An empty value can be saved")

        let field = app.secureTextFields["vaultSecret.value"]
        field.tap()
        field.typeText(secret)
        XCTAssertTrue(save.isEnabled, "A typed value cannot be saved")
        XCTAssertFalse(app.staticTexts[secret].exists, "The masked value is shown")
        capture("vault-card-typed")

        save.tap()
        XCTAssertTrue(saved(app, "Saved to the Vault.").waitForExistence(timeout: 10), "The card did not become its saved line")
        capture("vault-card-saved")

        let lines = try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").map(String.init)
        XCTAssertFalse(lines.contains { $0.contains(secret) }, "The value left the phone in the clear")
        let put = try XCTUnwrap(lines.compactMap(Self.request).first { $0.0 == "PUT /vault/items/BOAT_API_KEY" }?.1, "Nothing was stored")
        XCTAssertNotNil(put["ciphertext"] as? String)
        XCTAssertTrue(put["updatedAt"] is NSNull, "A new item claims to replace one")
        let keys = try XCTUnwrap(put["keys"] as? [[String: Any]])
        XCTAssertEqual(keys.compactMap { $0["deviceId"] as? String }, ["vault-mac"], "Not wrapped for the Bot's computer alone")
        XCTAssertTrue(lines.compactMap(Self.request).contains { $0.0.hasSuffix("/decisions/ask-key/resolve") }, "The request was not closed")
    }

    func testANameTheVaultHoldsIsReplacedOnItsDevices() throws {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: responses)) as? [String: Any])
        fixture["GET /vault/items"] = ["status": 200, "body": ["items": [
            ["name": "BOAT_API_KEY", "updatedAt": "2026-12-02T12:00:00.000Z", "deviceIds": ["vault-mac", "vault-phone"]],
        ]]]
        try JSONSerialization.data(withJSONObject: fixture).write(to: responses)
        let app = launch(language: ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])

        XCTAssertTrue(app.staticTexts["Guardar segredo no Cofre"].waitForExistence(timeout: 15), "The card does not speak the app's language")
        XCTAssertTrue(app.staticTexts["Já existe um segredo com este nome; salvar substitui o valor em todos os dispositivos dele."]
            .waitForExistence(timeout: 10), "No warning that the name exists")
        XCTAssertEqual(app.buttons["vaultSecret.save"].label, "Substituir")
        let field = app.secureTextFields["vaultSecret.value"]
        field.tap()
        field.typeText(secret)
        capture("vault-card-replace-pt-BR")

        app.buttons["vaultSecret.save"].tap()
        XCTAssertTrue(saved(app, "Salvo no Cofre.").waitForExistence(timeout: 10))
        let lines = try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").map(String.init)
        let put = try XCTUnwrap(lines.compactMap(Self.request).first { $0.0 == "PUT /vault/items/BOAT_API_KEY" }?.1)
        XCTAssertEqual(put["updatedAt"] as? String, "2026-12-02T12:00:00.000Z", "It does not replace the version it read")
        let keys = try XCTUnwrap(put["keys"] as? [[String: Any]])
        XCTAssertEqual(Set(keys.compactMap { $0["deviceId"] as? String }), ["vault-mac", "vault-phone"], "The item lost its devices")
    }

    func testAnOlderServerKeepsTheFileCard() throws {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: responses)) as? [String: Any])
        let text = String(decoding: try JSONSerialization.data(withJSONObject: fixture), as: UTF8.self)
            .replacingOccurrences(of: #","secretDestination":"vault""#, with: "")
            .replacingOccurrences(of: #""secretDestination":"vault","#, with: "")
        fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        XCTAssertFalse(text.contains("secretDestination"))
        try JSONSerialization.data(withJSONObject: fixture).write(to: responses)
        let app = launch()

        XCTAssertTrue(app.buttons["Send securely"].waitForExistence(timeout: 15), "The file card did not appear")
        XCTAssertFalse(app.staticTexts["Save a secret to the Vault"].exists, "An unmarked card saves to the Vault")
    }

    /// The fixture's devices share one key; this iPhone is "vault-phone", and it confirmed that key (MEP-658).
    private static let fixtureKey = "KfEKSDv4ory6uq1oyRHiabWkgKrj856gju07QfOcJEo="
    private var trusted: [[String: String]] = [
        ["id": "vault-mac", "publicKey": fixtureKey], ["id": "vault-phone", "publicKey": fixtureKey],
    ]

    func testAComputerNotConfirmedOnThisPhoneGetsNothingAndThePersonIsToldWhatToDo() throws {
        trusted = []
        let app = launch()
        XCTAssertTrue(app.staticTexts["Save a secret to the Vault"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["vaultSecret.confirmFirst"].waitForExistence(timeout: 10), "It does not say to confirm the computer")
        let field = app.secureTextFields["vaultSecret.value"]
        field.tap()
        field.typeText(secret)
        XCTAssertFalse(app.buttons["vaultSecret.save"].isEnabled, "It can save for a computer nobody confirmed here")
        capture("vault-card-confirm-first")
        let lines = (try? String(contentsOf: sent, encoding: .utf8))?.split(separator: "\n").map(String.init) ?? []
        XCTAssertFalse(lines.contains { $0.contains("PUT /vault/items") }, "Something was stored")
        XCTAssertFalse(lines.contains { $0.contains("/resolve") }, "The request was closed")
    }

    func testASwappedComputerKeyGetsNothing() throws {
        var fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: responses)) as? [String: Any])
        var entry = try XCTUnwrap(fixture["GET /vault/devices"] as? [String: Any])
        var body = try XCTUnwrap(entry["body"] as? [String: Any])
        var devices = try XCTUnwrap(body["devices"] as? [[String: Any]])
        for index in devices.indices where devices[index]["id"] as? String == "vault-mac" {
            devices[index]["publicKey"] = "AAEKSDv4ory6uq1oyRHiabWkgKrj856gju07QfOcJEo="
        }
        body["devices"] = devices
        entry["body"] = body
        fixture["GET /vault/devices"] = entry
        try JSONSerialization.data(withJSONObject: fixture).write(to: responses)
        let app = launch()
        XCTAssertTrue(app.staticTexts["vaultSecret.confirmFirst"].waitForExistence(timeout: 15), "A swapped key is trusted")
        XCTAssertFalse(app.buttons["vaultSecret.save"].isEnabled)
    }

    private func launch(language: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = [
            "-preview-home", "-preview-no-push",
            "-open-links", "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/vault-secret",
        ] + language
        let seeded = try! JSONSerialization.data(withJSONObject: ["deviceId": "vault-phone", "publicKey": Self.fixtureKey, "trusted": trusted])
        app.launchEnvironment = [
            "NUPHOS_PREVIEW_RESPONSES": responses.path, "NUPHOS_PREVIEW_REQUESTS": sent.path,
            "NUPHOS_PREVIEW_VAULT_TRUST": String(decoding: seeded, as: UTF8.self),
        ]
        app.launch()
        return app
    }

    /// The saved line names the secret before what happened, so it is found by its end.
    private func saved(_ app: XCUIApplication, _ text: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label ENDSWITH %@", text)).firstMatch
    }

    private static func request(_ line: String) -> (String, [String: Any])? {
        guard let object = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
              let key = object["request"] as? String, let body = object["body"] as? [String: Any] else { return nil }
        return (key, body)
    }

    /// Attached to the test's result; also written to `VAULT_CARD_SHOTS` when that names a folder.
    private func capture(_ name: String) {
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let folder = ProcessInfo.processInfo.environment["VAULT_CARD_SHOTS"] {
            try? screenshot.pngRepresentation.write(to: URL(filePath: folder).appending(path: "\(name).png"))
        }
    }
}
