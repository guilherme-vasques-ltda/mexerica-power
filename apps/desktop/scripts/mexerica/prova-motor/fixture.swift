import AppKit

let input = CommandLine.arguments[1]
let app = NSApplication.shared
app.setActivationPolicy(.regular)
var windows: [NSWindow] = []
var labels: [NSTextField] = []
for slot in 0...1 {
    let window = NSWindow(contentRect: NSRect(x: 150 + slot * 250, y: 250, width: 390, height: 175),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    window.title = "Status da bancada"
    window.isReleasedWhenClosed = false
    let label = NSTextField(labelWithString: "Preparando")
    label.frame = NSRect(x: 24, y: 55, width: 342, height: 38)
    label.setAccessibilityRole(.staticText)
    label.setAccessibilityLabel("Preparando")
    window.contentView?.addSubview(label)
    windows.append(window)
    labels.append(label)
}
windows[0].makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
var saw = ""
Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
    guard let raw = try? String(contentsOfFile: input, encoding: .utf8), raw != saw,
          let data = raw.data(using: .utf8),
          let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let slot = obj["slot"] as? Int, windows.indices.contains(slot) else { return }
    saw = raw
    if obj["close"] as? Bool == true { windows[slot].close(); return }
    if let text = obj["text"] as? String {
        labels[slot].stringValue = text
        labels[slot].setAccessibilityLabel(text)
    }
    if obj["front"] as? Bool == true {
        windows[slot].makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
    }
}
app.run()
