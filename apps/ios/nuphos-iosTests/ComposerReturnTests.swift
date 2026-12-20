import SwiftUI
import Testing
@testable import nuphos_ios

enum ComposerReturnTests {
    @Test static func run() {
        expect(.on([], composing: false), .send, "Return")
        expect(.on(.shift, composing: false), .textView, "Shift-Return")
        // An input method's candidate is committed, never sent or dropped.
        expect(.on([], composing: true), .textView, "Return while composing")
        expect(.on(.shift, composing: true), .textView, "Shift-Return while composing")
        expect(.on(.capsLock, composing: false), .send, "Return with Caps Lock on")
        expect(.on(.numericPad, composing: false), .send, "Enter on the numeric keypad")
        expect(.on([.capsLock, .shift], composing: false), .textView, "Shift-Return with Caps Lock on")
        print("Composer Return passed")
    }

    @Test static func multilineMode() {
        let mode = ComposerSendKeyMode.enterForNewline
        expect(.on([], composing: false, mode: mode), .textView, "Return")
        expect(.on(.shift, composing: false, mode: mode), .textView, "Shift-Return")
        expect(.on(.command, composing: false, mode: mode), .send, "Command-Return")
        expect(.on([.command, .numericPad, .capsLock], composing: false, mode: mode), .send, "Command and keypad Enter")
        expect(.on([.command, .shift], composing: false, mode: mode), .textView, "Command-Shift-Return")
        expect(.on([.command, .option], composing: false, mode: mode), .textView, "Command-Option-Return")
        expect(.on([.command, .control], composing: false, mode: mode), .textView, "Command-Control-Return")
        expect(.on(.control, composing: false, mode: mode), .textView, "Control-Return")
        expect(.on(.command, composing: true, mode: mode), .textView, "Command-Return while composing")
        #expect(mode.queuesInsteadOfSteering)
        #expect(!ComposerSendKeyMode.enterToSend.queuesInsteadOfSteering)
        #expect(ComposerSendKeyMode.read(nil) == .enterToSend)
        #expect(ComposerSendKeyMode.read("unknown") == .enterToSend)
        #expect(ComposerSendKeyMode.read(mode.rawValue) == mode)
    }

    private static func expect(_ got: ComposerReturn, _ want: ComposerReturn, _ what: String) {
        #expect(got == want, "\(what): expected \(want), got \(got)")
    }
}
