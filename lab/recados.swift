import AppKit
// Throwaway proof: a chat with a list of people. The title says who is open. Writes down what is sent.
let registro = "/tmp/recados.txt"
let app = NSApplication.shared
app.setActivationPolicy(.regular)
final class Tela: NSObject {
  let janela = NSWindow(contentRect: NSRect(x: 100, y: 200, width: 560, height: 320), styleMask: [.titled, .resizable], backing: .buffered, defer: false)
  let campo = NSTextField(frame: NSRect(x: 160, y: 20, width: 280, height: 26))
  var y = 230
  var quem = ""
  func botao(_ nome: String, _ x: Int, _ y: Int, _ acao: Selector) {
    let b = NSButton(title: nome, target: self, action: acao)
    b.frame = NSRect(x: x, y: y, width: 110, height: 30)
    janela.contentView!.addSubview(b)
  }
  func montar() {
    campo.setAccessibilityLabel("Message")
    campo.placeholderString = "Message"
    janela.contentView!.addSubview(campo)
    botao("Deliver", 445, 18, #selector(enviar))
    botao("Bia", 10, 260, #selector(bia))
    botao("Caio", 10, 220, #selector(caio))
    abrir("Bia")
    janela.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
  }
  func abrir(_ nome: String) { quem = nome; janela.title = nome + " - Recados" }
  @objc func bia() { abrir("Bia") }
  @objc func caio() { abrir("Caio") }
  @objc func enviar() {
    let linha = quem + ":" + campo.stringValue + "\n"
    let antes = (try? String(contentsOfFile: registro, encoding: .utf8)) ?? ""
    try! (antes + linha).write(toFile: registro, atomically: true, encoding: .utf8)
    let r = NSTextField(labelWithString: "Sent: " + campo.stringValue)
    r.setAccessibilityLabel(r.stringValue)
    campo.stringValue = ""
    r.frame = NSRect(x: 160, y: y, width: 390, height: 20)
    y -= 24
    janela.contentView!.addSubview(r)
  }
}
final class Delegado: NSObject, NSApplicationDelegate {
  let tela = Tela()
  func applicationDidFinishLaunching(_ n: Notification) { tela.montar() }
}
// The proof changes the conversation from outside, as a person's click would.
let delegado = Delegado()
app.delegate = delegado
DistributedNotificationCenter.default().addObserver(forName: .init("prova.abrir"), object: nil, queue: .main) { n in
  delegado.tela.abrir(n.object as? String ?? "Bia")
}
app.run()
