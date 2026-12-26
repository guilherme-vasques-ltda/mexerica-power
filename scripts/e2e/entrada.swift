import AppKit
import CoreGraphics
import Foundation
import IOKit
import IOKit.hidsystem
setvbuf(stdout, nil, _IOLBF, 0)
let modo = CommandLine.arguments[1]
if modo == "janelas" {
    // Front to back, menu bar and wallpaper included, with no permission needed.
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let rows = all.map { w -> [String: Any] in ["app": w[kCGWindowOwnerName as String] ?? "", "layer": w[kCGWindowLayer as String] ?? 0, "bounds": w[kCGWindowBounds as String] ?? [:]] }
    print(String(data: try! JSONSerialization.data(withJSONObject: rows), encoding: .utf8)!)
    exit(0)
}
if modo == "ouvir" {
    let kinds: [CGEventType] = [.flagsChanged, .leftMouseDown, .leftMouseUp, .leftMouseDragged, .keyDown, .scrollWheel]
    let mask = kinds.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
    let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly, eventsOfInterest: mask, callback: { _, t, e, _ in
        print("ouvido tipo=\(t.rawValue) pid=\(e.getIntegerValueField(.eventSourceUnixProcessID)) estado=\(e.getIntegerValueField(.eventSourceStateID)) teclas=\(String(e.flags.rawValue, radix: 16)) em=\(Int(e.location.x)),\(Int(e.location.y))")
        return Unmanaged.passUnretained(e)
    }, userInfo: nil)
    // As a real keyboard and mouse look: the guard, further on, reads the process that posted it.
    let marca = CGEvent.tapCreate(tap: .cghidEventTap, place: .headInsertEventTap, options: .defaultTap, eventsOfInterest: mask | (1 << CGEventType.mouseMoved.rawValue) | (1 << CGEventType.keyUp.rawValue), callback: { _, _, e, _ in
        // Skyberga marks its own input: only what stands for the person loses its origin.
        if e.getIntegerValueField(.eventSourceUserData) == 0 { e.setIntegerValueField(.eventSourceUnixProcessID, value: 0) }
        return Unmanaged.passUnretained(e)
    }, userInfo: nil)
    print("marca", marca != nil)
    if let marca { CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, marca, 0), .commonModes); CGEvent.tapEnable(tap: marca, enable: true) }
    guard let tap else { print("ouvido: sem permissao"); exit(1) }
    CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
    CFRunLoopRun()
}
// Reads one command per line. "hid" goes through the kernel's HID system, "cg" through CoreGraphics.
let src = CGEventSource(stateID: .hidSystemState)
var con: io_connect_t = 0
if modo == "hid" {
    let s = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching(kIOHIDSystemClass))
    print("hid abrir", IOServiceOpen(s, mach_task_self_, UInt32(kIOHIDParamConnectType), &con))
}
var at = CGPoint(x: 0, y: 0)
func fisico(_ e: CGEvent) { e.setIntegerValueField(.eventSourceUnixProcessID, value: 0); e.post(tap: .cghidEventTap) }
func teclas(_ f: CGEventFlags, _ code: CGKeyCode, _ down: Bool) {
    if modo == "hid" {
        var d = NXEventData(); d.key.keyCode = code
        let r = IOHIDPostEvent(con, UInt32(NX_FLAGSCHANGED), IOGPoint(x: Int16(at.x), y: Int16(at.y)), &d, UInt32(kNXEventDataVersion), IOOptionBits(f.rawValue), IOOptionBits(kIOHIDSetGlobalEventFlags))
        if r != 0 { print("hid teclas", r) }
        return
    }
    let e = CGEvent(keyboardEventSource: src, virtualKey: code, keyDown: down)!
    e.type = .flagsChanged; e.flags = f; fisico(e)
}
func mouse(_ t: CGEventType, _ f: CGEventFlags) {
    let e = CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: at, mouseButton: .left)!
    e.flags = f; e.setIntegerValueField(.mouseEventClickState, value: t == .mouseMoved ? 0 : 1); fisico(e)
}
var held: CGEventFlags = []
while let line = readLine() {
    let p = line.split(separator: " ").map(String.init)
    switch p[0] {
    case "mover": at = CGPoint(x: Double(p[1])!, y: Double(p[2])!); mouse(.mouseMoved, held)
    case "segurar":
        teclas(.maskControl, 59, true); usleep(30_000)
        held = [.maskControl, .maskShift]; teclas(held, 56, true)
    case "soltar":
        teclas(.maskControl, 56, false); usleep(30_000); held = []; teclas([], 59, false)
    case "clicar": mouse(.leftMouseDown, held); usleep(60_000); mouse(.leftMouseUp, held)
    case "arrastar":
        mouse(.leftMouseDown, held)
        let to = CGPoint(x: Double(p[1])!, y: Double(p[2])!), from = at
        for i in 1...12 { usleep(20_000); at = CGPoint(x: from.x + (to.x - from.x) * Double(i) / 12, y: from.y + (to.y - from.y) * Double(i) / 12); mouse(.leftMouseDragged, held) }
        mouse(.leftMouseUp, held)
    case "esc":
        for d in [true, false] { let e = CGEvent(keyboardEventSource: src, virtualKey: 53, keyDown: d)!; fisico(e); usleep(30_000) }
    default: break
    }
    print("feito", p[0])
}
