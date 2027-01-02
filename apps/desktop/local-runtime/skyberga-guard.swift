// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
import Carbon
import Darwin
import Foundation
import Security

private let milliseconds: UInt64 = 1_000_000
private func monotonicNow() -> UInt64 { DispatchTime.now().uptimeNanoseconds }

private func executorInput(pid: Int64, tag: Int64, expectedPid: pid_t, expectedTag: Int64?) -> Bool {
    pid == Int64(expectedPid) && (expectedTag == nil || tag == expectedTag)
}

private struct Scope: Equatable {
    var sessionId = "skyberga-inactive"
    var generation = 0

    var fields: [String: Any] { ["sessionId": sessionId, "generation": generation] }

    init() {}

    init?(_ message: [String: Any]) {
        guard let session = message["sessionId"] as? String,
              session.range(of: "^[a-zA-Z0-9._:-]{1,128}$", options: .regularExpression) != nil,
              let generation = message["generation"] as? Int, generation >= 0
        else { return nil }
        self.sessionId = session
        self.generation = generation
    }
}

private struct ProcessIdentity: Hashable {
    let pid: pid_t
    let startSeconds: UInt64
    let startMicroseconds: UInt64

    static func find(_ pid: pid_t) -> (identity: Self, parent: pid_t)? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size,
              info.pbi_status != SZOMB else { return nil }
        return (
            Self(pid: pid, startSeconds: info.pbi_start_tvsec, startMicroseconds: info.pbi_start_tvusec),
            pid_t(info.pbi_ppid)
        )
    }

    var alive: Bool { Self.find(pid)?.identity == self }
}

// Apple's note and document apps, where a window's title is the person's own words.
private let noteApps: Set<String> = ["com.apple.Notes", "com.apple.TextEdit"]
private var appleProofs: [ProcessIdentity: (identifier: String, signed: Bool)] = [:]

/// Whether this run of an app is signed by Apple itself under exactly this identifier. Asked once per
/// process and start time, and only while a window is read, never from the event tap.
private func signedByApple(_ identifier: String, _ process: ProcessIdentity) -> Bool {
    if let proof = appleProofs[process], proof.identifier == identifier { return proof.signed && process.alive }
    var code: SecCode?
    var requirement: SecRequirement?
    let signed = SecRequirementCreateWithString("identifier \"\(identifier)\" and anchor apple" as CFString,
                                                [], &requirement) == errSecSuccess
        && SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: process.pid] as CFDictionary,
                                          [], &code) == errSecSuccess
        && code.map { SecCodeCheckValidity($0, [], requirement) == errSecSuccess } == true
    // The PID may have passed to another process: the answer only counts for the one that started then.
    guard process.alive else { return false }
    appleProofs[process] = (identifier, signed)
    return signed
}

private func provenNoteApp(_ bundle: String, _ process: ProcessIdentity) -> Bool {
    noteApps.contains(bundle) && signedByApple(bundle, process)
}

private struct Hud {
    let windowId: CGWindowID
    let bounds: CGRect
    let keyboard: Bool

    init?(_ fields: [String: Any]) {
        guard let windowId = fields["windowId"] as? CGWindowID, windowId > 0,
              let bounds = fields["bounds"] as? [String: Any],
              let x = bounds["x"] as? Double, x.isFinite,
              let y = bounds["y"] as? Double, y.isFinite,
              let width = bounds["width"] as? Double, width.isFinite,
              let height = bounds["height"] as? Double, height.isFinite,
              width > 0, height > 0,
              let keyboard = fields["keyboard"] as? Bool else { return nil }
        self.windowId = windowId
        self.bounds = CGRect(x: x, y: y, width: width, height: height)
        self.keyboard = keyboard
    }
}

private struct PointingChord {
    private static let relevant: CGEventFlags = [
        .maskControl, .maskShift, .maskCommand, .maskAlternate, .maskSecondaryFn,
    ]
    var started: UInt64?
    var held = false
    /// Turned on by the Point button, with no keys held.
    var aiming = false
    /// Something was already picked with these keys down: they have to go up to start again.
    var spent = false
    var from: CGPoint?
    var window: PointWindow?
    var raise: PointRaise?
    var on: Bool { held || aiming }

    func matches(_ flags: CGEventFlags, _ chord: CGEventFlags) -> Bool {
        flags.intersection(Self.relevant) == chord
    }

    mutating func begin(_ now: UInt64) -> Bool {
        guard started == nil else { return false }
        started = now
        return true
    }

    /// `wait` is longer while a request waits: its own shortcut starts with the same keys.
    mutating func activate(_ now: UInt64, after wait: UInt64 = 150) -> Bool {
        guard let started, !held, !aiming, !spent, now - started >= wait * milliseconds
        else { return false }
        held = true
        return true
    }

    mutating func reset() -> Bool {
        let ended = held
        started = nil
        held = false
        spent = false
        if ended {
            from = nil
            window = nil
            cancelRaise()
        }
        return ended
    }

    mutating func cancelRaise() {
        raise?.cancel()
        raise = nil
    }

    /// Picked, or given up: the keys that are still down no longer count.
    mutating func finish(raising: Bool = false) {
        spent = started != nil
        held = false
        aiming = false
        from = nil
        window = nil
        if !raising { cancelRaise() }
    }

    /// From where the button went down to `point`. Too small an area is a click, so nil. A long and
    /// thin one is a line of text or a column: it grows to the least a crop can have.
    func area(to point: CGPoint) -> CGRect? {
        guard let from else { return nil }
        let rect = CGRect(x: min(from.x, point.x), y: min(from.y, point.y),
                          width: abs(point.x - from.x), height: abs(point.y - from.y))
        guard rect.width >= 16 || rect.height >= 16 else { return nil }
        return rect.insetBy(dx: min(0, (rect.width - 16) / 2), dy: min(0, (rect.height - 16) / 2))
    }
}

private struct EscapeSequence {
    var last: UInt64?

    mutating func press(_ now: UInt64, repeated: Bool) -> Bool {
        guard !repeated else { return false }
        if let last, now - last <= 400 * milliseconds {
            self.last = nil
            return true
        }
        last = now
        return false
    }
}

/// The window an executor writes in.
private struct Destination: Equatable {
    let windowId: CGWindowID
    let pid: pid_t

    /// From front to back. Skyberga's own drawings float above these.
    private func windows() -> [[String: Any]] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
        return workWindows(list as? [[String: Any]] ?? [])
    }

    /// Whether a key or a click of the person lands in this same window.
    func receives(_ input: CGEvent, keyboard: Bool) -> Bool {
        let front: [String: Any]?
        if keyboard {
            let named = pid_t(truncatingIfNeeded: input.getIntegerValueField(.eventTargetUnixProcessID))
            let app = named == 0 ? NSWorkspace.shared.frontmostApplication?.processIdentifier : named
            guard app == pid else { return false }
            front = windows().first { $0[kCGWindowOwnerPID as String] as? pid_t == pid }
        } else {
            front = windows().first {
                guard let bounds = $0[kCGWindowBounds as String] as? NSDictionary,
                      let rect = CGRect(dictionaryRepresentation: bounds) else { return false }
                return rect.contains(input.location)
            }
        }
        return front?[kCGWindowNumber as String] as? CGWindowID == windowId &&
            front?[kCGWindowOwnerPID as String] as? pid_t == pid
    }
}

private final class SkybergaGuard {
    let owner = getppid()
    let helper: String
    var scope = Scope()
    var phase = "idle"
    var tap: CFMachPort?
    var tapHealthy = false
    var secure = IsSecureEventInputEnabled()
    var humanUntil: UInt64 = 0
    /// The person's last press was a shortcut or outside the panel. The app they go to may take the
    /// keyboard much later: when Command comes up, or when it has finished opening.
    var personLeft = false
    /// When a step last let go of the app it worked in, which may take the keyboard a little later.
    var stepEnded: UInt64 = 0
    var hud: Hud?
    var chord: CGEventFlags = [.maskControl, .maskShift]
    var pointing = PointingChord()
    var escape = EscapeSequence()
    var lastHeartbeat = monotonicNow()
    var lastHealth: (Bool, Bool, Bool)?
    var hadHumanEvent = false
    var personStarted = false
    /// Live sees and hears on its own, so nothing rests with it on. On until main says otherwise.
    var live = true
    var timer: Timer?
    var settling = false
    var armed: (scope: Scope, process: ProcessIdentity, eventTag: Int64?, target: Destination?)?
    var shared: (target: Destination, until: UInt64)?
    /// The executor a shared key or click cut and the helper that lets its keys go. What they had
    /// already posted can arrive late, and it is not another process taking over.
    var retired: Set<Int64> = []
    /// The person's left button went down on the panel while a request waited for an answer.
    var pressing = false
    var stopping: ProcessIdentity?
    var releasing: Process?
    var releaseDeadline: UInt64 = 0
    var cleanupFailed = false
    var acknowledgements: [Int] = []
    var shutdown = false
    var input = Data()

    init(helper: String) { self.helper = helper }

    func send(_ message: [String: Any]) {
        guard !shutdown, var bytes = try? JSONSerialization.data(withJSONObject: message) else { return }
        bytes.append(0x0a)
        guard bytes.count <= 4096 else {
            disconnect()
            return
        }
        let count = bytes.withUnsafeBytes { Darwin.write(STDOUT_FILENO, $0.baseAddress, bytes.count) }
        if count != bytes.count { disconnect() }
    }

    func acknowledge(_ id: Int?, _ ok: Bool) {
        if let id { send(["kind": "ack", "id": id, "ok": ok]) }
    }

    func health() {
        let next = (tapHealthy, secure, monotonicNow() < humanUntil && !pointing.on && pointing.started == nil)
        if let before = lastHealth, next == before { return }
        lastHealth = next
        send(["kind": "health", "tapActive": next.0, "secureInput": next.1, "human": next.2])
    }

    func event(_ type: String, _ source: String, reason: String? = nil) {
        stopExecutor()
        var payload: [String: Any] = [
            "kind": "event",
            "event": scope.fields.merging([
                "type": type, "source": source, "timestamp": Int(Date().timeIntervalSince1970 * 1000),
            ]) { _, supplied in supplied },
        ]
        if let reason { payload["reason"] = reason }
        send(payload)
    }

    func gesture(_ kind: String, _ more: [String: Any] = [:]) {
        send(scope.fields.merging(["kind": "gesture", "gesture": kind]) { _, supplied in supplied }
            .merging(more) { _, supplied in supplied })
    }

    /// The person's click, drag or Esc while pointing. It picks what is under it and never reaches
    /// the app, where Control and a click would open a menu.
    func aim(_ type: CGEventType, _ input: CGEvent) -> Bool {
        let point = input.location
        if type == .keyDown && pointing.on {
            let key = input.getIntegerValueField(.keyboardEventKeycode)
            // Another key means another shortcut that starts with the same ones.
            guard key == Int64(kVK_Escape) || pointing.held else { return false }
            pointing.finish()
            gesture("cancel")
            return key == Int64(kVK_Escape)
        }
        if type == .leftMouseDown {
            if targetsHud(input, keyboard: false) { return false }
            // A quick click with the keys down counts too, before the hold is long enough.
            if !pointing.on {
                checkSecure()
                guard !secure, phase != "awaiting_approval", pointing.activate(monotonicNow(), after: 0) else { return false }
                gesture("begin")
            }
            pointing.from = point
            pointing.cancelRaise()
            let hit = pointWindow(at: point)
            pointing.window = hit
            if let hit, hit.raise {
                let raise = PointRaise()
                pointing.raise = raise
                DispatchQueue.global(qos: .userInitiated).async { bringForward(hit, raise) }
            }
            return true
        }
        guard let from = pointing.from else { return false }
        func box(_ rect: CGRect) -> [String: Any] {
            ["region": ["x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height]]
        }
        if type == .leftMouseDragged {
            if let rect = pointing.area(to: point), let window = pointing.window {
                gesture("drag", box(rect).merging(window.fields) { a, _ in a })
            }
            return true
        }
        guard type == .leftMouseUp else { return false }
        let rect = pointing.area(to: point)
        let window = pointing.window
        pointing.finish(raising: window != nil)
        if let window {
            let aim = rect.map(box) ?? ["at": ["x": from.x, "y": from.y]]
            gesture("pick", aim.merging(window.fields) { a, _ in a })
        } else { gesture("miss") }
        return true
    }

    func stopExecutor() {
        guard let driver = armed else { return }
        armed = nil
        stopping = driver.process
        if driver.process.alive { _ = kill(driver.process.pid, SIGKILL) }
        pace()
    }

    func finishCleanup(_ ok: Bool) {
        cleanupFailed = !ok
        let waiters = acknowledgements
        acknowledgements.removeAll()
        for id in waiters { acknowledge(id, ok) }
    }

    func release() {
        guard releasing == nil else { return }
        let child = Process()
        child.executableURL = URL(fileURLWithPath: helper)
        child.arguments = ["--release-input"]
        child.standardOutput = FileHandle.nullDevice
        child.standardError = FileHandle.nullDevice
        child.standardInput = FileHandle.nullDevice
        child.terminationHandler = { [weak self] process in
            DispatchQueue.main.async {
                guard let self, self.releasing === process else { return }
                self.releasing = nil
                self.finishCleanup(process.terminationReason == .exit && process.terminationStatus == 0)
            }
        }
        do {
            try child.run()
            releasing = child
            if shared != nil { retired.insert(Int64(child.processIdentifier)) }
            releaseDeadline = monotonicNow() + 1_500 * milliseconds
        } catch {
            finishCleanup(false)
        }
    }

    func disconnect() {
        if shutdown { return }
        shutdown = true
        stopExecutor()
        pace()
    }

    /// Nothing is under way that a password field or a lost tap would have to stop at once.
    var resting: Bool {
        !live && ["idle", "stopped", "error"].contains(phase) && armed == nil && stopping == nil &&
            releasing == nil && acknowledgements.isEmpty && !shutdown && !pointing.on && pointing.started == nil
    }

    /// At rest there is no clock: keys, clicks, commands and the tap itself wake this helper, and who
    /// reads a window asks about the password field then. macOS does not say when such a field closes,
    /// so one that is open is looked at again until it does.
    func pace() {
        let every = !resting ? 0.01 : secure ? 0.05 : nil
        if timer?.timeInterval == every { return }
        timer?.invalidate()
        timer = nil
        guard let every else {
            settle() // The last look may have said that the person is busy.
            return
        }
        let next = Timer(timeInterval: every, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(next, forMode: .common)
        timer = next
    }

    /// At rest the next tick is far: this tells on time that the person let go.
    func settle() {
        guard resting, !settling else { return }
        settling = true
        DispatchQueue.main.asyncAfter(deadline: DispatchTime(uptimeNanoseconds: humanUntil)) { [weak self] in
            guard let self else { return }
            self.settling = false
            if monotonicNow() < self.humanUntil { self.settle() } else { self.health() }
        }
    }

    func checkSecure() {
        let secureNow = IsSecureEventInputEnabled()
        if secureNow != secure {
            secure = secureNow
            health()
            if secure { event("secureInput", "secureInput") }
        }
    }

    func tick() {
        defer { pace() }
        let time = monotonicNow()
        checkSecure()
        checkTap()
        if let driver = armed, time - lastHeartbeat > 750 * milliseconds || !driver.process.alive {
            tapHealthy = false
            event("tapLost", "watchdog")
            health()
        }
        if let stopping, !stopping.alive {
            self.stopping = nil
            release()
        }
        if let releasing, time >= releaseDeadline {
            // Foundation keeps this PID bound to the Process until it has reaped the child.
            releasing.terminate()
            releaseDeadline = UInt64.max
        }
        if tapHealthy && !secure && pointing.activate(time, after: phase == "awaiting_approval" ? 800 : 150) {
            gesture("begin")
        }
        health()
        if shutdown && stopping == nil && releasing == nil { exit(cleanupFailed ? 1 : 0) }
    }

    /// macOS says so itself when it turns the tap off. This only finds what it did not say.
    func checkTap() {
        if tapHealthy, let tap, !CGEvent.tapIsEnabled(tap: tap) { tapLost() }
    }

    func tapLost() {
        tapHealthy = false
        _ = pointing.reset()
        pointing.finish()
        health()
        event("tapLost", "eventTap")
    }

    func targetsHud(_ input: CGEvent, keyboard: Bool) -> Bool {
        guard let hud else { return false }
        // Here a key always names the app in front, also when it goes to the panel over that app.
        if keyboard { return hud.keyboard }
        let target = input.getIntegerValueField(.eventTargetUnixProcessID)
        return (target == 0 || target == Int64(owner)) && hudAt(input.location)
    }

    /// macOS sometimes draws the pointer in a window of its own, over everything and always under the
    /// click. Only the system's counts: a program of this person could be signalled.
    func isPointer(_ window: [String: Any]) -> Bool {
        guard window[kCGWindowLayer as String] as? Int == Int(CGWindowLevelForKey(.cursorWindow)),
              let pid = window[kCGWindowOwnerPID as String] as? pid_t, pid > 1
        else { return false }
        return kill(pid, 0) != 0 && errno == EPERM
    }

    func hudAt(_ point: CGPoint) -> Bool {
        guard let hud, hud.bounds.contains(point),
              let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                       kCGNullWindowID) as? [[String: Any]]
        else { return false }
        // Verify the live topmost window. A stale HUD rectangle never exempts a click on another app.
        for window in windows {
            guard let bounds = window[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bounds),
                  rect.contains(point), !isPointer(window)
            else { continue }
            return window[kCGWindowNumber as String] as? CGWindowID == hud.windowId &&
                window[kCGWindowOwnerPID as String] as? pid_t == owner
        }
        return false
    }

    /// Tells main of a whole click of the person on the panel. Input another process posted never
    /// counts, and it undoes a press that was under way. The event names the app in front, which is
    /// not the panel's, so the window under the pointer decides.
    func press(_ type: CGEventType, _ input: CGEvent, physical: Bool) {
        guard type == .leftMouseDown || type == .leftMouseUp else { return }
        let counts = physical && phase == "awaiting_approval" && hudAt(input.location)
        if type == .leftMouseUp && pressing && counts {
            send(scope.fields.merging(["kind": "press"]) { _, supplied in supplied })
        }
        pressing = type == .leftMouseDown && counts
    }

    /// True keeps the event from the app under it.
    func onInput(_ type: CGEventType, _ input: CGEvent) -> Bool {
        defer { pace() }
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            tapLost()
            return false
        }
        let pid = input.getIntegerValueField(.eventSourceUnixProcessID)
        if !secure && tapHealthy && !shutdown && pid == 0 &&
            input.getIntegerValueField(.eventSourceStateID) ==
            Int64(CGEventSourceStateID.hidSystemState.rawValue) && aim(type, input) { return true }
        watch(type, input)
        return false
    }

    func watch(_ type: CGEventType, _ input: CGEvent) {
        if secure || !tapHealthy || shutdown { return }
        let pid = input.getIntegerValueField(.eventSourceUnixProcessID)
        if let driver = armed, driver.scope == scope, driver.process.alive,
           executorInput(pid: pid, tag: input.getIntegerValueField(.eventSourceUserData),
                         expectedPid: driver.process.pid, expectedTag: driver.eventTag) {
            return
        }
        let keyboard = type == .keyDown || type == .keyUp || type == .flagsChanged
        let physical = pid == 0 && input.getIntegerValueField(.eventSourceStateID) ==
            Int64(CGEventSourceStateID.hidSystemState.rawValue)
        let time = monotonicNow()
        let pressed = [.leftMouseDown, .rightMouseDown, .otherMouseDown].contains(type)

        if physical && (pressed || type == .keyDown) {
            let onPanel = targetsHud(input, keyboard: keyboard)
            let shortcut = keyboard && !input.flags.isDisjoint(with: [.maskCommand, .maskControl]) &&
                input.getIntegerValueField(.keyboardEventAutorepeat) == 0

            if shortcut || (pressed && !onPanel) { personLeft = true }
            else if onPanel { personLeft = false }
        }
        if let cut = shared {
            if time >= cut.until {
                shared = nil
                retired = []
            } else if retired.contains(pid) { return }
        }
        if type == .keyDown && physical &&
            input.getIntegerValueField(.keyboardEventKeycode) == Int64(kVK_Escape) &&
            escape.press(time, repeated: input.getIntegerValueField(.keyboardEventAutorepeat) != 0) {
            event("escape", "eventTap")
            return
        }
        if type == .flagsChanged && physical {
            if pointing.matches(input.flags, chord) {
                if pointing.begin(time) && phase == "acting" {
                    event("takeover", "eventTap", reason: "pointing")
                }
                pace()
                return
            }
            // Keys let go in the middle of a click: the button coming up still picks.
            if pointing.from != nil { return }
            if pointing.reset() {
                gesture("end")
                return
            }
        }
        if type == .keyDown && !pointing.on { _ = pointing.reset() }
        press(type, input, physical: physical)
        if physical && targetsHud(input, keyboard: keyboard) { return }
        if physical && type == .mouseMoved &&
            ["pointing", "confirming_crop", "awaiting_approval"].contains(phase) { return }
        // In a session the person opened, their own hardware input is shared, never a takeover. Only a
        // key or a click in the window being written in cuts that step, and the session goes on.
        // Input another process synthesises still is a takeover.
        if physical && personStarted {
            let presses = [.keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown].contains(type)
            // Command-Tab leaves the window, it does not type in it.
            let leaving = keyboard && input.flags.contains(.maskCommand) &&
                input.getIntegerValueField(.keyboardEventKeycode) == Int64(kVK_Tab)
            if presses, !leaving, let target = armed?.target ?? shared?.target,
               target.receives(input, keyboard: keyboard) {
                if let driver = armed { retired.insert(Int64(driver.process.pid)) }
                shared = (target, time + 1_000 * milliseconds)
                event("takeover", "eventTap", reason: keyboard ? "keyboard" : "mouse")
            }
            return
        }
        if physical || pid != 0 {
            humanUntil = time + 160 * milliseconds
            settle()
        }
        if armed == nil && (phase == "idle" || phase == "paused_human" || phase == "stopped" || phase == "error") {
            health()
            return
        }
        if !hadHumanEvent {
            hadHumanEvent = true
            health()
            event("takeover", "eventTap", reason: physical ? (keyboard ? "keyboard" : "mouse") : nil)
        }
    }

    func command(_ value: [String: Any]) {
        guard !shutdown, let op = value["op"] as? String else {
            disconnect()
            return
        }
        let id = value["id"] as? Int
        switch op {
        case "heartbeat":
            lastHeartbeat = monotonicNow()
        case "scope":
            guard let next = Scope(value), let phase = value["phase"] as? String,
                  next.generation >= scope.generation else { return }
            if next != scope {
                stopExecutor()
                hadHumanEvent = false
                if scope.sessionId != next.sessionId {
                    _ = pointing.reset()
                    pointing.finish()
                }
                scope = next
            }
            if self.phase == "pointing" && phase != "pointing" { pointing.finish() }
            self.phase = phase
            personStarted = value["personStarted"] as? Bool == true
            live = value["live"] as? Bool != false
        case "live":
            live = value["on"] as? Bool != false
            checkSecure()
            acknowledge(id, tapHealthy && !secure)
        case "arm":
            let tag = value["eventTag"] as? Int64
            let paste = value["protectedPaste"] as? Bool == true
            guard Scope(value) == scope,
                  phase == "acting" || phase == "observing" ||
                    (["idle", "error"].contains(phase) && paste && tag != nil), // A failed step ends alone.
                  tag == nil || tag! > 0,
                  tapHealthy, !IsSecureEventInputEnabled(), !cleanupFailed, monotonicNow() >= humanUntil,
                  stopping == nil, releasing == nil, !hadHumanEvent,
                  let pid = value["pid"] as? Int32, pid > 1, pid != getpid(),
                  let candidate = ProcessIdentity.find(pid), candidate.parent == owner,
                  armed == nil || armed?.process == candidate.identity else {
                acknowledge(id, false)
                return
            }
            let window = value["targetWindow"] as? UInt32
            let target = window.flatMap { id in
                (value["targetPid"] as? Int32).map { Destination(windowId: id, pid: $0) }
            }
            armed = (scope, candidate.identity, tag, target)
            lastHeartbeat = monotonicNow()
            acknowledge(id, true)
        case "disarm":
            guard Scope(value) == scope, let driver = armed, driver.scope == scope,
                  value["eventTag"] as? Int64 == driver.eventTag,
                  value["pid"] as? Int32 == driver.process.pid, driver.process.alive else {
                acknowledge(id, false)
                return
            }
            armed = nil
            stepEnded = monotonicNow()
            acknowledge(id, true)
        case "tookKeyboard":
            let now = monotonicNow()
            acknowledge(id, Scope(value) == scope && personStarted && (armed != nil || now - stepEnded < 500 * milliseconds) &&
                !personLeft)
        case "personCame":
            // The shortcut and the menu that open the panel count as leaving it, like any other press
            // outside. Only main knows that they bring the person to it.
            if Scope(value) == scope { personLeft = false }
        case "revoke":
            stopExecutor()
            if stopping == nil && releasing == nil { acknowledge(id, !cleanupFailed) }
            else if let id, acknowledgements.count < 16 { acknowledgements.append(id) }
        case "recover":
            if !secure {
                if tap == nil { installTap() }
                if let tap {
                    CGEvent.tapEnable(tap: tap, enable: true)
                    tapHealthy = CGEvent.tapIsEnabled(tap: tap)
                }
                lastHealth = nil
                health()
            }
            if !tapHealthy || secure { acknowledge(id, false) }
            else if stopping != nil || releasing != nil {
                if let id, acknowledgements.count < 16 { acknowledgements.append(id) }
            } else if cleanupFailed {
                if let id { acknowledgements.append(id) }
                release()
            } else { acknowledge(id, true) }
        case "hud":
            hud = (value["hud"] as? [String: Any]).flatMap(Hud.init)
        case "hudAt":
            guard Scope(value) == scope, tapHealthy, !secure,
                  let x = value["x"] as? Double, x.isFinite,
                  let y = value["y"] as? Double, y.isFinite else {
                acknowledge(id, false)
                return
            }
            acknowledge(id, hudAt(CGPoint(x: x, y: y)))
        case "aim":
            guard Scope(value) == scope, phase == "pointing", tapHealthy, !secure else {
                acknowledge(id, false)
                return
            }
            pointing.aiming = true
            acknowledge(id, true)
        case "chord":
            let known: [String: CGEventFlags] = [
                "control": .maskControl, "shift": .maskShift, "command": .maskCommand, "option": .maskAlternate,
            ]
            if let names = value["modifiers"] as? [String], (1...4).contains(names.count),
               Set(names).count == names.count, names.allSatisfy({ known[$0] != nil }) {
                chord = names.reduce(into: CGEventFlags()) { flags, name in flags.formUnion(known[name]!) }
                if pointing.reset() { gesture("end") }
            }
        default:
            disconnect()
        }
    }

    func receive(_ data: Data) {
        if data.isEmpty {
            disconnect()
            return
        }
        input.append(data)
        while let end = input.firstIndex(of: 0x0a) {
            let line = Data(input[..<end])
            input.removeSubrange(...end)
            guard line.count <= 8192,
                  let message = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any]
            else {
                disconnect()
                return
            }
            let beat = message["op"] as? String == "heartbeat"
            if !beat { checkTap() } // No clock may have looked at it since the last one.
            command(message)
            if !beat {
                checkSecure()
                pace()
            }
        }
        if input.count > 8192 { disconnect() }
    }

    func installTap() {
        let events: [CGEventType] = [
            .keyDown, .keyUp, .flagsChanged, .mouseMoved, .leftMouseDown, .leftMouseUp,
            .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp,
            .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .scrollWheel,
        ]
        let mask = events.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
        tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
            eventsOfInterest: mask, callback: { _, kind, event, context in
                let taken = context.map {
                    Unmanaged<SkybergaGuard>.fromOpaque($0).takeUnretainedValue().onInput(kind, event)
                }
                return taken == true ? nil : Unmanaged.passUnretained(event)
            }, userInfo: Unmanaged.passUnretained(self).toOpaque()
        )
        if let tap, let source = CFMachPortCreateRunLoopSource(nil, tap, 0) {
            CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
            CGEvent.tapEnable(tap: tap, enable: true)
            tapHealthy = CGEvent.tapIsEnabled(tap: tap)
        }
    }

    func run() {
        installTap()
        health()
        FileHandle.standardInput.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async { self?.receive(data) }
        }
        pace()
        RunLoop.main.run()
    }
}

func axFrame(_ item: AXUIElement) -> CGRect? {
    var position: AnyObject?
    var size: AnyObject?
    guard AXUIElementCopyAttributeValue(item, kAXPositionAttribute as CFString, &position) == .success,
          AXUIElementCopyAttributeValue(item, kAXSizeAttribute as CFString, &size) == .success,
          let position, CFGetTypeID(position) == AXValueGetTypeID(),
          let size, CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var origin = CGPoint.zero
    var dimensions = CGSize.zero
    guard AXValueGetValue(unsafeBitCast(position, to: AXValue.self), .cgPoint, &origin),
          AXValueGetValue(unsafeBitCast(size, to: AXValue.self), .cgSize, &dimensions) else { return nil }
    return CGRect(origin: origin, size: dimensions)
}

func sameFrame(_ a: CGRect, _ b: CGRect) -> Bool {
    abs(a.minX - b.minX) <= 1 && abs(a.minY - b.minY) <= 1 &&
        abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
}

private func rowFrame(_ row: [String: Any]) -> CGRect? {
    (row[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
}

private let askNumber = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "_AXUIElementGetWindow").map {
    unsafeBitCast($0, to: (@convention(c) (AXUIElement, UnsafeMutablePointer<CGWindowID>) -> AXError).self)
}

/// The number of the window of an app, by which the list of what is drawn on the screen knows it.
private func windowNumber(_ window: AXUIElement) -> Int? {
    var id = CGWindowID(0)
    return askNumber?(window, &id) == .success ? Int(id) : nil
}

/// Of the windows in the same place, such as two that fill the screen, the one with this number, when it
/// is also the one that takes the keys. Where nobody tells it, all of them, as it may be any.
func onlyOne<Window>(_ there: [Window], _ id: Int, keys: () -> Window?, number: (Window) -> Int?) -> [Window] {
    guard there.count > 1, keys().flatMap(number) == id,
          let own = there.first(where: { number($0) == id }) else { return there }
    return [own]
}

/// The windows of an app by their numbers, and none when it does not answer.
private func numberedWindows(_ pid: pid_t) -> [Int: AXUIElement] {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.3)
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &value) == .success else { return [:] }
    return (value as? [AXUIElement] ?? []).reduce(into: [:]) { found, window in
        if let id = windowNumber(window) { found[id] = window }
    }
}

private func visible(_ text: String) -> String {
    String(String.UnicodeScalarView(text.unicodeScalars.filter { $0.properties.generalCategory != .format }))
}

/// Whether a window of a browser is surely not a private one. Only the title it gives to assistive
/// apps says it, in any language: Safari adds to the title drawn on the screen, and Chrome and Edge
/// close in parentheses what they add, or name it InPrivate. Of any other browser nobody knows.
func surelyNotPrivate(_ bundle: String, drawn: String, told: String) -> Bool {
    // Where one reads from right to left, what is drawn has marks of direction that nobody sees.
    let (drawn, told) = (visible(drawn), visible(told))
    if bundle == "com.apple.Safari" { return told == drawn }
    guard ["com.google.Chrome", "com.microsoft.edgemac"].contains(bundle), told.hasPrefix(drawn) else { return false }
    let added = told.dropFirst(drawn.count)
    return !added.isEmpty && !added.contains { "(（[［【".contains($0) }
        && added.range(of: "InPrivate", options: .caseInsensitive) == nil
}

/// The frame of the window an app says has the focus.
private func focusedFrame(_ pid: pid_t) -> CGRect? {
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.05)
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &value) == .success,
          let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let window = unsafeBitCast(value, to: AXUIElement.self)
    // The app's timeout does not pass on to its window.
    AXUIElementSetMessagingTimeout(window, 0.05)
    return axFrame(window)
}

/// The app of a process. macOS finds no app for an instant, now and then, when asked by the number of one
/// that is open; the one in front it has already.
private func appOf(_ pid: pid_t) -> NSRunningApplication? {
    let front = NSWorkspace.shared.frontmostApplication
    return front?.processIdentifier == pid ? front : NSRunningApplication(processIdentifier: pid)
}

/// The process of an app a person opens, one with a place in the Dock. What macOS asks by itself, such as a
/// permission, is of a process with none, which is the one in front while it asks.
private func personApp(_ app: NSRunningApplication?) -> pid_t? {
    app?.activationPolicy == .regular ? app?.processIdentifier : nil
}

/// The windows a person works in, from front to back: the ordinary ones and, above them, the one that
/// holds its app until it is answered, as "Open" in some apps. That one is drawn on a layer where the
/// system also asks for a permission, so it counts only when it is of the app in front and has its focus.
func workWindows(_ list: [[String: Any]],
                 front: pid_t? = personApp(NSWorkspace.shared.frontmostApplication),
                 focused: (pid_t) -> CGRect? = focusedFrame) -> [[String: Any]] {
    let holds = { (row: [String: Any]) in
        row[kCGWindowLayer as String] as? Int == Int(CGWindowLevelForKey(.modalPanelWindow)) &&
            front != nil && row[kCGWindowOwnerPID as String] as? pid_t == front
    }
    let frame = list.contains(where: holds) ? front.flatMap(focused) : nil
    return list.filter { row in
        if row[kCGWindowLayer as String] as? Int == 0 { return true }
        guard holds(row), let frame, let drawn = rowFrame(row) else { return false }
        return sameFrame(drawn, frame)
    }
}

private struct PointWindow {
    let id: CGWindowID
    let pid: pid_t
    let bounds: CGRect
    let raise: Bool

    var fields: [String: Any] { ["window": ["windowId": Int(id), "appPid": Int(pid)]] }
}

private final class PointRaise {
    private let lock = NSLock()
    private var cancelled = false

    var active: Bool {
        lock.lock()
        defer { lock.unlock() }
        return !cancelled
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
    }
}

private struct WindowRow {
    let id: CGWindowID
    let pid: pid_t
    let bounds: CGRect
}

/// The window a press belongs to, with the rows from front to back. What the front app draws over
/// its focused window, such as a balloon, stands for that window, as in the look at the screen.
private func pressedWindow(_ rows: [WindowRow], at point: CGPoint, front: pid_t?,
                           focused: () -> CGWindowID?) -> PointWindow? {
    guard let index = rows.firstIndex(where: { $0.bounds.contains(point) }) else { return nil }
    let hit = rows[index]
    guard hit.id != kCGNullWindowID, hit.pid > 1 else { return nil }
    // Accessibility is asked only when the same app has another window under the point.
    let under = rows.dropFirst(index + 1).filter { $0.pid == hit.pid && $0.bounds.contains(point) }
    if hit.pid == front, !under.isEmpty, let id = focused(),
       let window = under.first(where: { $0.id == id }) {
        return PointWindow(id: window.id, pid: window.pid, bounds: window.bounds, raise: false)
    }
    return PointWindow(id: hit.id, pid: hit.pid, bounds: hit.bounds, raise: index > 0 || hit.pid != front)
}

private func pointWindow(at point: CGPoint) -> PointWindow? {
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]] else { return nil }
    let rows = workWindows(list).map { row in
        WindowRow(id: row[kCGWindowNumber as String] as? CGWindowID ?? kCGNullWindowID,
                  pid: row[kCGWindowOwnerPID as String] as? pid_t ?? 0, bounds: rowFrame(row) ?? .null)
    }
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
    return pressedWindow(rows, at: point, front: front) {
        keyWindow(list, bounded: true)?[kCGWindowNumber as String] as? CGWindowID
    }
}

/// The click never reaches the app, so a window that was behind comes to the front from here.
private func bringForward(_ target: PointWindow, _ raise: PointRaise) {
    guard raise.active else { return }
    let app = AXUIElementCreateApplication(target.pid)
    AXUIElementSetMessagingTimeout(app, 0.3)
    var value: AnyObject?
    if AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &value) == .success,
       raise.active,
       let window = (value as? [AXUIElement])?.first(where: { raise.active && axFrame($0).map { sameFrame($0, target.bounds) } == true }),
       raise.active {
        AXUIElementPerformAction(window, kAXRaiseAction as CFString)
    }
    if raise.active { AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue) }
}

// Tells one tab from another while a crop waits. It compares what the browser itself gives for each
// page of the window, the element and the whole address, and only a number leaves this process. The
// number is new when anything differs, when the window could not be read and in every new process.
// Steps get the element and the address apart, remembered for each window: a window that could not
// be read, or another one read meanwhile, says nothing about this one.
private final class TabTrack {
    // Only browsers where another tab was seen to be another element.
    static let browsers: Set<String> = ["com.apple.Safari", "com.google.Chrome"]
    private let mark = UUID().uuidString
    private var serial = 0
    private var last: (window: String, areas: [(AXUIElement, String)])?

    func number(_ areas: [(AXUIElement, String)], in window: String) -> String? {
        guard !areas.isEmpty else { last = nil; return nil }
        let same = last.map { old in
            old.window == window && old.areas.count == areas.count
                && zip(old.areas, areas).allSatisfy { CFEqual($0.0, $1.0) && $0.1 == $1.1 }
        } ?? false
        if !same { serial += 1 }
        last = (window, areas)
        return "\(mark):\(serial)"
    }

    private var pages: [String: (areas: [(AXUIElement, String)], element: Int, address: Int)] = [:]
    private var turn = 0

    /// "helper:element:address", each part new only when that part of this window changed.
    func page(_ areas: [(AXUIElement, String)], in window: String) -> String? {
        guard !areas.isEmpty else { return nil }
        let old = pages[window]
        let before = old?.areas ?? []
        let counted = before.count == areas.count
        let sameElement = counted && zip(before, areas).allSatisfy { CFEqual($0.0, $1.0) }
        let sameAddress = counted && zip(before, areas).allSatisfy { $0.1 == $1.1 }
        turn += 1
        let element = sameElement ? old?.element ?? turn : turn
        let address = sameAddress ? old?.address ?? turn : turn
        pages[window] = (areas, element, address)
        return "\(mark):\(element):\(address)"
    }
}
private var tabTrack: TabTrack?

/// The address a question ends with, in base64: "open:" when it is about to be opened, "at:" after that.
private func wantedAddress(_ part: Substring) -> (address: String, opens: Bool)? {
    let halves = part.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
    guard halves.count == 2, ["open", "at"].contains(halves[0]), let data = Data(base64Encoded: String(halves[1])),
          let address = String(data: data, encoding: .utf8) else { return nil }
    return (address, halves[0] == "open")
}

/// Tells whether the page in front loaded after its address was opened. Safari goes to a tab that had the
/// address already, and only then loads it again: what is done on the page before that is lost.
private final class PageLoads {
    private var asked: String?
    private var browser: String?
    private var listening: (pid: pid_t, observer: AXObserver)?
    private var loaded: [AXUIElement] = []
    /// The page that was in front before, and the first one seen at the address.
    private var shown: AXUIElement?
    private var first: AXUIElement?
    private var startedEmpty = false

    func opens(_ address: String) {
        asked = address
        browser = URL(string: address).flatMap { NSWorkspace.shared.urlForApplication(toOpen: $0) }
            .flatMap { Bundle(url: $0)?.bundleIdentifier }
        // Whatever a browser that was closed shows comes after this.
        (loaded, shown, first, startedEmpty) = ([], nil, nil, browser != nil && running == nil)
        listen()
    }

    private var running: pid_t? {
        browser.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0).first?.processIdentifier }
    }

    private func listen() {
        guard let pid = running, pid != listening?.pid else { return }
        stop()
        var made: AXObserver?
        guard AXObserverCreate(pid, { _, item, _, me in
            guard let me, let page = PageLoads.page(in: item) else { return }
            Unmanaged<PageLoads>.fromOpaque(me).takeUnretainedValue().loaded.append(page)
        }, &made) == .success, let made,
            AXObserverAddNotification(made, AXUIElementCreateApplication(pid), "AXLoadComplete" as CFString,
                                      Unmanaged.passUnretained(self).toOpaque()) == .success else { return }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(made), .commonModes)
        listening = (pid, made)
    }

    private func stop() {
        if let listening {
            CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(listening.observer), .commonModes)
        }
        listening = nil
    }

    /// The notice comes from what holds the page, a little before the page is in the window.
    private static func page(in item: AXUIElement, _ depth: Int = 0) -> AXUIElement? {
        AXUIElementSetMessagingTimeout(item, 0.1)
        var value: AnyObject?
        if AXUIElementCopyAttributeValue(item, kAXRoleAttribute as CFString, &value) == .success,
           value as? String == "AXWebArea" { return item }
        guard depth < 4, AXUIElementCopyAttributeValue(item, kAXChildrenAttribute as CFString, &value) == .success
        else { return nil }
        for child in value as? [AXUIElement] ?? [] {
            if let found = page(in: child, depth + 1) { return found }
        }
        return nil
    }

    /// `there`: whether the page is at the address. `empty`: the one in front had no address yet, which only
    /// a new one goes through.
    func isNew(_ page: AXUIElement?, _ address: String, there: Bool, empty: Bool, opens: Bool) -> Bool {
        guard address == asked else { return false }
        listen()
        let known = first
        if there && first == nil { first = page }
        if opens {
            shown = page
            return false
        }
        if empty { startedEmpty = true }
        guard let page, shown.map({ CFEqual($0, page) }) != true,
              startedEmpty || loaded.contains(where: { CFEqual($0, page) })
                || (there && known.map { !CFEqual($0, page) } == true) else { return false }
        browser = nil
        stop()
        return true
    }
}
private var pageLoads: PageLoads?

/// Whether the one page of a window is at this address: only the yes or no leaves this process.
private func showsOnly(_ wanted: String, _ areas: [(AXUIElement, String)]) -> Bool {
    areas.count == 1 && areas[0].1 == wanted
}

private let executionPath =
    #"^/(?:terminals/[0-9]+/?|(?:notebooks|lab/(?:workspaces/[\s\S]+?/)?tree)/[\s\S]+\.ipynb/?)\z"#

/// Without one of these ends the rule cannot match, and a long path would restart it at every step.
/// Bytes are compared, so a character that joins the dot does not hide the ending.
private func pathTakesExecution(_ path: String) -> Bool {
    let notebook = [".ipynb", ".ipynb/"].contains { path.utf8.suffix($0.utf8.count).elementsEqual($0.utf8) }
    return (notebook || path.hasPrefix("/terminals/")) &&
        path.range(of: executionPath, options: .regularExpression) != nil
}

/// This computer: localhost, ::1 or 127.0.0.0/8, also when mapped into IPv6.
private func loopback(_ host: String) -> Bool {
    if host == "localhost" || host.hasSuffix(".localhost") ||
        host.range(of: #"^127(?:\.[0-9]{1,3}){3}$"#, options: .regularExpression) != nil { return true }
    var address = in6_addr()
    guard inet_pton(AF_INET6, host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")), &address) == 1
    else { return false }
    let bytes = withUnsafeBytes(of: address) { Array($0) }
    if bytes.dropLast().allSatisfy({ $0 == 0 }) { return bytes[15] == 1 }
    return bytes.prefix(10).allSatisfy { $0 == 0 } && bytes[10] == 0xff && bytes[11] == 0xff && bytes[12] == 127
}

/// The path with its "." and ".." steps resolved, as a browser does before reading it.
private func resolved(_ path: String) -> String {
    var parts: [Substring] = []
    for part in path.split(separator: "/", omittingEmptySubsequences: false).dropFirst() {
        switch part.lowercased().replacingOccurrences(of: "%2e", with: ".") {
        case "..": _ = parts.popLast()
        case ".": break
        default: parts.append(part)
        }
    }
    return "/" + parts.joined(separator: "/")
}

func pageTakesExecution(_ url: URL) -> Bool {
    guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let host = components.host?.lowercased().replacingOccurrences(of: #"\.$"#, with: "", options: .regularExpression)
    else { return false }
    if host == "colab.research.google.com" { return true }
    guard loopback(host) else { return false }
    // Decoded once, with repeated slashes joined; a bad escape keeps the path as written.
    let written = components.percentEncodedPath
    let steps = resolved(written)
    let read = (steps.removingPercentEncoding ?? steps)
        .replacingOccurrences(of: "/{2,}", with: "/", options: .regularExpression).lowercased()
    // As written or as read: reading a path another way never drops one already refused as written.
    return [written, read].contains(where: pathTakesExecution)
}

// The pages a browser window shows, as origins only: never a path, a query, a title or any page text.
// The address comes from the browser itself (the window's document and each web area's URL). Nil when
// it cannot be read, and the caller refuses the window.
func browserPages(_ pid: pid_t, _ id: Int, _ bounds: CGRect, _ areas: inout [(AXUIElement, String)],
                  _ takesExecution: inout Bool, _ empty: inout Bool) -> [String]? {
    var met: [(AXUIElement, String)] = []
    var execution = false
    func read(_ item: AXUIElement, _ name: String) -> AnyObject? {
        var value: AnyObject?
        return AXUIElementCopyAttributeValue(item, name as CFString, &value) == .success ? value : nil
    }
    func origin(_ value: AnyObject?) -> String? {
        guard let url = (value as? URL) ?? (value as? String).flatMap({ URL(string: $0) }),
              let scheme = url.scheme?.lowercased() else { return nil }
        if !execution { execution = pageTakesExecution(url) }
        if url.absoluteString == "about:blank" { return "about:blank" }
        guard let host = url.host, !host.isEmpty else { return scheme + ":" }
        let name = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        return "\(scheme)://\(name)" + (url.port.map { ":\($0)" } ?? "") + "/"
    }
    // nil when part of the window could not be read in time.
    func pages(_ window: AXUIElement, until deadline: Date) -> [String]? {
        var found: [String] = []
        if let document = read(window, kAXDocumentAttribute) {
            guard let page = origin(document) else { return nil }
            found.append(page)
        }
        var emptyAddress = false
        var queue = [window]
        var next = 0
        let attributes = [kAXRoleAttribute, kAXIdentifierAttribute, kAXChildrenAttribute] as CFArray
        while next < queue.count {
            guard next < 600, Date() < deadline else { return nil }
            let item = queue[next]
            next += 1
            var results: CFArray?
            guard AXUIElementCopyMultipleAttributeValues(item, attributes, [], &results) == .success,
                  let values = results as? [AnyObject], values.count == 3,
                  let role = values[0] as? String else { return nil }
            if role == "AXWebArea" {
                var address: AnyObject?
                if AXUIElementCopyAttributeValue(item, kAXURLAttribute as CFString, &address) == .noValue { empty = true }
                guard let page = origin(address) else { return nil }
                found.append(page)
                met.append((item, (address as? URL)?.absoluteString ?? address as? String ?? ""))
                continue
            }
            if values[1] as? String == "WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD",
               read(item, kAXValueAttribute) as? String == "" { emptyAddress = true }
            if let children = values[2] as? [AXUIElement] {
                queue.append(contentsOf: children)
            } else if CFGetTypeID(values[2]) == AXValueGetTypeID() {
                let value = unsafeBitCast(values[2], to: AXValue.self)
                var error = AXError.success
                guard AXValueGetValue(value, .axError, &error),
                      error == .attributeUnsupported || error == .noValue else { return nil }
            } else if !(values[2] is NSNull) { return nil }
        }
        // Safari's start page has no web area, and its address field is empty.
        return found.isEmpty && emptyAddress ? ["about:blank"] : found
    }
    guard AXIsProcessTrusted() else { return nil }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.1)
    let deadline = Date().addingTimeInterval(0.25)
    // The first question to a browser may only wake its accessibility tree, so ask a second time.
    for attempt in 0..<2 {
        if attempt > 0 { usleep(60_000) }
        let there = (read(app, kAXWindowsAttribute) as? [AXUIElement] ?? []).filter {
            axFrame($0).map { sameFrame($0, bounds) } == true
        }
        let windows = onlyOne(there, id, keys: {
            read(app, kAXFocusedWindowAttribute).flatMap {
                CFGetTypeID($0) == AXUIElementGetTypeID() ? unsafeBitCast($0, to: AXUIElement.self) : nil
            }
        }, number: windowNumber)
        met = []
        execution = false
        let answers = windows.map { pages($0, until: deadline) ?? [] }
        if !answers.isEmpty, answers.allSatisfy({ !$0.isEmpty }) {
            // With two of them there and no number, it is not known which it is.
            areas = windows.count == 1 ? met : []
            takesExecution = execution
            return Array(Set(answers.flatMap { $0 })).sorted()
        }
    }
    return nil
}

// The window of the front app that takes the keys. A bubble it opened, such as Chrome's offer to
// translate, is drawn above that window without taking its place.
// `bounded` is for the event tap, which must not wait long for an app.
func keyWindow(_ list: [[String: Any]], bounded: Bool = false) -> [String: Any]? {
    let windows = workWindows(list)
    guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier,
          windows.first?[kCGWindowOwnerPID as String] as? Int32 == pid, AXIsProcessTrusted() else { return nil }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.05)
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &value) == .success,
          let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    let element = unsafeBitCast(value, to: AXUIElement.self)
    // The app's timeout does not pass on to its window.
    if bounded { AXUIElementSetMessagingTimeout(element, 0.05) }
    guard let focused = axFrame(element) else { return nil }
    return windows.first { row in
        row[kCGWindowOwnerPID as String] as? Int32 == pid &&
            rowFrame(row).map { sameFrame($0, focused) } == true
    }
}

/// The window that an open app would use, without the app being in front. Nil unless one copy of the
/// app runs and macOS shows the window it says has the focus.
func windowOf(app bundle: String) -> (Int32, Int)? {
    let copies = NSRunningApplication.runningApplications(withBundleIdentifier: bundle)
    guard copies.count == 1, !copies[0].isHidden, AXIsProcessTrusted(),
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
              kCGNullWindowID) as? [[String: Any]] else { return nil }
    let pid = copies[0].processIdentifier
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.1)
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &value) == .success,
          let value, CFGetTypeID(value) == AXUIElementGetTypeID(),
          let focused = axFrame(unsafeBitCast(value, to: AXUIElement.self)) else { return nil }
    let row = workWindows(list).first { row in
        row[kCGWindowOwnerPID as String] as? Int32 == pid &&
            rowFrame(row).map { sameFrame($0, focused) } == true
    }
    return (row?[kCGWindowNumber as String] as? Int).map { (pid, $0) }
}

/// The frames of the windows of an app that this sheet hangs from, also through another sheet. Empty when
/// it is no sheet: the app has none. Nil when nobody can tell: a part did not answer, or the app has a
/// sheet and it is not in this place.
private func windowsUnder(_ pid: pid_t, _ sheet: CGRect) -> [CGRect]? {
    guard AXIsProcessTrusted() else { return nil }
    var known = true
    var sheets = false
    func read(_ item: AXUIElement, _ name: String) -> AnyObject? {
        AXUIElementSetMessagingTimeout(item, 0.05)
        var value: AnyObject?
        let status = AXUIElementCopyAttributeValue(item, name as CFString, &value)
        if ![.success, .noValue, .attributeUnsupported].contains(status) { known = false }
        return status == .success ? value : nil
    }
    func holds(_ item: AXUIElement, _ depth: Int) -> Bool {
        var found = false
        for child in known ? read(item, kAXChildrenAttribute) as? [AXUIElement] ?? [] : [] {
            guard known, read(child, kAXRoleAttribute) as? String == kAXSheetRole else { continue }
            sheets = true
            guard depth < 3, let place = axFrame(child) else {
                known = false
                continue
            }
            if sameFrame(place, sheet) || holds(child, depth + 1) { found = true }
        }
        return found
    }
    let app = AXUIElementCreateApplication(pid)
    if let front = read(app, kAXFocusedWindowAttribute), CFGetTypeID(front) == AXUIElementGetTypeID() {
        sheets = read(unsafeBitCast(front, to: AXUIElement.self), kAXRoleAttribute) as? String == kAXSheetRole
    }
    let under = (read(app, kAXWindowsAttribute) as? [AXUIElement] ?? []).filter { holds($0, 0) }.map(axFrame)
    guard known, !under.contains(nil), !sheets || !under.isEmpty else { return nil }
    return under.compactMap { $0 }
}

/// The title of a window. A notice over a window often comes as a sheet with none, missing or empty, and
/// stands for the window it hangs from, so the rules about a title see that one.
func titleOf(_ row: [String: Any], in list: [[String: Any]],
             under: (pid_t, CGRect) -> [CGRect]? = windowsUnder) -> String? {
    let own = row[kCGWindowName as String] as? String
    if let own, !own.isEmpty { return own }
    guard let pid = row[kCGWindowOwnerPID as String] as? pid_t, let frame = rowFrame(row),
          let windows = under(pid, frame) else { return nil }
    guard let window = windows.first else { return own }
    let rows = list.filter { other in
        other[kCGWindowOwnerPID as String] as? pid_t == pid && rowFrame(other).map { sameFrame($0, window) } == true
    }
    guard windows.count == 1, rows.count == 1,
          let title = rows[0][kCGWindowName as String] as? String, !title.isEmpty else { return nil }
    return title
}

// Native metadata only. An explicit background window is sampled by both PID and CGWindowID.
// `pageApps` also reports the pages of an app whose bundle or name matches it.
func surface(_ target: (Int32, Int)?, _ pageApps: String?,
             _ wanted: (address: String, opens: Bool)? = nil) -> [String: Any]? {
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
              kCGNullWindowID) as? [[String: Any]],
          let window = (target == nil && pageApps != nil ? keyWindow(list) : nil) ?? workWindows(list).first(where: { row in
              guard let target else { return true }
              return row[kCGWindowOwnerPID as String] as? Int32 == target.0 &&
                     row[kCGWindowNumber as String] as? Int == target.1
          }),
          let pid = window[kCGWindowOwnerPID as String] as? Int32,
          let app = appOf(pid), target != nil || app.isActive,
          let bundle = app.bundleIdentifier, let name = app.localizedName,
          let process = ProcessIdentity.find(pid)?.identity,
          let id = window[kCGWindowNumber as String] as? Int,
          let title = titleOf(window, in: list),
          let bounds = window[kCGWindowBounds as String] as? [String: Double],
          let x = bounds["X"], let y = bounds["Y"], let w = bounds["Width"], let h = bounds["Height"],
          w > 0, h > 0 else { return nil }
    var result: [String: Any] = [
        "appPid": pid, "windowId": id, "appName": name, "bundleId": bundle,
        "windowTitle": title, "identity": "\(pid):\(process.startSeconds):\(process.startMicroseconds):\(id):\(title)",
        "startTime": "\(process.startSeconds):\(process.startMicroseconds)",
        "focused": app.isActive,
        "windowFrame": ["x": x, "y": y, "width": w, "height": h]
    ]
    if provenNoteApp(bundle, process) { result["noteApp"] = true }
    if IsSecureEventInputEnabled() { result["secureInput"] = true }
    if let pageApps, [bundle, name].contains(where: {
        $0.range(of: pageApps, options: [.regularExpression, .caseInsensitive]) != nil
    }) {
        let started = ProcessInfo.processInfo.systemUptime
        var areas: [(AXUIElement, String)] = []
        var (takesExecution, empty) = (false, false)
        let pages = browserPages(pid, id, CGRect(x: x, y: y, width: w, height: h), &areas, &takesExecution, &empty)
        let read = TabTrack.browsers.contains(bundle) ? areas : []
        let spot = "\(pid):\(process.startSeconds):\(process.startMicroseconds):\(id)"
        if let tab = tabTrack?.number(read, in: spot) { result["tab"] = tab }
        if let page = tabTrack?.page(read, in: spot) { result["stepTab"] = page }
        // A window with more than one page, or one that is not told from another, tells nothing.
        if let wanted, pages == nil || areas.count == 1 {
            let there = showsOnly(wanted.address, areas)
            result["atAddress"] = there
            result["newPage"] = pageLoads?.isNew(areas.first?.0, wanted.address, there: there, empty: empty,
                                                 opens: wanted.opens)
        }
        if let pages {
            result["pages"] = pages
            if takesExecution { result["pageTakesExecution"] = true }
        } else if ProcessInfo.processInfo.systemUptime - started >= 0.25 {
            result["pageTimedOut"] = true
        }
    }
    return result
}

// Reports the front window over and over, one line each, for Live to read without waiting. It is a
// process of its own: reading a page can take a while, and the guard also receives the keys.
// "at" is when the look began, so an answer never seems newer than it is. Another app coming to the
// front is told at once, with "at" zero, before the new window is read.
private final class SurfaceWatch {
    let owner = getppid()
    let pageApps: String

    init(pageApps: String) { self.pageApps = pageApps }

    func send(_ at: Int, _ surface: [String: Any]?) {
        guard var line = try? JSONSerialization.data(withJSONObject: ["at": at, "surface": surface.map { $0 as Any } ?? NSNull()])
        else { return }
        line.append(0x0a)
        FileHandle.standardOutput.write(line)
    }

    func look() {
        guard getppid() == owner else { exit(0) }
        let at = Int(Date().timeIntervalSince1970 * 1000)
        send(at, surface(nil, pageApps))
    }

    func next() {
        look()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [self] in next() }
    }

    func probe() {
        tabTrack = TabTrack()
        pageLoads = PageLoads()
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            while let line = readLine() {
                let parts = line.split(separator: " ")
                let wanted = parts.last.flatMap(wantedAddress)
                let asked = (wanted == nil ? parts : parts.dropLast()).compactMap { Int($0) }
                guard asked.count == 1 || asked.count == 3, asked.allSatisfy({ $0 > 0 }) else { break }
                let target = asked.count == 3 ? Int32(exactly: asked[1]).map { ($0, asked[2]) } : nil
                guard asked.count == 1 || target != nil else { break }
                DispatchQueue.main.sync {
                    guard getppid() == self.owner else { exit(0) }
                    if let wanted, wanted.opens { pageLoads?.opens(wanted.address) }
                    self.send(asked[0], surface(target, self.pageApps, wanted))
                }
            }
            exit(0)
        }
        RunLoop.main.add(Port(), forMode: .default)
        RunLoop.main.run()
    }

    func run() {
        NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [self] _ in
            send(0, nil)
            look()
        }
        next()
        RunLoop.main.run()
    }
}

private func retiredWatchWindow(_ row: [String: Any], _ pid: pid_t) -> Bool {
    guard row[kCGWindowIsOnscreen as String] as? Bool != true,
          let app = NSRunningApplication(processIdentifier: pid),
          app.isActive, !app.isHidden, AXIsProcessTrusted(),
          let info = row[kCGWindowBounds as String] as? NSDictionary,
          let frame = CGRect(dictionaryRepresentation: info) else { return false }
    let ax = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(ax, 0.1)
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(ax, kAXWindowsAttribute as CFString, &value) == .success,
          let windows = value as? [AXUIElement], windows.count <= 16 else { return false }
    for window in windows {
        AXUIElementSetMessagingTimeout(window, 0.04)
        guard let other = axFrame(window), !sameFrame(frame, other) else { return false }
        var minimized: AnyObject?
        let status = AXUIElementCopyAttributeValue(window, kAXMinimizedAttribute as CFString, &minimized)
        guard status == .success, minimized as? Bool == false else { return false }
    }
    return true
}

// "--pages <pattern>" at the end of either names the apps whose pages are reported too.
var arguments = Array(CommandLine.arguments.dropFirst())
if arguments.count == 4, arguments[0] == "--watch-window",
   let pid = Int32(arguments[1]), let id = Int(arguments[2]), pid > 0, id > 0 {
    let process = ProcessIdentity.find(pid)?.identity
    let started = process.map { "\($0.startSeconds):\($0.startMicroseconds)" }
    let windows = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements],
                                             kCGNullWindowID) as? [[String: Any]]
    guard let windows else { exit(1) }
    let row = windows.first { row in
        row[kCGWindowNumber as String] as? Int == id &&
        row[kCGWindowOwnerPID as String] as? Int32 == pid
    }
    let present = started == arguments[3] && row.map { !retiredWatchWindow($0, pid) } == true
    print(present ? "present" : "closed")
    exit(0)
}
// Another window of the app in front, by its number: the app itself brings it to the front.
if arguments.first == "--raise" {
    guard arguments.count == 3, let pid = Int32(arguments[1]), let id = Int(arguments[2]), pid > 1, id > 0,
          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid, AXIsProcessTrusted(),
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                kCGNullWindowID) as? [[String: Any]],
          let row = list.first(where: { $0[kCGWindowNumber as String] as? Int == id }),
          row[kCGWindowOwnerPID as String] as? Int32 == pid, let window = numberedWindows(pid)[id] else { exit(1) }
    AXUIElementSetAttributeValue(window, kAXMainAttribute as CFString, kCFBooleanTrue)
    exit(AXUIElementPerformAction(window, kAXRaiseAction as CFString) == .success ? 0 : 1)
}
// The windows of a browser from front to back, without those that may be private.
if arguments.first == "--browser-windows" {
    guard arguments.count == 2, let pid = Int32(arguments[1]), pid > 1, AXIsProcessTrusted(),
          let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier,
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                kCGNullWindowID) as? [[String: Any]] else { exit(1) }
    let windows = numberedWindows(pid)
    let rows = list.compactMap { row -> [String: Any]? in
        guard row[kCGWindowOwnerPID as String] as? Int32 == pid, row[kCGWindowLayer as String] as? Int == 0,
              let id = row[kCGWindowNumber as String] as? Int, let window = windows[id],
              let drawn = row[kCGWindowName as String] as? String, !drawn.isEmpty else { return nil }
        var value: AnyObject?
        AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &value)
        guard let told = value as? String, surelyNotPrivate(bundle, drawn: drawn, told: told) else { return nil }
        return ["appPid": pid, "windowId": id, "windowTitle": String(drawn.prefix(160))]
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: rows))
    exit(0)
}
if arguments == ["--watch-windows"] {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                             kCGNullWindowID) as? [[String: Any]] ?? []
    let choices = windows.compactMap { row -> [String: Any]? in
        guard row[kCGWindowLayer as String] as? Int == 0,
              let pid = row[kCGWindowOwnerPID as String] as? Int32,
              let id = row[kCGWindowNumber as String] as? Int,
              let app = NSRunningApplication(processIdentifier: pid),
              let bundle = app.bundleIdentifier, let name = app.localizedName,
              let process = ProcessIdentity.find(pid)?.identity,
              let title = row[kCGWindowName as String] as? String, !title.isEmpty
        else { return nil }
        return ["appPid": pid, "windowId": id, "bundleId": bundle, "appName": name,
                "windowTitle": String(title.prefix(160)), "focused": app.isActive,
                "startTime": "\(process.startSeconds):\(process.startMicroseconds)"]
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: Array(choices.prefix(32))))
    exit(0)
}
var pageApps: String?
if let mode = arguments.first, ["--surface", "--watch-surface", "--probe-surface"].contains(mode),
   let flag = arguments.firstIndex(of: "--pages") {
    guard flag + 2 == arguments.count else { exit(1) }
    pageApps = arguments[flag + 1]
    arguments.removeSubrange(flag...)
}
if arguments.first == "--probe-surface" {
    guard arguments.count == 1, let pageApps else { exit(1) }
    SurfaceWatch(pageApps: pageApps).probe()
    exit(1)
}
if arguments.first == "--watch-surface" {
    guard arguments.count == 1, let pageApps else { exit(1) }
    SurfaceWatch(pageApps: pageApps).run()
}
if arguments.first == "--surface" {
    let target: (Int32, Int)?
    if arguments.count == 3, let pid = Int32(arguments[1]), let id = Int(arguments[2]), pid > 1, id > 0 {
        target = (pid, id)
    } else if arguments.count == 3, arguments[1] == "--app" {
        guard let window = windowOf(app: arguments[2]) else { exit(1) }
        target = window
    } else if arguments.count == 1 { target = nil }
    else { exit(1) }
    guard let result = surface(target, pageApps) else { exit(1) }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
    exit(0)
}

/// Finder edits a name in a window of its own and then answers that no window has the focus. Only
/// that answer, from Finder by its process, with a plain text field of that process inside the front
/// window, is read as that field. Mirrors `isNameField` in skyberga-executor.swift.
private func isNameField(bundle: String?, windowStatus: AXError, samePid: Bool, role: String?,
                         plain: Bool, secureInput: Bool, field: CGRect?, window: CGRect) -> Bool {
    bundle == "com.apple.finder" && windowStatus == .noValue && samePid && role == "AXTextField" &&
        plain && !secureInput && field.map { window.insetBy(dx: -1, dy: -1).contains($0) } == true
}

// The control that takes the next key in the admitted front window, for the fixed lock. Role and
// names only, never AXValue; a secure field is reported by role alone. "control" is a focused
// control; "none" only when AX answers that nothing is focused (kAXErrorNoValue) or that the
// focused element is the window itself, and then the window is reported; any other AX answer, a
// timeout included, is "error" with its code.
if arguments.first == "--focus" {
    func copy(_ item: AXUIElement, _ name: String) -> (AXError, AnyObject?) {
        var value: AnyObject?
        let status = AXUIElementCopyAttributeValue(item, name as CFString, &value)
        return (status, status == .success ? value : nil)
    }
    func read(_ item: AXUIElement, _ name: String) -> AnyObject? { copy(item, name).1 }
    func element(_ value: AnyObject?) -> AXUIElement? {
        guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return unsafeBitCast(value, to: AXUIElement.self)
    }
    func frame(_ item: AXUIElement?) -> CGRect? {
        guard let item, let position = read(item, kAXPositionAttribute), let size = read(item, kAXSizeAttribute),
              CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
        var origin = CGPoint.zero
        var dimensions = CGSize.zero
        guard AXValueGetValue(unsafeBitCast(position, to: AXValue.self), .cgPoint, &origin),
              AXValueGetValue(unsafeBitCast(size, to: AXValue.self), .cgSize, &dimensions) else { return nil }
        return CGRect(origin: origin, size: dimensions)
    }
    /// The controls of the windows that open and save a file name no window: only their parents lead to it.
    func container(_ item: AXUIElement) -> AXUIElement? {
        if let window = element(read(item, kAXWindowAttribute)) { return window }
        var above = element(read(item, kAXParentAttribute))
        for _ in 0..<16 {
            guard let place = above else { break }
            if ["AXSheet", "AXWindow"].contains(read(place, kAXRoleAttribute) as? String ?? "") { return place }
            above = element(read(place, kAXParentAttribute))
        }
        return nil
    }
    func near(_ a: CGRect?, _ b: CGRect) -> Bool {
        guard let a else { return false }
        return abs(a.minX - b.minX) <= 1 && abs(a.minY - b.minY) <= 1 &&
            abs(a.width - b.width) <= 1 && abs(a.height - b.height) <= 1
    }
    func text(_ value: AnyObject?) -> String? {
        guard let value = value as? String, !value.isEmpty else { return nil }
        return String(value.prefix(512))
    }
    func answer(_ result: [String: Any]) throws -> Never {
        FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
        exit(0)
    }
    func failed(_ status: AXError) throws -> Never {
        try answer(["focus": "error", "code": Int(status.rawValue)])
    }
    let behind = arguments.count == 4 && arguments[3] == "--behind"
    guard arguments.count == 3 || behind,
          let pid = Int32(arguments[1]), let id = Int(arguments[2]), pid > 1, id > 0,
          behind || NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          let rows = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(id)) as? [[String: Any]],
          let row = rows.first(where: { $0[kCGWindowNumber as String] as? Int == id }),
          row[kCGWindowOwnerPID as String] as? Int32 == pid,
          let info = row[kCGWindowBounds as String] as? [String: Any],
          let window = CGRect(dictionaryRepresentation: info as CFDictionary) else { exit(1) }
    guard AXIsProcessTrusted() else { try failed(.apiDisabled) }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.15)
    /// The item marked in an open menu of the app, by the names on the way to it: "File > Move to >
    /// Trash". Nil with no menu open, and empty when nothing is marked or it cannot be read. A menu that
    /// does not hang from the bar starts with an empty name. Mirrors `markedInMenu` in
    /// skyberga-executor.swift.
    func markedInMenu() -> String? {
        let level = Int(CGWindowLevelForKey(.popUpMenuWindow))
        let above = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [])
            .filter { $0[kCGWindowOwnerPID as String] as? Int32 == pid && $0[kCGWindowLayer as String] as? Int == level }
        guard !above.isEmpty else { return nil }
        var isOpen = false
        var longest: [String] = []
        var fromBar = false
        for menuWindow in above {
            guard let info = menuWindow[kCGWindowBounds as String] as? [String: Any],
                  let area = CGRect(dictionaryRepresentation: info as CFDictionary) else { return "" }
            var hit: AXUIElement?
            guard AXUIElementCopyElementAtPosition(app, Float(area.midX), Float(area.minY + min(6, area.height / 2)),
                                                   &hit) == .success, var menu = hit else { return "" }
            // Up to the menu, or to a window: a list of suggestions is drawn as high as a menu and is none,
            // and a Return there goes to its field. Anything that cannot be read is taken as a menu.
            let outside: Set<String> = ["AXWindow", "AXSheet", "AXDrawer", "AXPopover", "AXApplication"]
            var role = read(menu, kAXRoleAttribute) as? String
            for _ in 0..<12 where role != "AXMenu" && !outside.contains(role ?? "") {
                guard role != nil, let parent = element(read(menu, kAXParentAttribute)) else { return "" }
                menu = parent
                role = read(menu, kAXRoleAttribute) as? String
            }
            guard role == "AXMenu" else {
                if outside.contains(role ?? "") { continue }
                return ""
            }
            isOpen = true
            // A menu inside another has nothing marked until the mark goes into it.
            guard let chosen = (read(menu, kAXSelectedChildrenAttribute) as? [AXUIElement])?.first else { continue }
            var names: [String] = []
            var bar = false
            var item: AXUIElement? = chosen
            for _ in 0..<12 {
                guard let now = item, let role = read(now, kAXRoleAttribute) as? String, role.hasPrefix("AXMenu") else { break }
                if role == "AXMenuItem" || role == "AXMenuBarItem" {
                    guard let name = read(now, kAXTitleAttribute) as? String, !name.isEmpty else { return "" }
                    names.insert(name, at: 0)
                }
                // The first menu of the bar is the system's: Restart, Log Out and Force Quit stay out.
                if role == "AXMenuBarItem" {
                    guard let menuBar = element(read(now, kAXParentAttribute)),
                          let system = (read(menuBar, kAXChildrenAttribute) as? [AXUIElement])?.first,
                          !CFEqual(system, now) else { return "" }
                }
                bar = bar || role == "AXMenuBarItem"
                item = element(read(now, kAXParentAttribute))
            }
            if names.count > longest.count { (longest, fromBar) = (names, bar) }
        }
        guard isOpen else { return nil }
        return longest.isEmpty ? "" : ((fromBar ? [] : [""]) + longest).joined(separator: " > ")
    }
    let menu = markedInMenu()
    let (windowStatus, windowValue) = copy(app, kAXFocusedWindowAttribute)
    /// The field where Finder edits a name, or nil.
    func nameField() -> AXUIElement? {
        guard windowStatus == .noValue, let item = element(read(app, kAXFocusedUIElementAttribute)) else { return nil }
        var owner: pid_t = 0
        // A subrole that cannot be read is not the absence of one.
        let (subrole, _) = copy(item, kAXSubroleAttribute)
        return isNameField(bundle: NSRunningApplication(processIdentifier: pid)?.bundleIdentifier,
                           windowStatus: windowStatus,
                           samePid: AXUIElementGetPid(item, &owner) == .success && owner == pid,
                           role: read(item, kAXRoleAttribute) as? String,
                           plain: subrole == .noValue || subrole == .attributeUnsupported,
                           secureInput: IsSecureEventInputEnabled(), field: frame(item),
                           window: window) ? item : nil
    }
    let named = nameField()
    let focusedWindow = element(windowValue)
    let control: AXUIElement?
    if let named {
        control = named
    } else {
        guard windowStatus == .success else { try failed(windowStatus) }
        guard let focusedWindow, near(frame(focusedWindow), window) else { exit(1) }
        let (controlStatus, controlValue) = copy(app, kAXFocusedUIElementAttribute)
        switch controlStatus {
        case .success:
            guard let value = element(controlValue) else { try failed(.failure) }
            control = CFEqual(value, focusedWindow) ? nil : value
        case .noValue:
            control = nil
        default:
            try failed(controlStatus)
        }
    }
    guard let item = control ?? focusedWindow else { exit(1) }
    let kind = control == nil ? "none" : "control"
    var owner: pid_t = 0
    // A control in a plain alert names the window under it, and the alert only as what is on top.
    let place = control == nil ? item : [container(item), element(read(item, kAXTopLevelUIElementAttribute))]
        .compactMap { $0 }.first { near(frame($0), window) }
    guard AXUIElementGetPid(item, &owner) == .success, owner == pid, named != nil || place != nil else { exit(1) }
    let (roleStatus, roleValue) = copy(item, kAXRoleAttribute)
    guard roleStatus == .success else { try failed(roleStatus) }
    guard let role = roleValue as? String, !role.isEmpty else { try failed(.failure) }
    var result: [String: Any] = ["focus": kind, "role": "AXSecureTextField"]
    if role != "AXSecureTextField", read(item, kAXSubroleAttribute) as? String != "AXSecureTextField",
       !IsSecureEventInputEnabled() {
        let caption = element(read(item, kAXTitleUIElementAttribute))
        let label = [text(read(item, kAXPlaceholderValueAttribute)),
                     caption.flatMap { text(read($0, kAXValueAttribute)) ?? text(read($0, kAXTitleAttribute)) }]
            .compactMap { $0 }.joined(separator: " ")
        result = ["focus": kind, "role": role]
        if named != nil { result["nameField"] = true }
        if role == "AXTextField", read(item, kAXIdentifierAttribute) as? String == "title-field",
           NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.iCal" { result["eventTitle"] = true }
        // Where the cursor is, how much is selected and how long the text is. Never the text.
        if ["AXTextField", "AXTextArea", "AXComboBox"].contains(role),
           let selected = read(item, kAXSelectedTextRangeAttribute), CFGetTypeID(selected) == AXValueGetTypeID() {
            var range = CFRange()
            if AXValueGetValue(unsafeBitCast(selected, to: AXValue.self), .cfRange, &range),
               range.location >= 0, range.length >= 0 {
                let length = read(item, kAXNumberOfCharactersAttribute) as? Int ?? 0
                result["cursor"] = "\(range.location):\(range.length):\(max(0, length))"
            }
        }
        if !label.isEmpty { result["label"] = label }
        if let title = text(read(item, kAXTitleAttribute)) { result["title"] = title }
        if let description = text(read(item, kAXDescriptionAttribute)) { result["description"] = description }
        // The button a Return presses in this sheet or dialog, whichever one has the cursor.
        if let place, let main = element(read(place, kAXDefaultButtonAttribute)),
           let name = text(read(main, kAXTitleAttribute)) ?? text(read(main, kAXDescriptionAttribute)) {
            result["main"] = name
        }
    }
    // An open menu takes the keys, whichever control has the cursor under it.
    if let menu { result["menu"] = String(menu.prefix(512)) }
    try answer(result)
}

final class NoKeys: NSPanel {
    override var canBecomeKey: Bool { true }
    override func keyDown(with event: NSEvent) {}
    override func performKeyEquivalent(with event: NSEvent) -> Bool { true }
}

/// The app in front for a moment, with nowhere to write: a password field lets go, and the keys of a
/// person still typing go nowhere. No window of Mexerica moves. It ends with its standard input.
func takeKeys() -> Never {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.finishLaunching()
    let panel = NoKeys(contentRect: NSRect(x: 0, y: 0, width: 1, height: 1),
                       styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.level = .floating
    panel.hidesOnDeactivate = false
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
        panel.makeKeyAndOrderFront(nil)
        FileHandle.standardOutput.write(Data("front\n".utf8))
    }
    FileHandle.standardInput.readabilityHandler = { if $0.availableData.isEmpty { exit(0) } }
    // macOS lets the app with the keyboard come to the front, so the panel takes it first.
    panel.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    app.run()
    exit(0)
}

if CommandLine.arguments.dropFirst().first == "--self-test" {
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
    let order = "https://a.example/?order=2#top"
    for (word, opens) in [("at:", false), ("open:", true)] {
        let question = wantedAddress(Substring(word + Data(order.utf8).base64EncodedString()))
        precondition(question?.address == order && question?.opens == opens)
    }
    precondition(["12", "at:?", "at", order].allSatisfy { wantedAddress(Substring($0)) == nil })
    let tabs = TabTrack()
    let (one, two) = (AXUIElementCreateApplication(101), AXUIElementCreateApplication(102))
    precondition(showsOnly(order, [(one, order)]) && !showsOnly(order, []))
    precondition(!showsOnly(order, [(one, "https://a.example/?order=1#top")]))
    precondition(!showsOnly(order, [(one, order), (two, "https://a.example/")]))
    let (loads, unopened) = (PageLoads(), "no-app-opens:this")
    func new(_ page: AXUIElement?, there: Bool = true, empty: Bool = false, opens: Bool = false) -> Bool {
        loads.isNew(page, unopened, there: there, empty: empty, opens: opens)
    }
    loads.opens(unopened)
    precondition(!new(one, empty: true, opens: true) && !new(one))
    precondition(new(two) && !new(two, there: false))
    precondition(!loads.isNew(two, order, there: true, empty: false, opens: false))
    precondition(!new(nil, there: false, empty: true) && new(two, there: false) && !new(one))
    let first = tabs.number([(one, "https://a.example/#1")], in: "w")
    precondition(first != nil && first == tabs.number([(AXUIElementCreateApplication(101), "https://a.example/#1")], in: "w"))
    var past = [first]
    for (areas, window) in [([(two, "https://a.example/#1")], "w"), ([(one, "https://a.example/#1")], "w"),
                            ([(one, "https://a.example/#2")], "w"), ([(one, "https://a.example/#2")], "v"),
                            ([(one, "https://a.example/#2"), (two, "https://a.example/")], "v"),
                            ([(two, "https://a.example/"), (one, "https://a.example/#2")], "v")] {
        let next = tabs.number(areas, in: window)
        precondition(next != nil && !past.contains(next))
        past.append(next)
    }
    precondition(tabs.number([], in: "v") == nil)
    precondition(!past.contains(tabs.number([(two, "https://a.example/"), (one, "https://a.example/#2")], in: "v")))
    precondition(TabTrack().number([(one, "https://a.example/#1")], in: "w") != first)
    let page = tabs.page([(one, "https://a.example/1")], in: "w")?.split(separator: ":")
    precondition(page?.count == 3)
    // A window that could not be read, and another one read meanwhile, change nothing.
    precondition(tabs.page([], in: "w") == nil && tabs.page([(two, "https://b.example/")], in: "v") != nil)
    precondition(tabs.page([(AXUIElementCreateApplication(101), "https://a.example/1")], in: "w")?
        .split(separator: ":") == page)
    let moved = tabs.page([(one, "https://a.example/2")], in: "w")?.split(separator: ":")
    precondition(moved?[1] == page?[1] && moved?[2] != page?[2])
    let other = tabs.page([(two, "https://a.example/2")], in: "w")?.split(separator: ":")
    precondition(other?[1] != moved?[1] && other?[2] == moved?[2])
    var reads = 0
    func row(_ id: CGWindowID, _ pid: pid_t, _ x: CGFloat, _ width: CGFloat) -> WindowRow {
        WindowRow(id: id, pid: pid, bounds: CGRect(x: x, y: 0, width: width, height: 100))
    }
    func choose(_ rows: [WindowRow], _ x: CGFloat, front: pid_t = 7, focused: CGWindowID? = 1) -> PointWindow? {
        pressedWindow(rows, at: CGPoint(x: x, y: 50), front: front) {
            reads += 1
            return focused
        }
    }
    // A balloon (2) over the focused window (1), one of the same app behind (3) and another app's (4).
    let stacked = [row(2, 7, 100, 50), row(1, 7, 0, 300), row(3, 7, 250, 200), row(4, 8, 400, 200)]
    let balloon = choose(stacked, 120)
    precondition(balloon?.id == 1 && balloon?.raise == false && reads == 1)
    precondition(choose(stacked, 120, focused: nil)?.id == 2) // The read failed.
    precondition(choose(stacked, 120, focused: 2)?.id == 2) // It is the one focused, such as a sheet.
    precondition(choose(stacked, 120, front: 8)?.id == 2 && reads == 3)
    precondition(choose(stacked, 50)?.id == 1 && reads == 3) // A plain click asks nothing.
    let behind = choose(stacked, 350) // The window behind, beside the focused one.
    precondition(behind?.id == 3 && behind?.raise == true && reads == 3)
    precondition(choose(stacked, 270)?.id == 1 && reads == 4) // Already the focused one.
    precondition(choose([row(5, 7, 0, 100), row(6, 7, 0, 100), row(1, 7, 500, 100)], 50)?.id == 5)
    func drawn(_ id: Int, _ pid: pid_t, _ layer: Int, _ x: CGFloat = 0) -> [String: Any] {
        [kCGWindowNumber as String: id, kCGWindowOwnerPID as String: pid, kCGWindowLayer as String: layer,
         kCGWindowBounds as String: CGRect(x: x, y: 0, width: 90, height: 90).dictionaryRepresentation]
    }
    func work(_ list: [[String: Any]], front: pid_t? = 7, focused: CGFloat? = 0) -> [Int] {
        workWindows(list, front: front) { _ in
            reads += 1
            return focused.map { CGRect(x: $0, y: 0, width: 90, height: 90) }
        }.compactMap { $0[kCGWindowNumber as String] as? Int }
    }
    // "Open" (1) over the window it holds (2), and a question of the system (3) above both.
    let held = [drawn(3, 9, 8), drawn(1, 7, 8), drawn(4, 7, 25), drawn(2, 7, 0, 300)]
    reads = 0
    precondition(work(held) == [1, 2] && reads == 1)
    precondition(work(held, focused: 300) == [2]) // The focus is in the one behind.
    precondition(work(held, focused: nil) == [2]) // The app did not say.
    precondition(work(held, front: 5) == [2] && work(held, front: nil) == [2]) // It is not the app in front.
    reads = 0
    precondition(work([drawn(3, 9, 8), drawn(2, 7, 0)]) == [2] && reads == 0) // Another process never counts.
    func named(_ row: [String: Any], _ title: String) -> [String: Any] {
        row.merging([kCGWindowName as String: title]) { $1 }
    }
    // A sheet (1) over its window (2), one more of the same app (3) and another app's (4).
    let sheets = [named(drawn(2, 7, 0, 300), "Bank"), named(drawn(3, 7, 0, 600), "Notes"), named(drawn(4, 8, 0, 300), "Mail")]
    func title(_ row: [String: Any], _ list: [[String: Any]]? = nil, over: [CGFloat]? = [300]) -> String? {
        titleOf(row, in: [row] + (list ?? sheets)) { _, _ in
            reads += 1
            return over?.map { CGRect(x: $0, y: 0, width: 90, height: 90) }
        }
    }
    reads = 0
    precondition(title(named(drawn(1, 7, 0, 10), "Notes")) == "Notes" && reads == 0) // It has its own.
    for alert in [drawn(1, 7, 0, 10), named(drawn(1, 7, 0, 10), "")] { // Its title is missing, or empty.
        precondition(title(alert) == "Bank")
        precondition(title(alert, over: nil) == nil && title(alert, over: [300, 600]) == nil) // Nobody can tell.
        precondition(title(alert, over: []) == alert[kCGWindowName as String] as? String) // It is no sheet.
        // Its window has no title either, is not on the screen, or is one of two in the same place.
        for list in [[drawn(2, 7, 0, 300)], [named(drawn(2, 7, 0, 300), "")], [sheets[2]],
                     [drawn(2, 7, 0, 300), named(drawn(3, 7, 0, 300), "Notes")]] {
            precondition(title(alert, list) == nil)
        }
    }
    for (there, keys, left) in [([7, 8], 8, [8]), ([7, 8], 7, [7, 8]), ([7, 8], nil, [7, 8]), ([7, 9], 8, [7, 9]),
                                ([7], 8, [7]), ([], 8, [])] as [([Int], Int?, [Int])] {
        precondition(onlyOne(there, 8, keys: { keys }) { $0 } == left)
    }
    precondition(onlyOne([7, 8], 8, keys: { 8 }) { _ in nil } == [7, 8])
    for (told, plain) in [("Recibo", true), ("Recibo, Private Browsing", false), ("", false)] {
        precondition(surelyNotPrivate("com.apple.Safari", drawn: "Recibo", told: told) == plain)
    }
    for bundle in ["com.google.Chrome", "com.microsoft.edgemac"] {
        for (added, plain) in [(" - Google Chrome", true), (" – Microsoft Edge – Ana", true),
                               (" - Google Chrome (Incognito)", false), (" - Google Chrome（无痕）", false), (" - [InPrivate] - Microsoft Edge", false),
                               (" - Microsoft Edge InPrivate", false), ("", false)] {
            precondition(surelyNotPrivate(bundle, drawn: "Recibo (2)", told: "Recibo (2)" + added) == plain)
        }
        precondition(!surelyNotPrivate(bundle, drawn: "Recibo", told: "„Recibo“ (Inkognito)"))
        let marked = "\u{200F}\u{202B}إيصال\u{202C}\u{200F}"
        precondition(surelyNotPrivate(bundle, drawn: marked, told: "إيصال - Google Chrome"))
        precondition(!surelyNotPrivate(bundle, drawn: marked, told: "إيصال - Google Chrome (التصفح المتخفي)"))
    }
    precondition(!surelyNotPrivate("org.mozilla.firefox", drawn: "Recibo", told: "Recibo"))
    for (bundle, counts) in [("com.apple.finder", true), ("com.apple.dock", false)] {
        let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first
        precondition((personApp(app) != nil) == (counts && app != nil))
    }
    precondition(choose(stacked, 700) == nil && choose([row(0, 7, 0, 100)], 50) == nil)
    let chord: CGEventFlags = [.maskControl, .maskShift]
    var pointing = PointingChord()
    var escape = EscapeSequence()

    precondition(pointing.matches(chord, chord))
    precondition(!pointing.matches([chord, .maskCommand], chord))
    precondition(pointing.begin(0) && !pointing.begin(100 * milliseconds))
    precondition(!pointing.activate(149 * milliseconds))
    precondition(pointing.activate(150 * milliseconds))
    precondition(!pointing.activate(160 * milliseconds) && pointing.reset())
    precondition(pointing.begin(0) && !pointing.activate(799 * milliseconds, after: 800))
    precondition(pointing.activate(800 * milliseconds, after: 800) && pointing.reset())
    precondition(!pointing.reset())
    precondition(pointing.begin(0) && pointing.activate(0, after: 0) && pointing.on)
    pointing.from = CGPoint(x: 100, y: 100)
    precondition(pointing.area(to: CGPoint(x: 110, y: 112)) == nil)
    precondition(pointing.area(to: CGPoint(x: 300, y: 104)) == CGRect(x: 100, y: 94, width: 200, height: 16))
    precondition(pointing.area(to: CGPoint(x: 60, y: 140)) == CGRect(x: 60, y: 100, width: 40, height: 40))
    pointing.finish()
    precondition(!pointing.on && !pointing.activate(900 * milliseconds) && !pointing.reset())
    pointing.aiming = true
    precondition(pointing.on && !pointing.reset() && pointing.on)
    pointing.finish()
    precondition(!pointing.on && pointing.begin(0))
    let guarding = SkybergaGuard(helper: "/usr/bin/true")
    func mouse(_ type: CGEventType, _ x: CGFloat) -> Bool {
        guarding.aim(type, CGEvent(mouseEventSource: nil, mouseType: type,
                                   mouseCursorPosition: CGPoint(x: x, y: -9000), mouseButton: .left)!)
    }
    let esc = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_Escape), keyDown: true)!
    precondition(!mouse(.leftMouseDown, -9000) && !mouse(.leftMouseUp, -9000) && !guarding.aim(.keyDown, esc))
    precondition(guarding.pointing.begin(monotonicNow()))
    precondition(mouse(.leftMouseDown, -9000) && mouse(.leftMouseDragged, -8900) && mouse(.leftMouseUp, -8900))
    precondition(!guarding.pointing.on && !mouse(.leftMouseDown, -9000))
    guarding.pointing.aiming = true
    let oldRaise = PointRaise()
    guarding.pointing.raise = oldRaise
    precondition(guarding.aim(.keyDown, esc) && !guarding.pointing.on)
    precondition(!guarding.aim(.keyDown, esc) && !oldRaise.active)
    guarding.pointing.aiming = true
    let nextRaise = PointRaise()
    guarding.pointing.raise = nextRaise
    precondition(nextRaise.active && guarding.pointing.window == nil)
    guarding.pointing.finish()
    precondition(!nextRaise.active && !oldRaise.active)
    precondition(!escape.press(0, repeated: false))
    precondition(!escape.press(100 * milliseconds, repeated: true))
    precondition(!escape.press(401 * milliseconds, repeated: false))
    precondition(escape.press(801 * milliseconds, repeated: false))
    precondition(executorInput(pid: 40, tag: 123, expectedPid: 40, expectedTag: 123))
    precondition(!executorInput(pid: 0, tag: 123, expectedPid: 40, expectedTag: 123))
    precondition(!executorInput(pid: 40, tag: 124, expectedPid: 40, expectedTag: 123))
    // Very long addresses are answered at once.
    let fill = { (piece: String) in String(repeating: piece, count: 256 * 1024 / piece.utf8.count + 1) }
    let steps = "http://localhost/lab/workspaces/" + fill("a/tree/")
    let escapes = "http://localhost/lab/tree/" + fill("%2F%2F//%41/%2e/a/%2E%2E/")
    for (address, takes) in [(steps, false), (steps + "demo.ipynb", true),
                             (escapes + "x", false), (escapes + "demo.ipynb", true)] {
        let began = monotonicNow()
        precondition(URL(string: address).map(pageTakesExecution) == takes)
        precondition(monotonicNow() - began < 2000 * milliseconds)
    }
    // A note app is proven by Apple's signature, for one run of it.
    func start(_ path: String, _ arguments: [String]) -> (Process, ProcessIdentity?) {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: path)
        process.arguments = arguments
        process.standardInput = Pipe()
        process.standardOutput = Pipe()
        try! process.run()
        return (process, ProcessIdentity.find(process.processIdentifier)?.identity)
    }
    let (apple, sleeping) = start("/bin/sleep", ["60"])
    let live = sleeping!
    let earlier = ProcessIdentity(pid: live.pid, startSeconds: live.startSeconds - 1,
                                  startMicroseconds: live.startMicroseconds)
    precondition(!signedByApple("com.apple.sleep", earlier))
    precondition(signedByApple("com.apple.sleep", live) && signedByApple("com.apple.sleep", live))
    precondition(!signedByApple("com.apple.sleep", earlier))
    precondition(!provenNoteApp("com.apple.sleep", live) && !provenNoteApp("com.apple.TextEdit", live))
    // Another program that declares a note app's identifier, under another signature.
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let copy = folder.appendingPathComponent("TextEdit")
    try! FileManager.default.copyItem(at: Bundle.main.executableURL!, to: copy)
    // It may be over before anything could ask who it is.
    let signing = start("/usr/bin/codesign",
                        ["--force", "--sign", "-", "--identifier", "com.apple.TextEdit", copy.path]).0
    signing.waitUntilExit()
    var refused = false
    if signing.terminationStatus == 0 {
        let (other, claimed) = start(copy.path, ["--probe-surface", "--pages", "x"])
        refused = claimed.map { !provenNoteApp("com.apple.TextEdit", $0) && $0.alive } ?? false
        other.terminate()
    }
    apple.terminate()
    try? FileManager.default.removeItem(at: folder)
    precondition(signing.terminationStatus == 0 && refused)
    print("Skyberga guard self-test passed: exact chord, 150 ms hold, single release, clicks, drag and Escape while pointing, double Escape and event tag.")

    exit(0)
}

if CommandLine.arguments.dropFirst() == ["--take-keys"] { takeKeys() }
guard CommandLine.arguments.count == 2, CommandLine.arguments[1].hasPrefix("/") else { exit(64) }
_ = signal(SIGPIPE, SIG_IGN)
_ = fcntl(STDOUT_FILENO, F_SETFL, O_NONBLOCK)
SkybergaGuard(helper: CommandLine.arguments[1]).run()
