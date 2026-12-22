import XCTest

extension XCUIApplication {
    /// The way to the account and Settings: Areas on the iPhone's bottom bar, Account in the
    /// toolbar wherever that bar is not shown.
    var accountEntry: XCUIElement {
        buttons.matching(NSPredicate(format: "identifier == %@ OR label IN %@", "home.dock.areas", ["Account", "Conta"])).firstMatch
    }

    /// Opens Settings and, with `page`, the page behind that row ("notifications", "voice", "security"…).
    func openSettings(_ page: String? = nil) {
        XCTAssertTrue(accountEntry.waitForExistence(timeout: 25), "No way to the account")
        accountEntry.tap()
        let settings = buttons.matching(NSPredicate(format: "label IN %@", ["Settings", "Ajustes"])).firstMatch
        if settings.waitForExistence(timeout: 5) { settings.tap() }
        XCTAssertTrue(textFields["settings.search"].waitForExistence(timeout: 15), "Settings did not open")
        guard let page else { return }
        let row = buttons[page == "vault" ? "profile-vault" : "settings.\(page)"]
        for _ in 0..<6 where !row.exists || !row.isHittable { swipeUp(velocity: .slow) }
        XCTAssertTrue(row.exists && row.isHittable, "No \(page) in Settings")
        row.tap()
    }
}
