// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Proof only. "Repeat the click on this kind of target": one sample, then capture, find and click
// without a model, inside one window, with a limit of count and time, stopping on anything odd.
// repeat <app> <x> <y> <half> <max> <seconds> <out.json>   x, y: screen points of the sample's centre
import AppKit
import ApplicationServices
import ScreenCaptureKit

let MARK: Int64 = 0x6d657865
let args = CommandLine.arguments
let appName = args[1]
let sx = Double(args[2])!, sy = Double(args[3])!, half = Double(args[4])!
let maxClicks = Int(args[5])!, maxSeconds = Double(args[6])!, outPath = args[7]
let quiet = 2.5
let risky = ["send","enviar","pay","pagar","buy","comprar","delete","apagar","excluir","remover","remove","trash","lixo","approve","aprovar","autorizar","authorize","confirm","confirmar","submit","publicar","publish","transfer","transferir"]

var log: [[String: Any]] = []
func ms(_ from: UInt64) -> Double { Double(DispatchTime.now().uptimeNanoseconds - from) / 1e6 }
let lock = NSLock()
var person: String? = nil

struct Gray { var w: Int; var h: Int; var p: [UInt8] }
func gray(_ image: CGImage) -> Gray {
  let w = image.width, h = image.height
  var p = [UInt8](repeating: 0, count: w * h)
  p.withUnsafeMutableBytes { raw in
    let c = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    c.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  }
  return Gray(w: w, h: h, p: p)
}
func crop(_ g: Gray, _ x: Int, _ y: Int, _ s: Int) -> Gray {
  var p = [UInt8](); p.reserveCapacity(s * s)
  for j in 0..<s { p.append(contentsOf: g.p[((y + j) * g.w + x)..<((y + j) * g.w + x + s)]) }
  return Gray(w: s, h: s, p: p)
}
/// Mean difference of the template at x, y, reading every step-th pixel; gives up above limit.
func diff(_ g: Gray, _ t: Gray, _ x: Int, _ y: Int, _ step: Int, _ limit: Int) -> Int {
  var sum = 0, n = 0
  let cap = limit * ((t.w + step - 1) / step) * ((t.h + step - 1) / step)
  g.p.withUnsafeBufferPointer { gp in
    t.p.withUnsafeBufferPointer { tp in
      var j = 0
      while j < t.h {
        var i = 0
        while i < t.w {
          sum += min(40, abs(Int(gp[(y + j) * g.w + x + i]) - Int(tp[j * t.w + i]))); n += 1 // one odd patch behind the target does not hide it
          i += step
        }
        if sum > cap { return }
        j += step
      }
    }
  }
  return sum > cap ? 999 : sum / max(n, 1)
}
/// Quarter size, each pixel the average of sixteen: a target a pixel or two off the grid still matches.
func small(_ g: Gray) -> Gray {
  let w = g.w / 4, h = g.h / 4
  var p = [UInt8](repeating: 0, count: w * h)
  g.p.withUnsafeBufferPointer { s in
    for y in 0..<h { for x in 0..<w {
      var sum = 0
      for j in 0..<4 { let row = (y * 4 + j) * g.w + x * 4; sum += Int(s[row]) + Int(s[row + 1]) + Int(s[row + 2]) + Int(s[row + 3]) }
      p[y * w + x] = UInt8(sum / 16)
    } }
  }
  return Gray(w: w, h: h, p: p)
}
func detail(_ t: Gray) -> Int {
  let mean = t.p.reduce(0) { $0 + Int($1) } / t.p.count
  return t.p.reduce(0) { $0 + min(40, abs(Int($1) - mean)) } / t.p.count
}
/// Every place that looks like the template, best first, one per neighbourhood.
func find(_ g: Gray, _ t: Gray) -> [(x: Int, y: Int, d: Int)] {
  let gs = small(g)
  // How different it may be depends on how much there is to recognise: a thin outline allows little.
  // The small picture only orders the places to look at; the full one decides.
  let close = min(14, max(3, detail(t) / 3))
  var rough: [(x: Int, y: Int, d: Int)] = []
  let gather = NSLock()
  // Both pictures shrink by four, so the sample is tried at each half step of that grid.
  DispatchQueue.concurrentPerform(iterations: 4) { phase in
    let px = (phase % 2) * 2, py = (phase / 2) * 2
    let ts = small(crop(t, px, py, t.w - 4))
    let loose = min(16, max(3, detail(ts) * 6 / 10))
    var mine: [(x: Int, y: Int, d: Int)] = []
    for y in 0...(gs.h - ts.h) {
      for x in 0...(gs.w - ts.w) {
        let d = diff(gs, ts, x, y, 1, loose)
        let fx = x * 4 - px, fy = y * 4 - py
        if d <= loose, fx >= 0, fy >= 0, fx + t.w <= g.w, fy + t.h <= g.h { mine.append((fx, fy, d)) }
      }
    }
    gather.lock(); rough += mine; gather.unlock()
  }
  rough.sort { $0.d < $1.d }
  var found: [(x: Int, y: Int, d: Int)] = []
  var tried: [(Int, Int)] = []
  for r in rough {
    if tried.contains(where: { abs($0.0 - r.x) < 4 && abs($0.1 - r.y) < 4 }) { continue }
    tried.append((r.x, r.y))
    var best = (x: r.x, y: r.y, d: 999)
    for yy in max(0, r.y - 4)...min(g.h - t.h, r.y + 4) {
      for xx in max(0, r.x - 4)...min(g.w - t.w, r.x + 4) {
        let d = diff(g, t, xx, yy, 2, min(best.d, close))
        if d < best.d { best = (xx, yy, d) }
      }
    }
    if best.d <= close { found.append(best) }
    if tried.count >= 300 { break }
  }
  // Of places that overlap, the one that matches best.
  found.sort { $0.d < $1.d }
  return found.enumerated().filter { i, one in !found[..<i].contains { abs($0.x - one.x) < t.w && abs($0.y - one.y) < t.h } }.map { $0.element }
}

final class Frames: NSObject, SCStreamOutput {
  var image: CGImage? = nil
  var at: UInt64 = 0
  var count = 0
  let context = CIContext()
  func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
    guard let pixels = CMSampleBufferGetImageBuffer(buffer) else { return }
    let ci = CIImage(cvPixelBuffer: pixels)
    let made = context.createCGImage(ci, from: ci.extent)
    lock.lock(); image = made; at = DispatchTime.now().uptimeNanoseconds; count += 1; lock.unlock()
  }
}

func windows() -> [[String: Any]] {
  CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
}
func bounds(_ w: [String: Any]) -> CGRect { CGRect(dictionaryRepresentation: w[kCGWindowBounds as String] as! CFDictionary)! }
func topAt(_ point: CGPoint) -> Int? {
  // The Dock and the window server keep whole-screen layers that take no click.
  windows().first { bounds($0).contains(point) && ($0[kCGWindowAlpha as String] as? Double ?? 1) > 0.05 && !["Dock", "Window Server"].contains($0[kCGWindowOwnerName as String] as? String ?? "") }?[kCGWindowNumber as String] as? Int
}
func str(_ e: AXUIElement, _ a: String) -> String { var v: CFTypeRef?; AXUIElementCopyAttributeValue(e, a as CFString, &v); return v as? String ?? "" }
/// A button or link under the point is only clicked when its name says it does nothing risky.
func refused(_ pid: pid_t, _ point: CGPoint) -> String? {
  var hit: AXUIElement?
  guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(point.x), Float(point.y), &hit) == .success, var e = hit else { return "nothing readable under the point" }
  var names = ""
  var control = false
  for _ in 0..<4 {
    let role = str(e, kAXRoleAttribute)
    names += " " + str(e, kAXTitleAttribute) + " " + str(e, kAXDescriptionAttribute) + " " + str(e, kAXValueAttribute)
    if ["AXButton", "AXLink", "AXMenuItem", "AXPopUpButton", "AXCheckBox", "AXRadioButton"].contains(role) { control = true }
    var p: CFTypeRef?
    if AXUIElementCopyAttributeValue(e, kAXParentAttribute as CFString, &p) != .success { break }
    e = p as! AXUIElement
    if str(e, kAXRoleAttribute) == "AXWebArea" || str(e, kAXRoleAttribute) == "AXWindow" { break }
  }
  let words = names.lowercased().split { !$0.isLetter }.map(String.init)
  if let bad = words.first(where: { risky.contains($0) }) { return "the control says " + bad }
  if control && words.isEmpty { return "a control with no name" }
  return nil
}

func picture(_ path: String) -> Gray { gray(NSBitmapImageRep(data: FileManager.default.contents(atPath: path)!)!.cgImage!) }
if let list = ProcessInfo.processInfo.environment["PROBE"] {
  let t = crop(picture(ProcessInfo.processInfo.environment["SAMPLE"]!), Int(sx - half), Int(sy - half), Int(half * 2))
  print("detail", detail(t), detail(small(t)))
  for path in list.split(separator: ",") {

    let g = picture(String(path)); let t0 = DispatchTime.now().uptimeNanoseconds
    let places = find(g, t)
    print(path, places.map { "(\($0.x + Int(half)),\($0.y + Int(half))) d\($0.d)" }, String(format: "%.1f ms", ms(t0)))
  }
  exit(0)
}

/// The kind of thing under a point and the page or window part that holds it.
func kind(_ pid: pid_t, _ point: CGPoint) -> String {
  var hit: AXUIElement?
  guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(point.x), Float(point.y), &hit) == .success, var e = hit else { return "?" }
  let control = ["AXButton", "AXLink", "AXCheckBox", "AXRadioButton", "AXMenuItem"].contains(str(e, kAXRoleAttribute)) ? str(e, kAXRoleAttribute) : "other"
  for _ in 0..<30 {
    if str(e, kAXRoleAttribute) == "AXWebArea" { return control + " in page" }
    var p: CFTypeRef?
    if AXUIElementCopyAttributeValue(e, kAXParentAttribute as CFString, &p) != .success { break }
    e = p as! AXUIElement
  }
  return control + " in window"
}
let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
  eventsOfInterest: [CGEventType.keyDown, .mouseMoved, .leftMouseDown, .rightMouseDown, .scrollWheel, .leftMouseDragged].reduce(CGEventMask(0)) { $0 | (1 << $1.rawValue) },
  callback: { _, type, event, _ in
    if event.getIntegerValueField(.eventSourceUserData) != MARK { lock.lock(); person = "input that was not ours (type \(type.rawValue))"; lock.unlock() }
    return Unmanaged.passUnretained(event)
  }, userInfo: nil)
guard let tap else { print("no event tap"); exit(2) }
Thread { let s = CFMachPortCreateRunLoopSource(nil, tap, 0); CFRunLoopAddSource(CFRunLoopGetCurrent(), s, .commonModes); CFRunLoopRun() }.start()

func click(_ p: CGPoint) {
  let source = CGEventSource(stateID: .hidSystemState)
  for type in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
    let e = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: p, mouseButton: .left)!
    e.setIntegerValueField(.eventSourceUserData, value: MARK)
    if type != .mouseMoved { e.setIntegerValueField(.mouseEventClickState, value: 1) }
    e.post(tap: .cghidEventTap)
  }
}

let began = DispatchTime.now().uptimeNanoseconds
var stopped = ""
var outside = 0
var skipped = 0
var setup: [String: Any] = [:]
let done = DispatchSemaphore(value: 0)
Task {
  defer { done.signal() }
  do {
    let centre = CGPoint(x: sx, y: sy)
    guard let app = NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == appName }) else { stopped = "no app"; return }
    let pid = app.processIdentifier
    guard let window = windows().first(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid && ($0[kCGWindowLayer as String] as? Int) == 0 && bounds($0).contains(centre) }) else { stopped = "no window of the app at the point"; return }
    let id = window[kCGWindowNumber as String] as! Int
    let frame = bounds(window)
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let shared = content.windows.first(where: { Int($0.windowID) == id }) else { stopped = "window not capturable"; return }
    let config = SCStreamConfiguration()
    config.width = Int(frame.width); config.height = Int(frame.height)
    config.showsCursor = false
    config.minimumFrameInterval = CMTime(value: 1, timescale: 60)
    config.queueDepth = 3
    config.pixelFormat = kCVPixelFormatType_32BGRA
    let frames = Frames()
    let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: shared), configuration: config, delegate: nil)
    try stream.addStreamOutput(frames, type: .screen, sampleHandlerQueue: DispatchQueue(label: "frames"))
    try await stream.startCapture()
    for _ in 0..<100 where frames.count == 0 { try await Task.sleep(nanoseconds: 20_000_000) }
    lock.lock(); let first = frames.image; lock.unlock()
    guard let first else { stopped = "no frame"; return }
    let g = gray(first)
    let size = Int(half * 2)
    let template = crop(g, Int(sx - frame.minX - half), Int(sy - frame.minY - half), size)
    // A plain patch looks like any other plain patch: it names no target.
    if detail(template) < 6 { stopped = "refused: the sample has nothing to recognise"; try? await stream.stopCapture(); return }
    setup = ["window": ["x": frame.minX, "y": frame.minY, "w": frame.width, "h": frame.height], "sample": size, "image": [g.w, g.h]]
    lock.lock(); person = nil; lock.unlock()
    // The first question wakes a browser's accessibility, which then takes a moment to answer.
    var wanted = kind(pid, centre)
    for _ in 0..<10 where !wanted.hasSuffix("in page") { usleep(150_000); wanted = kind(pid, centre) }
    setup["kind"] = wanted
    var last: CGPoint? = nil
    var lastClick = DispatchTime.now().uptimeNanoseconds
    var used = 0
    var waiting = false
    var empty: UInt64? = nil
    while log.count < maxClicks {
      if ms(began) > maxSeconds * 1000 { stopped = "time limit"; break }
      lock.lock(); let someone = person; let image = frames.image; let at = frames.at; let count = frames.count; lock.unlock()
      if let someone { stopped = someone; break }
      if count == used || at <= lastClick && last != nil {
        if ms(max(at, lastClick)) > quiet * 1000 { stopped = empty == nil ? "nothing changed" : "no target left"; break }
        usleep(2000); continue
      }
      used = count
      let t0 = DispatchTime.now().uptimeNanoseconds
      let now = gray(image!)
      let t1 = DispatchTime.now().uptimeNanoseconds
      var places = find(now, template).map { CGPoint(x: frame.minX + Double($0.x) + half, y: frame.minY + Double($0.y) + half) }
      // The one just clicked may still be drawn: it is not a new target.
      // One click per target: the one just clicked has to leave before the next click.
      if waiting, let last {
        if places.contains(where: { hypot($0.x - last.x, $0.y - last.y) < 8 }) {
          if ms(lastClick) > quiet * 1000 { stopped = "the click changed nothing"; break }
          continue
        }
        waiting = false
      }
      places.sort { ($0.y, $0.x) < ($1.y, $1.x) }
      let t2 = DispatchTime.now().uptimeNanoseconds
      // Looks alike but is another kind of thing, or sits outside the page of the sample: not a target.
      let alike = places.count
      guard let target = places.first(where: { kind(pid, $0) == wanted }) else {
        skipped = max(skipped, alike)
        // The page may still be drawing the next one.
        empty = empty ?? DispatchTime.now().uptimeNanoseconds
        if ms(empty!) > quiet * 1000 { stopped = "no target left"; break }
        continue
      }
      empty = nil
      guard let front = NSWorkspace.shared.frontmostApplication, front.processIdentifier == pid else { stopped = "another app in front"; break }
      guard let same = windows().first(where: { ($0[kCGWindowNumber as String] as? Int) == id }), bounds(same) == frame else { stopped = "the window moved, changed size or closed"; break }
      if !frame.contains(target) { stopped = "target outside the window"; break }
      if topAt(target) != id { stopped = "something is over the target"; break }
      if let why = refused(pid, target) { stopped = "refused: " + why; break }
      let t3 = DispatchTime.now().uptimeNanoseconds
      lock.lock(); let again = person; lock.unlock()
      if let again { stopped = again; break }
      click(target)
      let t4 = DispatchTime.now().uptimeNanoseconds
      if !frame.contains(target) { outside += 1 }
      log.append(["x": target.x, "y": target.y, "wait": log.isEmpty ? 0 : Double(at) / 1e6 - Double(lastClick) / 1e6,
        "pickup": Double(t0) / 1e6 - Double(at) / 1e6, "image": Double(t1 - t0) / 1e6, "find": Double(t2 - t1) / 1e6,
        "guards": Double(t3 - t2) / 1e6, "click": Double(t4 - t3) / 1e6, "sinceLast": log.isEmpty ? 0 : Double(t4 - lastClick) / 1e6])
      last = target; lastClick = t4; waiting = true
    }
    if stopped.isEmpty { stopped = "count limit" }
    try? await stream.stopCapture()
  } catch { stopped = "error: \(error)" }
}
done.wait()
let out: [String: Any] = ["setup": setup, "stopped": stopped, "clicks": log, "outside": outside, "lookAlikesLeft": skipped, "ms": ms(began)]
try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted]).write(to: URL(fileURLWithPath: outPath))
print("clicks \(log.count) stopped: \(stopped) outside \(outside)")
