// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import Carbon
import CoreGraphics

private let modifierKeys: [(CGKeyCode, CGKeyCode, CGEventFlags)] = [
    (CGKeyCode(kVK_Command), CGKeyCode(kVK_RightCommand), .maskCommand),
    (CGKeyCode(kVK_Shift), CGKeyCode(kVK_RightShift), .maskShift),
    (CGKeyCode(kVK_Option), CGKeyCode(kVK_RightOption), .maskAlternate),
    (CGKeyCode(kVK_Control), CGKeyCode(kVK_RightControl), .maskControl),
]
private let mouseButtons: [(CGMouseButton, CGEventType)] = [
    (.left, .leftMouseUp), (.right, .rightMouseUp), (.center, .otherMouseUp),
]

private func syntheticKeyIsDown(_ key: CGKeyCode) -> Bool {
    CGEventSource.keyState(.combinedSessionState, key: key) &&
        !CGEventSource.keyState(.hidSystemState, key: key)
}

private func syntheticButtonIsDown(_ button: CGMouseButton) -> Bool {
    CGEventSource.buttonState(.combinedSessionState, button: button) &&
        !CGEventSource.buttonState(.hidSystemState, button: button)
}

// Called only after the direct driver is gone. Release inputs still down in the
// login session, preserving keys and buttons currently held by hardware.
private func releaseInput() -> Bool {
    guard !IsSecureEventInputEnabled(), CGPreflightPostEventAccess(),
          let source = CGEventSource(stateID: .combinedSessionState) else { return false }

    for (left, right, flag) in modifierKeys {
        for (key, partner) in [(left, right), (right, left)] where syntheticKeyIsDown(key) {
            guard let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false)
            else { return false }

            event.type = .flagsChanged
            event.flags = CGEventSource.flagsState(.combinedSessionState)
            if !CGEventSource.keyState(.combinedSessionState, key: partner) {
                event.flags.remove(flag)
            }
            if syntheticKeyIsDown(key) { event.post(tap: .cgSessionEventTap) }
        }
    }

    for (button, up) in mouseButtons where syntheticButtonIsDown(button) {
        guard let point = CGEvent(source: nil)?.location,
              let event = CGEvent(mouseEventSource: source, mouseType: up,
                                  mouseCursorPosition: point, mouseButton: button)
        else { return false }

        if syntheticButtonIsDown(button) { event.post(tap: .cgSessionEventTap) }
    }

    // Posting is asynchronous. A failed readback keeps the controller blocked.
    for _ in 0..<10 {
        if IsSecureEventInputEnabled() { return false }
        let keysDown = modifierKeys.contains { left, right, _ in
            syntheticKeyIsDown(left) || syntheticKeyIsDown(right)
        }
        let buttonsDown = mouseButtons.contains { button, _ in syntheticButtonIsDown(button) }
        if !keysDown && !buttonsDown { return true }
        Thread.sleep(forTimeInterval: 0.02)
    }
    return false
}

if CommandLine.arguments.dropFirst().first == "--release-input" {
    exit(releaseInput() ? 0 : 1)
}

// Apple requires permission prompting off the main thread. Keep its run loop alive
// while the worker waits for consent, rather than putting consent inside the 5s XPC handshake.
DispatchQueue.global().async {
    guard let service = NSRunningApplication.runningApplications(withBundleIdentifier: "com.openai.sky.CUAService").first else {
        fputs("Computer Use service is not running\n", stderr)
        exit(1)
    }
    let target = NSAppleEventDescriptor(processIdentifier: service.processIdentifier)
    let status = AEDeterminePermissionToAutomateTarget(target.aeDesc, 0x536b4375, 0x5870634e, true)
    if status != noErr {
        fputs("Computer Use automation permission was not granted (\(status))\n", stderr)
    }
    DispatchQueue.main.async { exit(status == noErr ? 0 : 1) }
}
RunLoop.main.run()
