import XCTest

extension XCUIApplication {
    /// The way to the account and Settings: Areas on the iPhone's bottom bar, Account in the
    /// toolbar wherever that bar is not shown.
    var accountEntry: XCUIElement {
        buttons.matching(NSPredicate(format: "identifier == %@ OR label IN %@", "home.dock.areas", ["Account", "Conta"])).firstMatch
    }

    /// One of the home pages: "bots", "inbox" or "tasks", on the iPhone's bottom bar or, wherever
    /// that bar is not shown, on the system tab bar.
    func homeTab(_ id: String) -> XCUIElement {
        let item = buttons["home.dock.\(id)"]
        if !item.exists, tabBars.firstMatch.exists, let name = ["bots": "Bots", "inbox": "Inbox", "tasks": "Jobs"][id] {
            return tabBars.buttons[name]
        }
        return item
    }

    /// Computers & AI: in Areas on the iPhone, in the toolbar wherever the bottom bar is not shown.
    func openComputers() {
        let areas = buttons["home.dock.areas"]
        if areas.exists { areas.tap(); buttons["home.settings"].tap() }
        let computers = buttons["Computers & AI"].firstMatch
        XCTAssertTrue(computers.waitForExistence(timeout: 5), "No way to the computers")
        computers.tap()
    }

    /// Signs out from an account's options, not from the Areas page under Settings.
    func tapSignOut() {
        let all = buttons.matching(identifier: "Sign out")
        XCTAssertTrue(all.firstMatch.waitForExistence(timeout: 5), "No Sign out")
        let shown = all.allElementsBoundByIndex.first { $0.isHittable }
        XCTAssertNotNil(shown, "Sign out is not reachable")
        shown?.tap()
    }

    /// Opens Settings and, with `page`, the page behind that row ("notifications", "voice", "security"…).
    func openSettings(_ page: String? = nil) {
        XCTAssertTrue(accountEntry.waitForExistence(timeout: 25), "No way to the account")
        let areas = buttons["home.dock.areas"].exists
        accountEntry.tap()
        if areas { buttons["home.settings"].tap() }
        let settings = buttons.matching(NSPredicate(format: "label IN %@", ["Settings", "Ajustes", "ترتیبات"])).firstMatch
        if areas { buttons["areas.settings.app"].tap() }
        else if settings.waitForExistence(timeout: 5) { settings.tap() }
        XCTAssertTrue(textFields["settings.search"].waitForExistence(timeout: 15), "Settings did not open")
        guard let page else { return }
        let row = buttons[page == "vault" ? "profile-vault" : "settings.\(page)"]
        for _ in 0..<6 where !row.exists || !row.isHittable { swipeUp(velocity: .slow) }
        XCTAssertTrue(row.exists && row.isHittable, "No \(page) in Settings")
        row.tap()
    }
}
