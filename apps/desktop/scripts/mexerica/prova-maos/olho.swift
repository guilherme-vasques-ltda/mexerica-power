// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
import Carbon
// Looks at an app from outside Skyberga: which app is in front, and what its windows hold.
func attr(_ i: AXUIElement, _ k: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(i, k as CFString, &v) == .success ? v : nil }
let args = CommandLine.arguments
if args[1] == "teclado" {
  let all = TISCreateInputSourceList(nil, true).takeRetainedValue() as! [TISInputSource]
  func id(_ s: TISInputSource) -> String { Unmanaged<CFString>.fromOpaque(TISGetInputSourceProperty(s, kTISPropertyInputSourceID)).takeUnretainedValue() as String }
  let br = all.filter { id($0).contains("Brazil") }
  print("teclados", br.map(id))
  if let s = br.first(where: { id($0).contains("ABNT2") }) ?? br.first { print(TISEnableInputSource(s), TISSelectInputSource(s)) }
  print("atual", id(TISCopyCurrentKeyboardLayoutInputSource().takeRetainedValue())); exit(0)
}
if args[1] == "esc" { for d in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: d)?.post(tap: .cghidEventTap) }; usleep(50000); exit(0) }
if args[1] == "frente" { print(NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? ""); exit(0) }
guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: args[2]).first else { print("[]"); exit(0) }
let root = AXUIElementCreateApplication(app.processIdentifier)
AXUIElementSetMessagingTimeout(root, 1)
if args[1] == "fecha" { for w in (attr(root, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { if let b = attr(w, kAXCloseButtonAttribute) { AXUIElementPerformAction(b as! AXUIElement, kAXPressAction as CFString) } }; exit(0) }
func press(_ i: AXUIElement, _ name: String) -> Bool {
  if attr(i, kAXRoleAttribute) as? String == "AXButton", attr(i, kAXTitleAttribute) as? String == name || attr(i, kAXDescriptionAttribute) as? String == name { return AXUIElementPerformAction(i, kAXPressAction as CFString) == .success }
  return ((attr(i, kAXChildrenAttribute) as? [AXUIElement]) ?? []).contains { press($0, name) }
}
if args[1] == "aperta" { print(((attr(root, kAXWindowsAttribute) as? [AXUIElement]) ?? []).contains { press($0, args[3]) }); exit(0) }
var out: [[String: Any]] = []
func text(_ v: CFTypeRef?) -> String? { if let s = v as? String { return String(s.prefix(300)) }; if let n = v as? NSNumber { return n.stringValue }; return nil }
func walk(_ i: AXUIElement, _ d: Int) {
  if out.count > 1500 || d > 30 { return }
  var n: [String: Any] = ["d": d]
  for (k, a) in [("role", kAXRoleAttribute), ("title", kAXTitleAttribute), ("desc", kAXDescriptionAttribute), ("value", kAXValueAttribute), ("sel", kAXSelectedAttribute), ("foc", kAXFocusedAttribute), ("seltext", kAXSelectedTextAttribute), ("id", kAXIdentifierAttribute)] { if let t = text(attr(i, a)), !t.isEmpty { n[k] = t } }
  var names: CFArray?
  if AXUIElementCopyActionNames(i, &names) == .success, let names = names as? [String], !names.isEmpty { n["act"] = names.map { String($0.prefix(24)) }.joined(separator: ",") }
  if let p = attr(i, kAXPositionAttribute), let s = attr(i, kAXSizeAttribute) { var o = CGPoint.zero; var z = CGSize.zero; AXValueGetValue(p as! AXValue, .cgPoint, &o); AXValueGetValue(s as! AXValue, .cgSize, &z); n["f"] = [Int(o.x), Int(o.y), Int(z.width), Int(z.height)] }
  out.append(n)
  for c in (attr(i, kAXChildrenAttribute) as? [AXUIElement]) ?? [] { walk(c, d + 1) }
}
if args[1] == "foco" { if let f = attr(root, kAXFocusedUIElementAttribute) { walk(f as! AXUIElement, 0) } }
else { for w in (attr(root, kAXWindowsAttribute) as? [AXUIElement]) ?? [] { walk(w, 0) } }
print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
