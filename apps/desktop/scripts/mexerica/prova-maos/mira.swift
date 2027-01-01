import AppKit
import ApplicationServices
// Bench only: what Finder answers at the middle of each item with this name.
func get(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
func box(_ e: AXUIElement) -> CGRect { var p = CGPoint.zero, s = CGSize.zero
    if let v = get(e, kAXPositionAttribute) { AXValueGetValue(v as! AXValue, .cgPoint, &p) }
    if let v = get(e, kAXSizeAttribute) { AXValueGetValue(v as! AXValue, .cgSize, &s) }
    return CGRect(origin: p, size: s) }
func chain(_ e: AXUIElement?) -> String { var at = e, line = ""
    for _ in 0..<8 { guard let x = at else { break }
        line += " < \(get(x, kAXRoleAttribute) as? String ?? "?")\(box(x))"
        let p = get(x, kAXParentAttribute); at = p == nil ? nil : (p as! AXUIElement) }
    return line }
let word = CommandLine.arguments[1].precomposedStringWithCanonicalMapping
let app = AXUIElementCreateApplication(NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder")[0].processIdentifier)
var stack = [app], seen = 0
while let e = stack.popLast(), seen < 4000 {
    seen += 1
    let words = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute, "AXFilename"].compactMap { (get(e, $0) as? String)?.precomposedStringWithCanonicalMapping }
    if words.contains(word) { let b = box(e)
        var hit: AXUIElement?, any: AXUIElement?
        AXUIElementCopyElementAtPosition(app, Float(b.midX), Float(b.midY), &hit)
        AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(b.midX), Float(b.midY), &any)
        print("MIRA item", chain(e)); print("MIRA   app", chain(hit)); print("MIRA   tela", chain(any)) }
    if let kids = get(e, kAXChildrenAttribute) as? [AXUIElement] { stack.append(contentsOf: kids) }
}
