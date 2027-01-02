// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
// menus <bundle> <lista | AXPress | AXPick | tecla> [menu > item]: one item of a covered app, and whether
// that app came to the front by itself in the two seconds after it.
setbuf(stdout, nil)
func attr(_ i: AXUIElement, _ k: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(i, k as CFString, &v) == .success ? v : nil }
func kids(_ i: AXUIElement) -> [AXUIElement] { attr(i, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func title(_ i: AXUIElement) -> String { attr(i, kAXTitleAttribute) as? String ?? "" }
let args = CommandLine.arguments
guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: args[1]).first else { print("sem app"); exit(1) }
let root = AXUIElementCreateApplication(app.processIdentifier)
AXUIElementSetMessagingTimeout(root, 1)
guard let bar = attr(root, kAXMenuBarAttribute) else { print("sem barra"); exit(1) }
let menus = Array(kids(bar as! AXUIElement).dropFirst())
if args[2] == "lista" {
  for m in menus { print(title(m), "::", kids(m).flatMap(kids).filter { !title($0).isEmpty }.map { "\(title($0))[\((attr($0, kAXEnabledAttribute) as? Bool) == true ? "sim" : "NAO")]" }.joined(separator: " ; ")) }
  exit(0)
}
let names = args[3].components(separatedBy: " > ")
guard let item = menus.filter({ title($0) == names[0] }).flatMap(kids).flatMap(kids).first(where: { title($0) == names[1] }) else { print("sem item"); exit(1) }
var acts: CFArray?
AXUIElementCopyActionNames(item, &acts)
let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "-"
let began = Date()
var answer = "?"
let char = attr(item, kAXMenuItemCmdCharAttribute) as? String, mods = attr(item, kAXMenuItemCmdModifiersAttribute) as? Int
DispatchQueue.global().async {
  if args[2] == "tecla" {
    guard let char, let mods, mods & 8 == 0 else { answer = "sem atalho"; return }
    var flags: CGEventFlags = .maskCommand
    if mods & 1 != 0 { flags.insert(.maskShift) }; if mods & 2 != 0 { flags.insert(.maskAlternate) }; if mods & 4 != 0 { flags.insert(.maskControl) }
    let codes: [String: CGKeyCode] = ["N": 45, "C": 8, "1": 18, "2": 19, "3": 20, "T": 17]
    guard let code = codes[char.uppercased()] else { answer = "sem codigo " + char; return }
    for down in [true, false] { let e = CGEvent(keyboardEventSource: CGEventSource(stateID: .privateState), virtualKey: code, keyDown: down)!; e.flags = flags; e.postToPid(app.processIdentifier) }
    answer = "enviada"
  } else { answer = String(AXUIElementPerformAction(item, args[2] as CFString).rawValue) }
}
var seen: [String] = []
var last = front
while Date().timeIntervalSince(began) < 2 {
  RunLoop.main.run(until: Date().addingTimeInterval(0.005))
  let now = NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "-"
  if now != last { seen.append("\(Int(Date().timeIntervalSince(began) * 1000))ms \(now)"); last = now }
}
print(args[1], args[2], args[3], "| ligado", attr(item, kAXEnabledAttribute) as? Bool ?? false, "| acoes", acts as? [String] ?? [], "| atalho", char ?? "-", mods ?? -1, "| resposta", answer, "| frente antes", front, "| mudou", seen)
