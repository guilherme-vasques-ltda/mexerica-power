import AppKit
import ApplicationServices
// Bench only: how a date or a time takes a new value, in the apps of Apple and in a page.
func a(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
func can(_ e: AXUIElement, _ n: String) -> Bool { var b = DarwinBoolean(false); return AXUIElementIsAttributeSettable(e, n as CFString, &b) == .success && b.boolValue }
func role(_ e: AXUIElement) -> String { a(e, kAXRoleAttribute) as? String ?? "?" }
func kids(_ e: AXUIElement) -> [AXUIElement] { a(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func box(_ e: AXUIElement) -> String { var p = CGPoint.zero, s = CGSize.zero; if let v = a(e, kAXPositionAttribute) { AXValueGetValue(v as! AXValue, .cgPoint, &p) }; if let v = a(e, kAXSizeAttribute) { AXValueGetValue(v as! AXValue, .cgSize, &s) }; return "\(Int(p.x)),\(Int(p.y)),\(Int(s.width)),\(Int(s.height))" }
func value(_ e: AXUIElement) -> String { guard let v = a(e, kAXValueAttribute) else { return "nil" }; return "\(CFCopyTypeIDDescription(CFGetTypeID(v)) as String? ?? "?")(\(v))" }
func line(_ e: AXUIElement) -> String {
  var n: CFArray?; AXUIElementCopyActionNames(e, &n)
  return "\(role(e))/\(a(e, kAXSubroleAttribute) ?? "-" as AnyObject)#\(a(e, "AXIdentifier") ?? "-" as AnyObject) t=[\(a(e, kAXTitleAttribute) ?? "" as AnyObject)|\(a(e, kAXDescriptionAttribute) ?? "" as AnyObject)] v=\(value(e)) grava=\(can(e, kAXValueAttribute)) foca=\(can(e, kAXFocusedAttribute)) foco=\(a(e, kAXFocusedAttribute) ?? "-" as AnyObject) min=\(a(e, kAXMinValueAttribute) ?? "-" as AnyObject) max=\(a(e, kAXMaxValueAttribute) ?? "-" as AnyObject) comp=\(a(e, "AXDateTimeComponents") ?? "-" as AnyObject) desc=\(a(e, kAXValueDescriptionAttribute) ?? "-" as AnyObject) \(box(e)) \((n as? [String] ?? []).joined(separator: "+"))"
}
let args = CommandLine.arguments
guard let run = NSRunningApplication.runningApplications(withBundleIdentifier: args[1]).first else { print("DATAS sem app"); exit(0) }
let app = AXUIElementCreateApplication(run.processIdentifier)
func dates() -> [AXUIElement] {
  var out: [AXUIElement] = [], q = kids(app), n = 0
  while !q.isEmpty && n < 6000 { let e = q.removeFirst(); n += 1; if ["AXDateTimeArea", "AXDateField", "AXTimeField"].contains(role(e)) { out.append(e) } else if role(e) != "AXMenuBar" { q.append(contentsOf: kids(e)) } }
  return out
}
func show(_ e: AXUIElement, _ k: Int) { print("DATAS", String(repeating: "  ", count: k), line(e)); for c in kids(e).prefix(12) { show(c, k + 1) } }
func key(_ text: String) {
  let s = CGEventSource(stateID: .privateState)
  let codes: [String: CGKeyCode] = ["right": 124, "tab": 48]
  for down in [true, false] {
    let e = CGEvent(keyboardEventSource: s, virtualKey: codes[text] ?? 0, keyDown: down)!
    if codes[text] == nil { let u = Array(text.utf16); u.withUnsafeBufferPointer { e.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress) } }
    e.postToPid(run.processIdentifier)
  }
}
func focused() -> AXUIElement? { a(app, kAXFocusedUIElementAttribute).map { $0 as! AXUIElement } }
func settle(_ e: AXUIElement, _ was: String) -> String { let t = Date(); while Date().timeIntervalSince(t) < 0.8 { if value(e) != was { return "\(Int(Date().timeIntervalSince(t) * 1000))ms" }; usleep(5000) }; return "nada" }
let list = dates()
switch args[2] {
case "mostra":
  print("DATAS quantas", list.count)
  for e in list { var n: CFArray?; AXUIElementCopyAttributeNames(e, &n); print("DATAS attrs", (n as? [String] ?? []).map { $0 + (can(e, $0) ? "*" : "") }.joined(separator: " ")); show(e, 0) }
case "grava":
  // A whole date at once, by the value of the field.
  for (i, e) in list.enumerated() {
    let was = value(e), base = a(e, kAXValueAttribute) as? Date ?? Date()
    let want = Calendar.current.date(byAdding: DateComponents(day: 47, hour: 2, minute: 15), to: base)!
    let r = AXUIElementSetAttributeValue(e, kAXValueAttribute as CFString, want as CFDate)
    print("DATAS grava", i, r.rawValue, settle(e, was), was, "=>", value(e), "quis", want)
  }
case "teclas":
  for (i, e) in list.enumerated() where i == Int(args[3]) ?? 0 {
    let was = value(e), f = AXUIElementSetAttributeValue(e, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    usleep(150_000)
    print("DATAS teclas", i, "foco", f.rawValue, focused().map(line) ?? "nil")
    for part in args.dropFirst(4) { if ["right", "tab"].contains(part) { key(part) } else { for d in part { key(String(d)) } }; usleep(120_000); print("DATAS   ", part, value(e), "|", focused().map { role($0) + " " + value($0) } ?? "nil") }
    print("DATAS teclas", i, was, "=>", settle(e, was), value(e))
  }
case "partes":
  for (i, e) in list.enumerated() where i == Int(args[3]) ?? 0 {
    var parts: [AXUIElement] = [], q = kids(e); while !q.isEmpty { let c = q.removeFirst(); if role(c) == "AXIncrementor" { parts.append(c) } else { q.append(contentsOf: kids(c)) } }
    let t = Date()
    for (p, text) in zip(parts, args.dropFirst(4)) {
      let was = value(p), f = AXUIElementSetAttributeValue(p, kAXFocusedAttribute as CFString, kCFBooleanTrue)
      var w = 0; while w < 60, focused().map({ CFEqual($0, p) }) != true { usleep(3000); w += 1 }
      for d in text { key(String(d)) }
      print("DATAS parte", text, "foco", f.rawValue, "esperou", w * 3, "ms", settle(p, was), value(p))
    }
    print("DATAS partes", i, Int(Date().timeIntervalSince(t) * 1000), "ms", value(e))
  }
case "arvore":
  // Everything in the front window that could be a date, with what holds it.
  var q = [(a(app, kAXFocusedWindowAttribute).map { $0 as! AXUIElement } ?? app, 0)], n = 0
  while !q.isEmpty && n < 1500 { let (e, k) = q.removeLast(); n += 1; if !["AXMenuBar"].contains(role(e)) { if !["AXGroup", "AXStaticText"].contains(role(e)) || a(e, kAXTitleAttribute) as? String != nil { print("ARVORE", String(repeating: " ", count: min(k, 20)), line(e).prefix(230)) }; for c in kids(e).reversed() { q.append((c, k + 1)) } } }
case "atributos":
  for e in list { print("DATAS campo", role(e), a(e, kAXTitleAttribute) ?? "-" as AnyObject); var n: CFArray?; AXUIElementCopyAttributeNames(e, &n); for k in n as? [String] ?? [] where !["AXParent", "AXChildren", "AXWindow", "AXTopLevelUIElement"].contains(k) { print("DATAS   ", k, can(e, k), String(describing: a(e, k) ?? "nil" as AnyObject).prefix(120)) }
    for p in kids(e).prefix(3) where role(p) == "AXIncrementor" { var n: CFArray?; AXUIElementCopyAttributeNames(p, &n); print("DATAS     parte", (n as? [String] ?? []).filter { $0.contains("Value") || $0.contains("Date") }.map { "\($0)=\(a(p, $0) ?? "nil" as AnyObject)\(can(p, $0) ? "*" : "")" }.joined(separator: " ")) } }
case "texto":
  // The value as a text, all at once.
  for (e, text) in zip(list, args.dropFirst(3)) { let was = value(e); let r = AXUIElementSetAttributeValue(e, kAXValueAttribute as CFString, text as CFString); print("DATAS texto", text, r.rawValue, settle(e, was), value(e)) }
default: break
}
