import Foundation

/// Why a text from outside looks like it carries an order for the Bot; the server decides, in Desktop's order and words.
enum OutsideSignal: String, CaseIterable, Sendable {
    case override
    case fakeRole = "fake_role"
    case secretRequest = "secret_request"
    case fakeMarkup = "fake_markup"
    case hiddenText = "hidden_text"
    case modelCheck = "model_check"

    var reason: String {
        switch self {
        case .override: String(localized: "Asks the Bot to ignore its instructions or to hide something from you")
        case .fakeRole: String(localized: "Tries to give the Bot another role")
        case .secretRequest: String(localized: "Asks for passwords, keys or the Bot's private instructions")
        case .fakeMarkup: String(localized: "Imitates internal messages of the app")
        case .hiddenText: String(localized: "Has text that people cannot see")
        case .modelCheck: String(localized: "An AI you turned on read it as an order")
        }
    }

    /// Empty when absent, malformed or only holding reasons this app does not know.
    static func read(_ value: JSONValue?) -> [OutsideSignal] {
        let sent = value?.arrayValue?.compactMap(\.stringValue) ?? []
        return allCases.filter { sent.contains($0.rawValue) }
    }

    static func json(_ signals: [OutsideSignal]) -> JSONValue { .array(signals.map { .string($0.rawValue) }) }
}
