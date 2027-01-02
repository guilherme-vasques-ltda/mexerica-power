import AppKit
import ApplicationServices

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else {
        return nil
    }
    return value
}

guard CommandLine.arguments.count == 2,
      let app = NSWorkspace.shared.frontmostApplication,
      app.bundleIdentifier == "com.google.Chrome",
      let raw = attribute(AXUIElementCreateApplication(app.processIdentifier), kAXFocusedWindowAttribute),
      CFGetTypeID(raw) == AXUIElementGetTypeID() else { exit(2) }
let marker = CommandLine.arguments[1]
let window = unsafeBitCast(raw, to: AXUIElement.self)
var pending: [(AXUIElement, Bool)] = [(window, false)]
var visited = 0
var hits = 0
while visited < 2000, let (node, inside) = pending.popLast() {
    visited += 1
    let web = inside || (attribute(node, kAXRoleAttribute) as? String) == "AXWebArea"
    if web && [kAXTitleAttribute, kAXValueAttribute, kAXDescriptionAttribute]
        .contains(where: { attribute(node, $0) as? String == marker }) { hits += 1 }
    let children = attribute(node, kAXChildrenAttribute) as? [AXUIElement] ?? []
    pending.append(contentsOf: children.map { ($0, web) })
}
guard pending.isEmpty else { exit(3) }
print(hits)
