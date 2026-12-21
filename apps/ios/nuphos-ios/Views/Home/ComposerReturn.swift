import SwiftUI

/// What Return on a hardware keyboard does in the composer, as in Messages on
/// iPad (#2154). The on-screen keyboard's Return never arrives as a key press:
/// it types a line break, as it always has.
enum ComposerReturn: Equatable {
    /// The draft is sent.
    case send
    /// The text view keeps the key: Shift-Return types a line break, and an
    /// input method that is still composing commits its candidate, so nothing
    /// typed is lost.
    case textView

    static func on(
        _ modifiers: EventModifiers, composing: Bool, mode: ComposerSendKeyMode = .enterToSend
    ) -> ComposerReturn {
        if composing || modifiers.contains(.shift) { return .textView }
        if mode == .enterToSend { return .send }
        return modifiers.intersection([.command, .control, .option]) == .command ? .send : .textView
    }
}
