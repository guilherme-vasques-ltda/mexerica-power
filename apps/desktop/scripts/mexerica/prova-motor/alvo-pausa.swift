import AppKit
// Throwaway proof: a window that writes down each character and when it arrived.
let registro = CommandLine.arguments[1]
FileManager.default.createFile(atPath: registro, contents: nil)
let arquivo = FileHandle(forWritingAtPath: registro)!
func anotar(_ item: [String: Any]) {
  var dados = try! JSONSerialization.data(withJSONObject: item)
  dados.append(0x0a)
  arquivo.write(dados)
}
final class Folha: NSView {
  override var acceptsFirstResponder: Bool { true }
  override func keyDown(with e: NSEvent) {
    anotar(["t": Date().timeIntervalSince1970 * 1000, "c": e.keyCode == 53 || e.keyCode == 6 ? "" : (e.characters ?? ""), "k": Int(e.keyCode)])
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let janela = NSWindow(contentRect: NSRect(x: 300, y: 300, width: 400, height: 260), styleMask: [.titled], backing: .buffered, defer: false)
janela.title = "ALVO"
let folha = Folha(frame: janela.contentLayoutRect)
janela.contentView?.addSubview(folha)
janela.makeKeyAndOrderFront(nil)
janela.makeFirstResponder(folha)
app.activate(ignoringOtherApps: true)
DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
  janela.makeKeyAndOrderFront(nil)
  app.activate(ignoringOtherApps: true)
  anotar(["pronta": true, "janela": janela.windowNumber])
}
app.run()
