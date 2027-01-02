// A small chat of AppKit: a search box, and a message with the cursor in it. Return there "sends".
import AppKit
func tell(_ s: String) { let h = FileHandle(forWritingAtPath: "/tmp/lab/conversas.log")!; h.seekToEndOfFile(); h.write((s + "\n").data(using: .utf8)!); h.closeFile() }
final class Draft: NSTextView {
    override func insertNewline(_ sender: Any?) { tell("ENVIOU " + string); string = "" }
}
final class App: NSObject, NSApplicationDelegate, NSSearchFieldDelegate {
    var w: NSWindow!; let search = NSSearchField(frame: NSRect(x: 20, y: 250, width: 300, height: 28)); var draft: Draft!
    func applicationDidFinishLaunching(_ n: Notification) {
        w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 420, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
        w.title = "Bia"; search.placeholderString = "Buscar"; search.target = self; search.action = #selector(found)
        search.sendsWholeSearchString = true
        draft = Draft(frame: NSRect(x: 20, y: 20, width: 380, height: 60)); draft.setAccessibilityLabel("Mensagem")
        w.contentView!.addSubview(search); w.contentView!.addSubview(draft); reset()
        w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); w.makeFirstResponder(draft)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(reset), name: .init("conversas.reset"), object: nil)
    }
    @objc func found() { tell("BUSCOU " + search.stringValue) }
    @objc func reset() { search.stringValue = ""; draft.string = "rascunho da pessoa"; w.makeFirstResponder(draft); tell("PRONTA") }
}
let app = NSApplication.shared; let d = App(); app.delegate = d; app.setActivationPolicy(.regular); app.run()
