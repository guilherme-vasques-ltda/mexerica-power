import AppKit
import ApplicationServices
// Bench only: who owns each item of a window of TextEdit, and what it takes.
func get(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
func settable(_ e: AXUIElement, _ n: String) -> Bool { var b = DarwinBoolean(false); return AXUIElementIsAttributeSettable(e, n as CFString, &b) == .success && b.boolValue }
func owner(_ e: AXUIElement) -> pid_t { var p: pid_t = 0; AXUIElementGetPid(e, &p); return p }
let word = CommandLine.arguments[1]
let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.TextEdit")[0].processIdentifier
func program(_ p: pid_t) -> String { var b = [CChar](repeating: 0, count: 4096); return proc_pidpath(p, &b, 4096) > 0 ? String(cString: b) : "?" }
var told = Set<pid_t>()
print("PAINEL app", app, "frente", NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "")
for w in (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []) where (w["kCGWindowLayer"] as? Int ?? 0) < 25 {
    print("PAINEL janela", w["kCGWindowNumber"] ?? "", w["kCGWindowOwnerPID"] ?? "", w["kCGWindowOwnerName"] ?? "", "camada", w["kCGWindowLayer"] ?? "", w["kCGWindowBounds"] ?? "")
}
var stack = [AXUIElementCreateApplication(app)], seen = 0
while let e = stack.popLast(), seen < 4000 {
    seen += 1
    let words = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute, "AXFilename"].compactMap { get(e, $0) as? String }
    let role = get(e, kAXRoleAttribute) as? String ?? "?"
    if words.contains(where: { $0.precomposedStringWithCanonicalMapping.contains(word) }) || role == "AXSheet" || role == "AXMenu" && (get(e, kAXVisibleChildrenAttribute) as? [AXUIElement])?.isEmpty == false && seen < 400 {
        var at: AXUIElement? = e, line = ""
        for _ in 0..<12 { guard let x = at else { break }
            if told.insert(owner(x)).inserted { print("PAINEL programa", owner(x), program(owner(x))) }
            var a: CFArray?; AXUIElementCopyActionNames(x, &a)
            line += " < \(get(x, kAXRoleAttribute) as? String ?? "?")[pid=\(owner(x)) \(get(x, kAXSubroleAttribute) as? String ?? "") id=\(get(x, kAXIdentifierAttribute) as? String ?? "") acts=\((a as? [String] ?? []).joined(separator: ",")) rows=\(settable(x, kAXSelectedRowsAttribute)) sel=\(settable(x, kAXSelectedAttribute)) kids=\(settable(x, kAXSelectedChildrenAttribute))]"
            let p = get(x, kAXParentAttribute); at = p == nil ? nil : (p as! AXUIElement) }
        print("PAINEL item", words.first ?? "", line)
    }
    if let kids = get(e, kAXChildrenAttribute) as? [AXUIElement] { stack.append(contentsOf: kids) }
}
