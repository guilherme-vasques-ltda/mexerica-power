import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

let arguments = CommandLine.arguments
func attribute(_ node: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(node, name as CFString, &value) == .success ? value : nil
}
func find(_ node: AXUIElement, _ names: Set<String>, _ depth: Int) -> AXUIElement? {
    if let title = attribute(node, kAXTitleAttribute) as? String, names.contains(title) { return node }
    if depth == 0 { return nil }
    let children = attribute(node, kAXChildrenAttribute) as? [AXUIElement] ?? []
    return children.lazy.compactMap { find($0, names, depth - 1) }.first
}

if arguments.count == 4, arguments[1] == "click",
   let x = Double(arguments[2]), let y = Double(arguments[3]) {
    let point = CGPoint(x: x, y: y)
    let source = CGEventSource(stateID: .hidSystemState)
    for type: CGEventType in [.leftMouseDown, .leftMouseUp] {
        let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)
        event?.setIntegerValueField(.mouseEventClickState, value: 1)
        event?.post(tap: .cghidEventTap)
        usleep(50_000)
    }
} else if arguments.count == 3, ["shortcut", "key"].contains(arguments[1]), let code = UInt16(arguments[2]) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        if arguments[1] == "shortcut" { event?.flags = [.maskCommand] }
        event?.post(tap: .cghidEventTap)
        usleep(50_000)
    }
} else if arguments.count == 2, arguments[1] == "phrase" {
    for code: UInt16 in [31, 34, 49, 11, 34, 0] {
        for down in [true, false] {
            CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)?.post(tap: .cghidEventTap)
            usleep(50_000)
        }
    }
} else if arguments.count == 3, arguments[1] == "dock",
          let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first {
    let element = AXUIElementCreateApplication(dock.processIdentifier)
    guard let item = find(element, [arguments[2]], 6),
          AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else { exit(5) }
} else if arguments.count == 2, arguments[1] == "reload-menu",
          let app = NSWorkspace.shared.frontmostApplication,
          app.bundleIdentifier == "computer.mexerica.desktop" {
    let element = AXUIElementCreateApplication(app.processIdentifier)
    guard let raw = attribute(element, kAXMenuBarAttribute),
          CFGetTypeID(raw) == AXUIElementGetTypeID() else { exit(3) }
    let menu = unsafeBitCast(raw, to: AXUIElement.self)
    guard let item = find(menu, ["Recarregar", "Reload"], 4),
          AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else { exit(4) }
} else {
    exit(2)
}
