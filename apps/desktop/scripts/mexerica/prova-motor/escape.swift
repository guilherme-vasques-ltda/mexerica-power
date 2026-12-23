import CoreGraphics
import Foundation
import IOKit
import IOKit.hid
// Throwaway proof: presses Escape in ways that may reach the guard labelled as a keyboard would.
// Prints the time of the last press.
let modo = CommandLine.arguments[1]
let vezes = Int(CommandLine.arguments[2])!
// esc, z (the person's own letter) or mover (the mouse moves)
var oque = CommandLine.arguments.count > 3 ? CommandLine.arguments[3] : "esc"
var ultimo = 0.0
func agora() -> Double { Date().timeIntervalSince1970 * 1000 }
let fonte = CGEventSource(stateID: .hidSystemState)
func postar(_ baixo: Bool, _ marca: Int64) {
  let e = oque == "mover"
    ? CGEvent(mouseEventSource: fonte, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: baixo ? 420 : 440, y: 400), mouseButton: .left)!
    : CGEvent(keyboardEventSource: fonte, virtualKey: oque == "z" ? 6 : 53, keyDown: baixo)!
  e.setIntegerValueField(.eventSourceUserData, value: marca)
  if modo == "campo" { e.setIntegerValueField(.eventSourceUnixProcessID, value: 0) }
  e.post(tap: .cghidEventTap)
}
func apertar(_ f: (Bool) -> Void) {
  for _ in 0..<vezes {
    ultimo = agora()
    f(true); usleep(20_000); f(false); usleep(100_000)
  }
}
func fim() -> Never { print(ultimo); exit(0) }

switch modo {
case "campo":
  apertar { postar($0, 0) }
  fim()
case "toque", "servir":
  // A tap in front of the others clears the sender, which is what a real key has.
  let toque = CGEvent.tapCreate(tap: .cghidEventTap, place: .headInsertEventTap, options: .defaultTap,
    eventsOfInterest: 1 << CGEventType.keyDown.rawValue | 1 << CGEventType.keyUp.rawValue | 1 << CGEventType.mouseMoved.rawValue, callback: { _, _, e, _ in
      if e.getIntegerValueField(.eventSourceUserData) == 5353 {
        e.setIntegerValueField(.eventSourceUnixProcessID, value: 0)
        e.setIntegerValueField(.eventSourceUserData, value: 0)
      }
      return Unmanaged.passUnretained(e)
    }, userInfo: nil)
  guard let toque else { fputs("no tap\n", stderr); exit(3) }
  CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, toque, 0), .commonModes)
  DispatchQueue.global().asyncAfter(deadline: .now() + 0.1) {
    if modo == "toque" { apertar { postar($0, 5353) }; usleep(50_000); fim() }
    // Stays up, so that no key of someone else is in this tap when it goes away.
    while let linha = readLine() {
      let partes = linha.split(separator: " ")
      oque = String(partes[0])
      for _ in 0..<Int(partes[1])! {
        ultimo = agora()
        postar(true, 5353); usleep(20_000); postar(false, 5353); usleep(100_000)
      }
      print(ultimo); fflush(stdout)
    }
    exit(0)
  }
  CFRunLoopRun()
case "teclado":
  // A virtual USB keyboard.
  let mapa: [UInt8] = [0x05,0x01,0x09,0x06,0xA1,0x01,0x05,0x07,0x19,0xE0,0x29,0xE7,0x15,0x00,0x25,0x01,0x75,0x01,0x95,0x08,0x81,0x02,0x95,0x01,0x75,0x08,0x81,0x01,0x95,0x06,0x75,0x08,0x15,0x00,0x25,0x65,0x05,0x07,0x19,0x00,0x29,0x65,0x81,0x00,0xC0]
  let h = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_NOW)
  typealias Criar = @convention(c) (CFAllocator?, CFDictionary, IOOptionBits) -> Unmanaged<CFTypeRef>?
  typealias Mandar = @convention(c) (CFTypeRef, UInt64, UnsafePointer<UInt8>, CFIndex) -> IOReturn
  guard let c = dlsym(h, "IOHIDUserDeviceCreateWithProperties"), let m = dlsym(h, "IOHIDUserDeviceHandleReportWithTimeStamp") else { fputs("no symbol\n", stderr); exit(3) }
  let props = [kIOHIDReportDescriptorKey: Data(mapa), kIOHIDVendorIDKey: 0x05ac, kIOHIDProductIDKey: 0x0250, kIOHIDProductKey: "Proof keyboard"] as CFDictionary
  guard let d = unsafeBitCast(c, to: Criar.self)(nil, props, 0)?.takeRetainedValue() else { fputs("no device\n", stderr); exit(4) }
  usleep(800_000)
  apertar { baixo in
    let r: [UInt8] = [0, 0, baixo ? (oque == "z" ? 0x1D : 0x29) : 0, 0, 0, 0, 0, 0]
    let e = unsafeBitCast(m, to: Mandar.self)(d, mach_absolute_time(), r, r.count)
    if e != 0 { fputs("report \(e)\n", stderr) }
  }
  fim()
default: exit(2)
}
