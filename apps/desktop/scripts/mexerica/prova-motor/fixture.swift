import AppKit

let input = CommandLine.arguments[1]
let app = NSApplication.shared
app.setActivationPolicy(.regular)
var windows: [NSWindow] = []
var labels: [NSTextField] = []
var passwords: [NSSecureTextField] = []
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
    let password = NSSecureTextField(frame: NSRect(x: 24, y: 18, width: 250, height: 26))
    password.stringValue = "valor-ficticio"
    password.isHidden = true
    window.contentView?.addSubview(password)
    windows.append(window)
    labels.append(label)
    passwords.append(password)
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
    if let secure = obj["secure"] as? Bool { passwords[slot].isHidden = !secure }
    if obj["minimize"] as? Bool == true { windows[slot].miniaturize(nil); return }
    if obj["hideApp"] as? Bool == true { app.hide(nil); return }
    if obj["front"] as? Bool == true {
        if app.isHidden { app.unhide(nil) }
        if windows[slot].isMiniaturized { windows[slot].deminiaturize(nil) }
        windows[slot].makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
    }
}
app.run()
