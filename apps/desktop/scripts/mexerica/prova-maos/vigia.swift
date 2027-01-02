// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
// "cobre <bundle>": the window of that app fills the screen. "olha": tells each change of the app in
// front, of the top window, of the control with the focus there and of the pointer, until it is killed.
setbuf(stdout, nil)
func attr(_ i: AXUIElement, _ k: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(i, k as CFString, &v) == .success ? v : nil }
let args = CommandLine.arguments
if args[1] == "cobre" {
  guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: args[2]).first else { print("sem app"); exit(1) }
  let root = AXUIElementCreateApplication(app.processIdentifier)
  guard let w = (attr(root, kAXWindowsAttribute) as? [AXUIElement])?.first else { print("sem janela"); exit(1) }
  var o = CGPoint(x: 0, y: 25); var z = CGSize(width: NSScreen.main!.frame.width, height: NSScreen.main!.frame.height - 25)
  AXUIElementSetAttributeValue(w, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &o)!)
  AXUIElementSetAttributeValue(w, kAXSizeAttribute as CFString, AXValueCreate(.cgSize, &z)!)
  usleep(400000)
  let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as! [[String: Any]]
  for r in rows where r[kCGWindowLayer as String] as? Int == 0 { let b = r[kCGWindowBounds as String] as! [String: Any]; print(r[kCGWindowOwnerName as String] ?? "", b["X"]!, b["Y"]!, b["Width"]!, b["Height"]!, terminator: " ; ") }
  exit(0)
}
var last = ""
let began = Date()
Timer.scheduledTimer(withTimeInterval: 0.01, repeats: true) { _ in
  let app = NSWorkspace.shared.frontmostApplication
  let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  let top = rows.first { $0[kCGWindowLayer as String] as? Int == 0 }
  let system = AXUIElementCreateSystemWide()
  var owner: pid_t = 0
  if let f = attr(system, kAXFocusedUIElementAttribute) { AXUIElementGetPid(f as! AXUIElement, &owner) }
  let p = CGEvent(source: nil)!.location
  let now = "\(app?.bundleIdentifier ?? "-") janela=\(top?[kCGWindowOwnerName as String] ?? "-") foco=\(NSRunningApplication(processIdentifier: owner)?.bundleIdentifier ?? "-") ponteiro=\(Int(p.x)),\(Int(p.y))"
  if now != last { last = now; print(Int(Date().timeIntervalSince(began) * 1000), now) }
}
RunLoop.main.run()
