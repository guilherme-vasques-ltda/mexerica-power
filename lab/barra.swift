import AppKit
import WebKit
// Throwaway proof: a window that only draws the page of the bar. Its buttons are pressed from outside.
final class Painel: NSPanel {
  override var canBecomeKey: Bool { false }
  override var canBecomeMain: Bool { false }
}
final class Pagina: WKWebView {
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let tela = NSScreen.screens[0]
let painel = Painel(contentRect: NSRect(x: 0, y: 0, width: 480, height: 130),
                    styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
painel.level = .floating
painel.hidesOnDeactivate = false
painel.isOpaque = false
painel.backgroundColor = .clear
painel.hasShadow = false
painel.setFrameTopLeftPoint(NSPoint(x: tela.visibleFrame.midX - 240, y: tela.visibleFrame.maxY))
let pagina = Pagina(frame: painel.contentView!.bounds, configuration: WKWebViewConfiguration())
pagina.autoresizingMask = [.width, .height]
pagina.setValue(false, forKey: "drawsBackground")
painel.contentView!.addSubview(pagina)
pagina.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
if !CommandLine.arguments.contains("hidden") { painel.orderFrontRegardless() }
// Where the page starts on the screen, counted from the top left as the pointer does.
print("frame \(Int(painel.frame.minX)) \(Int(tela.frame.maxY - painel.frame.maxY))")
fflush(stdout)
app.run()
