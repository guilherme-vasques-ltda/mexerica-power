import AppKit
import ApplicationServices
// Bench only: which list of Finder takes a choice, in each view of a folder made for this.
func get(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
func settable(_ e: AXUIElement, _ n: String) -> Bool { var b = DarwinBoolean(false); return AXUIElementIsAttributeSettable(e, n as CFString, &b) == .success && b.boolValue }
let pid = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder")[0].processIdentifier
var stack = [AXUIElementCreateApplication(pid)], seen = 0
while let e = stack.popLast(), seen < 3000 {
    seen += 1
    let words = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute, "AXFilename"].compactMap { get(e, $0) as? String }
    if words.contains(where: { ["ação.txt", "zebra.txt", "Prova", "Documentos"].contains($0.precomposedStringWithCanonicalMapping) }) {
        var at: AXUIElement? = e, line = ""
        for _ in 0..<7 { guard let x = at else { break }
            var a: CFArray?; AXUIElementCopyActionNames(x, &a)
            line += " < \(get(x, kAXRoleAttribute) as? String ?? "?")[\(get(x, kAXSubroleAttribute) as? String ?? "") id=\(get(x, kAXIdentifierAttribute) as? String ?? "") url=\(get(x, kAXURLAttribute) != nil) acts=\((a as? [String] ?? []).joined(separator: ",")) rows=\(settable(x, kAXSelectedRowsAttribute)) kids=\(settable(x, kAXSelectedChildrenAttribute))]"
            let p = get(x, kAXParentAttribute); at = p == nil ? nil : (p as! AXUIElement) }
        print("SONDA", CommandLine.arguments.last ?? "", words[0], line)
    }
    if let kids = get(e, kAXChildrenAttribute) as? [AXUIElement] { stack.append(contentsOf: kids) }
}
