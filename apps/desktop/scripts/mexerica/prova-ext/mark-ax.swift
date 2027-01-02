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
      app.bundleIdentifier == "com.google.Chrome" else { exit(2) }
let application = AXUIElementCreateApplication(app.processIdentifier)
if CommandLine.arguments[1] == "--enable" {
    AXUIElementSetAttributeValue(application, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    exit(0)
}
guard let raw = attribute(application, kAXFocusedWindowAttribute),
      CFGetTypeID(raw) == AXUIElementGetTypeID() else { exit(2) }
let marker = CommandLine.arguments[1]
let window = unsafeBitCast(raw, to: AXUIElement.self)
var pending: [(AXUIElement, Bool)] = [(window, false)]
var visited = 0
var hits = 0
var areas = 0
var banner = false
var heading = false
while visited < 2000, let (node, inside) = pending.popLast() {
    visited += 1
    let area = (attribute(node, kAXRoleAttribute) as? String) == "AXWebArea"
    if area { areas += 1 }
    let web = inside || area
    if web {
        let labels = [kAXTitleAttribute, kAXValueAttribute, kAXDescriptionAttribute]
            .compactMap { attribute(node, $0) as? String }
        if labels.contains(marker) { hits += 1 }
        if labels.contains("Mexerica is controlling this tab") { banner = true }
        if labels.contains("Uma página de teste") { heading = true }
    }
    let children = attribute(node, kAXChildrenAttribute) as? [AXUIElement] ?? []
    pending.append(contentsOf: children.map { ($0, web) })
}
guard pending.isEmpty else { exit(3) }
print("{\"hits\":\(hits),\"areas\":\(areas),\"banner\":\(banner),\"heading\":\(heading)}")
