import AppKit
import ApplicationServices

let wanted: Set<String> = ["AXButton","AXTextField","AXTextArea","AXLink","AXPopUpButton","AXCheckBox","AXRadioButton","AXMenuButton","AXComboBox","AXSlider","AXDisclosureTriangle","AXTab","AXSearchField","AXRow","AXCell","AXIncrementor","AXDockItem"]
func attr(_ e: AXUIElement, _ k: String) -> CFTypeRef? { var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, k as CFString, &v) == .success ? v : nil }
let pid = pid_t(CommandLine.arguments[1])!
let app = AXUIElementCreateApplication(pid)
if CommandLine.arguments.contains("--manual") {
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    Thread.sleep(forTimeInterval: 1.5)
}
AXUIElementSetMessagingTimeout(app, 0.5)
let start = Date()
var found: [[String: Any]] = []
var visited = 0
let keys = ["AXRole","AXSubrole","AXPosition","AXSize","AXChildren","AXTitle","AXDescription","AXVisibleChildren","AXVisibleRows","AXEnabled"] as CFArray
func rect(_ p: Any, _ s: Any) -> CGRect? {
    var pt = CGPoint.zero, sz = CGSize.zero
    guard CFGetTypeID(p as CFTypeRef) == AXValueGetTypeID(), CFGetTypeID(s as CFTypeRef) == AXValueGetTypeID(),
          AXValueGetValue(p as! AXValue, .cgPoint, &pt), AXValueGetValue(s as! AXValue, .cgSize, &sz) else { return nil }
    return CGRect(origin: pt, size: sz)
}
func walk(_ e: AXUIElement, _ clip: CGRect, _ depth: Int) {
    if visited > 6000 || depth > 60 || Date().timeIntervalSince(start) > 5 { return }
    visited += 1
    var out: CFArray?
    guard AXUIElementCopyMultipleAttributeValues(e, keys, AXCopyMultipleAttributeOptions(), &out) == .success, let v = out as? [Any] else { return }
    let role = v[0] as? String ?? ""
    let sub = v[1] as? String ?? ""
    let frame = rect(v[2], v[3])
    var inside = clip
    if let f = frame, f.width > 0, f.height > 0 {
        let seen = f.intersection(clip)
        if seen.isNull || seen.width < 2 || seen.height < 2 {
            if role == "AXScrollArea" || role == "AXRow" || role == "AXGroup" || wanted.contains(role) { return }
        } else {
            if wanted.contains(role) && !["AXCloseButton","AXMinimizeButton","AXFullScreenButton","AXZoomButton"].contains(sub) {
                found.append(["role": role, "sub": sub, "x": f.minX, "y": f.minY, "w": f.width, "h": f.height,
                    "name": String(((v[5] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? v[6] as? String ?? "").prefix(60)),
                    "enabled": v[9] as? Bool ?? true])
            }
            if role == "AXScrollArea" || role == "AXWebArea" || role == "AXWindow" { inside = seen }
        }
    }
    let rows = v[8] as? [AXUIElement]
    let visible = v[7] as? [AXUIElement]
    var kids = v[4] as? [AXUIElement] ?? []
    if (role == "AXTable" || role == "AXOutline"), let r = rows { kids = r + kids.filter { attr($0, "AXRole") as? String != "AXRow" && attr($0, "AXRole") as? String != "AXColumn" } }
    else if role == "AXList", let s = visible, !s.isEmpty { kids = s }
    for k in kids { walk(k, inside, depth + 1) }
}
if let at = CommandLine.arguments.firstIndex(of: "--press") {
    let wanted = CommandLine.arguments[at + 1]
    var seen = 0
    func press(_ e: AXUIElement) -> Bool {
        seen += 1
        if seen > 3000 { return false }
        if attr(e, "AXRole") as? String == "AXButton", (attr(e, "AXTitle") as? String == wanted || attr(e, "AXDescription") as? String == wanted) {
            return AXUIElementPerformAction(e, "AXPress" as CFString) == .success
        }
        return (attr(e, "AXChildren") as? [AXUIElement] ?? []).contains(where: press)
    }
    print((attr(app, "AXWindows") as? [AXUIElement] ?? []).contains(where: press))
    exit(0)
}
var window = attr(app, "AXFocusedWindow") ?? (attr(app, "AXWindows") as? [AXUIElement])?.first
var result: [String: Any] = ["trusted": AXIsProcessTrusted()]
if let w = window {
    let win = w as! AXUIElement
    if let p = attr(win, "AXPosition"), let s = attr(win, "AXSize"), let f = rect(p, s) {
        result["window"] = ["x": f.minX, "y": f.minY, "w": f.width, "h": f.height]
        walk(win, f, 0)
    }
}
result["ms"] = Date().timeIntervalSince(start) * 1000
result["visited"] = visited
result["items"] = found
result["scale"] = NSScreen.main?.backingScaleFactor ?? 1
print(String(data: try! JSONSerialization.data(withJSONObject: result), encoding: .utf8)!)
