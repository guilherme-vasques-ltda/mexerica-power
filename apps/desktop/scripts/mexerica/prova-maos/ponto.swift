import AppKit
import ApplicationServices
func a(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
func f(_ e: AXUIElement) -> String { var p = CGPoint.zero, s = CGSize.zero; if let v = a(e, kAXPositionAttribute) { AXValueGetValue(v as! AXValue, .cgPoint, &p) }; if let v = a(e, kAXSizeAttribute) { AXValueGetValue(v as! AXValue, .cgSize, &s) }; return "\(Int(p.x)),\(Int(p.y)),\(Int(s.width)),\(Int(s.height))" }
func d(_ e: AXUIElement) -> String { var n: CFArray?; AXUIElementCopyActionNames(e, &n); return "\(a(e, kAXRoleAttribute) ?? "?" as AnyObject)/\(a(e, kAXSubroleAttribute) ?? "-" as AnyObject) [\(a(e, kAXTitleAttribute) ?? "" as AnyObject)|\(a(e, kAXDescriptionAttribute) ?? "" as AnyObject)] v=\(String(describing: a(e, kAXValueAttribute)).prefix(40)) \(f(e)) \((n as? [String] ?? []).joined(separator: "+"))" }
let args = CommandLine.arguments
if args[1] == "janelas" {
  for w in CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [] { print("JAN", w[kCGWindowOwnerName as String] ?? "", w[kCGWindowLayer as String] ?? "", w[kCGWindowName as String] ?? "", w[kCGWindowOwnerPID as String] ?? "", NSRunningApplication(processIdentifier: w[kCGWindowOwnerPID as String] as? pid_t ?? 0)?.bundleIdentifier ?? "", (w[kCGWindowBounds as String] as? [String: Any])?.values.map { "\($0)" }.joined(separator: ",") ?? "") }
  exit(0)
}
if args[1] == "tecla" {
  for (i, t) in args.dropFirst(2).enumerated() {
    if i > 0 { usleep(400_000) }
    let code = CGKeyCode(t) 
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: nil, virtualKey: code ?? 0, keyDown: down)!
      if code == nil { let u = Array(t.utf16); e.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u) }
      e.post(tap: .cghidEventTap); usleep(30_000)
    }
  }
  exit(0)
}
let app = AXUIElementCreateApplication(NSRunningApplication.runningApplications(withBundleIdentifier: args[1]).first!.processIdentifier)
if args[2] == "folhas" {
  if let w = a(app, kAXFocusedWindowAttribute) { var q = [(w as! AXUIElement, 0)]; var n = 0; while !q.isEmpty && n < 400 { let (e, k) = q.removeFirst(); n += 1; let r = a(e, kAXRoleAttribute) as? String ?? ""; if ["AXSheet", "AXPopover", "AXButton", "AXStaticText", "AXTextField"].contains(r) { print("FOLHA", k, d(e)) }; for c in a(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] { q.append((c, k + 1)) } } }
  exit(0)
}
func ident(_ e: AXUIElement) -> String { "\(a(e, kAXRoleAttribute) ?? "?" as AnyObject)/\(a(e, kAXSubroleAttribute) ?? "-" as AnyObject)#\(a(e, "AXIdentifier") ?? "-" as AnyObject) modal=\(a(e, "AXModal") ?? "-" as AnyObject)" }
if args[2] == "arvore" {
  print("FOCO", a(app, kAXFocusedUIElementAttribute).map { ident($0 as! AXUIElement) } ?? "nil")
  func anda(_ e: AXUIElement, _ k: Int, _ dentro: Bool) {
    let r = a(e, kAXRoleAttribute) as? String ?? "", aqui = dentro || r == "AXPopover" || r == "AXSheet"
    if aqui { print("N", String(repeating: " ", count: k), ident(e), d(e)) }
    if k < 14 { for c in a(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] { anda(c, k + 1, aqui) } }
  }
  for w in a(app, kAXWindowsAttribute) as? [AXUIElement] ?? [] { anda(w, 0, a(w, kAXSubroleAttribute) as? String == "AXDialog") }
  exit(0)
}
if args[2] == "cadeia" {
  print("JANELA", a(app, kAXFocusedWindowAttribute).map { ident($0 as! AXUIElement) } ?? "nil", "foco", a(app, kAXFocusedUIElementAttribute).map { ident($0 as! AXUIElement) } ?? "nil")
  for w in a(app, kAXWindowsAttribute) as? [AXUIElement] ?? [] {
    print("W", d(w), ident(w), "folhas", (a(w, "AXSheets") as? [AXUIElement] ?? []).count)
    var q = [(w, 0)]; var n = 0
    while !q.isEmpty && n < 600 { let (e, k) = q.removeFirst(); n += 1
      let r = a(e, kAXRoleAttribute) as? String ?? ""
      if r == "AXWebArea" { print("WEB", k) }
      let t = a(e, kAXTitleAttribute) as? String ?? "", v = a(e, kAXValueAttribute) as? String ?? ""
      if k > 0 && ((r == "AXButton" && !t.isEmpty && k > 1) || (r == "AXStaticText" && v.count > 12) || ["AXSheet", "AXPopover", "AXDialog"].contains(r)) {
        print("ITEM", k, ident(e), t, v); var c: AXUIElement? = e
        for _ in 0..<6 { guard let x = c, let p = a(x, kAXParentAttribute) else { break }; let pe = p as! AXUIElement; print("   pai", ident(pe), f(pe), "filhos", (a(pe, kAXChildrenAttribute) as? [AXUIElement] ?? []).map { a($0, kAXRoleAttribute) as? String ?? "?" }.joined(separator: " ").prefix(200)); c = pe }
      }
      for c in a(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] { q.append((c, k + 1)) } } }
  exit(0)
}
var hit: AXUIElement?
let s = AXUIElementCopyElementAtPosition(app, Float(args[2])!, Float(args[3])!, &hit)
print("PONTO", args[2], args[3], s.rawValue)
var c = hit
for i in 0..<6 { guard let e = c else { break }; print("  ", i, d(e)); if i < 2 { for (j, k) in (a(e, kAXChildrenAttribute) as? [AXUIElement] ?? []).prefix(14).enumerated() { print("      filho", j, d(k)) } }; let p = a(e, kAXParentAttribute); c = p == nil ? nil : (p as! AXUIElement) }
