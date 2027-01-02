// Bench only, never merged. What the watch of the keyboard spends, and how soon macOS says by itself
// that a password field took the keyboard.
import AppKit
import Carbon
import Darwin
import IOKit

func now() -> UInt64 { DispatchTime.now().uptimeNanoseconds }
func say(_ text: String) { print(text); fflush(stdout) }
let mode = CommandLine.arguments.dropFirst().first ?? "tudo"

// One process turns it on and off, by the call or by a real field with the cursor.
if mode == "liga" {
    for _ in 0..<20 {
        say("S 1 \(now())"); EnableSecureEventInput(); usleep(300_000)
        say("S 0 \(now())"); DisableSecureEventInput(); usleep(300_000)
    }
    exit(0)
}
if mode == "campo" {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    let window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 300, height: 120), styleMask: [.titled], backing: .buffered, defer: false)
    let plain = NSTextField(frame: NSRect(x: 20, y: 70, width: 200, height: 24))
    let secret = NSSecureTextField(frame: NSRect(x: 20, y: 20, width: 200, height: 24))
    window.contentView!.addSubview(plain); window.contentView!.addSubview(secret)
    window.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true)
    var n = 0
    Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { _ in
        if n < 4 { n += 1; window.makeFirstResponder(plain); return }
        if n >= 44 { exit(0) }
        let on = n % 2 == 0
        say("S \(on ? 1 : 0) \(now())"); window.makeFirstResponder(on ? secret : plain); n += 1
    }
    app.run()
}

func used() -> (cpu: Double, wakes: Int) {
    var usage = rusage_info_v4()
    _ = withUnsafeMutablePointer(to: &usage) { pointer in
        pointer.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(getpid(), RUSAGE_INFO_V4, $0) }
    }
    var times = rusage(); getrusage(RUSAGE_SELF, &times)
    let cpu = Double(times.ru_utime.tv_sec + times.ru_stime.tv_sec) + Double(times.ru_utime.tv_usec + times.ru_stime.tv_usec) / 1e6
    return (cpu, Int(usage.ri_pkg_idle_wkups + usage.ri_interrupt_wkups))
}
func spin(_ seconds: Double) { RunLoop.main.run(until: Date().addingTimeInterval(seconds)) }

var tap: CFMachPort?
func installTap(listen: Bool) {
    let mask = CGEventMask(1 << CGEventType.keyDown.rawValue | 1 << CGEventType.mouseMoved.rawValue | 1 << CGEventType.leftMouseDown.rawValue)
    tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: listen ? .listenOnly : .defaultTap,
                            eventsOfInterest: mask, callback: { _, _, event, _ in Unmanaged.passUnretained(event) }, userInfo: nil)
    if let tap, let source = CFMachPortCreateRunLoopSource(nil, tap, 0) { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
}

func cost(_ name: String, every: Double?, leeway: Double = 0, _ work: @escaping () -> Void) {
    var ticks = 0
    var timer: Timer?
    if let every { timer = Timer(timeInterval: every, repeats: true) { _ in ticks += 1; work() }; timer!.tolerance = leeway; RunLoop.main.add(timer!, forMode: .common) }
    spin(1)
    let before = used(), from = now(), first = ticks
    spin(10)
    let after = used(), seconds = Double(now() - from) / 1e9
    timer?.invalidate()
    say(String(format: "ok gasto %@: %.3f%% de um nucleo, %.0f acordadas/s, %.0f voltas/s", name, (after.cpu - before.cpu) / seconds * 100, Double(after.wakes - before.wakes) / seconds, Double(ticks - first) / seconds))
}

// What macOS tells by itself.
var told: [(UInt64, Bool, String)] = []
let port = IONotificationPortCreate(kIOMainPortDefault)!
CFRunLoopAddSource(CFRunLoopGetMain(), IONotificationPortGetRunLoopSource(port).takeUnretainedValue(), .commonModes)
var kept: [io_object_t] = []
func listen(_ entry: io_registry_entry_t, _ name: String, _ tag: String) {
    var note: io_object_t = 0
    let context = Unmanaged.passRetained(tag as NSString).toOpaque()
    let result = IOServiceAddInterestNotification(port, entry, name, { context, _, type, _ in
        told.append((now(), IsSecureEventInputEnabled(), (Unmanaged<NSString>.fromOpaque(context!).takeUnretainedValue() as String) + " " + String(type, radix: 16)))
    }, context, &note)
    say("ok escuta \(tag): \(result == KERN_SUCCESS ? "aceita" : "recusada " + String(result, radix: 16))")
    kept.append(note)
}

func latency(_ which: String) {
    told = []
    var seen: [(UInt64, Bool)] = []
    var last = IsSecureEventInputEnabled()
    let poll = Timer(timeInterval: 0.001, repeats: true) { _ in let is_ = IsSecureEventInputEnabled(); if is_ != last { last = is_; seen.append((now(), is_)) } }
    RunLoop.main.add(poll, forMode: .common)
    let child = Process(), pipe = Pipe()
    child.executableURL = URL(fileURLWithPath: CommandLine.arguments[0]); child.arguments = [which]; child.standardOutput = pipe
    var text = Data()
    pipe.fileHandleForReading.readabilityHandler = { text.append($0.availableData) }
    try! child.run()
    while child.isRunning { spin(0.1) }
    spin(0.5); poll.invalidate(); pipe.fileHandleForReading.readabilityHandler = nil
    var done: [(Bool, UInt64)] = []
    for line in String(decoding: text, as: UTF8.self).split(separator: "\n") {
        let parts: [Substring] = line.split(separator: " ")
        if parts.count == 3, parts[0] == "S", let at = UInt64(parts[2]) { done.append((parts[1] == "1", at)) }
    }
    func rows(_ found: (Bool, UInt64, UInt64) -> UInt64?) -> String {
        var lines: [String] = []
        for on in [true, false] {
            var good: [Double] = []
            var count = 0
            for index in done.indices where done[index].0 == on {
                count += 1
                let from: UInt64 = done[index].1
                let end: UInt64 = index + 1 < done.count ? done[index + 1].1 : from + 400_000_000
                if let at = found(on, from, end) { good.append(Double(at - from) / 1e6) }
            }
            good.sort()
            let middle: Double = good.isEmpty ? -1 : good[good.count / 2]
            let worst: Double = good.last ?? -1
            lines.append((on ? "liga" : "desliga") + " \(good.count) de \(count), " + String(format: "mediana %.1f, pior %.1f ms", middle, worst))
        }
        return lines.joined(separator: "; ")
    }
    say("ok \(which) conferindo a cada 1 ms: " + rows { on, from, end in seen.first { $0.0 >= from && $0.0 < end && $0.1 == on }?.0 })
    say("ok \(which) aviso do macOS: " + rows { on, from, end in told.first { $0.0 >= from && $0.0 < end && $0.1 == on }?.0 })
    say("ok \(which) avisos recebidos: \(told.count) " + Set(told.map { $0.2 }).sorted().joined(separator: ", "))
    for one in done.prefix(4) {
        var line = "  troca \(one.0) avisos ms:"
        for note in told where note.0 >= one.1 && note.0 < one.1 + 300_000_000 {
            let late: Double = Double(note.0 - one.1) / 1e6
            line += String(format: " %.1f/", late) + (note.1 ? "1" : "0") + "/" + note.2
        }
        say(line)
    }
}

let root = IORegistryGetRootEntry(kIOMainPortDefault)
let resources = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOResources"))
listen(root, "IOConsoleSecurityInterest", "raiz")
listen(resources, "IOConsoleSecurityInterest", "recursos")
listen(root, "IOGeneralInterest", "raiz-geral")
listen(resources, "IOGeneralInterest", "recursos-geral")
latency("liga")
latency("campo")

installTap(listen: false)
say("ok toque \(tap != nil)")
for round in 1...3 {
    let r = "(\(round)) "
    cost(r + "sem relogio", every: nil) {}
    cost(r + "10 ms vazio", every: 0.01) {}
    cost(r + "10 ms senha", every: 0.01) { _ = IsSecureEventInputEnabled() }
    cost(r + "10 ms toque", every: 0.01) { if let tap { _ = CGEvent.tapIsEnabled(tap: tap) } }
    cost(r + "10 ms os dois, como hoje", every: 0.01) { _ = IsSecureEventInputEnabled(); if let tap { _ = CGEvent.tapIsEnabled(tap: tap) } }
    cost(r + "50 ms os dois", every: 0.05) { _ = IsSecureEventInputEnabled(); if let tap { _ = CGEvent.tapIsEnabled(tap: tap) } }
    cost(r + "100 ms os dois", every: 0.1) { _ = IsSecureEventInputEnabled(); if let tap { _ = CGEvent.tapIsEnabled(tap: tap) } }
}
