// Bench only: what has the focus in an app, and two ways to give it back.
import AppKit
let pid = pid_t(CommandLine.arguments[1])!
let app = NSRunningApplication(processIdentifier: pid)!
if CommandLine.arguments.count > 2, CommandLine.arguments[2] == "ativa" { app.activate(options: [.activateAllWindows]); usleep(400_000); exit(0) }
if CommandLine.arguments.count > 4, CommandLine.arguments[2] == "clica" {
    let at = CGPoint(x: Double(CommandLine.arguments[3])!, y: Double(CommandLine.arguments[4])!)
    for kind in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
        CGEvent(mouseEventSource: nil, mouseType: kind, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cghidEventTap); usleep(40_000)
    }
    exit(0)
}
func get(_ item: AXUIElement, _ name: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(item, name as CFString, &v) == .success ? v : nil }
let ax = AXUIElementCreateApplication(pid)
let wide = AXUIElementCreateSystemWide()
var owner: pid_t = 0
if let f = get(wide, kAXFocusedApplicationAttribute) { AXUIElementGetPid(f as! AXUIElement, &owner) }
let window = get(ax, kAXFocusedWindowAttribute).map { get($0 as! AXUIElement, kAXTitleAttribute) as? String ?? "?" } ?? "nenhuma"
let element = get(ax, kAXFocusedUIElementAttribute).map { get($0 as! AXUIElement, kAXRoleAttribute) as? String ?? "?" } ?? "nenhum"
print("frente \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "-") ativo \(app.isActive) foco do sistema em \(owner == pid ? "este app" : (NSRunningApplication(processIdentifier: owner)?.localizedName ?? String(owner))) janela \(window) elemento \(element) ax \(get(ax, kAXFrontmostAttribute) as? Bool ?? false)")
