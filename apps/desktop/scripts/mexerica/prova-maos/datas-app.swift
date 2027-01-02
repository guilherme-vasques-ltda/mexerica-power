import AppKit
import SwiftUI
// Bench only: the date fields an app of the Mac is made with.
final class Log { static func put(_ s: String) { let h = FileHandle(forWritingAtPath: "/tmp/lab/datas.log")!; h.seekToEndOfFile(); h.write((s + "\n").data(using: .utf8)!) } }
struct Sw: View { @State var d = Date(timeIntervalSince1970: 1_800_000_000); var body: some View { DatePicker("Início", selection: $d).datePickerStyle(.stepperField).onChange(of: d) { _, n in Log.put("swiftui \(n)") } } }
final class D: NSObject, NSApplicationDelegate {
  var w: NSWindow!
  @objc func mudou(_ p: NSDatePicker) { Log.put("\(p.identifier!.rawValue) \(p.dateValue)") }
  func applicationDidFinishLaunching(_: Notification) {
    w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 520, height: 360), styleMask: [.titled, .closable], backing: .buffered, defer: false); w.title = "Datas"
    let s = NSStackView(); s.orientation = .vertical; s.translatesAutoresizingMaskIntoConstraints = true
    for (n, st, el) in [("data", NSDatePicker.Style.textFieldAndStepper, NSDatePicker.ElementFlags.yearMonthDay), ("hora", .textField, .hourMinute), ("ambos", .textFieldAndStepper, [.yearMonthDay, .hourMinute])] as [(String, NSDatePicker.Style, NSDatePicker.ElementFlags)] {
      let p = NSDatePicker(); p.datePickerStyle = st; p.datePickerElements = el; p.dateValue = Date(timeIntervalSince1970: 1_800_000_000); p.identifier = .init(n); p.setAccessibilityLabel(n); p.target = self; p.action = #selector(mudou); s.addArrangedSubview(p)
    }
    s.addArrangedSubview(NSHostingView(rootView: Sw()))
    w.contentView = s; w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
  }
}
let d = D(); NSApplication.shared.delegate = d; NSApplication.shared.setActivationPolicy(.regular); NSApplication.shared.run()
