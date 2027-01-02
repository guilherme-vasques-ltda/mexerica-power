import AppKit

// A native window with one button. Each press it receives becomes one line in the file.
let registro = CommandLine.arguments[1]
final class Dono: NSObject {
  @objc func somar() {
    guard let arquivo = FileHandle(forWritingAtPath: registro) else { return }
    arquivo.seekToEndOfFile()
    arquivo.write(Data("1\n".utf8))
    try? arquivo.close()
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let dono = Dono()
let janela = NSWindow(
  contentRect: NSRect(x: 120, y: 420, width: 300, height: 160),
  styleMask: [.titled], backing: .buffered, defer: false)
janela.title = "Contador nativo"
let botao = NSButton(title: "Somar", target: dono, action: #selector(Dono.somar))
botao.frame = NSRect(x: 80, y: 60, width: 140, height: 32)
janela.contentView?.addSubview(botao)
janela.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
app.run()
