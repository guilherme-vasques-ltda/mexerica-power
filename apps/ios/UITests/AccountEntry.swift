import XCTest

extension XCUIApplication {
    /// The way to the account and Settings: Areas on the iPhone's bottom bar, Account in the
    /// toolbar wherever that bar is not shown.
    var accountEntry: XCUIElement {
        buttons.matching(NSPredicate(format: "identifier == %@ OR label IN %@", "home.dock.areas", ["Account", "Conta"])).firstMatch
    }
}
