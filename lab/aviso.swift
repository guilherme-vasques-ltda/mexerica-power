import AppKit

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 52),
                    styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
panel.level = .floating
panel.hidesOnDeactivate = false
panel.setFrameTopLeftPoint(NSPoint(x: 50, y: NSScreen.main!.visibleFrame.maxY - 10))
let label = NSTextField(labelWithString: "")
label.frame = NSRect(x: 14, y: 15, width: 218, height: 22)
let what = CommandLine.arguments[1]
func tick(_ remaining: Int) {
    label.stringValue = "\(what) · \(remaining) s"
    panel.displayIfNeeded()
}
func event(_ name: String) {
    print(name)
    fflush(stdout)
}
final class Target: NSObject {
    @objc func cancel() { event("cancel") }
}
let target = Target()
let button = NSButton(title: "Cancelar", target: target, action: #selector(Target.cancel))
button.frame = NSRect(x: 238, y: 10, width: 110, height: 32)
panel.contentView!.addSubview(label)
panel.contentView!.addSubview(button)
tick(3)
panel.orderFrontRegardless()
panel.display()
DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
    guard panel.isVisible, panel.occlusionState.contains(.visible), button.window === panel else { exit(1) }
    event("shown")
    for n in 1...2 {
        DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(n)) { tick(3 - n) }
    }
    if CommandLine.arguments[2] == "cancel" {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { button.performClick(nil) }
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 10) { exit(1) }
app.run()
