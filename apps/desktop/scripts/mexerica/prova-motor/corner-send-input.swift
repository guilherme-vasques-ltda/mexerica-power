import CoreGraphics
import Foundation

let arguments = CommandLine.arguments
if arguments.count == 4, arguments[1] == "click",
   let x = Double(arguments[2]), let y = Double(arguments[3]) {
    let point = CGPoint(x: x, y: y)
    let source = CGEventSource(stateID: .hidSystemState)
    for type: CGEventType in [.leftMouseDown, .leftMouseUp] {
        let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
        event?.setIntegerValueField(.mouseEventClickState, value: 1)
        event?.post(tap: .cghidEventTap)
    }
} else if arguments.count == 3, ["shortcut", "key"].contains(arguments[1]), let code = UInt16(arguments[2]) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        if arguments[1] == "shortcut" { event?.flags = [.maskCommand] }
        event?.post(tap: .cghidEventTap)
        usleep(50_000)
    }
} else {
    exit(2)
}
