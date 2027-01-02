import AppKit

let input = CommandLine.arguments[1]
let dual = CommandLine.arguments.contains("--dual-displays")
let app = NSApplication.shared
app.setActivationPolicy(.regular)
var windows: [NSWindow] = []
var labels: [NSTextField] = []
var passwords: [NSSecureTextField] = []
var activations = 0
let eventFile = input + ".actions"
try "0".write(toFile: eventFile, atomically: true, encoding: .utf8)

func actionSeen() {
    activations += 1
    try? String(activations).write(toFile: eventFile, atomically: true, encoding: .utf8)
}

final class WatchActionProbe: NSObject {
    @objc func run(_ sender: NSButton) { actionSeen() }
}
let actionProbe = WatchActionProbe()
var buttons: [NSButton] = []
var allButtons: [[NSButton]] = []
var photos: [NSImageView] = []
let eventProbe = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown, .scrollWheel]) { event in
    actionSeen()
    return event
}
for slot in 0...1 {
    let display = dual ? NSScreen.screens[slot] : nil
    let left = dual ? CGFloat(150) : CGFloat(150 + slot * 250)
    let bottom = dual ? display!.frame.height / 2 - 100 : 250
    let window = NSWindow(contentRect: NSRect(x: left, y: bottom, width: 390, height: 175),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered,
                          defer: false, screen: display)
    window.title = "Status da bancada"
    window.isReleasedWhenClosed = false
    let photo = NSImageView(frame: NSRect(x: 0, y: 0, width: 390, height: 175))
    photo.imageScaling = .scaleAxesIndependently
    photo.image = NSImage(contentsOfFile: input + ".jpg")
    photo.isHidden = true
    photo.setAccessibilityElement(false)
    window.contentView?.addSubview(photo)
    photos.append(photo)
    let label = NSTextField(labelWithString: "Preparando")
    label.frame = NSRect(x: 24, y: 55, width: 342, height: 38)
    label.setAccessibilityRole(.staticText)
    label.setAccessibilityLabel("Preparando")
    window.contentView?.addSubview(label)
    let password = NSSecureTextField(frame: NSRect(x: 24, y: 18, width: 250, height: 26))
    password.stringValue = "valor-ficticio"
    password.isHidden = true
    window.contentView?.addSubview(password)
    let button = NSButton(title: "Salvar", target: actionProbe, action: #selector(WatchActionProbe.run(_:)))
    button.frame = NSRect(x: 265, y: 17, width: 95, height: 28)
    window.contentView?.addSubview(button)
    var others: [NSButton] = []
    for (title, x) in [("Abrir", 42), ("Revisar", 151)] {
        let extra = NSButton(title: title, target: actionProbe, action: #selector(WatchActionProbe.run(_:)))
        extra.frame = NSRect(x: CGFloat(x), y: 17, width: 78, height: 28)
        window.contentView?.addSubview(extra)
        others.append(extra)
    }
    windows.append(window)
    labels.append(label)
    passwords.append(password)
    buttons.append(button)
    allButtons.append(others + [button])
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
    if obj["probe"] as? Bool == true { buttons[slot].performClick(nil); return }
    if let input = obj["physical"] as? String, let view = buttons[slot].superview, let screen = NSScreen.screens.first {
        let button = buttons[slot]
        let rect = windows[slot].convertToScreen(view.convert(button.frame, to: nil))
        let point = CGPoint(x: rect.midX, y: screen.frame.maxY - rect.midY)
        switch input {
        case "scroll":
            CGWarpMouseCursorPosition(point)
            CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1, wheel1: -3, wheel2: 0, wheel3: 0)?
                .post(tap: .cghidEventTap)
        case "click":
            CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left)?
                .post(tap: .cghidEventTap)
            CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left)?
                .post(tap: .cghidEventTap)
        case "escape":
            CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: true)?.post(tap: .cghidEventTap)
            CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: false)?.post(tap: .cghidEventTap)
        default: break
        }
        return
    }
    if obj["close"] as? Bool == true { windows[slot].close(); return }
    if let text = obj["text"] as? String {
        labels[slot].stringValue = text
        labels[slot].setAccessibilityLabel(text)
    }
    if let secure = obj["secure"] as? Bool {
        if !secure && passwords[slot].currentEditor() != nil { _ = windows[slot].makeFirstResponder(nil) }
        passwords[slot].isHidden = !secure
    }
    if let dark = obj["dark"] as? Bool { windows[slot].appearance = NSAppearance(named: dark ? .darkAqua : .aqua) }
    if let photo = obj["photo"] as? Bool { photos[slot].isHidden = !photo }
    if obj["minimize"] as? Bool == true { windows[slot].miniaturize(nil); return }
    if obj["hideApp"] as? Bool == true { app.hide(nil); return }
    if obj["front"] as? Bool == true {
        if app.isHidden { app.unhide(nil) }
        if windows[slot].isMiniaturized { windows[slot].deminiaturize(nil) }
        windows[slot].makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
        if dual {
            let frame = NSScreen.screens[slot].visibleFrame
            windows[slot].setFrameOrigin(NSPoint(x: frame.minX + 150, y: frame.midY - 100))
        }
    }
    if obj["secure"] as? Bool == true {
        let focused = windows[slot].makeFirstResponder(passwords[slot]) &&
            windows[slot].firstResponder === passwords[slot].currentEditor()
        try? (focused ? "1" : "0").write(toFile: input + ".secure", atomically: true, encoding: .utf8)
    }
    if let view = buttons[slot].superview, let screen = NSScreen.screens.first {
        let button = buttons[slot]
        let rect = windows[slot].convertToScreen(view.convert(button.frame, to: nil))
        let value = [rect.minX, screen.frame.maxY - rect.maxY, rect.width, rect.height]
        if let bytes = try? JSONSerialization.data(withJSONObject: value) {
            try? bytes.write(to: URL(fileURLWithPath: input + ".save"), options: .atomic)
        }
        let controls = allButtons[slot].map { button -> [CGFloat] in
            let frame = windows[slot].convertToScreen(view.convert(button.frame, to: nil))
            return [frame.minX, screen.frame.maxY - frame.maxY, frame.width, frame.height]
        }
        if let bytes = try? JSONSerialization.data(withJSONObject: controls) {
            try? bytes.write(to: URL(fileURLWithPath: input + ".controls"), options: .atomic)
        }
        if let actual = windows[slot].screen,
           let display = actual.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber,
           let bytes = try? JSONSerialization.data(withJSONObject: [
            "display": display,
            "scale": actual.backingScaleFactor,
            "screens": NSScreen.screens.count,
           ]) {
            try? bytes.write(to: URL(fileURLWithPath: input + ".display"), options: .atomic)
        }
    }
}
app.run()
