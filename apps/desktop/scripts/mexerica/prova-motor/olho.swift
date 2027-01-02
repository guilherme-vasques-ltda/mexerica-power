import AppKit
import ApplicationServices
import Darwin

// Looks at the screen from outside the driver: open menus, the app in front, and what a window holds.
func attr(_ item: AXUIElement, _ key: String) -> CFTypeRef? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(item, key as CFString, &value) == .success ? value : nil
}
func text(_ item: AXUIElement, _ key: String) -> String {
  guard let value = attr(item, key) else { return "" }
  if let words = value as? String { return String(words.prefix(600)) }
  if let number = value as? NSNumber { return number.stringValue }
  return ""
}
func say(_ value: Any) {
  let data = try! JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed])
  print(String(data: data, encoding: .utf8)!)
}
func windows(_ pid: pid_t) -> [AXUIElement] {
  let app = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(app, 3)
  return attr(app, kAXWindowsAttribute) as? [AXUIElement] ?? []
}

let words = CommandLine.arguments
switch words[1] {
case "menus":
  let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
  say(all.filter { ($0[kCGWindowLayer as String] as? Int) == 101 }.map {
    ["pid": $0[kCGWindowOwnerPID as String] ?? 0, "app": $0[kCGWindowOwnerName as String] ?? ""]
  })
case "frente":
  let app = NSWorkspace.shared.frontmostApplication
  var title = ""
  if let app, let window = attr(AXUIElementCreateApplication(app.processIdentifier), kAXFocusedWindowAttribute) {
    title = text(window as! AXUIElement, kAXTitleAttribute)
  }
  say(["pid": Int(app?.processIdentifier ?? 0), "app": app?.bundleIdentifier ?? "", "janela": title])
case "janela":
  let wanted = words.count > 3 ? words[3] : ""
  say(windows(pid_t(words[2])!).filter { wanted.isEmpty || text($0, kAXTitleAttribute).contains(wanted) }.map {
    window -> [String: Any] in
    var parts: [[String: String]] = []
    func walk(_ item: AXUIElement, _ depth: Int) {
      if parts.count > 900 || depth > 22 { return }
      parts.append([
        "papel": text(item, kAXRoleAttribute), "titulo": text(item, kAXTitleAttribute),
        "nome": text(item, kAXDescriptionAttribute), "valor": text(item, kAXValueAttribute),
        "escolhido": text(item, kAXSelectedAttribute), "arquivo": text(item, kAXFilenameAttribute),
      ])
      for child in attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? [] { walk(child, depth + 1) }
    }
    walk(window, 0)
    return [
      "titulo": text(window, kAXTitleAttribute), "minimizada": text(window, kAXMinimizedAttribute) == "1",
      "partes": parts,
    ]
  })
case "alvo":
  var info = proc_bsdinfo()
  let size = Int32(MemoryLayout<proc_bsdinfo>.size)
  _ = proc_pidinfo(pid_t(words[2])!, PROC_PIDTBSDINFO, 0, &info, size)
  let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(words[3])!) as? [[String: Any]]
  let box = list?.first?[kCGWindowBounds as String] as? [String: Double] ?? [:]
  say([
    "inicio": "\(info.pbi_start_tvsec):\(info.pbi_start_tvusec)",
    "moldura": ["x": box["X"] ?? 0, "y": box["Y"] ?? 0, "width": box["Width"] ?? 0, "height": box["Height"] ?? 0],
  ] as [String: Any])
case "minimizar":
  for window in windows(pid_t(words[2])!) where text(window, kAXTitleAttribute).contains(words[3]) {
    AXUIElementSetAttributeValue(window, kAXMinimizedAttribute as CFString, kCFBooleanTrue)
  }
  say(true)
case "escape":
  for down in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: down)?.post(tap: .cghidEventTap) }
  say(true)
default: say(false)
}
