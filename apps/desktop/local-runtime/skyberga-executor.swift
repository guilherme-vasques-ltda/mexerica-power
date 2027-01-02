// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
import Carbon
import CryptoKit
import Darwin
import Foundation
import ScreenCaptureKit
import Security

private func fingerprint(_ text: String) -> String {
    SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
}

private struct ControlIdentity: Decodable {
    let identifier, title, description, label: String?

    private func digest(_ item: AXUIElement, _ attribute: String) -> (read: Bool, hash: String?) {
        var value: CFTypeRef?
        let status = AXUIElementCopyAttributeValue(item, attribute as CFString, &value)
        // A text view, as in TextEdit, answers with a plain failure when it has no description.
        if [.noValue, .attributeUnsupported, .failure].contains(status) { return (true, nil) }
        guard status == .success, let text = value as? String else { return (false, nil) }
        return (true, text.isEmpty ? nil : fingerprint(text))
    }

    /// The driver names a field with no title by the words beside it, as in "Save As:".
    private func captioned(_ item: AXUIElement) -> Bool {
        guard let title, let caption = element(attr(item, kAXTitleUIElementAttribute)) else { return false }
        return title == digest(caption, kAXValueAttribute).hash || title == digest(caption, kAXTitleAttribute).hash
    }

    /// A field with no name at all, as many search boxes, is told by having none in the same place.
    func matches(_ item: AXUIElement) -> Bool {
        let role = attr(item, kAXRoleAttribute) as? String ?? ""
        guard identifier != nil || title != nil || description != nil || label != nil ||
              (textRoles + DateField.roles).contains(role) else { return false }
        let currentID = digest(item, kAXIdentifierAttribute)
        let currentTitle = digest(item, kAXTitleAttribute)
        let currentDescription = digest(item, kAXDescriptionAttribute)
        guard currentID.read, currentTitle.read, currentDescription.read,
              currentID.hash == identifier,
              currentTitle.hash == title || (currentTitle.hash == nil && captioned(item)),
              currentDescription.hash == description else { return false }
        // The driver names a text view by what is written in it, which its identifier outlives.
        guard let label, identifier == nil else { return true }
        return label == title || label == currentDescription.hash ||
            label == digest(item, kAXValueAttribute).hash ||
            label == digest(item, kAXPlaceholderValueAttribute).hash ||
            label == digest(item, "AXLabel").hash
    }
}

private struct Request: Decodable {
    let pid: Int32
    let startTime: String
    let windowId: CGWindowID
    let mode, action, role, deadlineNs: String
    let bounds: Bounds
    let controlIdentity: ControlIdentity?
    let draft: DraftCheck?
    let eventTag: Int64
    let button, text, direction, keys, menu: String?
    let drop: Bounds?
    let amount: Double?
    let hold: Bool?
    var chosen: Chosen?
    var seen: SeenCheck?
    /// The item of a menu is pressed only while it is the one marked in the menu that is open.
    var marked: Bool?
    var appHasKeyboard: Bool?
}

private struct Bounds: Decodable {
    let x, y, width, height: Double
    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
    var valid: Bool {
        [x, y, width, height].allSatisfy(\.isFinite) && width > 0 && height > 0
    }
}

private struct DraftCheck: Decodable {
    let title, text, role: String
    let bounds: Bounds
    let identity: ControlIdentity

    func matches(_ app: AXUIElement, _ window: AXUIElement, _ request: Request) -> Bool {
        guard let field = place(app, window, request) else { return false }
        if let date = DateField(field) { return date.texts().contains { fingerprint($0) == text } }
        return written(field).map { fingerprint($0) == text } == true
    }

    /// The very field this was written in, whatever it holds now.
    func place(_ app: AXUIElement, _ window: AXUIElement, _ request: Request) -> AXUIElement? {
        guard request.action == "click" || request.action == "live_keys",
              bounds.valid, (textRoles + DateField.roles).contains(role),
              [attr(window, kAXTitleAttribute) as? String, windowName(request)].contains(where: { $0.map(fingerprint) == title }),
              let area = frame(window) else { return nil }
        let inView = !area.contains(bounds.rect) ? nil : request.mode == "background"
            ? exactBackgroundElement(app, area, request, field: self)
            : exactElementAtCenter(app, request, field: self)
        // Keys go where the cursor is. For a click, the page may have scrolled past the field.
        let candidate = inView ?? (request.action == "click" && !covered(app, area, bounds.rect)
            ? onlyPageField(in: window, role, bounds.rect) : nil)
        guard let field = candidate, !secure(field), let enclosing = container(field, in: area),
              CFEqual(enclosing, window) else { return nil }
        if request.action == "live_keys" {
            guard let keys = request.keys, let key = keys.split(separator: "+").last,
                  key == "return" || key == "enter" || LiveKeys.draftShortcuts.contains(keys),
                  let focused = element(attr(app, kAXFocusedUIElementAttribute)), CFEqual(field, focused)
            else { return nil }
        }
        var pid: pid_t = 0
        guard AXUIElementGetPid(field, &pid) == .success, pid == request.pid,
              identity.matches(field) else { return nil }
        return field
    }
}

/// A stretch of the text of a field, which "undo" selected. It only writes while that is still what is
/// selected, in the same text, where the cursor is: the page may take the cursor elsewhere meanwhile.
private struct Chosen: Decodable {
    let at, length: Int
    let whole: String

    func holds(_ app: AXUIElement) -> Bool {
        var now = CFRange()
        guard let field = element(attr(app, kAXFocusedUIElementAttribute)), !secure(field),
              let role = attr(field, kAXRoleAttribute) as? String, textRoles.contains(role),
              let text = written(field), fingerprint(text) == whole,
              let value = attr(field, kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID(),
              AXValueGetValue(unsafeBitCast(value, to: AXValue.self), .cfRange, &now) else { return false }
        return now.location == at && now.length == length
    }
}

/// The window with the focus of the app in front, when it is the one asked about. In the background it
/// may be covered, and then it is the only one of its app in that place. `read` runs in between: what
/// it answers counts only if nothing of that changed meanwhile.
private func inPlace<T>(_ request: Request, deadline: UInt64,
                        _ read: (AXUIElement, AXUIElement) -> T?) -> T? {
    let behind = request.mode == "background"
    let ahead = { behind || NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid }
    guard allowedProcess(request), let area = windowFrame(request), ahead() else { return nil }
    let app = AXUIElementCreateApplication(request.pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    let open = behind ? attr(app, kAXWindowsAttribute) as? [AXUIElement] ?? []
        : [element(attr(app, kAXFocusedWindowAttribute))].compactMap { $0 }
    let found = open.filter { frame($0).map { near($0, area) } ?? false }
    guard found.count == 1, let answer = read(app, found[0]) else { return nil }
    return allowedProcess(request) && windowFrame(request) == area && ahead() &&
        DispatchTime.now().uptimeNanoseconds < deadline ? answer : nil
}

private struct DraftProbe: Decodable {
    let pid: Int32
    let startTime: String
    let windowId: CGWindowID
    let draft: DraftCheck
    let keys: String?

    func matches() -> Bool {
        let deadline = DispatchTime.now().uptimeNanoseconds + 500_000_000
        let request = Request(pid: pid, startTime: startTime, windowId: windowId, mode: "act",
                              action: keys == nil ? "click" : "live_keys", role: draft.role,
                              deadlineNs: String(deadline), bounds: draft.bounds, controlIdentity: nil,
                              draft: draft, eventTag: 0, button: nil, text: nil, direction: nil,
                              keys: keys, menu: nil, drop: nil, amount: nil, hold: nil)
        return inPlace(request, deadline: deadline) { draft.matches($0, $1, request) ? true : nil } == true
    }
}

/// The text of the message about to go, for the question on the bar. It is the field that was
/// written in or, when that is not known, the one with the cursor. A field of one line may be the
/// subject, so it only counts when a key sends it or the message was just written there. Never a
/// password.
private struct MessageProbe: Decodable {
    let pid: Int32
    let startTime: String
    let windowId: CGWindowID
    let behind: Bool
    let draft: DraftCheck?
    let byCursor: Bool
    /// What is around the field was already read from the page.
    let alone: Bool?

    struct Message: Encodable {
        let text: String
        let around: Around?
    }

    func read() -> Message? {
        let deadline = DispatchTime.now().uptimeNanoseconds + 500_000_000
        let request = Request(pid: pid, startTime: startTime, windowId: windowId, mode: behind ? "background" : "act",
                              action: "click", role: draft?.role ?? "AXTextArea",
                              deadlineNs: String(deadline),
                              bounds: draft?.bounds ?? Bounds(x: 0, y: 0, width: 1, height: 1),
                              controlIdentity: nil, draft: draft, eventTag: 0, button: nil, text: nil,
                              direction: nil, keys: nil, menu: nil, drop: nil, amount: nil, hold: nil)
        return inPlace(request, deadline: deadline) { app, window in
            guard !IsSecureEventInputEnabled(),
                  let field = draft?.place(app, window, request) ?? focused(app, window)
            else { return nil }
            guard let text = written(field) else { return nil }
            return Message(text: onlyText(field, until: deadline) ? text : text + "\u{FFFC}",
                           around: alone == true ? nil : Around(field, until: deadline))
        }
    }

    private func focused(_ app: AXUIElement, _ window: AXUIElement) -> AXUIElement? {
        guard let field = element(attr(app, kAXFocusedUIElementAttribute)), !secure(field),
              let role = attr(field, kAXRoleAttribute) as? String,
              byCursor ? textRoles.contains(role) : role == "AXTextArea",
              let enclosing = container(field, in: frame(window)), CFEqual(enclosing, window) else { return nil }
        return field
    }
}

/// What stands around the field of a message, nearest first, for the app to tell whether something other
/// than its text goes too: a preview of a photo or a file sits beside the field, not in it. Only the
/// page, or the window, that holds the field is looked at, and only near it.
private struct Around: Encodable {
    struct Item: Encodable {
        let parent: Int?
        /// How many levels up from the field it hangs, and whether it comes before it.
        let level: Int
        let before: Bool
        let role: String
        let subrole: String?
        let name: String?
        let text: String?
        let source: String?
        let x, y, width, height: Int
    }
    let field: Item
    var items: [Item] = []
    /// Whether all that is near was read.
    var whole = true

    private static let reach: CGFloat = 420
    private static let most = 400
    private static let keys = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute,
                               kAXValueAttribute, "AXFrame", kAXURLAttribute, kAXChildrenAttribute] as CFArray
    private struct Read {
        let values: [CFTypeRef]
        init?(_ item: AXUIElement) {
            var found: CFArray?
            guard AXUIElementCopyMultipleAttributeValues(item, Around.keys, [], &found) == .success,
                  let all = found as? [CFTypeRef], all.count == 8 else { return nil }
            values = all
        }
        func string(_ at: Int) -> String? { (values[at] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(300)) } }
        var children: [AXUIElement] { values[7] as? [AXUIElement] ?? [] }
        var frame: CGRect? {
            var rect = CGRect.zero
            guard CFGetTypeID(values[5]) == AXValueGetTypeID(),
                  AXValueGetValue(unsafeBitCast(values[5], to: AXValue.self), .cgRect, &rect) else { return nil }
            return rect
        }
        func item(_ parent: Int?, _ level: Int, _ before: Bool, _ frame: CGRect) -> Item {
            let source = (values[6] as? URL)?.absoluteString ?? (values[6] as? String)
            let says = [2, 3].compactMap(string)
            return Item(parent: parent, level: level, before: before, role: string(0) ?? "", subrole: string(1),
                        name: says.first, text: string(0) == "AXStaticText" ? string(4) : nil,
                        source: source.map { String(fingerprint($0).prefix(16)) },
                        x: Int(frame.minX), y: Int(frame.minY), width: Int(frame.width), height: Int(frame.height))
        }
    }

    init?(_ field: AXUIElement, until deadline: UInt64) {
        guard let own = Read(field), let place = own.frame else { return nil }
        self.field = own.item(nil, 0, false, place)
        let near = CGRect(x: -100_000, y: place.minY - Self.reach, width: 200_000, height: place.height + 2 * Self.reach)
        var inner = field
        for level in 1...40 {
            guard let outer = element(attr(inner, kAXParentAttribute)), let read = Read(outer) else { whole = false; return }
            let role = read.string(0) ?? ""
            let all = read.children
            guard let at = all.firstIndex(where: { CFEqual($0, inner) }) else { whole = false; return }
            add(all[..<at].reversed(), level, true, near, deadline)
            add(Array(all[(at + 1)...]), level, false, near, deadline)
            if ["AXWindow", "AXSheet", "AXApplication"].contains(role) || (role == "AXWebArea" && !Self.framed(outer)) { return }
            inner = outer
        }
        whole = false
    }

    /// A page inside another: what goes with its message may be in the one around it.
    private static func framed(_ page: AXUIElement) -> Bool {
        var above = element(attr(page, kAXParentAttribute))
        for _ in 0..<40 {
            guard let place = above else { return true }
            let role = attr(place, kAXRoleAttribute) as? String
            if role == "AXWebArea" { return true }
            if role == "AXWindow" { return false }
            above = element(attr(place, kAXParentAttribute))
        }
        return true
    }

    private mutating func add<S: Sequence>(_ side: S, _ level: Int, _ before: Bool, _ near: CGRect, _ deadline: UInt64)
    where S.Element == AXUIElement {
        var away = 0
        for item in side {
            guard away < 12 else { return }
            away = add(item, nil, level, before, near, deadline) ? 0 : away + 1
            guard whole else { return }
        }
    }

    private mutating func add(_ item: AXUIElement, _ parent: Int?, _ level: Int, _ before: Bool, _ near: CGRect,
                              _ deadline: UInt64) -> Bool {
        guard items.count < Self.most, DispatchTime.now().uptimeNanoseconds < deadline, let read = Read(item) else {
            whole = false
            return false
        }
        guard let place = read.frame else { return false }
        // An empty frame may still hold what is seen.
        guard place.isEmpty || place.intersects(near) else { return false }
        let here = items.count
        items.append(read.item(parent, level, before, place))
        guard !textRoles.contains(items[here].role) else { return true }
        for child in read.children { _ = add(child, here, level, before, near, deadline); guard whole else { break } }
        return true
    }
}

/// The texts of the fields of a form, for its question: all of them from one look at the page, or none.
private struct FieldsProbe: Decodable {
    let pid: Int32
    let startTime: String
    let windowId: CGWindowID
    let behind: Bool
    let drafts: [DraftCheck]

    func read() -> [String]? {
        let deadline = DispatchTime.now().uptimeNanoseconds + 500_000_000
        let asked = drafts.map { draft in
            (draft, Request(pid: pid, startTime: startTime, windowId: windowId,
                            mode: behind ? "background" : "act", action: "click", role: draft.role,
                            deadlineNs: String(deadline), bounds: draft.bounds, controlIdentity: nil,
                            draft: draft, eventTag: 0, button: nil, text: nil, direction: nil, keys: nil,
                            menu: nil, drop: nil, amount: nil, hold: nil))
        }
        guard let first = asked.first else { return nil }
        return inPlace(first.1, deadline: deadline) { app, window in
            guard !IsSecureEventInputEnabled() else { return nil }
            var texts: [String] = []
            for (draft, request) in asked {
                guard let field = draft.place(app, window, request), let text = written(field) else { return nil }
                texts.append(onlyText(field, until: deadline) ? text : text + "\u{FFFC}")
            }
            return texts
        }
    }
}

private struct Evidence: Encodable {
    let verified: Bool
    let via: String?
    let observedSummary: String?
    /// The press closed the sheet of its own button, and left the window under it with nothing over it.
    var closed: Bool?
}

private struct KeyboardLayout {
    // Carbon's selected layout and keyboard hardware type must be read on the main thread.
    static func key(for wanted: String) -> CGKeyCode? {
        precondition(Thread.isMainThread)
        guard wanted.utf16.count == 1,
              let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
              let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
        else { return nil }
        let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue()
        guard let bytes = CFDataGetBytePtr(data) else { return nil }
        let layout = UnsafeRawPointer(bytes).assumingMemoryBound(to: UCKeyboardLayout.self)
        for key in UInt16(0)..<128 {
            var dead: UInt32 = 0
            var length = 0
            var chars = [UniChar](repeating: 0, count: 8)
            let result = UCKeyTranslate(layout, key, UInt16(kUCKeyActionDown), 0,
                                        UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask),
                                        &dead, chars.count, &length, &chars)
            if result == noErr && String(utf16CodeUnits: chars, count: length) == wanted { return key }
        }
        return nil
    }
}

private func attr(_ item: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(item, key as CFString, &value) == .success ? value : nil
}
private func element(_ value: CFTypeRef?) -> AXUIElement? {
    guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return unsafeBitCast(value, to: AXUIElement.self)
}
private let textRoles = ["AXTextField", "AXTextArea", "AXComboBox"]
/// What is written in a field. An empty note of Notes answers that it has no value.
private func written(_ item: AXUIElement) -> String? {
    var value: CFTypeRef?
    let result = AXUIElementCopyAttributeValue(item, kAXValueAttribute as CFString, &value)
    if result == .success, let text = value as? String { return text }
    guard let role = attr(item, kAXRoleAttribute) as? String, textRoles.contains(role), !secure(item),
          result == .noValue || attr(item, kAXNumberOfCharactersAttribute) as? Int == 0 else { return nil }
    return ""
}
/// Whether all that a field holds is text. Chrome gives an image in a message as two line breaks, with
/// nothing in the value to tell it: only what is inside the field does. What was not read to the end
/// counts as something else. In a field of one line the browser has parts of its own, that nobody wrote:
/// the arrows of a number and, in Safari, the button that fills in a name or a phone. Safari only says it
/// can fill in a real field, which holds no image, never a box of the page that is written in like one.
private func onlyText(_ field: AXUIElement, until deadline: UInt64) -> Bool {
    let holders = ["AXGroup", "AXLink", "AXList", "AXHeading", "AXStaticText", "AXListMarker"]
    let oneLine = attr(field, kAXRoleAttribute) as? String == "AXTextField"
    let filledIn = attr(field, "AXValueAutofillAvailable") as? Bool == true
    var pending = (attr(field, kAXChildrenAttribute) as? [AXUIElement] ?? []).filter {
        let role = attr($0, kAXRoleAttribute) as? String
        return !oneLine || !(role == "AXIncrementor" || (filledIn && role == "AXButton"))
    }
    var left = 1_000
    while let item = pending.popLast() {
        left -= 1
        guard left > 0, DispatchTime.now().uptimeNanoseconds < deadline,
              let role = attr(item, kAXRoleAttribute) as? String, holders.contains(role) else { return false }
        let inside = attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? []
        if role == "AXGroup", inside.isEmpty,
           (attr(item, kAXDescriptionAttribute) as? String)?.isEmpty == false { return false }
        pending.append(contentsOf: inside)
    }
    return true
}
/// The window of a control, or the open menu of an item, which belongs to no window. The controls of
/// the windows that open and save a file name no window either: only their parents lead to it. A control
/// in any other sheet names the window under it, and the sheet, when that is the `target`, only as what is on top.
private func container(_ item: AXUIElement, in target: CGRect?) -> AXUIElement? {
    if let target, let top = element(attr(item, kAXTopLevelUIElementAttribute)),
       attr(top, kAXRoleAttribute) as? String == "AXSheet", frame(top).map({ near($0, target) }) == true { return top }
    if let window = element(attr(item, kAXWindowAttribute)) { return window }
    var above = element(attr(item, kAXParentAttribute))
    var window: AXUIElement?
    for _ in 0..<16 {
        guard window == nil, let place = above else { break }
        let role = attr(place, kAXRoleAttribute) as? String
        if role == "AXSheet" { return place }
        if role == "AXWindow" { window = place }
        above = element(attr(place, kAXParentAttribute))
    }
    guard attr(item, kAXRoleAttribute) as? String == "AXMenuItem",
          let menu = element(attr(item, kAXParentAttribute)),
          attr(menu, kAXRoleAttribute) as? String == "AXMenu" else { return window }
    return menu
}
private func frame(_ item: AXUIElement) -> CGRect? {
    guard let position = attr(item, kAXPositionAttribute), let size = attr(item, kAXSizeAttribute),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var origin = CGPoint.zero
    var dimensions = CGSize.zero
    guard AXValueGetValue(unsafeBitCast(position, to: AXValue.self), .cgPoint, &origin),
          AXValueGetValue(unsafeBitCast(size, to: AXValue.self), .cgSize, &dimensions)
    else { return nil }
    return CGRect(origin: origin, size: dimensions)
}
private func near(_ a: CGRect, _ b: CGRect) -> Bool {
    abs(a.minX - b.minX) <= 1 && abs(a.minY - b.minY) <= 1 &&
        abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
}
private func secure(_ item: AXUIElement) -> Bool {
    attr(item, kAXRoleAttribute) as? String == "AXSecureTextField" ||
    attr(item, kAXSubroleAttribute) as? String == "AXSecureTextField"
}
/// The app of a process. macOS finds no app for an instant, now and then, when asked by the number of one
/// that is open; the one in front it has already.
private func appOf(_ pid: pid_t) -> NSRunningApplication? {
    let front = NSWorkspace.shared.frontmostApplication
    return front?.processIdentifier == pid ? front : NSRunningApplication(processIdentifier: pid)
}

private func allowedProcess(_ request: Request) -> Bool {
    var info = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    guard request.pid > 1, request.pid != getppid(),
          let bundle = appOf(request.pid)?.bundleIdentifier, !bundle.isEmpty,
          bundle.lowercased() != "computer.mexerica.desktop",
          !bundle.lowercased().hasPrefix("computer.mexerica.desktop."),
          AXIsProcessTrusted(), !IsSecureEventInputEnabled(),
          proc_pidinfo(request.pid, PROC_PIDTBSDINFO, 0, &info, size) == size,
          info.pbi_status != SZOMB else { return false }
    return request.startTime == "\(info.pbi_start_tvsec):\(info.pbi_start_tvusec)"
}

private func windowRow(_ request: Request) -> [String: Any]? {
    let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], request.windowId) as? [[String: Any]]
    return list?.first {
        $0[kCGWindowNumber as String] as? CGWindowID == request.windowId && $0[kCGWindowOwnerPID as String] as? Int32 == request.pid
    }
}

private func windowFrame(_ request: Request) -> CGRect? {
    guard let info = windowRow(request)?[kCGWindowBounds as String] as? [String: Any] else { return nil }
    return CGRect(dictionaryRepresentation: info as CFDictionary)
}

/// The name main read the window by. Chrome gives its accessibility title with " - Google Chrome" after it.
private func windowName(_ request: Request) -> String? { windowRow(request)?[kCGWindowName as String] as? String }

private struct State {
    let value: SHA256.Digest?
    let selected: Bool?
    let focused: Bool?
    let window: CGRect?
    let range: CFRange?

    init(_ item: AXUIElement, _ request: Request) {
        if let text = written(item) {
            value = SHA256.hash(data: Data(text.utf8))
        } else if let value = attr(item, kAXValueAttribute) as? NSNumber {
            self.value = SHA256.hash(data: Data(value.stringValue.utf8))
        } else { value = nil }
        selected = attr(item, kAXSelectedAttribute) as? Bool
        focused = attr(item, kAXFocusedAttribute) as? Bool
        window = windowFrame(request)
        var selection = CFRange()
        if let value = attr(item, kAXSelectedTextRangeAttribute),
           CFGetTypeID(value) == AXValueGetTypeID(),
           AXValueGetValue(unsafeBitCast(value, to: AXValue.self), .cfRange, &selection) {
            range = selection
        } else { range = nil }
    }

    /// `field`: the control takes text. Any other control gets the focus from the press itself, also
    /// when the press did nothing.
    func effect(_ after: State, text: Bool, field: Bool) -> String? {
        if let value, let next = after.value, next != value {
            return text ? "value_changed" : "state_changed"
        }
        guard !text else { return nil }
        if let window, let next = after.window, window != next { return "window_changed" }
        if let selected, let next = after.selected, selected != next { return "selection_changed" }
        if let range, let next = after.range,
           range.location != next.location || range.length != next.length { return "selection_changed" }
        if field, let focused, focused == false, after.focused == true { return "focus_changed" }
        return nil
    }
}

/// The text field with the focus, other than the control used, with something written in it. A Send
/// button often changes nothing but this: the message leaves the field. The text stays here.
private struct Draft {
    let field: AXUIElement

    init?(_ app: AXUIElement, besides hit: AXUIElement) {
        guard let field = element(attr(app, kAXFocusedUIElementAttribute)), !CFEqual(field, hit),
              Draft.isEmpty(field) == false else { return nil }
        self.field = field
    }

    /// Only an empty field counts: the person may be typing in it. One that cannot be read says nothing.
    var left: Bool { Draft.isEmpty(field) == true }

    private static func isEmpty(_ field: AXUIElement) -> Bool? {
        guard !secure(field), let role = attr(field, kAXRoleAttribute) as? String,
              textRoles.contains(role),
              let text = written(field) else { return nil }
        return text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

private func expectedText(_ item: AXUIElement, _ before: State, _ insertion: String?) -> SHA256.Digest? {
    guard let insertion, !insertion.isEmpty,
          let original = written(item) else { return nil }
    if original.isEmpty { return SHA256.hash(data: Data(insertion.utf8)) }
    guard let range = before.range, range.location >= 0, range.length >= 0 else { return nil }
    let text = original as NSString
    guard range.location <= text.length, range.length <= text.length - range.location else { return nil }
    let expected = text.replacingCharacters(in: NSRange(location: range.location, length: range.length),
                                            with: insertion)
    return SHA256.hash(data: Data(expected.utf8))
}

/// The names on the way to an item of a menu, as a step writes them: "File > Move to > Trash". A menu
/// that does not hang from the bar starts with an empty name, so it is never taken for one that does.
private func menuWay(_ names: [String], fromBar: Bool) -> String {
    ((fromBar ? [] : [""]) + names).joined(separator: " > ")
}

/// What holds a control that is in no menu.
private let outsideMenu: Set<String> = ["AXWindow", "AXSheet", "AXDrawer", "AXPopover", "AXApplication"]

/// The item marked in an open menu of the app, and the names on the way to it. Nil with no menu open;
/// no item and no names when nothing is marked or it cannot be read. The cursor stays where it was
/// under a menu, so only the menu tells. Mirrors `markedInMenu` in skyberga-guard.swift.
private func markedInMenu(_ pid: pid_t) -> (way: String, item: AXUIElement?)? {
    let level = Int(CGWindowLevelForKey(.popUpMenuWindow))
    let above = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [])
        .filter { $0[kCGWindowOwnerPID as String] as? pid_t == pid && $0[kCGWindowLayer as String] as? Int == level }
    guard !above.isEmpty else { return nil }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    let unread: (way: String, item: AXUIElement?) = ("", nil)
    var open = false
    var longest: [String] = []
    var found: (way: String, item: AXUIElement?) = unread
    for window in above {
        guard let info = window[kCGWindowBounds as String] as? [String: Any],
              let area = CGRect(dictionaryRepresentation: info as CFDictionary) else { return unread }
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(app, Float(area.midX), Float(area.minY + min(6, area.height / 2)),
                                               &hit) == .success, var menu = hit else { return unread }
        // Up to the menu, or to a window: a list of suggestions is drawn as high as a menu and is none,
        // and a Return there goes to its field. Anything that cannot be read is taken as a menu.
        var role = attr(menu, kAXRoleAttribute) as? String
        for _ in 0..<12 where role != "AXMenu" && !outsideMenu.contains(role ?? "") {
            guard role != nil, let parent = element(attr(menu, kAXParentAttribute)) else { return unread }
            menu = parent
            role = attr(menu, kAXRoleAttribute) as? String
        }
        guard role == "AXMenu" else {
            if outsideMenu.contains(role ?? "") { continue }
            return unread
        }
        open = true
        // A menu inside another has nothing marked until the mark goes into it.
        guard let chosen = (attr(menu, kAXSelectedChildrenAttribute) as? [AXUIElement])?.first else { continue }
        var names: [String] = []
        var bar = false
        var item: AXUIElement? = chosen
        for _ in 0..<12 {
            guard let now = item, let role = attr(now, kAXRoleAttribute) as? String, role.hasPrefix("AXMenu") else { break }
            if role == "AXMenuItem" || role == "AXMenuBarItem" {
                guard let name = attr(now, kAXTitleAttribute) as? String, !name.isEmpty else { return unread }
                names.insert(name, at: 0)
            }
            // The first menu of the bar is the system's: Restart, Log Out and Force Quit stay out.
            if role == "AXMenuBarItem" {
                guard let menuBar = element(attr(now, kAXParentAttribute)),
                      let system = (attr(menuBar, kAXChildrenAttribute) as? [AXUIElement])?.first,
                      !CFEqual(system, now) else { return unread }
            }
            bar = bar || role == "AXMenuBarItem"
            item = element(attr(now, kAXParentAttribute))
        }
        if names.count > longest.count {
            longest = names
            found = (menuWay(names, fromBar: bar), chosen)
        }
    }
    return open ? found : nil
}

/// Return, Enter and Space choose the item marked in an open menu, with Shift, Option or Command too.
private func choosesItem(_ event: CGEvent) -> Bool {
    guard event.type == .keyDown || event.type == .keyUp else { return false }
    var length = 0
    var units = [UniChar](repeating: 0, count: 4)
    event.keyboardGetUnicodeString(maxStringLength: 4, actualStringLength: &length, unicodeString: &units)
    let written = length == 1 && [0x03, 0x0A, 0x0D, 0x20].contains(units[0])
    return written || [36, 76, 49].contains(event.getIntegerValueField(.keyboardEventKeycode))
}

private var heldBack = Set<Int64>()

/// A key that chooses stays in while a menu of the app is open: an item is chosen by its names, as the
/// `menu` action does, after what it does was looked at. False when the event did not leave.
@discardableResult
private func post(_ event: CGEvent, request: Request, toFront: Bool = false) -> Bool {
    if choosesItem(event) {
        let key = event.getIntegerValueField(.keyboardEventKeycode)
        // The key going up follows the one that went down.
        let stays = event.type == .keyDown ? markedInMenu(request.pid) != nil : heldBack.contains(key)
        if event.type == .keyDown { if stays { heldBack.insert(key) } else { heldBack.remove(key) } }
        guard !stays else { return false }
    }
    event.setIntegerValueField(.eventSourceUserData, value: request.eventTag)
    if toFront { event.post(tap: .cghidEventTap) } else { event.postToPid(request.pid) }
    return true
}

/// The window that takes a mouse event sent to a process. Without it AppKit reads the place from the
/// corner of the screen, and the click lands somewhere else.
private func aimed(_ type: NSEvent.EventType, at point: CGPoint, clicks: Int, _ window: CGRect,
                   _ request: Request) -> CGEvent? {
    let event = NSEvent.mouseEvent(
        with: type, location: NSPoint(x: point.x - window.minX, y: window.maxY - point.y), modifierFlags: [],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: Int(request.windowId), context: nil,
        eventNumber: 0, clickCount: clicks, pressure: 1)?.cgEvent
    event?.location = point
    for field in [CGEventField.mouseEventWindowUnderMousePointer,
                  .mouseEventWindowUnderMousePointerThatCanHandleThisEvent] {
        event?.setIntegerValueField(field, value: Int64(request.windowId))
    }
    return event
}

/// What left for the app. After `part` nobody knows what it did with it, so it is never a refusal.
private enum Sent { case nothing, part, all }

/// The order of a press by the pointer. Moving takes time and another window may come up meanwhile, so
/// the place is looked at again right before the button goes down, each time, and before a drag lets go.
/// A drag that lost its end goes back to where it began: the button never stays down.
private func presses(from: CGPoint, to: CGPoint?, times: Int, clear: (CGPoint) -> Bool, ends: (CGPoint) -> Bool,
                     move: (CGPoint) -> Bool, down: (Int) -> Bool, drag: (CGPoint) -> Void,
                     up: (CGPoint, Int) -> Void) -> Sent {
    guard clear(from), to.map(ends) ?? true, move(from) else { return .nothing }
    for click in 1...times {
        guard clear(from), down(click) else { return click == 1 ? .nothing : .part }
        guard let to else {
            up(from, click)
            continue
        }
        Thread.sleep(forTimeInterval: 0.1)
        for step in 1...15 {
            let part = CGFloat(step) / 15
            drag(CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part))
        }
        Thread.sleep(forTimeInterval: 0.15)
        guard ends(to) else {
            drag(from)
            up(from, click)
            return .part
        }
        up(to, click)
    }
    return .all
}

/// Whether the app of the request is in front, with its window where it was.
private func ahead(_ request: Request, _ window: CGRect) -> Bool {
    NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid && windowFrame(request) == window
}

/// The real pointer: some controls, a double click and a drag only answer to it. Never over a window
/// of another app, nor over Mexerica's own.
private func pointer(_ request: Request, _ window: CGRect) -> Sent {
    guard request.mode == "act" else { return .nothing }
    let source = CGEventSource(stateID: .privateState)
    let right = request.button == "right"
    func send(_ type: CGEventType, _ point: CGPoint, _ clicks: Int = 1) -> Bool {
        guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point,
                                  mouseButton: right ? .right : .left) else { return false }
        event.flags = []
        event.setIntegerValueField(.mouseEventClickState, value: type == .mouseMoved ? 0 : Int64(clicks))
        event.setIntegerValueField(.eventSourceUserData, value: request.eventTag)
        event.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.02)
        return true
    }
    return presses(
        from: CGPoint(x: request.bounds.rect.midX, y: request.bounds.rect.midY),
        to: request.drop.map { CGPoint(x: $0.rect.midX, y: $0.rect.midY) },
        times: request.button == "double" ? 2 : 1,
        clear: { ahead(request, window) && onTop(request, $0) },
        // What is dragged may move the window itself.
        ends: { onTop(request, $0) },
        move: { send(.mouseMoved, $0) },
        down: { send(right ? .rightMouseDown : .leftMouseDown,
                     CGPoint(x: request.bounds.rect.midX, y: request.bounds.rect.midY), $0) },
        drag: { _ = send(.leftMouseDragged, $0) },
        up: { _ = send(right ? .rightMouseUp : .leftMouseUp, $0, $1) })
}

/// A turn of the wheel moves five lines, about as one of a mouse. In Act the pointer goes there first:
/// what is under it scrolls, and many apps ignore a wheel sent only to their process.
private func wheel(_ request: Request, _ point: CGPoint) -> Bool {
    guard let amount = request.amount, amount >= 1, amount <= 10, amount == amount.rounded(),
          let sign: Int32 = ["up": 1, "down": -1][request.direction ?? ""],
          let event = CGEvent(scrollWheelEvent2Source: CGEventSource(stateID: .privateState), units: .line,
                              wheelCount: 1, wheel1: sign * Int32(amount) * 5, wheel2: 0, wheel3: 0)
    else { return false }
    event.location = point
    event.setIntegerValueField(.eventSourceUserData, value: request.eventTag)
    guard request.mode == "act" else {
        for field in [CGEventField.mouseEventWindowUnderMousePointer,
                      .mouseEventWindowUnderMousePointerThatCanHandleThisEvent] {
            event.setIntegerValueField(field, value: Int64(request.windowId))
        }
        event.postToPid(request.pid)
        return true
    }
    guard let window = windowFrame(request), let spot = wheelPoint(request, point),
          let move = CGEvent(mouseEventSource: CGEventSource(stateID: .privateState), mouseType: .mouseMoved,
                             mouseCursorPosition: spot, mouseButton: .left) else { return false }
    event.location = spot
    move.setIntegerValueField(.eventSourceUserData, value: request.eventTag)
    move.post(tap: .cghidEventTap)
    Thread.sleep(forTimeInterval: 0.03)
    guard ahead(request, window), onTop(request, spot) else { return false }
    event.post(tap: .cghidEventTap)
    return true
}

private func parent(of pid: pid_t) -> pid_t? {
    var info = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? pid_t(info.pbi_ppid) : nil
}

private func hitAt(_ point: CGPoint) -> (item: AXUIElement, owner: pid_t)? {
    let screen = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(screen, 0.15)
    var hit: AXUIElement?
    var owner: pid_t = 0
    guard AXUIElementCopyElementAtPosition(screen, Float(point.x), Float(point.y), &hit) == .success,
          let hit, AXUIElementGetPid(hit, &owner) == .success else { return nil }
    return (hit, owner)
}

/// The process of macOS that draws part of the windows that open and save a file, such as their icons.
private func drawsFilePanels(_ pid: pid_t) -> Bool {
    var path = [CChar](repeating: 0, count: 4096)
    guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else { return false }
    let program = String(cString: path)
    return program.hasPrefix("/System/Library/") && program.contains("/com.apple.appkit.xpc.openAndSavePanelService.xpc/")
}

/// Whether the app of the request takes a click there. The mark Mexerica draws is a helper that lets
/// the pointer through, so it does not count.
private func onTop(_ request: Request, _ point: CGPoint) -> Bool {
    guard let owner = hitAt(point)?.owner else { return false }
    return owner == request.pid || (owner != getppid() && parent(of: owner) == getppid()) || drawsFilePanels(owner)
}

private func wheelPoint(_ request: Request, _ center: CGPoint) -> CGPoint? {
    if onTop(request, center) { return center }
    guard request.action == "window_scroll", hitAt(center)?.owner == getppid(),
          let deadline = UInt64(request.deadlineNs) else { return nil }
    let window = request.bounds.rect
    let spot = uncoveredPoint(window) { point in
        guard DispatchTime.now().uptimeNanoseconds < deadline,
              let hit = hitAt(point), hit.owner == request.pid,
              let target = container(hit.item, in: window), let bounds = frame(target) else { return false }
        return near(bounds, window)
    }
    guard let spot, allowedProcess(request), windowFrame(request).map({ near($0, window) }) == true,
          NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid,
          hitAt(spot)?.owner == request.pid, DispatchTime.now().uptimeNanoseconds < deadline else { return nil }
    return spot
}

private func uncoveredPoint(_ window: CGRect, matches: (CGPoint) -> Bool) -> CGPoint? {
    let dx = window.width * 0.375
    let dy = window.height * 0.375
    return [
        CGPoint(x: window.midX, y: window.midY + dy),
        CGPoint(x: window.midX - dx, y: window.midY),
        CGPoint(x: window.midX + dx, y: window.midY),
        CGPoint(x: window.midX, y: window.midY - dy),
    ].first(where: matches)
}

private func pidEvents(_ request: Request, _ window: CGRect) -> Sent {
    let source = CGEventSource(stateID: .privateState)
    switch request.action {
    case "click":
        if request.mode == "act" { return pointer(request, window) }
        guard request.drop == nil else { return .nothing }
        let right = request.button == "right"
        let point = CGPoint(x: request.bounds.rect.midX, y: request.bounds.rect.midY)
        for click in 1...(request.button == "double" ? 2 : 1) {
            guard let down = aimed(right ? .rightMouseDown : .leftMouseDown, at: point, clicks: click, window, request),
                  let up = aimed(right ? .rightMouseUp : .leftMouseUp, at: point, clicks: click, window, request)
            else { return .nothing }
            post(down, request: request)
            post(up, request: request)
        }
        return .all
    case "type_text", "paste":
        guard let text = request.text, !text.isEmpty, text.utf16.count <= 20 else { return .nothing }
        let key = KeyboardLayout.key(for: text) ?? 0
        guard let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false)
        else { return .nothing }
        let units = Array(text.utf16)
        units.withUnsafeBufferPointer {
            down.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress)
        }
        post(down, request: request)
        post(up, request: request)
        return .all
    case "scroll":
        return wheel(request, CGPoint(x: request.bounds.rect.midX, y: request.bounds.rect.midY)) ? .all : .nothing
    default: return .nothing
    }
}

/// Safari, Chrome and apps built on them answer "success" to an Accessibility insertion and change
/// nothing, so a field inside a page takes real keys.
private func insideWebPage(_ item: AXUIElement) -> Bool {
    var current: AXUIElement? = item
    for _ in 0..<64 {
        guard let next = current else { return false }
        if attr(next, kAXRoleAttribute) as? String == "AXWebArea" { return true }
        current = element(attr(next, kAXParentAttribute))
    }
    return false
}

/// The site and the path of the page a control is in. What follows them may change while a text is
/// typed, as in a search.
private func pageAddress(_ item: AXUIElement) -> String? {
    var current: AXUIElement? = item
    for _ in 0..<64 {
        guard let next = current else { return nil }
        if attr(next, kAXRoleAttribute) as? String == "AXWebArea" {
            guard let url = attr(next, kAXURLAttribute) as? URL,
                  var parts = URLComponents(url: url, resolvingAgainstBaseURL: true) else { return nil }
            parts.query = nil
            parts.fragment = nil
            return parts.string
        }
        current = element(attr(next, kAXParentAttribute))
    }
    return nil
}

/// The keys for a text, up to 20 UTF-16 units each. A line break is Shift+Return, so it never sends
/// a form or a message. Nil when the text has a control key, or a line break in a one-line field.
private func webKeys(_ text: String, role: String) -> [String]? {
    var parts: [String] = []
    var part = ""
    for scalar in text.replacingOccurrences(of: "\r\n", with: "\n").unicodeScalars {
        if scalar == "\n" {
            guard role == "AXTextArea" else { return nil }
            if !part.isEmpty { parts.append(part) }
            parts.append("\n")
            part = ""
            continue
        }
        guard scalar.properties.generalCategory != .control else { return nil }
        if part.utf16.count + String(scalar).utf16.count > 20 {
            parts.append(part)
            part = ""
        }
        part.unicodeScalars.append(scalar)
    }
    return part.isEmpty ? parts : parts + [part]
}

/// A date or a time as it is asked for: "2027-02-18", "15:45" or both with a space between. No other
/// form is taken, since "03/04" is another day in another country.
private func moment(_ text: String) -> [Character: Int]? {
    var found: [Character: Int] = [:]
    for (at, piece) in text.split(separator: " ", omittingEmptySubsequences: false).enumerated() {
        let day = piece.contains("-")
        let numbers = piece.split(separator: day ? "-" : ":", omittingEmptySubsequences: false)
        let widths = day ? [4, 2, 2] : [2, 2]
        guard at < 2, at == 0 || (!day && found["d"] != nil), numbers.map(\.count) == widths else { return nil }
        for (letter, number) in zip(day ? "yMd" : "Hm", numbers) {
            guard number.allSatisfy({ ("0"..."9").contains($0) }) else { return nil }
            found[letter] = Int(number)
        }
    }
    let parts = DateComponents(year: found["y"] ?? 2000, month: found["M"] ?? 1, day: found["d"] ?? 1,
                               hour: found["H"] ?? 0, minute: found["m"] ?? 0)
    return !found.isEmpty && parts.isValidDate(in: Calendar(identifier: .gregorian)) ? found : nil
}

/// The order in which a browser shows the parts of a date or a time, from the pattern of its language:
/// "M/d/y, h:mm a" is M, d, y, h, m and a. Nil when it has another number of parts.
private func partOrder(_ pattern: String, parts: Int) -> [Character]? {
    var order: [Character] = []
    for letter in pattern where "yMLdHkhKma".contains(letter) {
        let one = ["L": "M", "k": "H", "K": "h"][letter] ?? letter
        if !order.contains(one) { order.append(one) }
    }
    return order.count == parts ? order : nil
}

/// A field with a date, a time or both. One of an app takes the whole value at once. One of a page
/// takes none, and has a stepper for the day, the month and so on, each written by its digits.
private struct DateField {
    static let roles = ["AXDateTimeArea", "AXDateField", "AXTimeField"]
    private static let gregorian = Calendar(identifier: .gregorian)
    private static let fields: [(letter: Character, part: Calendar.Component)] =
        [("y", .year), ("M", .month), ("d", .day), ("H", .hour), ("m", .minute)]
    let item: AXUIElement
    /// The steppers of a page by what each holds. None in an app.
    private let parts: [(letter: Character, item: AXUIElement)]
    /// What an app shows in it, as `NSDatePicker.ElementFlags`.
    private let shows: Set<Character>
    /// A page follows the language of the browser or, in Chrome, at times the region of the Mac.
    private let locale: Locale

    init?(_ item: AXUIElement) {
        guard let role = attr(item, kAXRoleAttribute) as? String, DateField.roles.contains(role) else { return nil }
        self.item = item
        guard insideWebPage(item) else {
            var writable = DarwinBoolean(false)
            guard let flags = (attr(item, "AXDateTimeComponents") as? NSNumber)?.intValue, attr(item, kAXValueAttribute) is Date,
                  AXUIElementIsAttributeSettable(item, kAXValueAttribute as CFString, &writable) == .success,
                  writable.boolValue else { return nil }
            let has = NSDatePicker.ElementFlags(rawValue: UInt(flags))
            shows = Set((has.contains(.yearMonth) ? "yM" : "") + (has.contains(.yearMonthDay) ? "d" : "") +
                        (has.contains(.hourMinute) ? "Hm" : ""))
            parts = []
            locale = .current
            return
        }
        var steppers: [AXUIElement] = []
        func walk(_ one: AXUIElement, _ depth: Int) {
            for child in depth < 4 ? attr(one, kAXChildrenAttribute) as? [AXUIElement] ?? [] : [] {
                if attr(child, kAXRoleAttribute) as? String == "AXIncrementor" { steppers.append(child) } else { walk(child, depth + 1) }
            }
        }
        walk(item, 0)
        let templates = role == "AXTimeField" ? ["jm"] : role == "AXDateField" ? ["yMd", "yMdjm"] : ["yMd", "jm", "yMdjm"]
        let page = Locale(identifier: Locale.preferredLanguages.first ?? Locale.current.identifier)
        // Safari follows the language alone. Chrome says how far each part goes, which settles the order.
        let locales = attr(item, kAXValueAttribute) is Date ? [page] : [page, .current]
        var orders: [(order: [Character], locale: Locale)] = []
        for locale in locales {
            for template in templates {
                guard let order = DateFormatter.dateFormat(fromTemplate: template, options: 0, locale: locale)
                        .flatMap({ partOrder($0, parts: steppers.count) }),
                      !orders.contains(where: { $0.order == order }) else { continue }
                orders.append((order: order, locale: locale))
            }
        }
        orders = orders.filter { order, _ in
            // Chrome says how far each goes, which a week or another order would not match.
            zip(order, steppers).allSatisfy { letter, stepper in
                guard let most = (attr(stepper, kAXMaxValueAttribute) as? NSNumber)?.doubleValue, most > 0, most < 1e9 else { return true }
                return letter == "y" ? most > 99 : most <= (["M": 12, "d": 31, "H": 24, "h": 12, "m": 59][letter] ?? 2)
            }
        }
        // Three parts may be a date or a time with morning and afternoon: Safari says which.
        let flags = (attr(item, "AXDateTimeComponents") as? NSNumber)?.intValue
        let fitting = orders.filter { order, _ in
            flags.map { ($0 & 0xc0 != 0) == order.contains("y") && ($0 & 0x0c != 0) == order.contains("m") } ?? true
        }
        guard fitting.count == 1, let (order, chosen) = fitting.first else { return nil }
        parts = Array(zip(order, steppers)).map { (letter: $0, item: $1) }
        shows = Set(order.map { $0 == "h" ? "H" : $0 })
        locale = chosen
    }

    private func number(_ stepper: AXUIElement) -> Int? { (attr(stepper, kAXValueAttribute) as? NSNumber)?.intValue }
    /// An empty part says 0 as its value too. Chrome tells it from midnight by its words, and Safari does not.
    private func maybeEmpty(_ stepper: AXUIElement) -> Bool {
        number(stepper) == 0 && (attr(stepper, kAXValueDescriptionAttribute) as? String)?.count != 2
    }
    /// While a part is empty Safari gives the time it is now, so only a whole value agrees with its parts.
    private func whole(_ found: [Character: Int]) -> Bool {
        guard let date = attr(item, kAXValueAttribute) as? Date else { return false }
        var utc = DateField.gregorian
        utc.timeZone = TimeZone(identifier: "UTC") ?? utc.timeZone
        return [utc, DateField.gregorian].contains { calendar in
            DateField.fields.allSatisfy { field in
                found[field.letter].map { $0 == calendar.component(field.part, from: date) } ?? true
            }
        }
    }

    /// Safari gives the whole value as a date, which has to agree with what was read part by part: with
    /// the day taken for the month, both readings of the parts would be wrong alike.
    private func agrees(_ found: [Character: Int]) -> Bool {
        guard !parts.isEmpty, attr(item, kAXValueAttribute) is Date else { return true }
        return parts.allSatisfy { $0.letter == "a" || found[$0.letter == "h" ? "H" : $0.letter] != nil } && whole(found)
    }

    /// Each part it holds now. One that is empty is left out.
    func now() -> [Character: Int] {
        if parts.isEmpty {
            guard let date = attr(item, kAXValueAttribute) as? Date else { return [:] }
            return DateField.fields.reduce(into: [:]) { found, field in
                if shows.contains(field.letter) { found[field.letter] = DateField.gregorian.component(field.part, from: date) }
            }
        }
        var found = parts.reduce(into: [Character: Int]()) { found, part in
            if part.letter != "a" { found[part.letter] = number(part.item) }
        }
        if let hour = found.removeValue(forKey: "h") {
            // Safari says "PM" for an empty part too, with -1 as its value.
            let said = parts.first { $0.letter == "a" && (number($0.item) ?? -1) >= 0 }
                .flatMap { attr($0.item, kAXValueDescriptionAttribute) as? String }
            let after = [half(false), half(true)].firstIndex { $0.caseInsensitiveCompare(said ?? "") == .orderedSame }
            if let after, hour > 0 { found["H"] = hour % 12 + after * 12 }
        }
        let doubtful = parts.filter { found[$0.letter] == 0 && maybeEmpty($0.item) }
        if !doubtful.isEmpty, !whole(found) { for part in doubtful { found[part.letter] = nil } }
        return found
    }

    private func half(_ after: Bool) -> String {
        let words = DateFormatter()
        words.locale = locale
        return after ? words.pmSymbol : words.amSymbol
    }

    /// What it shows, as it is asked for.
    func texts() -> [String] {
        let now = now()
        guard agrees(now) else { return [] }
        func text(_ letters: String, _ mark: String) -> String? {
            let numbers = letters.compactMap { letter in now[letter].map { String(format: letter == "y" ? "%04d" : "%02d", $0) } }
            return numbers.count == letters.count ? numbers.joined(separator: mark) : nil
        }
        let (day, hour) = (text("yMd", "-"), text("Hm", ":"))
        return [day, hour, day.flatMap { day in hour.map { day + " " + $0 } }].compactMap { $0 }
    }

    /// Writes only the parts asked for and reads them back. `permits` is asked before the first change and
    /// `still` before each one after it.
    func write(_ text: String, app: AXUIElement, request: Request, permits: () -> Bool, still: () -> Bool) -> Evidence {
        let refused = Evidence(verified: false, via: nil, observedSummary: nil)
        let done = Evidence(verified: true, via: parts.isEmpty ? "ax-value" : "pid-events", observedSummary: "value_changed")
        let unsure = Evidence(verified: false, via: done.via, observedSummary: "unconfirmed")
        guard let wanted = moment(text), shows.isSuperset(of: wanted.keys), permits() else { return refused }
        func holds() -> Bool {
            let now = now()
            return agrees(now) && wanted.allSatisfy { now[$0.key] == $0.value }
        }
        func comes(_ there: () -> Bool) -> Bool {
            for _ in 0..<60 {
                if there() { return true }
                Thread.sleep(forTimeInterval: 0.01)
            }
            return there()
        }
        if holds() { return done }
        if parts.isEmpty {
            guard let old = attr(item, kAXValueAttribute) as? Date else { return refused }
            var next = DateField.gregorian.dateComponents([.year, .month, .day, .hour, .minute, .second], from: old)
            for field in DateField.fields { if let number = wanted[field.letter] { next.setValue(number, for: field.part) } }
            if wanted["H"] != nil { next.second = 0 }
            guard let date = DateField.gregorian.date(from: next), permits() else { return refused }
            _ = AXUIElementSetAttributeValue(item, kAXValueAttribute as CFString, date as CFDate)
            return comes(holds) ? done : unsure
        }
        var sent = false
        for (letter, stepper) in parts {
            var keys: [String] = []
            if letter == "h" || letter == "a" {
                guard let hour = wanted["H"] else { continue }
                keys = (letter == "a" ? half(hour >= 12) : String((hour + 11) % 12 + 1)).map(String.init)
            } else if let number = wanted[letter] { keys = String(number).map(String.init) } else { continue }
            let aim = Int(keys.joined())
            func shown() -> Bool { letter == "a" ? now()["H"] == wanted["H"] : !maybeEmpty(stepper) && number(stepper) == aim }
            if shown() { continue }
            func focused() -> Bool {
                element(attr(app, kAXFocusedUIElementAttribute)).map { CFEqual($0, stepper) } == true
            }
            guard sent ? still() : permits(), !secure(stepper),
                  AXUIElementSetAttributeValue(stepper, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success,
                  comes(focused) else { return sent ? unsure : refused }
            for key in keys {
                guard focused(), still(), let press = prepareKeys(key) else { return sent ? unsure : refused }
                sent = true
                post(press.down, request: request)
                post(press.up, request: request)
            }
            // Safari shows no change from empty to 0, and it does from 1 to 0.
            if aim == 0, attr(item, kAXValueAttribute) is Date {
                guard focused(), still(), let one = prepareKeys("1"), let down = Shortcut.allowed["down"],
                      let presses = [true, false].map({ CGEvent(keyboardEventSource: nil, virtualKey: down.code, keyDown: $0) }) as? [CGEvent]
                else { return unsure }
                post(one.down, request: request)
                post(one.up, request: request)
                guard comes({ number(stepper) == 1 }), focused(), still() else { return unsure }
                for press in presses {
                    press.flags = down.flags
                    post(press, request: request)
                }
                guard comes({ number(stepper) == 0 }) else { return unsure }
                continue
            }
            // The next part takes the cursor, and what was not read yet would go to it.
            guard comes(shown) else { return unsure }
        }
        return comes(holds) ? done : unsure
    }
}

private func canStartWebText(_ parts: Int, deadline: UInt64, now: UInt64) -> Bool {
    now < deadline && (parts == 1 || deadline - now >= 250_000_000)
}

/// The deadline is how long the reading of the screen is good for, and it is for starting. From then
/// on the field itself is read before each part, so a long text only has a limit of its own.
private func webTextEnds(_ parts: Int, deadline: UInt64) -> UInt64 {
    deadline + UInt64(parts - 1) * 150_000_000
}

private func prepareKeys(_ part: String) -> (down: CGEvent, up: CGEvent)? {
    let source = CGEventSource(stateID: .privateState)
    let lineBreak = part == "\n"
    let key: CGKeyCode = lineBreak ? 36 : 0
    guard let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false)
    else { return nil }
    for event in [down, up] {
        if lineBreak { event.flags = .maskShift } else {
            let units = Array(part.utf16)
            units.withUnsafeBufferPointer {
                event.keyboardSetUnicodeString(stringLength: $0.count, unicodeString: $0.baseAddress)
            }
        }
    }
    return (down, up)
}

private struct Shortcut {
    let character: String?
    let code: CGKeyCode
    let flags: CGEventFlags

    // Closed list: navigation, tabs, zoom, find and undo only. Quit, close, delete and confirm keys are absent.
    static let allowed: [String: Shortcut] = [
        "cmd+f": Shortcut(character: "f", code: 3, flags: .maskCommand),
        "cmd+l": Shortcut(character: "l", code: 37, flags: .maskCommand),
        "cmd+t": Shortcut(character: "t", code: 17, flags: .maskCommand),
        "cmd+r": Shortcut(character: "r", code: 15, flags: .maskCommand),
        "cmd+z": Shortcut(character: "z", code: 6, flags: .maskCommand),
        "cmd+[": Shortcut(character: "[", code: 33, flags: .maskCommand),
        "cmd+]": Shortcut(character: "]", code: 30, flags: .maskCommand),
        "cmd+=": Shortcut(character: "=", code: 24, flags: .maskCommand),
        "cmd+-": Shortcut(character: "-", code: 27, flags: .maskCommand),
        "cmd+0": Shortcut(character: "0", code: 29, flags: .maskCommand),
        "ctrl+tab": Shortcut(character: nil, code: 48, flags: .maskControl),
        "ctrl+shift+tab": Shortcut(character: nil, code: 48, flags: [.maskControl, .maskShift]),
        "up": Shortcut(character: nil, code: 126, flags: [.maskNumericPad, .maskSecondaryFn]),
        "down": Shortcut(character: nil, code: 125, flags: [.maskNumericPad, .maskSecondaryFn]),
        "left": Shortcut(character: nil, code: 123, flags: [.maskNumericPad, .maskSecondaryFn]),
        "right": Shortcut(character: nil, code: 124, flags: [.maskNumericPad, .maskSecondaryFn]),
        "pageup": Shortcut(character: nil, code: 116, flags: .maskSecondaryFn),
        "pagedown": Shortcut(character: nil, code: 121, flags: .maskSecondaryFn),
        "escape": Shortcut(character: nil, code: 53, flags: []),
    ]
}

/// Live keys: any letter, digit or named key with ⌘/⌥/⌃/⇧. Lock, logout and force-quit combos are refused.
private enum LiveKeys {
    static let draftShortcuts: Set<String> = [
        "cmd+shift+d", "shift+cmd+d", "cmd+delete", "cmd+backspace",
        "shift+delete", "shift+backspace", "cmd+forwarddelete", "shift+forwarddelete",
    ]
    static let characters: [String: CGKeyCode] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
        "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
        "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31,
        "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "k": 40, ",": 43, "/": 44, "n": 45,
        "m": 46, ".": 47,
    ]
    static let named: [String: (code: CGKeyCode, flags: CGEventFlags)] = [
        "return": (36, []), "enter": (76, []), "tab": (48, []), "space": (49, []),
        "delete": (51, []), "backspace": (51, []), "forwarddelete": (117, .maskSecondaryFn),
        "escape": (53, []), "home": (115, .maskSecondaryFn), "end": (119, .maskSecondaryFn),
        "pageup": (116, .maskSecondaryFn), "pagedown": (121, .maskSecondaryFn),
        "up": (126, [.maskNumericPad, .maskSecondaryFn]), "down": (125, [.maskNumericPad, .maskSecondaryFn]),
        "left": (123, [.maskNumericPad, .maskSecondaryFn]), "right": (124, [.maskNumericPad, .maskSecondaryFn]),
        "f1": (122, .maskSecondaryFn), "f2": (120, .maskSecondaryFn), "f3": (99, .maskSecondaryFn),
        "f4": (118, .maskSecondaryFn), "f5": (96, .maskSecondaryFn), "f6": (97, .maskSecondaryFn),
        "f7": (98, .maskSecondaryFn), "f8": (100, .maskSecondaryFn), "f9": (101, .maskSecondaryFn),
        "f10": (109, .maskSecondaryFn), "f11": (103, .maskSecondaryFn), "f12": (111, .maskSecondaryFn),
    ]
    static let modifiers: [String: CGEventFlags] = [
        "cmd": .maskCommand, "opt": .maskAlternate, "ctrl": .maskControl, "shift": .maskShift,
    ]
    // Lock screen, log out and force quit stay out even in Live.
    static let blocked: [Set<String>] = [
        ["ctrl", "cmd", "q"], ["shift", "cmd", "q"], ["opt", "shift", "cmd", "q"], ["opt", "cmd", "escape"],
    ]

    static func shortcut(_ keys: String) -> Shortcut? {
        let parts = keys.split(separator: "+", omittingEmptySubsequences: false).map(String.init)
        guard let last = parts.last, parts.count <= 5, Set(parts).count == parts.count,
              !blocked.contains(Set(parts)) else { return nil }
        var flags: CGEventFlags = []
        for part in parts.dropLast() {
            guard let flag = modifiers[part] else { return nil }
            flags.insert(flag)
        }
        if let code = characters[last] { return Shortcut(character: last, code: code, flags: flags) }
        guard let key = named[last] else { return nil }
        return Shortcut(character: nil, code: key.code, flags: flags.union(key.flags))
    }
}

/// The sheet that saves a file is drawn by a process of the system, and a shortcut sent to the app never
/// gets there, as the one that picks the Desktop. In Act it goes to whoever has the keyboard, once
/// Mexerica says that no window of its own does: a Return would send what the person is writing there.
private enum KeyWay { case app, keyboard, none }
private func keyWay(sheet: Bool, mode: String, appHasKeyboard: Bool?) -> KeyWay {
    guard sheet, mode == "act" else { return .app }
    return appHasKeyboard == false ? .keyboard : .none
}

private func frontWindowEvents(_ request: Request, _ window: CGRect, sheet: Bool) -> Bool {
    let source = CGEventSource(stateID: .privateState)
    switch request.action {
    case "keys", "live_keys":
        guard let keys = request.keys,
              let shortcut = request.action == "keys" ? Shortcut.allowed[keys] : LiveKeys.shortcut(keys)
        else { return false }
        let key = shortcut.character.flatMap { KeyboardLayout.key(for: $0) } ?? shortcut.code
        guard let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false)
        else { return false }
        down.flags = shortcut.flags
        up.flags = shortcut.flags
        let way = keyWay(sheet: sheet, mode: request.mode, appHasKeyboard: request.appHasKeyboard)
        guard way != .none, post(down, request: request, toFront: way == .keyboard) else { return false }
        post(up, request: request, toFront: way == .keyboard)
        return true
    case "window_scroll": return wheel(request, CGPoint(x: window.midX, y: window.midY))
    default: return false
    }
}

private func menuName(_ text: String) -> String {
    text.replacingOccurrences(of: "…", with: "").replacingOccurrences(of: "...", with: "")
        .trimmingCharacters(in: .whitespaces)
        .folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
}

/// The item marked in the open menu, when the names on the way to it are those of `path` and no
/// other item beside it goes by its name. A menu that closed meanwhile is not opened again.
private func markedItem(_ pid: pid_t, _ path: String) -> AXUIElement? {
    let folded = { (way: String) in way.split(separator: ">").map { menuName(String($0)) } }
    guard let open = markedInMenu(pid), let item = open.item, folded(open.way) == folded(path),
          attr(item, kAXEnabledAttribute) as? Bool != false,
          (attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? []).isEmpty,
          let name = attr(item, kAXTitleAttribute) as? String, let menu = element(attr(item, kAXParentAttribute)),
          let beside = attr(menu, kAXChildrenAttribute) as? [AXUIElement],
          beside.filter({ menuName(attr($0, kAXTitleAttribute) as? String ?? "") == menuName(name) }).count == 1
    else { return nil }
    return item
}

/// One item of the app's menu bar by the names on the way to it. The first menu is the system's, with
/// Force Quit, Restart and Log Out, and stays out.
private func menuItem(_ app: AXUIElement, _ path: String) -> AXUIElement? {
    let names = path.split(separator: ">").map { menuName(String($0)) }
    guard names.count >= 2, let bar = element(attr(app, kAXMenuBarAttribute)),
          let menus = attr(bar, kAXChildrenAttribute) as? [AXUIElement] else { return nil }
    var level = Array(menus.dropFirst())
    for (index, name) in names.enumerated() {
        let found = level.filter { menuName(attr($0, kAXTitleAttribute) as? String ?? "") == name }
        guard found.count == 1, let item = found.first,
              attr(item, kAXEnabledAttribute) as? Bool != false else { return nil }
        let inside = (attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? [])
            .flatMap { attr($0, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
        if index == names.count - 1 { return inside.isEmpty ? item : nil }
        level = inside
    }
    return nil
}

/// Finder edits a name in a window of its own and then answers that no window has the focus. Only
/// that answer, from Finder by its process, with a plain text field of that process inside the front
/// window, is read as that field. Mirrors `isNameField` in skyberga-guard.swift.
private func isNameField(bundle: String?, windowStatus: AXError, samePid: Bool, role: String?,
                         plain: Bool, secureInput: Bool, field: CGRect?, window: CGRect) -> Bool {
    bundle == "com.apple.finder" && windowStatus == .noValue && samePid && role == "AXTextField" &&
        plain && !secureInput && field.map { window.insetBy(dx: -1, dy: -1).contains($0) } == true
}

private func nameField(_ app: AXUIElement, _ request: Request, _ window: CGRect) -> AXUIElement? {
    var value: AnyObject?
    let windowStatus = AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &value)
    guard windowStatus == .noValue, let item = element(attr(app, kAXFocusedUIElementAttribute)) else { return nil }
    var pid: pid_t = 0
    var subrole: AnyObject?
    // A subrole that cannot be read is not the absence of one.
    let read = AXUIElementCopyAttributeValue(item, kAXSubroleAttribute as CFString, &subrole)
    return isNameField(bundle: NSRunningApplication(processIdentifier: request.pid)?.bundleIdentifier,
                       windowStatus: windowStatus,
                       samePid: AXUIElementGetPid(item, &pid) == .success && pid == request.pid,
                       role: attr(item, kAXRoleAttribute) as? String,
                       plain: read == .noValue || read == .attributeUnsupported,
                       secureInput: IsSecureEventInputEnabled(), field: frame(item), window: window) ? item : nil
}

/// What a name field takes. Mirrors `fitsNameField` in live-keys.ts.
private enum NameKeys {
    static func allows(_ keys: String) -> Bool {
        var parts = keys.components(separatedBy: "+")
        let key = parts.removeLast()
        func only(_ allowed: String...) -> Bool { parts.allSatisfy(allowed.contains) }
        switch key {
        case "delete", "backspace", "forwarddelete": return parts.count <= 1 && only("cmd", "opt", "shift")
        case "left", "right": return only("cmd", "opt", "shift")
        case "up", "down", "home", "end": return only("shift")
        case "a": return parts == ["cmd"]
        case "return", "enter", "escape": return parts.isEmpty
        default: return false
        }
    }
    /// ⌘ with a delete key would move the file to the Trash if the field were gone, so it is never
    /// sent as a key there: the characters are taken out of the field itself. Forward or backward.
    static func erases(_ keys: String) -> Bool? {
        switch keys {
        case "cmd+delete", "cmd+backspace": return false
        case "cmd+forwarddelete": return true
        default: return nil
        }
    }
}

/// What ⌘ with a delete key takes out: the selection, or else all before or after the cursor.
private func erasure(_ length: Int, _ selection: CFRange, forward: Bool) -> CFRange? {
    guard selection.location >= 0, selection.length >= 0, selection.location <= length,
          selection.length <= length - selection.location else { return nil }
    if selection.length > 0 { return selection }
    return forward ? CFRange(location: selection.location, length: length - selection.location)
        : CFRange(location: 0, length: selection.location)
}

private func replaced(_ text: String, _ range: CFRange, with insertion: String) -> String? {
    let whole = text as NSString
    guard range.location >= 0, range.length >= 0, range.location <= whole.length,
          range.length <= whole.length - range.location else { return nil }
    return whole.replacingCharacters(in: NSRange(location: range.location, length: range.length), with: insertion)
}

/// Finder leaves the extension out of the selection. A name that brings the same extension takes the
/// whole place, so it is not written twice.
private func wholeName(_ value: String, _ selection: CFRange, _ text: String) -> CFRange? {
    let whole = value as NSString
    let end = selection.location + selection.length
    guard selection.location == 0, selection.length >= 0, end < whole.length else { return nil }
    let rest = whole.substring(from: end)
    guard rest.hasPrefix("."), text.utf16.count > rest.utf16.count,
          text.lowercased().hasSuffix(rest.lowercased()) else { return nil }
    return CFRange(location: 0, length: whole.length)
}

/// Editing and committing a name. Each write is aimed at the field itself, so nothing lands on the
/// selected file when the field closes, and the field is checked again right before each one.
private func performNameField(_ request: Request, _ app: AXUIElement, _ window: CGRect,
                              _ field: AXUIElement, _ deadline: UInt64) -> Evidence {
    let refused = Evidence(verified: false, via: nil, observedSummary: nil)
    func still() -> Bool {
        guard allowedProcess(request), windowFrame(request) == window,
              NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid,
              let now = nameField(app, request, window), CFEqual(now, field) else { return false }
        return DispatchTime.now().uptimeNanoseconds < deadline
    }
    func selection() -> CFRange? {
        var range = CFRange()
        guard let value = attr(field, kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID(),
              AXValueGetValue(unsafeBitCast(value, to: AXValue.self), .cfRange, &range) else { return nil }
        return range
    }
    func write(_ insertion: String, over range: CFRange?) -> Evidence {
        var writable = DarwinBoolean(false)
        guard let before = attr(field, kAXValueAttribute) as? String,
              AXUIElementIsAttributeSettable(field, kAXSelectedTextAttribute as CFString, &writable) == .success,
              writable.boolValue, let target = range ?? selection(),
              let expected = replaced(before, target, with: insertion) else { return refused }
        if var chosen = range {
            guard still(), let value = AXValueCreate(.cfRange, &chosen),
                  AXUIElementSetAttributeValue(field, kAXSelectedTextRangeAttribute as CFString, value) == .success
            else { return refused }
        }
        guard still(),
              AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString, insertion as CFString) == .success
        else { return refused }
        for _ in 0..<8 {
            if attr(field, kAXValueAttribute) as? String == expected {
                return Evidence(verified: true, via: "ax-insert", observedSummary: "value_changed")
            }
            Thread.sleep(forTimeInterval: 0.02)
        }
        return Evidence(verified: false, via: "ax-insert", observedSummary: "unconfirmed")
    }
    guard request.draft == nil, request.chosen == nil else { return refused }
    if request.action == "name_text" {
        guard let text = request.text, !text.isEmpty, text.utf16.count <= 255,
              !text.unicodeScalars.contains(where: { $0.properties.generalCategory == .control })
        else { return refused }
        guard let before = attr(field, kAXValueAttribute) as? String, let selected = selection() else { return refused }
        return write(text, over: wholeName(before, selected, text))
    }
    guard request.action == "live_keys", let keys = request.keys, NameKeys.allows(keys) else { return refused }
    if let forward = NameKeys.erases(keys) {
        guard let before = attr(field, kAXValueAttribute) as? String, let selected = selection(),
              let range = erasure(before.utf16.count, selected, forward: forward) else { return refused }
        return write("", over: range)
    }
    guard still(), frontWindowEvents(request, window, sheet: false) else { return refused }
    // Let posted events drain before main disarms the watchdog for this tag.
    Thread.sleep(forTimeInterval: 0.08)
    return Evidence(verified: false, via: "pid-events", observedSummary: "unconfirmed")
}

/// Keys, menus and window scrolling act on the admitted front window itself, never on a located control.
private func performFrontWindow(_ request: Request) -> Evidence {
    let refused = Evidence(verified: false, via: nil, observedSummary: nil)
    // The menu bar of an app answers without the app being in front. Keys and scrolling do not.
    let inPlace = {
        (request.action == "menu" && request.mode == "background") ||
            NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid
    }
    guard request.mode == "act" || request.mode == "background", request.eventTag > 0, request.bounds.valid,
          let deadline = UInt64(request.deadlineNs), deadline > DispatchTime.now().uptimeNanoseconds,
          allowedProcess(request), let window = windowFrame(request), near(window, request.bounds.rect), inPlace() else { return refused }
    let app = AXUIElementCreateApplication(request.pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    if let field = nameField(app, request, window) {
        return performNameField(request, app, window, field, deadline)
    }
    guard request.action != "name_text", let focusedWindow = element(attr(app, kAXFocusedWindowAttribute)),
          let focusedFrame = frame(focusedWindow), near(focusedFrame, window) else { return refused }
    if let focused = element(attr(app, kAXFocusedUIElementAttribute)), secure(focused) { return refused }
    guard allowedProcess(request), windowFrame(request) == window, inPlace(),
          request.draft?.matches(app, focusedWindow, request) ?? true,
          DispatchTime.now().uptimeNanoseconds < deadline else { return refused }
    if request.action == "menu" {
        let path = request.menu ?? ""
        guard let item = request.marked == true ? markedItem(request.pid, path) : menuItem(app, path),
              allowedProcess(request),
              DispatchTime.now().uptimeNanoseconds < deadline else { return refused }
        // An item that opens a dialog may not answer until it closes, so only the window tells.
        _ = AXUIElementPerformAction(item, kAXPressAction as CFString)
        return Evidence(verified: false, via: "ax-press", observedSummary: "unconfirmed")
    }
    // Both are drawn by another process, which never sees a key sent to this one.
    let sheet = attr(focusedWindow, kAXRoleAttribute) as? String == "AXSheet" ||
        attr(focusedWindow, kAXIdentifierAttribute) as? String == "open-panel"
    guard request.chosen?.holds(app) ?? true,
          frontWindowEvents(request, window, sheet: sheet) else { return refused }
    // Let posted events drain before main disarms the watchdog for this tag.
    Thread.sleep(forTimeInterval: 0.08)
    let mouse = request.action == "window_scroll" && request.mode == "act"
    return Evidence(verified: false, via: mouse ? "hid-events" : "pid-events", observedSummary: "unconfirmed")
}

private func exactBackgroundElement(_ app: AXUIElement, _ window: CGRect, _ request: Request,
                                    field: DraftCheck? = nil) -> AXUIElement? {
    guard let candidates = attr(app, kAXWindowsAttribute) as? [AXUIElement] else { return nil }
    let matching = candidates.filter { candidate in
        frame(candidate).map { near($0, window) } ?? false
    }
    guard matching.count == 1 else { return nil }
    return onlyElement(in: matching[0], request, field: field)
}

/// Whether the page itself answers in the middle of this place: something of it is over the field.
private func covered(_ app: AXUIElement, _ area: CGRect, _ place: CGRect) -> Bool {
    let middle = CGPoint(x: place.midX, y: place.midY)
    var hit: AXUIElement?
    guard area.contains(middle),
          AXUIElementCopyElementAtPosition(app, Float(middle.x), Float(middle.y), &hit) == .success,
          let hit else { return false }
    return insideWebPage(hit)
}

/// The only text field a page has in this place, also when it was scrolled out of the window or under
/// the bar of the browser, where no point answers for it. The browser lists the fields of the page itself.
private func onlyPageField(in window: AXUIElement, _ role: String, _ place: CGRect) -> AXUIElement? {
    var queue = [window]
    var index = 0
    var found: [AXUIElement] = []
    while index < queue.count {
        guard queue.count <= 512 else { return nil }
        let item = queue[index]
        index += 1
        guard attr(item, kAXRoleAttribute) as? String == "AXWebArea" else {
            queue.append(contentsOf: attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? [])
            continue
        }
        let search: [String: Any] = ["AXSearchKey": "AXTextFieldSearchKey", "AXDirection": "AXDirectionNext",
                                     "AXResultsLimit": Int32.max]
        var value: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(item, "AXUIElementsForSearchPredicate" as CFString,
                                                         search as CFDictionary, &value) == .success,
              let fields = value as? [AXUIElement] else { return nil }
        found += fields.filter {
            attr($0, kAXRoleAttribute) as? String == role && frame($0).map { near($0, place) } == true
        }
    }
    return found.count == 1 ? found[0] : nil
}

private func onlyElement(in root: AXUIElement, _ request: Request, field: DraftCheck?) -> AXUIElement? {
    var queue = [root]
    var index = 0
    var found: AXUIElement?
    while index < queue.count {
        guard queue.count <= 512, let deadline = UInt64(request.deadlineNs),
              deadline > DispatchTime.now().uptimeNanoseconds else { return nil }
        let item = queue[index]
        index += 1
        if let position = frame(item), near(position, (field?.bounds ?? request.bounds).rect),
           attr(item, kAXRoleAttribute) as? String == (field?.role ?? request.role) {
            if found != nil { return nil }
            found = item
        }
        if let children = attr(item, kAXChildrenAttribute) as? [AXUIElement] {
            queue.append(contentsOf: children)
        }
    }
    return found
}

/// Whether this is what a window that opens or saves a file answers for every point in it: the sheet,
/// or in a window of its own the split view that fills it and names no window.
private func drawnBySystem(_ item: AXUIElement) -> Bool {
    let role = attr(item, kAXRoleAttribute) as? String
    return role == "AXSheet" || (role == "AXSplitGroup" && attr(item, kAXWindowAttribute) == nil)
}

/// Safari counts the words beside an option as part of it, and at its middle those words answer and
/// not the option. It is then the only one of its kind, at that very place, next to them.
private func ownOption(in parent: AXUIElement, _ role: String, _ place: CGRect) -> AXUIElement? {
    guard role == "AXRadioButton" || role == "AXCheckBox",
          let children = attr(parent, kAXChildrenAttribute) as? [AXUIElement], children.count <= 64 else { return nil }
    let options = children.filter { child in
        attr(child, kAXRoleAttribute) as? String == role && frame(child).map { near($0, place) } == true
    }
    var actions: CFArray?
    guard options.count == 1, AXUIElementCopyActionNames(options[0], &actions) == .success,
          (actions as? [String])?.contains(kAXPressAction) == true else { return nil }
    return options[0]
}

/// Whether this is only words inside that place, and not something that covers it.
private func isWords(_ item: AXUIElement, in place: CGRect) -> Bool {
    ["AXStaticText", "AXGroup"].contains(attr(item, kAXRoleAttribute) as? String ?? "") &&
        frame(item).map { place.insetBy(dx: -1, dy: -1).contains($0) } == true
}

/// The requested control at its own center. What is drawn there may be a part of it, as the words of
/// a button in a page, so its parents count. Chrome answers the first question from its last look at
/// the page and only then looks again, so a different answer is asked a few more times. The windows that
/// open and save a file answer for all they hold, so the control is looked for inside them. A menu opened
/// there answers for nothing past their edges, so its items are looked for from the window.
/// `words`: an option may be found by the words beside it, which only a press on itself can use.
private func exactElementAtCenter(_ app: AXUIElement, _ request: Request, field: DraftCheck? = nil,
                                  words: Bool = false) -> AXUIElement? {
    let center = (field?.bounds ?? request.bounds).rect
    let role = field?.role ?? request.role
    for attempt in 0..<5 {
        if attempt > 0 { Thread.sleep(forTimeInterval: 0.015) }
        guard let deadline = UInt64(request.deadlineNs), DispatchTime.now().uptimeNanoseconds < deadline
        else { return nil }
        var current: AXUIElement?
        _ = AXUIElementCopyElementAtPosition(app, Float(center.midX), Float(center.midY), &current)
        if let current, drawnBySystem(current) { return onlyElement(in: current, request, field: field) }
        var onlyWords = words
        for _ in 0..<8 {
            guard let item = current else { break }
            if attr(item, kAXRoleAttribute) as? String == role,
               let place = frame(item), near(place, center) { return item }
            if onlyWords, let option = ownOption(in: item, role, center) { return option }
            onlyWords = onlyWords && isWords(item, in: center)
            current = element(attr(item, kAXParentAttribute))
        }
    }
    guard role == "AXMenuItem", let window = element(attr(app, kAXFocusedWindowAttribute)) else { return nil }
    return onlyElement(in: window, request, field: field)
}

/// Whether a control is in a window of this app that opens or saves a file.
private func inFilePanel(_ control: AXUIElement, of pid: pid_t) -> Bool {
    var current: AXUIElement? = control
    for _ in 0..<16 {
        guard let item = current else { return false }
        var owner: pid_t = 0
        if drawnBySystem(item), AXUIElementGetPid(item, &owner) == .success, owner == pid { return true }
        current = element(attr(item, kAXParentAttribute))
    }
    return false
}

/// The parts of a file in the lists of Finder. Its sidebar is made of the same ones, without a file.
private let fileParts = ["AXImage", "AXTextField", "AXStaticText", "AXGroup", "AXCell", "AXRow"]

private func holdsFile(_ item: AXUIElement) -> Bool {
    var pending = [item]
    for _ in 0..<24 {
        guard let part = pending.popLast() else { return false }
        if attr(part, kAXURLAttribute) != nil { return true }
        pending.append(contentsOf: attr(part, kAXChildrenAttribute) as? [AXUIElement] ?? [])
    }
    return false
}

/// Chooses a file of Finder in the list that holds it. Finder ignores a click sent to it in the
/// background, but its lists take the choice itself: the row, or one of the parts of an icon. The
/// list may answer with an error and do it anyway, so only what it shows as chosen afterwards
/// counts. The windows that open a file have the same lists, where a file is told by its name
/// or its icon. Nil when no list takes the choice, and nothing was asked.
private func chooseFile(_ control: AXUIElement, inPanel: Bool, permitted: () -> Bool) -> Bool? {
    var parts = [control]
    for _ in 0..<6 {
        guard let last = parts.last, let list = element(attr(last, kAXParentAttribute)) else { return nil }
        let names = [kAXSelectedRowsAttribute, kAXSelectedChildrenAttribute].filter { name in
            var writable = DarwinBoolean(false)
            return AXUIElementIsAttributeSettable(list, name as CFString, &writable) == .success && writable.boolValue
        }
        guard let name = names.first else {
            parts.append(list)
            continue
        }
        let choices = parts.filter { fileParts.contains(attr($0, kAXRoleAttribute) as? String ?? "") }
        guard let whole = choices.last, inPanel || holdsFile(whole) else { return nil }
        func chosen() -> Bool {
            guard let now = attr(list, name) as? [AXUIElement], now.count == 1 else { return false }
            return choices.contains { CFEqual($0, now[0]) }
        }
        for (index, choice) in choices.reversed().enumerated() {
            guard permitted() else { return index == 0 ? nil : false }
            _ = AXUIElementSetAttributeValue(list, name as CFString, [choice] as CFArray)
            for _ in 0..<6 {
                if chosen() { return true }
                Thread.sleep(forTimeInterval: 0.025)
            }
        }
        return false
    }
    return nil
}

/// The sheet of a button and the window it hangs from, as they were before the press. The system tells
/// when the sheet goes.
private struct Sheet {
    let item, window: AXUIElement
    private let observer: AXObserver

    init?(_ place: AXUIElement, of pid: pid_t) {
        var made: AXObserver?
        guard attr(place, kAXRoleAttribute) as? String == kAXSheetRole,
              let parent = element(attr(place, kAXParentAttribute)),
              AXObserverCreate(pid, { _, _, _, _ in }, &made) == .success, let made,
              AXObserverAddNotification(made, place, kAXUIElementDestroyedNotification as CFString, nil) == .success
        else { return nil }
        CFRunLoopAddSource(CFRunLoopGetCurrent(), AXObserverGetRunLoopSource(made), .defaultMode)
        (item, window, observer) = (place, parent, made)
    }

    /// Until the system tells something, or for this long.
    func wait(_ seconds: TimeInterval) { _ = CFRunLoopRunInMode(.defaultMode, seconds, true) }

    /// Whether the app took the sheet away and went back to that very window. False when it put another sheet
    /// in its place, and nil while nobody can tell: a sheet that is only covered or minimized, or whose app
    /// does not answer, is still there.
    func closed(_ app: AXUIElement) -> Bool? {
        var role: CFTypeRef?
        return Self.closed(AXUIElementCopyAttributeValue(item, kAXRoleAttribute as CFString, &role),
                           back: element(attr(app, kAXFocusedWindowAttribute)).map { CFEqual($0, window) } == true,
                           over: (attr(window, kAXChildrenAttribute) as? [AXUIElement])?.map {
                               attr($0, kAXRoleAttribute) as? String
                           })
    }
    static func closed(_ sheet: AXError, back: Bool, over: [String?]?) -> Bool? {
        guard sheet == .invalidUIElement, let over else { return nil }
        if over.contains(kAXSheetRole) { return false }
        return back && !over.contains(nil) ? true : nil
    }
}


/// What was around a place with no name when its picture was taken. The place is pressed only while the
/// window still looks the same there.
private struct SeenCheck: Decodable {
    let area: Bounds
    let png: String
}

private enum SeenLook {
    static let width = 160, height = 120, block = 8
    /// Of 255, the mean difference of one block of 8 by 8 points past which the place is another one.
    static let limit = 6.0
    /// The same with the pointer there, which may light the place up: what is drawn on it has to stay.
    static let litLimit = 20.0

    static func raster(_ image: CGImage) -> [UInt8]? {
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let drawn = bytes.withUnsafeMutableBytes { region -> Bool in
            guard let context = CGContext(data: region.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                          bytesPerRow: width * 4, space: space,
                                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            context.interpolationQuality = .medium
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn ? bytes : nil
    }

    /// The block that differs the most: a word that changed is a small part of the whole.
    /// With `lit`, a block that only got lighter or darker as a whole is the same.
    static func difference(_ a: [UInt8], _ b: [UInt8], lit: Bool = false) -> Double {
        guard a.count == width * height * 4, b.count == a.count else { return 255 }
        var most = 0.0
        for top in stride(from: 0, to: height, by: block) {
            for left in stride(from: 0, to: width, by: block) {
                var changes = [[Double]](repeating: [], count: 3)
                for y in top..<top + block {
                    for x in left..<left + block {
                        let at = (y * width + x) * 4
                        for channel in 0..<3 { changes[channel].append(Double(a[at + channel]) - Double(b[at + channel])) }
                    }
                }
                let sum = changes.reduce(0.0) { total, change in
                    let shift = lit ? change.reduce(0, +) / Double(change.count) : 0
                    return total + change.reduce(0) { $0 + abs($1 - shift) }
                }
                most = max(most, sum / Double(block * block * 3))
            }
        }
        return most
    }

    static func picture(_ base64: String) -> [UInt8]? {
        guard let data = Data(base64Encoded: base64), let provider = CGDataProvider(data: data as CFData),
              let image = CGImage(pngDataProviderSource: provider, decode: nil, shouldInterpolate: true,
                                  intent: .defaultIntent) else { return nil }
        return raster(image)
    }

    /// The window alone, as the helper that takes the pictures sees it.
    static func now(_ request: Request, _ window: CGRect, _ area: CGRect) -> [UInt8]? {
        final class Box: @unchecked Sendable { var image: CGImage? }
        let box = Box(), done = DispatchSemaphore(value: 0)
        let id = request.windowId, pid = request.pid
        Task.detached {
            defer { done.signal() }
            guard let content = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true),
                  let found = content.windows.first(where: { $0.windowID == id }),
                  found.owningApplication?.processID == pid, found.frame == window else { return }
            let config = SCStreamConfiguration()
            config.showsCursor = false
            config.scalesToFit = true
            config.ignoreShadowsSingleWindow = true
            let scale = min(2, 4096 / max(window.width, window.height))
            config.width = max(1, Int((window.width * scale).rounded()))
            config.height = max(1, Int((window.height * scale).rounded()))
            guard let whole = try? await SCScreenshotManager.captureImage(
                contentFilter: SCContentFilter(desktopIndependentWindow: found), configuration: config) else { return }
            box.image = whole.cropping(to: CGRect(x: (area.minX - window.minX) * scale, y: (area.minY - window.minY) * scale,
                                                  width: area.width * scale, height: area.height * scale))
        }
        guard done.wait(timeout: .now() + 0.8) == .success, let image = box.image else { return nil }
        return raster(image)
    }
}

/// Whether no window of another app is over the place, one that cannot be seen included. The mark that
/// Mexerica draws lets the pointer through.
private func uncovered(_ request: Request, _ point: CGPoint) -> Bool {
    guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                kCGNullWindowID) as? [[String: Any]] else { return false }
    for row in rows {
        if row[kCGWindowNumber as String] as? CGWindowID == request.windowId { return true }
        guard let owner = row[kCGWindowOwnerPID as String] as? Int32,
              let info = row[kCGWindowBounds as String] as? [String: Any],
              let bounds = CGRect(dictionaryRepresentation: info as CFDictionary) else { return false }
        // The pointer is a small window of macOS, over the place when it was pressed before.
        if row[kCGWindowLayer as String] as? Int32 == CGWindowLevelForKey(.cursorWindow),
           row[kCGWindowOwnerName as String] as? String == "Window Server" { continue }
        // The Dock keeps a clear window over the whole screen. Its icons answer for themselves in hitAt.
        if bounds.contains(point), parent(of: owner) != getppid(),
           NSRunningApplication(processIdentifier: owner)?.bundleIdentifier != "com.apple.dock" { return false }
    }
    return false
}

/// A name of its own, or of a button or link around it, means the ordinary click with its questions.
private func nameless(_ item: AXUIElement) -> Bool {
    var at: AXUIElement? = item
    for depth in 0..<24 {
        guard let one = at, let role = attr(one, kAXRoleAttribute) as? String else { return false }
        if role == "AXWindow" || role == "AXWebArea" || role == "AXApplication" { return true }
        if depth == 0 || ["AXButton", "AXLink", "AXMenuItem", "AXCheckBox", "AXRadioButton", "AXPopUpButton"].contains(role) {
            for name in [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute, "AXLabel"] {
                if let text = attr(one, name) as? String,
                   !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
            }
        }
        at = element(attr(one, kAXParentAttribute))
    }
    return false
}

/// What of this item is at that place: the only part there, then the only part of that one. A page whose icon
/// lets the pointer through answers with what holds the icon. Two parts there, and nobody knows which is in front.
private func inside(_ item: AXUIElement, _ point: CGPoint, _ role: String) -> (control: AXUIElement, leaf: AXUIElement)? {
    var at = item, control: AXUIElement?
    for _ in 0..<24 {
        let parts = (attr(at, kAXChildrenAttribute) as? [AXUIElement] ?? []).filter { frame($0)?.contains(point) == true }
        guard parts.count < 2 else { return nil }
        guard let part = parts.first else { break }
        at = part
        if attr(at, kAXRoleAttribute) as? String == role { control = at }
    }
    return control.map { ($0, at) }
}

/// What takes a click at that place, and the part of it that is there: an icon may be a part of its button
/// that the reading leaves out. A browser answers the first question about a place with the page, or with
/// what was there before, and with what is on it only once it has looked: so the answer counts when it is
/// `same`, or when it comes twice. Above the page is the browser, which has nothing at that place.
private func partAt(_ point: CGPoint, _ request: Request,
                    same: AXUIElement? = nil) -> (control: AXUIElement, leaf: AXUIElement)? {
    func around(_ leaf: AXUIElement) -> AXUIElement? {
        var at: AXUIElement? = leaf
        for _ in 0..<8 {
            guard let one = at, let role = attr(one, kAXRoleAttribute) as? String else { return nil }
            if role == request.role { return one }
            if role == "AXWebArea" { return nil }
            at = element(attr(one, kAXParentAttribute))
        }
        return nil
    }
    var known = same
    for attempt in 0..<8 {
        if attempt > 0 { Thread.sleep(forTimeInterval: 0.015) }
        guard let (leaf, owner) = hitAt(point), owner == request.pid else { return nil }
        guard let found = around(leaf).map({ ($0, leaf) }) ?? inside(leaf, point, request.role) else { continue }
        if let known, CFEqual(known, found.0) { return found }
        if same == nil { known = found.0 }
    }
    return nil
}

private func clickSeen(_ request: Request) -> Evidence {
    let refused = Evidence(verified: false, via: nil, observedSummary: nil)
    let point = CGPoint(x: request.bounds.rect.midX, y: request.bounds.rect.midY)
    guard request.mode == "act", request.button ?? "left" == "left", request.drop == nil, request.eventTag > 0,
          request.bounds.valid, let seen = request.seen, seen.area.valid, seen.area.rect.contains(point),
          let deadline = UInt64(request.deadlineNs), allowedProcess(request), CGPreflightScreenCaptureAccess(),
          let window = windowFrame(request), window.contains(seen.area.rect),
          let expected = SeenLook.picture(seen.png),
          let (hit, leaf) = partAt(point, request), !secure(hit), !secure(leaf),
          !textRoles.contains(request.role), nameless(leaf),
          let enclosing = container(hit, in: window).flatMap(frame), near(enclosing, window) else { return refused }
    if request.hold == true {
        FileHandle.standardOutput.write(Data("held\n".utf8))
        guard readLine() == "go" else { return refused }
    }
    func clear(_ place: CGPoint) -> Bool {
        guard allowedProcess(request), uncovered(request, place), let (now, part) = partAt(place, request, same: hit),
              !secure(now), !secure(part), ahead(request, window) else { return false }
        return DispatchTime.now().uptimeNanoseconds < deadline
    }
    guard clear(point), let now = SeenLook.now(request, window, seen.area.rect) else { return refused }
    let difference = SeenLook.difference(expected, now)
    guard difference <= SeenLook.limit else { return refused }
    let source = CGEventSource(stateID: .privateState)
    func send(_ type: CGEventType, _ place: CGPoint) -> Bool {
        guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: place,
                                  mouseButton: .left) else { return false }
        event.flags = []
        event.setIntegerValueField(.mouseEventClickState, value: type == .mouseMoved ? 0 : 1)
        event.setIntegerValueField(.eventSourceUserData, value: request.eventTag)
        event.post(tap: .cghidEventTap)
        Thread.sleep(forTimeInterval: 0.02)
        return true
    }
    // What the pointer lights up by being there is not an effect of the press.
    var lit: [UInt8]?
    let sent = presses(from: point, to: nil, times: 1, clear: clear, ends: { _ in true },
                       move: { place in
                           guard send(.mouseMoved, place) else { return false }
                           Thread.sleep(forTimeInterval: 0.06)
                           lit = SeenLook.now(request, window, seen.area.rect)
                           return lit.map { SeenLook.difference(expected, $0, lit: true) <= SeenLook.litLimit } ?? false
                       },
                       down: { _ in send(.leftMouseDown, point) }, drag: { _ in },
                       up: { place, _ in _ = send(.leftMouseUp, place) })
    guard sent == .all else { return refused }
    // Told as soon as it shows. What shows nothing for this long is looked for in the reading of the window.
    let last = DispatchTime.now().uptimeNanoseconds + 400_000_000
    repeat {
        guard let window = windowFrame(request) else {
            return Evidence(verified: true, via: "hid-events", observedSummary: "window_changed")
        }
        if let lit, let after = SeenLook.now(request, window, seen.area.rect),
           SeenLook.difference(lit, after) > SeenLook.limit {
            return Evidence(verified: true, via: "hid-events", observedSummary: "state_changed")
        }
        Thread.sleep(forTimeInterval: 0.01)
    } while DispatchTime.now().uptimeNanoseconds < last
    return Evidence(verified: false, via: "hid-events", observedSummary: "no_change")
}

private func perform(_ request: Request) -> Evidence {
    if request.action == "click_seen" { return clickSeen(request) }
    if ["keys", "live_keys", "window_scroll", "menu", "name_text"].contains(request.action) {
        return performFrontWindow(request)
    }
    let refused = Evidence(verified: false, via: nil, observedSummary: nil)
    guard request.mode == "act" || request.mode == "background",
          request.action != "paste" || request.mode == "act",
          request.eventTag > 0, request.bounds.valid,
          let deadline = UInt64(request.deadlineNs), deadline > DispatchTime.now().uptimeNanoseconds,
          allowedProcess(request), let window = windowFrame(request),
          // An open menu may go past the edges of its window.
          request.role == "AXMenuItem" || window.contains(request.bounds.rect) else { return refused }
    // An open menu takes what is typed, and a space or a line break in it chooses the marked item.
    if ["type_text", "paste"].contains(request.action), markedInMenu(request.pid) != nil { return refused }
    let app = AXUIElementCreateApplication(request.pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    var hit: AXUIElement?
    if request.action == "paste" {
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid else { return refused }
        hit = element(attr(app, kAXFocusedUIElementAttribute))
    } else if request.mode == "background" {
        hit = exactBackgroundElement(app, window, request)
    } else {
        hit = exactElementAtCenter(app, request, words: request.action == "click" && request.button == "left" &&
                                       request.drop == nil)
    }
    guard let hit, !secure(hit), let hitFrame = frame(hit),
          let enclosing = container(hit, in: window), let bounds = frame(enclosing),
          let role = attr(hit, kAXRoleAttribute) as? String,
          near(bounds, window) || (role == "AXMenuItem" && attr(enclosing, kAXRoleAttribute) as? String == "AXMenu"),
          request.action == "paste" || (role == request.role && near(hitFrame, request.bounds.rect))
    else { return refused }
    var pid: pid_t = 0
    guard AXUIElementGetPid(hit, &pid) == .success,
          pid == request.pid || (request.mode == "act" && request.action == "click" && drawsFilePanels(pid) &&
                                 inFilePanel(hit, of: request.pid)) else { return refused }

    func controlMatches() -> Bool {
        if request.action == "paste" {
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid,
                  let focused = element(attr(app, kAXFocusedUIElementAttribute)) else { return false }
            return CFEqual(focused, hit)
        }
        guard let current = frame(hit), near(current, request.bounds.rect),
              attr(hit, kAXRoleAttribute) as? String == request.role,
              let place = container(hit, in: window), CFEqual(place, enclosing)
        else { return false }
        return request.controlIdentity?.matches(hit) == true
    }

    func permitsWrite() -> Bool {
        return allowedProcess(request) && windowFrame(request) == window && !secure(hit) &&
            (request.draft?.matches(app, enclosing, request) ?? true) &&
            controlMatches() && DispatchTime.now().uptimeNanoseconds < deadline
    }

    // Refuse the replacement before reading editable values or issuing any mutation.
    guard controlMatches() else { return refused }
    // With the control in hand, main looks at the tab once more. From here on it is this control, in
    // the tab it was found in, or none.
    if request.hold == true {
        FileHandle.standardOutput.write(Data("held\n".utf8))
        guard readLine() == "go" else { return refused }
    }
    let isText = request.action == "type_text" || request.action == "paste"
    if request.action == "type_text", DateField.roles.contains(role) {
        guard let date = DateField(hit), request.mode == "act" || !insideWebPage(hit) else { return refused }
        let address = pageAddress(hit)
        let owner = getppid()
        let ends = deadline + 1_200_000_000
        return date.write(request.text ?? "", app: app, request: request, permits: permitsWrite) {
            getppid() == owner && allowedProcess(request) && windowFrame(request) == window && pageAddress(hit) == address &&
                frame(hit).map { near($0, request.bounds.rect) } == true && request.controlIdentity?.matches(hit) == true &&
                DispatchTime.now().uptimeNanoseconds < ends
        }
    }
    if isText && !textRoles.contains(role) { return refused }
    let webText = isText && insideWebPage(hit)
    func hasFocus() -> Bool {
        element(attr(app, kAXFocusedUIElementAttribute)).map { CFEqual($0, hit) } == true
    }
    if webText && !hasFocus() {
        guard permitsWrite(),
              AXUIElementSetAttributeValue(hit, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success
        else { return refused }
        for _ in 0..<10 where !hasFocus() { Thread.sleep(forTimeInterval: 0.02) }
        guard hasFocus() else { return refused }
    }
    // A value can be set with the cursor left in another field, where the next key would go. Only in an
    // empty one: taking the cursor may select what is there, and writing would then replace it.
    if isText && !webText && !hasFocus() && written(hit) == "" && permitsWrite() {
        AXUIElementSetAttributeValue(hit, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        for _ in 0..<5 where !hasFocus() { Thread.sleep(forTimeInterval: 0.02) }
    }
    // A name asked for again, as after choosing the folder, is not written twice.
    if request.action == "type_text", role == "AXTextField", let text = request.text, !text.isEmpty,
       written(hit) == text, permitsWrite() {
        return Evidence(verified: true, via: "ax-value", observedSummary: "value_changed")
    }
    let prior = State(hit, request)
    let draft = request.action == "click" ? Draft(app, besides: hit) : nil
    let sheet = request.action == "click" && request.mode == "act" && role == "AXButton" ? Sheet(enclosing, of: request.pid) : nil
    let expected = isText ? expectedText(hit, prior, request.text) : nil
    if isText && (expected == nil || expected == prior.value) { return refused }
    guard request.chosen?.holds(app) ?? true else { return refused }
    var via: String?
    var looks = webText ? 20 : draft == nil ? 4 : 8
    var result: AXError = .actionUnsupported
    if webText, let text = request.text {
        guard text.utf16.count <= 4096, let parts = webKeys(text, role: role) else { return refused }
        via = "pid-events"
        let ends = webTextEnds(parts.count, deadline: deadline)
        let address = pageAddress(hit)
        let owner = getppid()
        // A box for messages grows with the text, and nothing here is aimed at a place on the screen:
        // the keys go to the field with the focus.
        func stillThere() -> Bool {
            guard getppid() == owner, allowedProcess(request), windowFrame(request) == window, !secure(hit), hasFocus(),
                  attr(hit, kAXRoleAttribute) as? String == role,
                  let place = container(hit, in: window), CFEqual(place, enclosing),
                  let now = frame(hit), abs(now.minX - hitFrame.minX) <= 1, abs(now.width - hitFrame.width) <= 1,
                  pageAddress(hit) == address, DispatchTime.now().uptimeNanoseconds < ends else { return false }
            // A paste names no control: it is for the app in front, as when it started.
            return request.action == "paste"
                ? NSWorkspace.shared.frontmostApplication?.processIdentifier == request.pid
                : request.controlIdentity?.matches(hit) == true
        }
        for (index, part) in parts.enumerated() {
            let unsure = Evidence(verified: false, via: via, observedSummary: "unconfirmed")
            guard let keys = prepareKeys(part), index == 0 ? hasFocus() && permitsWrite() : stillThere() else {
                return index == 0 ? refused : unsure
            }
            if index == 0 && !canStartWebText(parts.count, deadline: deadline, now: DispatchTime.now().uptimeNanoseconds) {
                return refused
            }
            post(keys.down, request: request)
            post(keys.up, request: request)
        }
        looks += min(parts.count, 50)
        result = .success
    } else if request.action == "click", request.button == "left", request.drop == nil {
        // In a list of files the name is a field that takes no focus, also in front.
        let inFinder = NSRunningApplication(processIdentifier: request.pid)?.bundleIdentifier == "com.apple.finder"
        let inPanel = !inFinder && ["AXTextField", "AXImage"].contains(role) && inFilePanel(hit, of: request.pid)
        if request.mode == "background" || role == "AXTextField" || inPanel, fileParts.contains(role), inFinder || inPanel,
           let chosen = chooseFile(hit, inPanel: inPanel, permitted: permitsWrite) {
            return Evidence(verified: chosen, via: "ax-press",
                            observedSummary: chosen ? "selection_changed" : "unconfirmed")
        }
        if textRoles.contains(role) {
            guard permitsWrite() else { return refused }
            via = "ax-focus"
            result = AXUIElementSetAttributeValue(hit, kAXFocusedAttribute as CFString, kCFBooleanTrue)
        } else {
            var actions: CFArray?
            if AXUIElementCopyActionNames(hit, &actions) == .success, let names = actions as? [String] {
                if names.contains(kAXPressAction) {
                    guard permitsWrite() else { return refused }
                    via = "ax-press"
                    result = AXUIElementPerformAction(hit, kAXPressAction as CFString)
                } else if names.contains(kAXConfirmAction) {
                    guard permitsWrite() else { return refused }
                    via = "ax-confirm"
                    result = AXUIElementPerformAction(hit, kAXConfirmAction as CFString)
                }
            }
        }
    } else if request.action == "click", request.button == "right", request.mode == "background" {
        var actions: CFArray?
        if AXUIElementCopyActionNames(hit, &actions) == .success,
           (actions as? [String])?.contains(kAXShowMenuAction) == true {
            guard permitsWrite() else { return refused }
            via = "ax-menu"
            result = AXUIElementPerformAction(hit, kAXShowMenuAction as CFString)
        }
    } else if isText, let text = request.text, !text.isEmpty, text.utf16.count <= 4096 {
        var writable = DarwinBoolean(false)
        if AXUIElementIsAttributeSettable(hit, kAXSelectedTextAttribute as CFString, &writable) == .success,
           writable.boolValue {
            guard permitsWrite() else { return refused }
            via = "ax-insert"
            result = AXUIElementSetAttributeValue(hit, kAXSelectedTextAttribute as CFString, text as CFString)
        } else if prior.value == SHA256.hash(data: Data()), role == "AXTextField",
                  AXUIElementIsAttributeSettable(hit, kAXValueAttribute as CFString, &writable) == .success,
                  writable.boolValue {
            guard permitsWrite() else { return refused }
            via = "ax-value"
            result = AXUIElementSetAttributeValue(hit, kAXValueAttribute as CFString, text as CFString)
        }
    }
    // An app can say it does not support what it was asked and do it anyway, so this route is only
    // for a control that was not asked anything yet. A refusal always means nothing was tried.
    if via == nil, result == .actionUnsupported {
        guard request.hold != true else { return refused }
        // The PID route targets coordinates, so check the live element at the same binding too.
        if request.action != "paste" {
            var current: AXUIElement?
            if request.mode == "background" {
                current = exactBackgroundElement(app, window, request)
            } else {
                current = exactElementAtCenter(app, request)
            }
            guard let current, CFEqual(current, hit) else { return refused }
        }
        guard !isText || prior.focused == true, permitsWrite() else { return refused }
        let sent = pidEvents(request, window)
        guard sent != .nothing else { return refused }
        via = !isText && request.mode == "act" ? "hid-events" : "pid-events"
        if sent == .part { return Evidence(verified: false, via: via, observedSummary: "unconfirmed") }
        result = .success
    }
    if request.action == "paste" { via = "paste-protected" }
    // A sheet takes up to half a second to go, and its own frame may change on the way.
    var moved = false
    let ends = DispatchTime.now().uptimeNanoseconds + 700_000_000
    var look = 0
    while sheet == nil ? look < looks : DispatchTime.now().uptimeNanoseconds < ends {
        look += 1
        if let sheet { sheet.wait(0.04) } else { Thread.sleep(forTimeInterval: 0.04) }
        guard allowedProcess(request), !secure(hit) else {
            return Evidence(verified: false, via: via, observedSummary: "unconfirmed")
        }
        if let closed = sheet?.closed(app) {
            if !closed { break }
            return Evidence(verified: true, via: via, observedSummary: "window_changed", closed: true)
        }
        let next = State(hit, request)
        if let effect = prior.effect(next, text: isText, field: textRoles.contains(role)), !isText || next.value == expected {
            moved = sheet != nil && effect == "window_changed"
            if !moved { return Evidence(verified: true, via: via, observedSummary: effect) }
        }
        if draft?.left == true {
            return Evidence(verified: true, via: via, observedSummary: "state_changed")
        }
    }
    // An app can answer with an error and still do what was asked, so only the effect tells.
    return Evidence(verified: moved, via: via,
                    observedSummary: moved ? "window_changed" : result == .success ? "no_change" : "unconfirmed")
}

/// A mark of the file open in the window with the focus, that changes when the file is written. Only
/// its dates and size are looked at, never what it says, and its place never leaves here.
private func saveDocument(_ sheet: AXUIElement, _ pid: pid_t, name: String) -> String? {
    guard attr(sheet, kAXRoleAttribute) as? String == "AXSheet",
          let parent = element(attr(sheet, kAXParentAttribute)),
          attr(parent, kAXRoleAttribute) as? String == "AXWindow",
          let bounds = frame(parent),
          let rows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] else { return nil }
    let windows = rows.compactMap { row -> CGWindowID? in
        guard row[kCGWindowOwnerPID as String] as? Int32 == pid,
              let info = row[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: info as CFDictionary),
              near(rect, bounds) else { return nil }
        return row[kCGWindowNumber as String] as? CGWindowID
    }
    guard windows.count == 1 else { return nil }
    var pending = [sheet]
    for _ in 0..<512 {
        guard let item = pending.popLast() else { return nil }
        if attr(item, kAXIdentifierAttribute) as? String == "saveAsNameTextField" {
            guard attr(item, kAXRoleAttribute) as? String == "AXTextField", !secure(item),
                  let value = attr(item, kAXValueAttribute) as? String,
                  fingerprint(value.precomposedStringWithCanonicalMapping) == name else { return nil }
            return String(windows[0])
        }
        if let children = attr(item, kAXChildrenAttribute) as? [AXUIElement] {
            pending.append(contentsOf: children)
        }
    }
    return nil
}

private func writtenMark(_ pid: pid_t, _ windowId: CGWindowID, save: [String]) -> String? {
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          let rows = CGWindowListCopyWindowInfo(.optionIncludingWindow, windowId) as? [[String: Any]],
          let row = rows.first, row[kCGWindowOwnerPID as String] as? Int32 == pid,
          let info = row[kCGWindowBounds as String] as? [String: Any],
          let bounds = CGRect(dictionaryRepresentation: info as CFDictionary) else { return nil }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    guard let window = element(attr(app, kAXFocusedWindowAttribute)),
          let place = frame(window), near(place, bounds) else { return nil }
    if save.count == 1 { return saveDocument(window, pid, name: save[0]) }
    guard let document = attr(window, kAXDocumentAttribute),
          let url = (document as? URL) ?? (document as? String).flatMap({ URL(string: $0) }), url.isFileURL,
          (url.host ?? "").isEmpty, (try? url.resourceValues(forKeys: [.volumeIsLocalKey]))?.volumeIsLocal == true,
          let file = try? FileManager.default.attributesOfItem(atPath: url.path),
          file[.type] as? FileAttributeType == .typeRegular,
          let date = file[.modificationDate] as? Date else { return nil }
    if !save.isEmpty {
        guard save.count == 2, let since = Double(save[1]), date.timeIntervalSince1970 * 1000 >= since,
              attr(window, "AXEdited") as? Bool != true,
              [url.lastPathComponent, url.deletingPathExtension().lastPathComponent].contains(where: {
                  fingerprint($0.precomposedStringWithCanonicalMapping) == save[0]
              }) else { return nil }
    }
    let mark = "\(date.timeIntervalSince1970)|\(file[.size] ?? 0)|\(file[.systemFileNumber] ?? 0)"
    let proof = fingerprint(url.path) + ":" + fingerprint(mark)
    if !save.isEmpty, let desktop = FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask).first,
       url.deletingLastPathComponent().standardizedFileURL == desktop.standardizedFileURL {
        return proof + ":desktop"
    }
    return proof
}

/// What Safari itself asks before a site downloads a file, and nothing else it or a page may ask: the
/// dialog is Safari's own, outside the page, and its words are those of Safari in this Mac, in any of
/// its languages. Whatever differs is not recognized, and is left to the person.
private struct DownloadAsk {
    let dialog, allow: AXUIElement
    let site, name, text: String

    private static let question = "Do you want to allow downloads on “%@”?"
    private static let accept =
        "Accept button for in-tab prompt asking if the user wants to allow a website to download files"
    private static let frameworks = ["/System/Library/PrivateFrameworks/Safari.framework",
                                     "/System/Cryptexes/OS/System/Library/PrivateFrameworks/Safari.framework"]

    /// The question and its button in each language that Safari has here.
    private static func words() -> [(question: String, accept: String)] {
        guard let bundle = frameworks.lazy.compactMap({ Bundle(path: $0) }).first(where: { !$0.localizations.isEmpty })
        else { return [] }
        return bundle.localizations.compactMap { language in
            guard let file = bundle.url(forResource: "Localizable", withExtension: "strings",
                                        subdirectory: nil, localization: language),
                  let table = NSDictionary(contentsOf: file) as? [String: Any],
                  let question = table[question] as? String, let accept = table[accept] as? String,
                  // A page can ask anything in a box of its own, whose button is OK.
                  accept.uppercased() != "OK"
            else { return nil }
            return (question, accept)
        }
    }

    static func site(in text: String, _ question: String) -> String? {
        let marks = CharacterSet(charactersIn: "\u{200E}\u{200F}\u{2066}\u{2067}\u{2068}\u{2069}")
        func plain(_ text: String) -> String { text.components(separatedBy: marks).joined() }
        let around = plain(question).components(separatedBy: "%@")
        let text = plain(text)
        guard around.count == 2, text.count > around[0].count + around[1].count,
              text.hasPrefix(around[0]), text.hasSuffix(around[1]) else { return nil }
        let site = String(text.dropFirst(around[0].count).dropLast(around[1].count))
        let host = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: ".-:[]"))
        return site.count <= 253 && site.unicodeScalars.allSatisfy(host.contains) ? site : nil
    }

    static func dialogs(of pid: pid_t) -> [AXUIElement] {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.2)
        guard let window = element(attr(app, kAXFocusedWindowAttribute)) else { return [] }
        var found: [AXUIElement] = []
        var pending = [window]
        for _ in 0..<300 where !pending.isEmpty {
            let item = pending.removeFirst()
            // A page can draw the same words, and never a dialog of Safari.
            if attr(item, kAXRoleAttribute) as? String == "AXWebArea" { continue }
            if attr(item, kAXIdentifierAttribute) as? String == "AXSafariModalDialog",
               attr(item, kAXSubroleAttribute) as? String == kAXDialogSubrole as String { found.append(item) }
            pending.append(contentsOf: attr(item, kAXChildrenAttribute) as? [AXUIElement] ?? [])
        }
        return found
    }

    init?(_ dialog: AXUIElement) {
        let parts = attr(dialog, kAXChildrenAttribute) as? [AXUIElement] ?? []
        func all(_ role: String) -> [AXUIElement] { parts.filter { attr($0, kAXRoleAttribute) as? String == role } }
        let texts = all(kAXStaticTextRole).compactMap { attr($0, kAXValueAttribute) as? String }.filter { !$0.isEmpty }
        let buttons = all(kAXButtonRole)
        guard buttons.count == 2 else { return nil }
        for words in Self.words() {
            let asked = texts.filter { Self.site(in: $0, words.question) != nil }
            let sites = asked.compactMap { Self.site(in: $0, words.question) }
            let allow = buttons.filter { attr($0, kAXTitleAttribute) as? String == words.accept }
            // Besides the question it only says the address of the file.
            let rest = texts.filter { Self.site(in: $0, words.question) == nil }
            guard sites.count == 1, allow.count == 1, attr(allow[0], kAXEnabledAttribute) as? Bool != false,
                  rest.allSatisfy({ $0.range(of: "^(?:blob:)?https?://\\S+$", options: .regularExpression) != nil })
            else { continue }
            (self.dialog, self.allow, site, name, text) = (dialog, allow[0], sites[0], words.accept, asked[0])
            return
        }
        return nil
    }

    static func isSafari(_ pid: pid_t) -> Bool {
        var code: SecCode?
        var rule: SecRequirement?
        return SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: pid] as CFDictionary, [], &code) == errSecSuccess &&
            SecRequirementCreateWithString("anchor apple and identifier \"com.apple.Safari\"" as CFString, [], &rule) ==
                errSecSuccess && code.map { SecCodeCheckValidity($0, [], rule) == errSecSuccess } == true
    }

    /// Presses it once, only while this same dialog still asks the same.
    func press(_ pid: pid_t) -> String {
        let now = Self.dialogs(of: pid)
        guard now.count == 1, CFEqual(now[0], dialog), let again = DownloadAsk(now[0]),
              again.site == site, CFEqual(again.allow, allow) else { return "changed" }
        guard AXUIElementPerformAction(allow, kAXPressAction as CFString) == .success else { return "unconfirmed" }
        for _ in 0..<30 {
            usleep(100_000)
            if !Self.dialogs(of: pid).contains(where: { CFEqual($0, dialog) }) { return "pressed" }
        }
        return "unconfirmed"
    }
}

/// Says what is asked, and then waits for the answer of the person about this very dialog.
private func askDownload() {
    func say(_ value: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { return }
        FileHandle.standardOutput.write(data + Data("\n".utf8))
    }
    guard let front = NSWorkspace.shared.frontmostApplication, front.bundleIdentifier == "com.apple.Safari" else { return }
    let pid = front.processIdentifier
    let dialogs = DownloadAsk.dialogs(of: pid)
    guard !dialogs.isEmpty else { return }
    guard dialogs.count == 1, DownloadAsk.isSafari(pid), let ask = DownloadAsk(dialogs[0]) else { return say(["other": true]) }
    say(["site": ask.site, "allow": ask.name, "text": ask.text])
    if readLine() == "yes" { say(["result": ask.press(pid)]) }
}

if CommandLine.arguments.dropFirst() == ["--download-ask"] {
    askDownload()
    exit(0)
}

/// The text of one field, or the selection of a part of it, for "undo". The names of the field go out
/// first, and its text is only read after main says that they are not the ones of a password.
private struct FieldProbe: Decodable {
    let pid: Int32
    let startTime: String
    let windowId: CGWindowID
    let role: String?
    let bounds: Bounds?
    let part: Chosen?

    static let maxText = 20_000

    private func say(_ answer: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: answer) else { return }
        FileHandle.standardOutput.write(data + Data([10]))
    }

    /// A field grows with what is written in it, but keeps its edge and its width.
    private func find(_ app: AXUIElement, _ request: Request) -> AXUIElement? {
        let focused = element(attr(app, kAXFocusedUIElementAttribute))
        guard let role, let bounds else { return focused }
        if let focused, attr(focused, kAXRoleAttribute) as? String == role, let place = frame(focused),
           abs(place.minX - bounds.x) <= 1, abs(place.width - bounds.width) <= 1,
           place.intersects(bounds.rect) { return focused }
        return exactElementAtCenter(app, request)
    }

    private func select(_ part: Chosen, in field: AXUIElement, of app: AXUIElement, _ text: String) -> Bool {
        let whole = text as NSString
        guard fingerprint(text) == part.whole, part.at >= 0, part.length >= 0, part.at <= whole.length,
              part.length <= whole.length - part.at else { return false }
        func focused() -> Bool { element(attr(app, kAXFocusedUIElementAttribute)).map { CFEqual($0, field) } == true }
        if !focused() {
            AXUIElementSetAttributeValue(field, kAXFocusedAttribute as CFString, kCFBooleanTrue)
            for _ in 0..<10 where !focused() { Thread.sleep(forTimeInterval: 0.02) }
        }
        var wanted = CFRange(location: part.at, length: part.length)
        guard focused(), let range = AXValueCreate(.cfRange, &wanted) else { return false }
        AXUIElementSetAttributeValue(field, kAXSelectedTextRangeAttribute as CFString, range)
        let words = whole.substring(with: NSRange(location: part.at, length: part.length))
        for _ in 0..<10 {
            var now = CFRange()
            if let value = attr(field, kAXSelectedTextRangeAttribute), CFGetTypeID(value) == AXValueGetTypeID(),
               AXValueGetValue(unsafeBitCast(value, to: AXValue.self), .cfRange, &now),
               now.location == part.at, now.length == part.length {
                return (attr(field, kAXSelectedTextAttribute) as? String ?? "") == words && focused()
            }
            Thread.sleep(forTimeInterval: 0.02)
        }
        return false
    }

    func run() {
        let request = Request(pid: pid, startTime: startTime, windowId: windowId, mode: "act", action: "type_text",
                              role: role ?? "", deadlineNs: String(DispatchTime.now().uptimeNanoseconds + 400_000_000),
                              bounds: bounds ?? Bounds(x: 0, y: 0, width: 1, height: 1), controlIdentity: nil,
                              draft: nil, eventTag: 0, button: nil, text: nil, direction: nil,
                              keys: nil, menu: nil, drop: nil, amount: nil, hold: nil)
        guard allowedProcess(request), let window = windowFrame(request) else { return }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.15)
        func plain(_ item: AXUIElement) -> Bool {
            guard let role = attr(item, kAXRoleAttribute) as? String, let subrole = subroleRead(item) else { return false }
            return textRoles.contains(role) && subrole != "AXSecureTextField" && !secure(item)
        }
        guard let field = find(app, request), plain(field), let place = frame(field),
              let role = attr(field, kAXRoleAttribute) as? String,
              let outer = container(field, in: window).flatMap(frame), near(outer, window) else { return }
        var names = [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute, kAXHelpAttribute,
                     kAXIdentifierAttribute, "AXLabel", "AXDOMIdentifier"].compactMap { attr(field, $0) as? String }
        if let caption = element(attr(field, kAXTitleUIElementAttribute)) {
            names += [kAXValueAttribute, kAXTitleAttribute].compactMap { attr(caption, $0) as? String }
        }
        say(["role": role, "names": names.map { String($0.prefix(200)) }])
        // The page may turn the field into a password while main looks at its names.
        guard readLine() == "go", allowedProcess(request), plain(field),
              attr(field, kAXNumberOfCharactersAttribute) as? Int ?? 0 <= Self.maxText,
              let text = written(field), text.utf16.count <= Self.maxText else { return }
        if let part { return say(["selected": select(part, in: field, of: app, text)]) }
        say(["role": role, "text": text,
             "bounds": ["x": place.minX, "y": place.minY, "width": place.width, "height": place.height]])
    }
}

/// The subrole of a control, empty when it has none. Nil when the app did not answer, which is no proof
/// of an ordinary field.
private func subroleRead(_ item: AXUIElement) -> String? {
    var value: CFTypeRef?
    let status = AXUIElementCopyAttributeValue(item, kAXSubroleAttribute as CFString, &value)
    if status == .success { return value as? String ?? "" }
    return [.noValue, .attributeUnsupported, .failure].contains(status) ? "" : nil
}

if CommandLine.arguments.dropFirst() == ["--field"] {
    // It waits open for its one question, so what is slow the first time is done before.
    _ = NSRunningApplication.current.bundleIdentifier
    _ = AXIsProcessTrusted()
    _ = CGWindowListCopyWindowInfo([.optionIncludingWindow], kCGNullWindowID)
    guard let input = readLine(), input.utf8.count <= 4096,
          let probe = try? JSONDecoder().decode(FieldProbe.self, from: Data(input.utf8)) else { exit(1) }
    probe.run()
    exit(0)
}
if CommandLine.arguments.dropFirst() == ["--check-draft"] {
    guard let input = readLine(), input.utf8.count <= 4096,
          let probe = try? JSONDecoder().decode(DraftProbe.self, from: Data(input.utf8)),
          probe.matches() else { exit(1) }
    print("match")
    exit(0)
}
if CommandLine.arguments.dropFirst() == ["--read-message"] {
    guard let input = readLine(), input.utf8.count <= 4096,
          let probe = try? JSONDecoder().decode(MessageProbe.self, from: Data(input.utf8)),
          let message = probe.read(), message.text.utf16.count <= 20_000,
          let answer = try? JSONEncoder().encode(message) else { exit(1) }
    FileHandle.standardOutput.write(answer)
    exit(0)
}
if CommandLine.arguments.dropFirst() == ["--read-fields"] {
    guard let input = readLine(), input.utf8.count <= 65_536,
          let probe = try? JSONDecoder().decode(FieldsProbe.self, from: Data(input.utf8)),
          let texts = probe.read(), texts.allSatisfy({ $0.utf16.count <= 20_000 }),
          let answer = try? JSONEncoder().encode(["texts": texts]) else { exit(1) }
    FileHandle.standardOutput.write(answer)
    exit(0)
}
if (4...6).contains(CommandLine.arguments.count), CommandLine.arguments[1] == "--written",
   let pid = pid_t(CommandLine.arguments[2]), let window = CGWindowID(CommandLine.arguments[3]) {
    if let mark = writtenMark(pid, window, save: Array(CommandLine.arguments.dropFirst(4))) { print(mark) }
    exit(0)
}
if CommandLine.arguments.dropFirst() == ["--self-test"] {
    let text = CGRect(x: 79, y: 56, width: 673, height: 439)
    let panel = CGRect(x: 240, y: 0, width: 544, height: 470)
    let clear = uncoveredPoint(text) { text.contains($0) && !panel.contains($0) }
    precondition(clear.map { $0.x < panel.minX } == true)
    precondition(uncoveredPoint(text) { _ in false } == nil)
    // Another window comes up after the given number of looks at the place.
    func pressed(_ times: Int, drop: CGPoint? = nil, clearFor looks: Int, endsFor ends: Int = .max) -> (Sent, [String]) {
        var left = looks, ending = ends, log: [String] = []
        let sent = presses(from: .zero, to: drop, times: times,
                           clear: { _ in left -= 1; return left >= 0 }, ends: { _ in ending -= 1; return ending >= 0 },
                           move: { _ in log.append("move"); return true }, down: { _ in log.append("down"); return true },
                           drag: { _ in }, up: { at, _ in log.append(at == .zero ? "up" : "drop") })
        return (sent, log)
    }
    precondition(pressed(1, clearFor: 0) == (.nothing, []))
    precondition(pressed(1, clearFor: 1) == (.nothing, ["move"]))
    precondition(pressed(1, clearFor: 2) == (.all, ["move", "down", "up"]))
    precondition(pressed(2, clearFor: 2) == (.part, ["move", "down", "up"]))
    precondition(pressed(2, clearFor: 3) == (.all, ["move", "down", "up", "down", "up"]))
    let drop = CGPoint(x: 9, y: 9)
    precondition(pressed(1, drop: drop, clearFor: 2) == (.all, ["move", "down", "drop"]))
    precondition(pressed(1, drop: drop, clearFor: 2, endsFor: 0) == (.nothing, []))
    precondition(pressed(1, drop: drop, clearFor: 2, endsFor: 1) == (.part, ["move", "down", "up"]))
    precondition(Sheet.closed(.invalidUIElement, back: true, over: ["AXButton", "AXGroup"]) == true)
    precondition(Sheet.closed(.success, back: true, over: []) == nil && Sheet.closed(.cannotComplete, back: true, over: []) == nil)
    precondition(Sheet.closed(.invalidUIElement, back: false, over: []) == nil) // Another window came to the front.
    for back in [true, false] { precondition(Sheet.closed(.invalidUIElement, back: back, over: ["AXButton", kAXSheetRole]) == false) }
    for over in [["AXButton", nil], nil] as [[String?]?] { precondition(Sheet.closed(.invalidUIElement, back: true, over: over) == nil) }
    let blank = [UInt8](repeating: 200, count: SeenLook.width * SeenLook.height * 4)
    var word = blank
    for y in 48..<56 { for x in 64..<72 { for channel in 0..<3 { word[(y * SeenLook.width + x) * 4 + channel] = 40 } } }
    precondition(SeenLook.difference(blank, blank) == 0 && SeenLook.difference(blank, word) == 160)
    precondition(SeenLook.difference(blank, []) == 255)
    let lighter = [UInt8](repeating: 230, count: blank.count)
    precondition(SeenLook.difference(blank, lighter) == 30 && SeenLook.difference(blank, lighter, lit: true) == 0)
    precondition(keyWay(sheet: true, mode: "act", appHasKeyboard: false) == .keyboard)
    precondition(keyWay(sheet: true, mode: "act", appHasKeyboard: true) == .none)
    precondition(keyWay(sheet: true, mode: "act", appHasKeyboard: nil) == .none)
    precondition(keyWay(sheet: false, mode: "act", appHasKeyboard: true) == .app)
    precondition(keyWay(sheet: true, mode: "background", appHasKeyboard: true) == .app)
    _ = KeyboardLayout.key(for: "v")
    let state: [String: Any] = ["mode": "background", "action": "paste", "pid": 2,
        "startTime": "0:0", "windowId": 1, "role": "AXTextField", "deadlineNs": "0",
        "eventTag": 1, "bounds": ["x": 0, "y": 0, "width": 20, "height": 20]]
    let request = try JSONDecoder().decode(Request.self, from: JSONSerialization.data(withJSONObject: state))
    precondition(perform(request).via == nil)
    for keys in ["cmd+q", "cmd+w", "cmd+backspace", "return", "enter", "delete", "cmd+a", "space"] {
        precondition(Shortcut.allowed[keys] == nil)
    }
    precondition(Shortcut.allowed.count == 19)
    let asks = "Deseja permitir downloads de “%@”?"
    precondition(DownloadAsk.site(in: "Deseja permitir downloads de “lab.test”?", asks) == "lab.test")
    precondition(DownloadAsk.site(in: "“lab.test” deseja usar sua localização atual.", asks) == nil)
    precondition(DownloadAsk.site(in: "Deseja permitir downloads de “a” e “b”?", asks) == nil)
    for keys in LiveKeys.draftShortcuts { precondition(LiveKeys.shortcut(keys) != nil, keys) }
    precondition(webKeys("Olá, São Paulo e região inteira", role: "AXTextField")?.joined() ==
                 "Olá, São Paulo e região inteira")
    precondition(webKeys(String(repeating: "👩‍👩‍👧‍👦", count: 9), role: "AXTextField")?
        .allSatisfy { $0.utf16.count <= 20 } == true)
    precondition(webKeys("a\r\nb", role: "AXTextArea") == ["a", "\n", "b"])
    precondition(moment("2027-02-18") == ["y": 2027, "M": 2, "d": 18] && moment("15:45") == ["H": 15, "m": 45])
    precondition(moment("2028-02-29 00:05")?.count == 5)
    for text in ["", "18/02/2027", "2027-2-18", "2027-02-30", "24:00", "9:05", "15:45 2027-02-18", "2027-02-18  15:45", "2027-02-18T15:45",
                 "15:45 15:45", "2027-02-18 2027-02-18", "٢٠٢٧-02-18"] {
        precondition(moment(text) == nil)
    }
    precondition(partOrder("dd/MM/y", parts: 3) == ["d", "M", "y"] && partOrder("dd/MM/y", parts: 2) == nil)
    precondition(partOrder("M/d/y, h:mm a", parts: 6) == ["M", "d", "y", "h", "m", "a"])
    precondition(!canStartWebText(2, deadline: 100_000_000, now: 66_000_000))
    precondition(canStartWebText(1, deadline: 100_000_000, now: 66_000_000))
    precondition(!canStartWebText(2, deadline: 335_000_000, now: 100_000_000))
    precondition(canStartWebText(2, deadline: 350_000_000, now: 100_000_000))
    precondition(!canStartWebText(2, deadline: 1, now: 2))
    precondition(webTextEnds(1, deadline: 100) == 100)
    precondition(webTextEnds(21, deadline: 0) == 3_000_000_000)
    let pair = prepareKeys("Texto do campo")
    precondition(pair?.down.type == .keyDown && pair?.up.type == .keyUp)
    let line = prepareKeys("\n")
    precondition(line?.down.flags.contains(.maskShift) == true && line?.up.flags.contains(.maskShift) == true)
    precondition(webKeys("a\nb", role: "AXTextField") == nil && webKeys("a\tb", role: "AXTextArea") == nil)
    for keys in ["return", "enter", "cmd+a", "cmd+v", "cmd+c", "delete", "backspace", "tab", "cmd+w", "cmd+q",
                 "shift+tab", "cmd+shift+z", "ctrl+opt+shift+cmd+k", "opt+left", "home", "end", "f1", "f12",
                 "space", "cmd+return", "cmd+["] {
        precondition(LiveKeys.shortcut(keys) != nil, keys)
    }
    for keys in ["ctrl+cmd+q", "cmd+ctrl+q", "cmd+shift+q", "shift+cmd+q", "cmd+opt+shift+q", "cmd+opt+escape",
                 "opt+cmd+escape", "cmd+cmd+q", "cmd+", "+q", "", "hyper+q", "cmd+f13", "cmd+Q", "power",
                 "ctrl+opt+cmd+eject", "a+b", "cmd+shift+opt+ctrl+cmd+q"] {
        precondition(LiveKeys.shortcut(keys) == nil, keys)
    }
    precondition(menuWay(["File", "Move to", "Trash"], fromBar: true) == "File > Move to > Trash")
    precondition(menuWay(["Move to Trash"], fromBar: false) == " > Move to Trash")
    for (key, flags) in [(36, []), (76, []), (49, []), (36, .maskShift), (36, .maskAlternate), (49, .maskShift)]
        as [(CGKeyCode, CGEventFlags)] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true)
        event?.flags = flags
        precondition(event.map(choosesItem) == true, "\(key)")
    }
    for key in [125, 126, 123, 124, 53, 48, 0] as [CGKeyCode] {
        precondition(CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true).map(choosesItem) == false, "\(key)")
    }
    let editor = CGRect(x: 100, y: 100, width: 113, height: 36)
    let inside = CGRect(x: 103, y: 103, width: 107, height: 30)
    func names(_ bundle: String? = "com.apple.finder", _ status: AXError = .noValue, samePid: Bool = true,
               role: String? = "AXTextField", plain: Bool = true, secureInput: Bool = false,
               field: CGRect? = inside) -> Bool {
        isNameField(bundle: bundle, windowStatus: status, samePid: samePid, role: role, plain: plain,
                    secureInput: secureInput, field: field, window: editor)
    }
    precondition(names())
    precondition(!names("com.apple.TextEdit") && !names(nil) && !names(samePid: false))
    for status in [AXError.success, .cannotComplete, .failure, .apiDisabled, .invalidUIElement, .attributeUnsupported] {
        precondition(!names("com.apple.finder", status))
    }
    precondition(!names(role: "AXSecureTextField") && !names(role: "AXTextArea") && !names(role: nil))
    precondition(!names(plain: false) && !names(secureInput: true) && !names(field: nil))
    precondition(!names(field: inside.offsetBy(dx: 200, dy: 0)) && !names(field: editor.insetBy(dx: -4, dy: 0)))
    for keys in ["delete", "backspace", "forwarddelete", "cmd+delete", "opt+backspace", "shift+delete",
                 "cmd+forwarddelete", "left", "cmd+right", "opt+shift+left", "up", "shift+down", "home",
                 "cmd+a", "return", "enter", "escape"] {
        precondition(NameKeys.allows(keys), keys)
    }
    for keys in ["opt+cmd+delete", "cmd+shift+delete", "ctrl+delete", "cmd+down", "cmd+up", "a", "tab",
                 "space", "cmd+v", "cmd+w", "cmd+q", "cmd+return", "shift+return", ""] {
        precondition(!NameKeys.allows(keys), keys)
    }
    // Every ⌘ erasing that a name field takes is done on the field, never as a key.
    for keys in ["cmd+delete", "cmd+backspace", "cmd+forwarddelete"] {
        precondition(NameKeys.allows(keys) && NameKeys.erases(keys) != nil, keys)
    }
    func range(_ a: CFRange?) -> [Int] { a.map { [$0.location, $0.length] } ?? [] }
    precondition(range(erasure(16, CFRange(location: 0, length: 12), forward: false)) == [0, 12])
    precondition(range(erasure(16, CFRange(location: 12, length: 0), forward: false)) == [0, 12])
    precondition(range(erasure(16, CFRange(location: 12, length: 0), forward: true)) == [12, 4])
    precondition(erasure(4, CFRange(location: 5, length: 0), forward: false) == nil)
    precondition(range(wholeName("old.txt", CFRange(location: 0, length: 3), "new.TXT")) == [0, 7])
    precondition(range(wholeName(".txt", CFRange(location: 0, length: 0), "new.txt")) == [0, 4])
    precondition(wholeName("old.txt", CFRange(location: 0, length: 3), "new") == nil)
    precondition(wholeName("old.txt", CFRange(location: 0, length: 3), ".txt") == nil)
    precondition(wholeName("old.txt", CFRange(location: 3, length: 0), "-v2.txt") == nil)
    precondition(wholeName("old", CFRange(location: 0, length: 3), "new") == nil)
    precondition(replaced("um dois.txt", CFRange(location: 0, length: 7), with: "novo") == "novo.txt")
    for action in ["keys", "live_keys", "window_scroll", "menu", "name_text"] {
        var front = state
        front["mode"] = "act"
        front["action"] = action
        front["keys"] = "cmd+f"
        front["direction"] = "down"
        front["amount"] = 3
        let refused = try JSONDecoder().decode(Request.self, from: JSONSerialization.data(withJSONObject: front))
        precondition(perform(refused).via == nil)
    }
    precondition(menuName(" Salvar Como… ") == menuName("salvar como..."))
    print("Skyberga executor keyboard, shortcut lists, front window and background paste checks passed")
} else {
    if CommandLine.arguments.dropFirst() == ["--warm"] {
        _ = NSRunningApplication.current.bundleIdentifier
        _ = prepareKeys(" ")
        guard readLine() == "clock" else { exit(1) }
    }
    FileHandle.standardOutput.write(Data("ready \(DispatchTime.now().uptimeNanoseconds)\n".utf8))
    // Only the picture of a place is longer than a text.
    guard let input = readLine(), input.utf8.count <= 4_000_000 else { exit(1) }
    do {
        let request = try JSONDecoder().decode(Request.self, from: Data(input.utf8))
        FileHandle.standardOutput.write(try JSONEncoder().encode(perform(request)) + Data([10]))
        // The watchdog explicitly disarms this owned child before main retires it.
        _ = readLine()
    } catch { exit(1) }
}
