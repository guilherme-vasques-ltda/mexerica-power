// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import Carbon
import Darwin
import Foundation

private final class Canvas: NSView {
    var changed = false
    override func draw(_ dirtyRect: NSRect) {
        (changed ? NSColor.systemOrange : NSColor.systemGreen).setFill()
        dirtyRect.fill()
        NSColor.systemBlue.setFill()
        CGRect(x: 24, y: 20, width: 80, height: 45).fill()
    }
}

private final class Fixture: NSObject {
    let window = NSWindow(contentRect: CGRect(x: 140, y: 160, width: 540, height: 340),
                          styleMask: [.titled, .closable], backing: .buffered, defer: false)
    let canvas = Canvas(frame: CGRect(x: 20, y: 20, width: 500, height: 130))
    let label = NSTextField(labelWithString: "Ready")
    let plain = NSTextField(frame: CGRect(x: 20, y: 210, width: 500, height: 26))
    let secret = NSSecureTextField(frame: CGRect(x: 20, y: 164, width: 500, height: 26))
    var button: NSButton!
    var presses = 0

    override init() {
        super.init()
        window.title = "Skyberga Fixture"
        window.isReleasedWhenClosed = false
        button = NSButton(checkboxWithTitle: "Change canvas", target: self, action: #selector(toggle))
        button.frame = CGRect(x: 20, y: 255, width: 160, height: 34)
        label.frame = CGRect(x: 200, y: 255, width: 160, height: 34)
        plain.placeholderString = "Ordinary text"
        secret.placeholderString = "Secure text"
        plain.setAccessibilityIdentifier("fixture-plain")
        secret.setAccessibilityIdentifier("fixture-secure")
        button.setAccessibilityIdentifier("fixture-change")
        [canvas, button, label, plain, secret].forEach { window.contentView?.addSubview($0) }
    }

    @objc func toggle() {
        presses += 1
        canvas.changed.toggle()
        label.stringValue = canvas.changed ? "Changed" : "Ready"
        canvas.needsDisplay = true
    }

    func replaceControl() {
        let replacement = NSButton(checkboxWithTitle: "Replacement", target: self, action: #selector(toggle))
        replacement.frame = button.frame
        replacement.setAccessibilityIdentifier("fixture-replacement")
        button.removeFromSuperview()
        window.contentView?.addSubview(replacement)
        button = replacement
    }

    func report() {
        let id = CGWindowID(window.windowNumber)
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(getpid(), PROC_PIDTBSDINFO, 0, &info, size) == size,
              let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]],
              let row = rows.first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
              let bounds = row[kCGWindowBounds as String] as? [String: Double],
              let x = bounds["X"], let y = bounds["Y"], let width = bounds["Width"], let height = bounds["Height"]
        else { exit(1) }
        let buttonFrame = button.accessibilityFrame()
        let plainFrame = plain.accessibilityFrame()
        let top = NSScreen.screens.first?.frame.maxY ?? 0
        let result: [String: Any] = [
            "windowId": id, "process": ["pid": getpid(),
                "startTime": "\(info.pbi_start_tvsec):\(info.pbi_start_tvusec)"],
            "bounds": ["x": x - 12, "y": y - 12, "width": width + 24, "height": height + 24],
            "excludedWindows": [], "excludedProcess": getppid(), "grid": true,
            "actionBounds": ["x": buttonFrame.minX, "y": top - buttonFrame.maxY,
                             "width": buttonFrame.width, "height": buttonFrame.height],
            "textBounds": ["x": plainFrame.minX, "y": top - plainFrame.maxY,
                           "width": plainFrame.width, "height": plainFrame.height],
            "windowBounds": ["x": x, "y": y, "width": width, "height": height],
        ]
        let data = try! JSONSerialization.data(withJSONObject: result)
        FileHandle.standardOutput.write(data + Data([10]))
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
private let fixture = Fixture()
if CommandLine.arguments.dropFirst() == ["--self-test"] {
    fixture.button.performClick(nil)
    precondition(fixture.canvas.changed && fixture.label.stringValue == "Changed")
    precondition(fixture.plain.accessibilityIdentifier() == "fixture-plain")
    precondition(fixture.secret.accessibilityIdentifier() == "fixture-secure")
    print("Skyberga fixture button, text and secure field checks passed")
} else {
    let previous = NSWorkspace.shared.frontmostApplication
    fixture.window.makeFirstResponder(fixture.plain)
    fixture.window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { fixture.report() }
    DispatchQueue.global().async {
        while let command = readLine(), !command.isEmpty {
            DispatchQueue.main.async {
                switch command {
                case "replace":
                    fixture.replaceControl()
                    FileHandle.standardOutput.write(Data("{\"replaced\":true}\n".utf8))
                case "presses":
                    FileHandle.standardOutput.write(Data("{\"presses\":\(fixture.presses)}\n".utf8))
                case "secure":
                    let focused = fixture.window.makeFirstResponder(fixture.secret)
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        let result = "{\"focused\":\(focused),\"secureInput\":\(IsSecureEventInputEnabled())}\n"
                        FileHandle.standardOutput.write(Data(result.utf8))
                    }
                default: break
                }
            }
        }
        DispatchQueue.main.async {
            fixture.window.orderOut(nil)
            if app.isActive { previous?.activate() }
            exit(0)
        }
    }
    app.run()
}
