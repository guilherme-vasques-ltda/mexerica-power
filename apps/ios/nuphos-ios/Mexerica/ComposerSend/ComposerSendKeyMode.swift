enum ComposerSendKeyMode: String {
    case enterToSend = "enter-to-send"
    case enterForNewline = "enter-for-newline"

    static let storageKey = "mexerica.composerSendKey"

    static func read(_ rawValue: String?) -> Self {
        rawValue.flatMap(Self.init(rawValue:)) ?? .enterToSend
    }

    var queuesInsteadOfSteering: Bool { self == .enterForNewline }
}
