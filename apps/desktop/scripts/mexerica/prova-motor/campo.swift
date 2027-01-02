// Bench only, never merged. campo: a real password field that takes and leaves the keyboard.
// uso <pid>: cpu and wake-ups so far. mexe <s>: moves the pointer. tecla: types one key.
import AppKit
import Carbon
import Darwin
func now() -> UInt64 { DispatchTime.now().uptimeNanoseconds }
func say(_ text: String) { print(text); fflush(stdout) }
let mode = CommandLine.arguments[1]
if mode == "uso" {
    var usage = rusage_info_v4()
    _ = withUnsafeMutablePointer(to: &usage) { p in
        p.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(Int32(CommandLine.arguments[2])!, RUSAGE_INFO_V4, $0) }
    }
    var base = mach_timebase_info_data_t(); mach_timebase_info(&base)
    let ticks = Double(usage.ri_user_time + usage.ri_system_time) * Double(base.numer) / Double(base.denom)
    say("\(ticks / 1e9) \(usage.ri_pkg_idle_wkups + usage.ri_interrupt_wkups) \(now())")
    exit(0)
}
if mode == "mexe" {
    let end = now() + UInt64(CommandLine.arguments[2])! * 1_000_000_000
    var x = 300.0
    while now() < end {
        x = x > 600 ? 300 : x + 3
        CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: 400), mouseButton: .left)?.post(tap: .cghidEventTap)
        usleep(16_000)
    }
    exit(0)
}
if mode == "tecla" {
    say("T \(now())")
    CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_F13), keyDown: true)?.post(tap: .cghidEventTap)
    CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_F13), keyDown: false)?.post(tap: .cghidEventTap)
    usleep(50_000)
    exit(0)
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 300, height: 120), styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Campo"
let plain = NSTextField(frame: NSRect(x: 20, y: 70, width: 200, height: 24))
let secret = NSSecureTextField(frame: NSRect(x: 20, y: 20, width: 200, height: 24))
window.contentView!.addSubview(plain); window.contentView!.addSubview(secret)
window.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true)
DispatchQueue.global().async {
    while let line = readLine() {
        DispatchQueue.main.sync {
            window.makeFirstResponder(line == "1" ? secret : plain)
            say("\(line) \(IsSecureEventInputEnabled() ? 1 : 0) \(now())")
        }
    }
    exit(0)
}
DispatchQueue.main.asyncAfter(deadline: .now() + 1) { window.makeFirstResponder(plain); say("pronto") }
app.run()
