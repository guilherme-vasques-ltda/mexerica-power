import AppKit
// Throwaway proof: a note that is saved at each change.
let app = NSApplication.shared
app.setActivationPolicy(.regular)
final class Delegado: NSObject, NSApplicationDelegate, NSTextViewDelegate {
  let janela = NSWindow(contentRect: NSRect(x: 300, y: 150, width: 460, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
  func applicationDidFinishLaunching(_ n: Notification) {
    let rolagem = NSTextView.scrollableTextView()
    rolagem.frame = janela.contentLayoutRect
    let texto = rolagem.documentView as! NSTextView
    texto.delegate = self
    janela.title = "Caderno"
    janela.contentView!.addSubview(rolagem)
    janela.makeKeyAndOrderFront(nil)
    janela.makeFirstResponder(texto)
    app.activate(ignoringOtherApps: true)
  }
  func textDidChange(_ n: Notification) {
    try! (n.object as! NSTextView).string.write(toFile: "/tmp/caderno.txt", atomically: true, encoding: .utf8)
  }
}
let delegado = Delegado()
app.delegate = delegado
app.run()
