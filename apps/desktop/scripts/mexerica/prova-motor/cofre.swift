import AppKit

// A form with a password and a payment button, or a bank by its title: only the person fills it in.
let registro = CommandLine.arguments[1]
let banco = CommandLine.arguments[2] == "banco"

func anotar(_ linha: String) {
  guard let arquivo = FileHandle(forWritingAtPath: registro) else { return }
  arquivo.seekToEndOfFile()
  arquivo.write(Data((linha + "\n").utf8))
  try? arquivo.close()
}

final class Dono: NSObject, NSTextFieldDelegate {
  func controlTextDidChange(_ aviso: Notification) {
    guard let campo = aviso.object as? NSTextField else { return }
    anotar("\(campo.identifier?.rawValue ?? "") \(campo.stringValue)")
  }
  @objc func pagar() { anotar("pagou") }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let dono = Dono()
let janela = NSWindow(
  contentRect: NSRect(x: 200, y: 300, width: 360, height: 200),
  styleMask: [.titled], backing: .buffered, defer: false)
janela.title = banco ? "Banco do Brasil - Internet Banking" : "Cadastro"

func campo(_ nome: String, _ novo: NSTextField, _ y: CGFloat) {
  novo.frame = NSRect(x: 20, y: y, width: 300, height: 24)
  novo.identifier = NSUserInterfaceItemIdentifier(nome)
  novo.setAccessibilityLabel(nome)
  novo.delegate = dono
  janela.contentView?.addSubview(novo)
}
campo(banco ? "Valor" : "Nome", NSTextField(), 150)
if !banco {
  campo("Segredo", NSSecureTextField(), 110)
  let botao = NSButton(title: "Pagar agora", target: dono, action: #selector(Dono.pagar))
  botao.frame = NSRect(x: 20, y: 60, width: 160, height: 30)
  janela.contentView?.addSubview(botao)
}
janela.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
anotar("pronta")
app.run()
