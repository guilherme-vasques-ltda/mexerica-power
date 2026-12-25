import ApplicationServices
import CoreGraphics
import Foundation
// Throwaway proof. "mao": input labelled as hardware (sender cleared by a tap in front). Others: ways a program simulates.
let a = CommandLine.arguments, modo = a[1]
func rato(_ t: CGEventType, _ p: CGPoint, _ s: CGEventSource?, _ m: Int64 = 0) -> CGEvent {
  let e = CGEvent(mouseEventSource: s, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!
  if t != .mouseMoved { e.setIntegerValueField(.mouseEventClickState, value: 1) }
  if m != 0 { e.setIntegerValueField(.eventSourceUserData, value: m) }
  return e
}
func tecla(_ k: CGKeyCode, _ b: Bool, _ f: CGEventFlags, _ s: CGEventSource?, _ m: Int64) {
  let e = CGEvent(keyboardEventSource: s, virtualKey: k, keyDown: b)!; e.flags = f
  if m != 0 { e.setIntegerValueField(.eventSourceUserData, value: m) }
  e.post(tap: .cghidEventTap); usleep(25_000)
}
let hid = CGEventSource(stateID: .hidSystemState)
func atalho(_ espera: UInt32, _ m: Int64) {
  let c: CGEventFlags = .maskControl, cs: CGEventFlags = [.maskControl, .maskShift]
  tecla(59, true, c, hid, m); tecla(56, true, cs, hid, m); usleep(espera * 1000)
  tecla(49, true, cs, hid, m); tecla(49, false, cs, hid, m); tecla(56, false, c, hid, m); tecla(59, false, [], hid, m)
}
func clique(_ p: CGPoint, _ s: CGEventSource?, _ m: Int64, _ mandar: (CGEvent) -> Void) {
  mandar(rato(.mouseMoved, p, s, m)); usleep(120_000); mandar(rato(.leftMouseDown, p, s, m)); usleep(50_000); mandar(rato(.leftMouseUp, p, s, m))
}
if modo == "mao" {
  let tipos: [CGEventType] = [.keyDown, .keyUp, .flagsChanged, .mouseMoved, .leftMouseDown, .leftMouseUp]
  let t = CGEvent.tapCreate(tap: .cghidEventTap, place: .headInsertEventTap, options: .defaultTap,
    eventsOfInterest: tipos.reduce(0) { $0 | 1 << $1.rawValue }, callback: { _, _, e, _ in
      if e.getIntegerValueField(.eventSourceUserData) == 5353 {
        e.setIntegerValueField(.eventSourceUnixProcessID, value: 0); e.setIntegerValueField(.eventSourceUserData, value: 0)
      }
      return Unmanaged.passUnretained(e)
    }, userInfo: nil)
  guard let t else { print("sem tap"); exit(3) }
  CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, t, 0), .commonModes)
  print("pronto"); fflush(stdout)
  DispatchQueue.global().async {
    while let l = readLine() {
      let p = l.split(separator: " ").map(String.init)
      switch p[0] {
      case "clique": clique(CGPoint(x: Double(p[1])!, y: Double(p[2])!), hid, 5353) { $0.post(tap: .cghidEventTap) }
      case "ir": rato(.mouseMoved, CGPoint(x: Double(p[1])!, y: Double(p[2])!), hid, 5353).post(tap: .cghidEventTap)
      case "atalho": atalho(UInt32(p[1])!, 5353)
      case "enter": tecla(36, true, [], hid, 5353); tecla(36, false, [], hid, 5353)
      default: break
      }
      usleep(30_000); print("ok"); fflush(stdout)
    }
    exit(0)
  }
  CFRunLoopRun()
}
let p = a.count > 3 ? CGPoint(x: Double(a[2])!, y: Double(a[3])!) : .zero
switch modo {
case "comum": clique(p, nil, 0) { $0.post(tap: .cghidEventTap) }
case "hid": clique(p, hid, 0) { $0.post(tap: .cghidEventTap) }
case "campo": clique(p, hid, 0) { $0.setIntegerValueField(.eventSourceUnixProcessID, value: 0); $0.post(tap: .cghidEventTap) }
case "sessao": clique(p, hid, 0) { $0.post(tap: .cgSessionEventTap) }
case "processo": let pid = pid_t(a[4])!; clique(p, hid, 0) { $0.postToPid(pid) }
case "atalho": atalho(20, 0); usleep(400_000); clique(p, hid, 0) { $0.post(tap: .cghidEventTap) }
case "ax":
  let app = AXUIElementCreateApplication(pid_t(a[4])!)
  AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue); usleep(1_500_000)
  func ler(_ e: AXUIElement, _ n: String) -> AnyObject? { var v: AnyObject?; return AXUIElementCopyAttributeValue(e, n as CFString, &v) == .success ? v : nil }
  var fila = ler(app, "AXWindows") as? [AXUIElement] ?? [], n = 0, achou = false
  while n < fila.count && n < 3000 {
    let e = fila[n]; n += 1
    if ler(e, "AXRole") as? String == "AXButton" {
      let nome = "\(ler(e, "AXTitle") ?? "" as AnyObject) \(ler(e, "AXDescription") ?? "" as AnyObject)"
      if nome.contains("Aprovar uma vez") { print("AXPress", AXUIElementPerformAction(e, "AXPress" as CFString).rawValue); achou = true; break }
    }
    fila += ler(e, "AXChildren") as? [AXUIElement] ?? []
  }
  if !achou { print("AX: botao nao achado em", n) }
default: exit(2)
}
usleep(80_000)
