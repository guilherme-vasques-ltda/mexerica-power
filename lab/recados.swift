import AppKit
// Throwaway proof: a chat with a list of people. The title says who is open. Writes down what is sent.
let registro = "/tmp/recados.txt"
let app = NSApplication.shared
app.setActivationPolicy(.regular)
final class Tela: NSObject {
  let janela = NSWindow(contentRect: NSRect(x: 100, y: 200, width: 560, height: 320), styleMask: [.titled, .resizable], backing: .buffered, defer: false)
  let campo = NSTextField(frame: NSRect(x: 160, y: 20, width: 280, height: 26))
  let item = NSView(frame: NSRect(x: 160, y: 205, width: 390, height: 36))
  let ultimo = NSTextField(labelWithString: "No messages")
  let situacao = NSTextField(labelWithString: "")
  var historico = [String: String]()
  var quem = ""
  var silent = false
  var incoming = false
  func botao(_ nome: String, _ x: Int, _ y: Int, _ acao: Selector) {
    let b = NSButton(title: nome, target: self, action: acao)
    b.frame = NSRect(x: x, y: y, width: 110, height: 30)
    janela.contentView!.addSubview(b)
  }
  func montar() {
    item.setAccessibilityElement(true)
    item.setAccessibilityRole(.group)
    ultimo.frame = NSRect(x: 0, y: 0, width: 380, height: 26)
    item.addSubview(ultimo)
    item.setAccessibilityChildren([ultimo])
    janela.contentView!.addSubview(item)
    situacao.frame = NSRect(x: 160, y: 178, width: 380, height: 20)
    janela.contentView!.addSubview(situacao)
    campo.setAccessibilityLabel("Message")
    campo.placeholderString = "Message"
    campo.target = self
    campo.action = #selector(enviar)
    janela.contentView!.addSubview(campo)
    botao("Deliver", 445, 18, #selector(enviar))
    botao("Send", 445, 70, #selector(enviar))
    botao("Bia", 10, 260, #selector(bia))
    botao("Caio", 10, 220, #selector(caio))
    abrir("Bia")
    janela.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    try! "\(ProcessInfo.processInfo.processIdentifier):\(janela.windowNumber)".write(toFile: "/tmp/fixture-window.txt", atomically: true, encoding: .utf8)
  }
  func abrir(_ nome: String) {
    quem = nome
    janela.title = nome + " - Recados"
    ultimo.stringValue = historico[nome] ?? "No messages"
    ultimo.setAccessibilityLabel(ultimo.stringValue)
    situacao.stringValue = historico[nome] == nil ? "" : (incoming ? "Received" : "Delivered")
    item.setAccessibilityLabel(situacao.stringValue)
    NSAccessibility.post(element: item, notification: .titleChanged)
    NSAccessibility.post(element: ultimo, notification: .valueChanged)
  }
  @objc func bia() { abrir("Bia") }
  @objc func caio() { abrir("Caio") }
  @objc func enviar() {
    let linha = quem + ":" + campo.stringValue + "\n"
    let antes = (try? String(contentsOfFile: registro, encoding: .utf8)) ?? ""
    if !incoming { try! (antes + linha).write(toFile: registro, atomically: true, encoding: .utf8) }
    if silent { return }
    historico[quem] = campo.stringValue
    campo.stringValue = ""
    abrir(quem)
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
  let chat = delegado.tela
  switch n.object as? String {
  case "edit":
    chat.campo.stringValue = "Changed by the test"
  case "silent":
    chat.silent = true
  case "incoming":
    chat.incoming = true
  case "focus":
    chat.janela.makeFirstResponder(chat.campo)
  case "inspect":
    break
  default:
    chat.abrir(n.object as? String ?? "Bia")
  }
  let mark = chat.quem + "|" + (chat.campo.stringValue.isEmpty ? "empty" : "draft")
  try! mark.write(toFile: "/tmp/current-chat.txt", atomically: true, encoding: .utf8)
}
app.run()
