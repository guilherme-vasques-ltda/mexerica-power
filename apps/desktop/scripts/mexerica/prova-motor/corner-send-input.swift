import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

let arguments = CommandLine.arguments
if arguments.count == 4, ["click", "probed-click"].contains(arguments[1]),
   let x = Double(arguments[2]), let y = Double(arguments[3]) {
    let point = CGPoint(x: x, y: y)
    if arguments[1] == "probed-click" {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        let hit = windows.lazy.compactMap { window -> [String: Any]? in
            guard let bounds = window[kCGWindowBounds as String] as? [String: Any],
                  let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary),
                  rect.contains(point),
                  let pid = window[kCGWindowOwnerPID as String] as? Int32,
                  let layer = window[kCGWindowLayer as String] as? Int,
                  (window[kCGWindowAlpha as String] as? Double ?? 1) > 0 else { return nil }
            let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
            var process = "other"
            if bundle == "computer.mexerica.desktop" { process = "mexerica" }
            if bundle == "com.apple.finder" { process = "finder" }
            return [
                "process": process, "layer": layer,
                "rect": [rect.minX, rect.minY, rect.width, rect.height],
            ]
        }.first
        let sample: [String: Any] = ["at": Int64(Date().timeIntervalSince1970 * 1_000), "point": [x, y], "top": hit.map { $0 as Any } ?? NSNull()]
        if let data = try? JSONSerialization.data(withJSONObject: sample) {
            print(String(decoding: data, as: UTF8.self))
        }
    }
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
} else if arguments.count == 2, arguments[1] == "reload-menu",
          let app = NSWorkspace.shared.frontmostApplication,
          app.bundleIdentifier == "computer.mexerica.desktop" {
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
    let element = AXUIElementCreateApplication(app.processIdentifier)
    guard let raw = attribute(element, kAXMenuBarAttribute),
          CFGetTypeID(raw) == AXUIElementGetTypeID() else { exit(3) }
    let menu = unsafeBitCast(raw, to: AXUIElement.self)
    guard let item = find(menu, ["Recarregar", "Reload"], 4),
          AXUIElementPerformAction(item, kAXPressAction as CFString) == .success else { exit(4) }
} else {
    exit(2)
}
