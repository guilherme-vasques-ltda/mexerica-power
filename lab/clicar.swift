import AppKit
import ApplicationServices
// Throwaway proof: presses a button of the bar from outside the window that draws it, the way an
// assistive tool does. A pointer made by another program is, rightly, not taken for the person's
// own mouse by the guard, so it cannot stand in for it. The button is looked for by its name, and it
// must be what is on top at its own place on the screen.
// Arguments: the pid of the bar, the name of the button, press|find, and where the page says it is.
let pid = pid_t(CommandLine.arguments[1])!
let wanted = CommandLine.arguments[2]
let only = CommandLine.arguments[3] == "find"
let said = CommandLine.arguments.count >= 6 ? CGPoint(x: Double(CommandLine.arguments[4])!, y: Double(CommandLine.arguments[5])!) : nil
func attr(_ item: AXUIElement, _ key: String) -> CFTypeRef? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(item, key as CFString, &value) == .success ? value : nil
}
func named(_ item: AXUIElement) -> Bool {
  attr(item, kAXRoleAttribute) as? String == "AXButton" &&
    [kAXTitleAttribute, kAXDescriptionAttribute].contains(where: { attr(item, $0) as? String == wanted })
}
func find(_ item: AXUIElement, _ depth: Int = 0) -> AXUIElement? {
  if depth > 40 { return nil }
  if named(item) { return item }
  for child in attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? [] {
    if let hit = find(child, depth + 1) { return hit }
  }
  return nil
}
func center(_ button: AXUIElement) -> CGPoint? {
  guard let place = attr(button, kAXPositionAttribute), let extent = attr(button, kAXSizeAttribute) else { return nil }
  var origin = CGPoint.zero
  var size = CGSize.zero
  AXValueGetValue(place as! AXValue, .cgPoint, &origin)
  AXValueGetValue(extent as! AXValue, .cgSize, &size)
  return size.width > 0 ? CGPoint(x: origin.x + size.width / 2, y: origin.y + size.height / 2) : nil
}
/// The named button that the screen has at a point, whoever owns it.
func top(_ point: CGPoint) -> (button: AXUIElement?, owner: pid_t) {
  var hit: AXUIElement?
  var owner: pid_t = 0
  guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(point.x), Float(point.y), &hit) == .success,
        var item = hit else { return (nil, 0) }
  AXUIElementGetPid(item, &owner)
  for _ in 0..<8 {
    if named(item) { return (item, owner) }
    guard let parent = attr(item, kAXParentAttribute) else { break }
    item = parent as! AXUIElement
  }
  return (nil, owner)
}
let app = AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(app, 2)
let from = Date()
var button: AXUIElement?
var at: CGPoint?
var enabled = false
var how = "in the window"
// The page gives its controls a moment after it is first asked, and Continue one to be allowed.
for _ in 0..<60 {
  button = nil
  for key in [kAXWindowsAttribute, kAXChildrenAttribute] where button == nil {
    for window in attr(app, key) as? [AXUIElement] ?? [] where button == nil { button = find(window) }
  }
  if button == nil, let said {
    button = top(said).button
    how = "at the place the page gave"
  }
  if let button, let place = center(button) {
    at = place
    enabled = attr(button, kAXEnabledAttribute) as? Bool ?? true
    if enabled || only { break }
  }
  usleep(50_000)
}
guard let button, let at else {
  print("missing")
  exit(2)
}
let there = top(at)
let onTop = there.button.flatMap(center).map { abs($0.x - at.x) < 2 && abs($0.y - at.y) < 2 } ?? false
let found = "\(how), at \(Int(at.x)) \(Int(at.y)), on top \(onTop) (pid there \(there.owner), bar \(pid)), enabled \(enabled), found in \(Int(Date().timeIntervalSince(from) * 1000)) ms"
if only {
  print("found " + found)
  exit(0)
}
guard enabled else {
  print("disabled " + found)
  exit(4)
}
let result = AXUIElementPerformAction(button, kAXPressAction as CFString)
print((result == .success ? "pressed " : "refused \(result.rawValue) ") + found)
exit(result == .success ? 0 : 5)
