import AppKit

// A window that is never the destination: it writes down every key, text and click it receives.
let registro = CommandLine.arguments[1]

func anotar(_ linha: String) {
  let dados = Data((linha + "\n").utf8)
  if let arquivo = FileHandle(forWritingAtPath: registro) {
    arquivo.seekToEndOfFile()
    arquivo.write(dados)
    try? arquivo.close()
  } else {
    FileManager.default.createFile(atPath: registro, contents: dados)
  }
}

final class Texto: NSTextView {
  override func didChangeText() {
    super.didChangeText()
    anotar("texto \(string)")
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let janela = NSWindow(
  contentRect: NSRect(x: 700, y: 300, width: 360, height: 260),
  styleMask: [.titled, .resizable], backing: .buffered, defer: false)
janela.title = "ALVO"
let texto = Texto(frame: janela.contentLayoutRect)
texto.autoresizingMask = [.width, .height]
janela.contentView?.addSubview(texto)
janela.makeKeyAndOrderFront(nil)
janela.makeFirstResponder(texto)
app.activate(ignoringOtherApps: true)
let vigia = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown]) {
  evento in
  anotar(evento.type == .keyDown ? "tecla \(evento.keyCode)" : "clique \(evento.locationInWindow)")
  return evento
}
anotar("pronta")
app.run()
