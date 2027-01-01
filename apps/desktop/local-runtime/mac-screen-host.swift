// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Serves this Mac's main display as a conversation's desktop, with no Mac
// account: the viewer reaches it only through the owner's authenticated relay.
//
//   mac-screen-host <socket-path> [--own-permissions]
//   mac-screen-host --pid-input
//
// It speaks the part of RFB 3.8 the relay and both viewers already use, with
// security None, and sends the screen as Open H.264 rectangles (encoding 50).
// Capture and encoding follow Sill (github.com/Saffsanity/sill, Apache-2.0,
// Copyright 2026 Noah Saffer): ScreenCaptureKit at the display's size in
// points, VideoToolbox in real time with no frame reordering, a keyframe at
// least every 4 s, and only the newest frame kept, so a slow link shows the
// present rather than a queue. Unlike Sill it uses H.264, which noVNC in the
// Desktop app also decodes. It encodes a frame when the viewer asks for one,
// or, once a viewer that answers fences enables continuous updates, whenever
// the screen changes: a fence follows each pushed frame, and its answer times
// the round trip. A frame goes out only while the oldest unanswered one is
// younger than the shortest recent round trip plus QUEUED, and the bit rate
// falls when round trips grow, so pushing never builds a queue on a slow link
// either, however far away the viewer is. While the viewer moves the pointer
// it draws the cursor itself (the Cursor pseudo-encoding), so the cursor
// follows the hand with no round trip; otherwise the cursor is in the picture,
// where a viewer that only watches still sees it move.
//
// Needs Screen Recording (capture) and Accessibility (input) for the app that
// launches it, or for this host itself with --own-permissions.

import AppKit
import CoreMedia
import Darwin
import IOKit.pwr_mgt
import ScreenCaptureKit
import VideoToolbox

setvbuf(stdout, nil, _IOLBF, 0)
// A viewer that leaves mid-write must not take the host down with it.
signal(SIGPIPE, SIG_IGN)

func fail(_ message: String, code: Int32 = 1) -> Never {
    fputs("mac-screen-host: \(message)\n", stderr)
    exit(code)
}

let arguments = CommandLine.arguments
if arguments.count == 2 && arguments[1] == "--pid-input" { runPidInput() }
guard arguments.count == 2 || (arguments.count == 3 && arguments[2] == "--own-permissions") else {
    fputs("usage: mac-screen-host <socket-path> [--own-permissions]\n", stderr)
    exit(64)
}
let socketPath = arguments[1]
/// Set in the copy --own-permissions starts: the pid of the Nuphos that started the first one.
let parentKey = "NUPHOS_MAC_SCREEN_PARENT"

@_silgen_name("responsibility_spawnattrs_setdisclaim")
func responsibility_spawnattrs_setdisclaim(_ attrs: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

nonisolated(unsafe) var disclaimedHost: pid_t = 0

/// macOS charges a child's Screen Recording and Accessibility to whoever is
/// responsible for it: under the CLI that is Terminal, or node under launchd.
/// This starts a copy of the host that disclaims that, so the grants are the
/// host's own, then passes SIGTERM on to it and exits as it does.
func runDisclaimed() -> Never {
    var attrs: posix_spawnattr_t?
    posix_spawnattr_init(&attrs)
    guard responsibility_spawnattrs_setdisclaim(&attrs, 1) == 0 else { fail("could not take its own permissions") }
    let path = Bundle.main.executablePath ?? arguments[0]
    var environment = ProcessInfo.processInfo.environment
    environment[parentKey] = String(getppid())
    let argv: [UnsafeMutablePointer<CChar>?] = [strdup(path), strdup(socketPath), nil]
    let envp: [UnsafeMutablePointer<CChar>?] = environment.map { strdup("\($0.key)=\($0.value)") } + [nil]
    var pid: pid_t = 0
    let error = posix_spawn(&pid, path, nil, &attrs, argv, envp)
    guard error == 0 else { fail("could not start: \(String(cString: strerror(error)))") }
    disclaimedHost = pid
    signal(SIGTERM) { _ in kill(disclaimedHost, SIGTERM) }
    var status: Int32 = 0
    while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
    // Exited normally: its code; killed by a signal: a failure.
    exit(status & 0x7f == 0 ? (status >> 8) & 0xff : 1)
}
if arguments.count == 3 { runDisclaimed() }

// Nuphos started this host; only Nuphos may connect, and the host goes when Nuphos does.
let parent = ProcessInfo.processInfo.environment[parentKey].flatMap { pid_t($0) } ?? getppid()
let parentGone = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .main)
parentGone.setEventHandler { leave() }
parentGone.resume()
// Nuphos stops the host with SIGTERM (phone control switched off, the app quitting).
signal(SIGTERM, SIG_IGN)
let terminated = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
terminated.setEventHandler { leave() }
terminated.resume()

/// Every window a viewer fitted, so the host puts them back however it ends.
let fittedLock = NSLock()
nonisolated(unsafe) var fittedWindows: [ObjectIdentifier: FittedWindow] = [:]

func leave(_ code: Int32 = 0) -> Never {
    fittedLock.lock()
    let windows = fittedWindows.values
    fittedLock.unlock()
    for window in windows { window.restore() }
    exit(code)
}
// Nuphos went before the watch above began.
if kill(parent, 0) != 0 { exit(0) }

let permissionHolder = ProcessInfo.processInfo.environment[parentKey] == nil ? "Mexerica" : "mac-screen-host"
if !CGPreflightScreenCaptureAccess() {
    _ = CGRequestScreenCaptureAccess()
    if !CGPreflightScreenCaptureAccess() {
        fail("Allow Screen Recording for \(permissionHolder) in System Settings > Privacy & Security > Screen & System Audio Recording.", code: 20)
    }
}
// Without it macOS drops every event the viewer sends, silently: a screen nobody can use.
if !AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) {
    fail("Allow Accessibility under System Settings > Privacy & Security.", code: 21)
}

// MARK: - Socket

nonisolated final class Connection: @unchecked Sendable {
    let fd: Int32
    private let writes = DispatchQueue(label: "mac-screen-host.write")
    /// Set on the write queue, so nothing is written to the fd once it may belong to another viewer.
    private var closed = false

    init(fd: Int32) { self.fd = fd }

    func read(_ count: Int) -> [UInt8]? {
        var out = [UInt8](repeating: 0, count: count)
        var got = 0
        while got < count {
            let n = out.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress! + got, count - got) }
            if n <= 0 { return nil }
            got += n
        }
        return out
    }

    func send(_ bytes: [UInt8]) {
        writes.async { [self] in
            guard !closed else { return }
            var sent = 0
            while sent < bytes.count {
                let n = bytes.withUnsafeBytes { Darwin.write(fd, $0.baseAddress! + sent, bytes.count - sent) }
                if n <= 0 { return }
                sent += n
            }
        }
    }

    /// Ends the `read` waiting for the viewer, whose thread then closes the connection.
    func hangUp() {
        writes.async { [self] in
            guard !closed else { return }
            shutdown(fd, SHUT_RDWR)
        }
    }

    func close() {
        writes.async { [self] in
            guard !closed else { return }
            closed = true
            Darwin.close(fd)
        }
    }
}

func be16(_ v: Int) -> [UInt8] { [UInt8(v >> 8 & 0xFF), UInt8(v & 0xFF)] }
func be32(_ v: Int) -> [UInt8] { [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: v >> $0) } }

// MARK: - Encoder

/// H.264 in real time with Sill's settings. Each frame comes back as Annex B,
/// with the parameter sets in front of every keyframe.
nonisolated final class Encoder: @unchecked Sendable {
    private let session: VTCompressionSession

    /// Bits a second for RFB QualityLevel 0 to 9, the most the bit rate climbs to; a viewer that sets none gets level 6, noVNC's own default.
    static let bitrates = [500_000, 1_000_000, 1_500_000, 2_000_000, 3_000_000, 4_000_000, 6_000_000, 8_000_000, 10_000_000, 12_000_000]

    init(width: Int, height: Int, bitrate: Int) {
        var made: VTCompressionSession?
        func create(_ specification: CFDictionary?) -> OSStatus {
            VTCompressionSessionCreate(
                allocator: nil, width: Int32(width), height: Int32(height), codecType: kCMVideoCodecType_H264,
                encoderSpecification: specification, imageBufferAttributes: nil, compressedDataAllocator: nil,
                outputCallback: nil, refcon: nil, compressionSessionOut: &made)
        }
        // Low-latency rate control: no frame is held back, and each frame keeps to the bit rate.
        var status = create([kVTVideoEncoderSpecification_EnableLowLatencyRateControl: true] as CFDictionary)
        if status != noErr {
            fputs("mac-screen-host: no low-latency H.264 encoder (\(status)), using the standard one\n", stderr)
            status = create(nil)
        }
        guard status == noErr, let made else { fail("no H.264 encoder (\(status))") }
        session = made
        func set(_ key: CFString, _ value: CFTypeRef) { VTSessionSetProperty(made, key: key, value: value) }
        set(kVTCompressionPropertyKey_RealTime, kCFBooleanTrue)
        set(kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_High_AutoLevel)
        set(kVTCompressionPropertyKey_AllowFrameReordering, kCFBooleanFalse)
        set(kVTCompressionPropertyKey_MaxKeyFrameInterval, 120 as CFNumber)
        set(kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, 4 as CFNumber)
        set(kVTCompressionPropertyKey_ExpectedFrameRate, 30 as CFNumber)
        self.bitrate(bitrate)
        VTCompressionSessionPrepareToEncodeFrames(made)
    }

    /// Bits a second, taken from the next frame on.
    func bitrate(_ rate: Int) {
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_AverageBitRate, value: rate as CFNumber)
        VTSessionSetProperty(session, key: kVTCompressionPropertyKey_DataRateLimits, value: [rate / 8 * 2, 1] as CFArray)
    }

    /// The last reference to an encoder often goes in its own output callback: a viewer that left
    /// while a frame was in flight. Invalidating the session there frees what VideoToolbox is still
    /// emitting from, and the host crashed for every viewer (#6876). So the session ends here instead,
    /// once its frames are out, which also answers every encode still waiting for its frame.
    private static let teardown = DispatchQueue(label: "mac-screen-host.encoder-teardown")

    deinit {
        // Only the teardown queue touches it from here on.
        nonisolated(unsafe) let session = session
        Self.teardown.async {
            VTCompressionSessionCompleteFrames(session, untilPresentationTimeStamp: .invalid)
            VTCompressionSessionInvalidate(session)
        }
    }

    func encode(_ image: CVPixelBuffer, at time: CMTime, keyframe: Bool, done: @escaping @Sendable ([UInt8]?) -> Void) {
        let options = keyframe ? [kVTEncodeFrameOptionKey_ForceKeyFrame: true] as CFDictionary : nil
        let status = VTCompressionSessionEncodeFrame(
            session, imageBuffer: image, presentationTimeStamp: time, duration: .invalid,
            frameProperties: options, infoFlagsOut: nil
        ) { status, _, sample in
            guard status == noErr, let sample else { return done(nil) }
            done(Self.annexB(sample))
        }
        if status != noErr { done(nil) }
    }

    private static func annexB(_ sample: CMSampleBuffer) -> [UInt8]? {
        guard let block = CMSampleBufferGetDataBuffer(sample) else { return nil }
        let start: [UInt8] = [0, 0, 0, 1]
        var out: [UInt8] = []
        let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
        let keyframe = attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true
        if keyframe, let format = CMSampleBufferGetFormatDescription(sample) {
            var count = 0
            CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: 0, parameterSetPointerOut: nil,
                                                               parameterSetSizeOut: nil, parameterSetCountOut: &count, nalUnitHeaderLengthOut: nil)
            for index in 0..<count {
                var pointer: UnsafePointer<UInt8>?
                var size = 0
                if CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: index, parameterSetPointerOut: &pointer,
                                                                      parameterSetSizeOut: &size, parameterSetCountOut: nil,
                                                                      nalUnitHeaderLengthOut: nil) == noErr, let pointer {
                    out += start + declaringNoReordering(Array(UnsafeBufferPointer(start: pointer, count: size)))
                }
            }
        }
        var length = 0
        var data: UnsafeMutablePointer<CChar>?
        guard CMBlockBufferGetDataPointer(block, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &length, dataPointerOut: &data) == noErr,
              let data else { return nil }
        let bytes = UnsafeRawPointer(data).assumingMemoryBound(to: UInt8.self)
        // The encoder writes 4-byte big-endian lengths before each unit; Annex B wants start codes.
        var offset = 0
        while offset + 4 <= length {
            let size = Int(bytes[offset]) << 24 | Int(bytes[offset + 1]) << 16 | Int(bytes[offset + 2]) << 8 | Int(bytes[offset + 3])
            offset += 4
            guard size > 0, offset + size <= length else { break }
            out += start + Array(UnsafeBufferPointer(start: bytes + offset, count: size))
            offset += size
        }
        return out
    }
}

/// The SPS among a keyframe's parameter sets, saying that frames are never
/// reordered, which the encoder already guarantees (AllowFrameReordering is
/// off) but does not write down. Without it a Mac's hardware decoder, the
/// Desktop viewer's in Chromium, keeps every frame until its buffer fills,
/// while noVNC waits for each frame before asking for the next: the viewer
/// never shows one (#2954). Adds the VUI's bitstream_restriction with
/// max_num_reorder_frames 0. Any other unit, or an SPS laid out otherwise, is
/// returned as it is.
func declaringNoReordering(_ unit: [UInt8]) -> [UInt8] {
    struct Unreadable: Error {}
    guard unit.first.map({ $0 & 0x1F == 7 }) == true else { return unit }
    // The payload without its emulation prevention bytes.
    var raw: [UInt8] = []
    var zeros = 0
    for byte in unit.dropFirst() {
        if zeros >= 2, byte == 3 { zeros = 0; continue }
        raw.append(byte)
        zeros = byte == 0 ? zeros + 1 : 0
    }
    var at = 0
    func bits(_ count: Int) throws -> Int {
        var value = 0
        for _ in 0..<count {
            guard at < raw.count * 8 else { throw Unreadable() }
            value = value << 1 | Int(raw[at >> 3] >> (7 - UInt8(at & 7)) & 1)
            at += 1
        }
        return value
    }
    func golomb() throws -> Int {
        var length = 0
        while try bits(1) == 0 {
            length += 1
            if length > 31 { throw Unreadable() }
        }
        return (1 << length) - 1 + (try bits(length))
    }
    // H.264 7.3.2.1.1 and E.1.1, up to the flag this sets.
    let restriction: Int
    let references: Int
    do {
        let profile = try bits(8)
        _ = try bits(16)  // constraint flags and level
        _ = try golomb()  // seq_parameter_set_id
        if [100, 110, 122, 244, 44, 83, 86, 118, 128].contains(profile) {
            if try golomb() == 3 { _ = try bits(1) }  // chroma format
            _ = try golomb(); _ = try golomb(); _ = try bits(1)  // bit depths, transform bypass
            guard try bits(1) == 0 else { return unit }  // scaling matrices
        }
        _ = try golomb()  // log2_max_frame_num
        // pic_order_cnt_type 2 already means display order is decode order.
        guard try golomb() == 0 else { return unit }
        _ = try golomb()  // log2_max_pic_order_cnt_lsb
        references = try golomb()
        _ = try bits(1); _ = try golomb(); _ = try golomb()  // gaps, width, height
        if try bits(1) == 0 { _ = try bits(1) }  // frame_mbs_only
        _ = try bits(1)  // direct_8x8_inference
        if try bits(1) == 1 { for _ in 0..<4 { _ = try golomb() } }  // cropping
        guard try bits(1) == 1 else { return unit }  // VUI
        if try bits(1) == 1, try bits(8) == 255 { _ = try bits(32) }  // aspect ratio
        if try bits(1) == 1 { _ = try bits(1) }  // overscan
        if try bits(1) == 1 { _ = try bits(4); if try bits(1) == 1 { _ = try bits(24) } }  // video signal
        if try bits(1) == 1 { _ = try golomb(); _ = try golomb() }  // chroma location
        if try bits(1) == 1 { _ = try bits(32); _ = try bits(32); _ = try bits(1) }  // timing
        guard try bits(2) == 0 else { return unit }  // HRD parameters
        _ = try bits(1)  // pic_struct_present
        restriction = at
        guard try bits(1) == 0 else { return unit }  // restricted already
    } catch {
        return unit
    }
    var out = (0..<restriction).map { Int(raw[$0 >> 3] >> (7 - UInt8($0 & 7)) & 1) }
    func put(_ value: Int, _ count: Int) { for shift in (0..<count).reversed() { out.append(value >> shift & 1) } }
    func putGolomb(_ value: Int) {
        let length = Int.bitWidth - (value + 1).leadingZeroBitCount
        put(0, length - 1)
        put(value + 1, length)
    }
    // The flag; motion vectors may cross picture edges; no byte, bit or vector
    // limits (the defaults); no reordering; a buffer of the reference frames.
    put(0b11, 2)
    for value in [2, 1, 15, 15, 0, references] { putGolomb(value) }
    put(1, 1)  // rbsp_stop_one_bit
    while out.count % 8 != 0 { out.append(0) }
    var result = [unit[0]]
    zeros = 0
    for start in stride(from: 0, to: out.count, by: 8) {
        let byte = UInt8(out[start..<start + 8].reduce(0) { $0 << 1 | $1 })
        if zeros >= 2, byte <= 3 { result.append(3); zeros = 0 }
        result.append(byte)
        zeros = byte == 0 ? zeros + 1 : 0
    }
    return result
}

// MARK: - Input

private enum KeyboardDestination {
    case global
    case process(pid_t)

    func deliver(_ event: CGEvent, via post: (CGEvent, pid_t?) -> Void = { event, pid in
        if let pid { event.postToPid(pid) } else { event.post(tap: .cghidEventTap) }
    }) {
        switch self {
        case .global: post(event, nil)
        case .process(let pid): post(event, pid)
        }
    }
}

/// RFB pointer and key events as the Mac's own: clicks counted the way the
/// system counts them, the wheel as pixel scrolls, and text as Unicode so any
/// script types, whatever the keyboard layout.
nonisolated final class Input: @unchecked Sendable {
    private var buttons: UInt8 = 0
    private var point = CGPoint.zero
    private var flags: CGEventFlags = []
    private var lastDown: (time: TimeInterval, point: CGPoint, count: Int64) = (0, .zero, 0)
    private let source = CGEventSource(stateID: .hidSystemState)
    /// Where the picture's top-left is on the Mac: the display's, or the fitted window's.
    var origin: () -> CGPoint = { .zero }

    func pointer(mask: UInt8, x: Int, y: Int) {
        let origin = origin()
        point = CGPoint(x: origin.x + CGFloat(x), y: origin.y + CGFloat(y))
        let changed = mask ^ buttons
        for (bit, down, up, button) in [(UInt8(1), CGEventType.leftMouseDown, CGEventType.leftMouseUp, CGMouseButton.left),
                                        (4, .rightMouseDown, .rightMouseUp, .right)] where changed & bit != 0 {
            let pressed = mask & bit != 0
            if pressed {
                let now = ProcessInfo.processInfo.systemUptime
                let near = hypot(point.x - lastDown.point.x, point.y - lastDown.point.y) < 12
                lastDown = (now, point, now - lastDown.time < 0.35 && near ? lastDown.count + 1 : 1)
            }
            let event = CGEvent(mouseEventSource: source, mouseType: pressed ? down : up, mouseCursorPosition: point, mouseButton: button)
            event?.setIntegerValueField(.mouseEventClickState, value: lastDown.count)
            event?.flags = flags
            event?.post(tap: .cghidEventTap)
        }
        for (bit, dy, dx) in [(UInt8(8), Int32(24), Int32(0)), (16, -24, 0), (32, 0, 24), (64, 0, -24)]
        where mask & bit != 0 && buttons & bit == 0 {
            CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0)?.post(tap: .cghidEventTap)
        }
        if changed & 5 == 0 {
            let type: CGEventType = mask & 1 != 0 ? .leftMouseDragged : mask & 4 != 0 ? .rightMouseDragged : .mouseMoved
            let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: mask & 4 != 0 ? .right : .left)
            event?.flags = flags
            event?.post(tap: .cghidEventTap)
        }
        buttons = mask & 0x07
    }

    private static let modifiers: [UInt32: (CGEventFlags, CGKeyCode)] = [
        0xFFE1: (.maskShift, 56), 0xFFE2: (.maskShift, 60), 0xFFE3: (.maskControl, 59), 0xFFE4: (.maskControl, 62),
        0xFFE9: (.maskAlternate, 58), 0xFFEA: (.maskAlternate, 61), 0xFFE7: (.maskCommand, 55), 0xFFE8: (.maskCommand, 54),
        0xFFEB: (.maskCommand, 55), 0xFFEC: (.maskCommand, 54),
    ]

    private static let keys: [UInt32: CGKeyCode] = [
        0xFF0D: 36, 0xFF09: 48, 0xFF08: 51, 0xFF1B: 53, 0xFFFF: 117, 0xFF51: 123, 0xFF53: 124, 0xFF54: 125, 0xFF52: 126,
        0xFF50: 115, 0xFF57: 119, 0xFF55: 116, 0xFF56: 121, 0x20: 49,
        0xFFBE: 122, 0xFFBF: 120, 0xFFC0: 99, 0xFFC1: 118, 0xFFC2: 96, 0xFFC3: 97, 0xFFC4: 98, 0xFFC5: 100,
        0xFFC6: 101, 0xFFC7: 109, 0xFFC8: 103, 0xFFC9: 111,
    ]

    /// US-layout key codes, for characters typed with ⌘, ⌃ or ⌥ held: shortcuts follow key positions.
    private static let ansi: [Character: CGKeyCode] = {
        var map: [Character: CGKeyCode] = [:]
        let codes: [(String, [CGKeyCode])] = [
            ("asdfhgzxcv", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), ("bqweryt", [11, 12, 13, 14, 15, 16, 17]),
            ("123465", [18, 19, 20, 21, 22, 23]), ("=97-80]ou[ip", [24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]),
            ("lj'k;\\,/nm.`", [37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 50]),
        ]
        for (characters, keyCodes) in codes { for (c, k) in zip(characters, keyCodes) { map[c] = k } }
        return map
    }()

    static func pidKeyCode(_ key: String) -> CGKeyCode? {
        let aliases: [String: UInt32] = [
            "enter": 0xFF0D, "tab": 0xFF09, "backspace": 0xFF08, "escape": 0xFF1B, "delete": 0xFFFF,
            "arrowleft": 0xFF51, "arrowright": 0xFF53, "arrowdown": 0xFF54, "arrowup": 0xFF52,
            "home": 0xFF50, "end": 0xFF57, "pageup": 0xFF55, "pagedown": 0xFF56, "space": 0x20,
        ]
        let normalized = key.lowercased()
        if let alias = aliases[normalized] { return keys[alias] }
        if normalized.hasPrefix("f"), let index = UInt32(normalized.dropFirst()), (1...12).contains(index) {
            return keys[0xFFBD + index]
        }
        guard normalized.count == 1, let character = normalized.first else { return nil }
        return ansi[character]
    }

    func key(_ keysym: UInt32, down: Bool) {
        if let (flag, code) = Self.modifiers[keysym] {
            if down { flags.insert(flag) } else { flags.remove(flag) }
            let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
            event?.type = .flagsChanged
            event?.flags = flags
            if let event { KeyboardDestination.global.deliver(event) }
            return
        }
        if let code = Self.keys[keysym] { return post(code, down) }
        let scalar = keysym >= 0x0100_0000 ? keysym - 0x0100_0000 : keysym
        guard let unicode = Unicode.Scalar(scalar) else { return }
        let character = Character(unicode)
        if !flags.isDisjoint(with: [.maskCommand, .maskControl, .maskAlternate]),
           let code = Self.ansi[Character(character.lowercased())] {
            return post(code, down)
        }
        guard down else { return }
        // Typed text goes as the characters themselves, so it does not depend on the Mac's layout.
        let units = Array(String(character).utf16)
        for pressed in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: pressed)
            event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            if let event { KeyboardDestination.global.deliver(event) }
        }
    }

    private func post(_ code: CGKeyCode, _ down: Bool) {
        let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
        event?.flags = flags
        if let event { KeyboardDestination.global.deliver(event) }
    }
}

// MARK: - A fitted window

/// The frontmost app's focused window, resized through Accessibility (public API, as Sill's
/// WindowSizer does) to the size a viewer's pane asks for, and put back where it was afterwards.
nonisolated final class FittedWindow: @unchecked Sendable {
    let element: AXUIElement
    let pid: pid_t
    let before: CGRect

    private init(element: AXUIElement, pid: pid_t, before: CGRect) {
        self.element = element
        self.pid = pid
        self.before = before
    }

    /// The frontmost app's window at `size` points, kept on `display`; nil when there is none or
    /// Accessibility is off. An app may keep a size of its own; `frame` says what it took.
    static func fit(_ size: CGSize, on display: CGRect, keeping old: FittedWindow?) -> FittedWindow? {
        guard AXIsProcessTrusted(), let app = NSWorkspace.shared.frontmostApplication,
              app.processIdentifier != getpid(), app.processIdentifier != parent else { return old }
        let pid = app.processIdentifier
        let axApp = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(axApp, 1)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(axApp, kAXFocusedWindowAttribute as CFString, &value) == .success
                || AXUIElementCopyAttributeValue(axApp, kAXMainWindowAttribute as CFString, &value) == .success,
              let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return old }
        let element = value as! AXUIElement
        AXUIElementSetMessagingTimeout(element, 1)
        // The same window keeps the frame it had before the first fit.
        let same = old.map { CFEqual($0.element, element) } ?? false
        if !same { old?.restore() }
        guard let current = frame(of: element) else { return nil }
        let window = FittedWindow(element: element, pid: pid, before: same ? old!.before : current)
        // Top-left stays, unless the new size would hang off the display.
        var origin = current.origin
        origin.x = max(display.minX, min(origin.x, display.maxX - size.width))
        origin.y = max(display.minY + 25, min(origin.y, display.maxY - size.height))
        window.set(CGRect(origin: origin, size: size))
        return window
    }

    var frame: CGRect? { Self.frame(of: element) }

    func restore() { set(before) }

    private func set(_ rect: CGRect) {
        var origin = rect.origin, size = rect.size
        if let position = AXValueCreate(.cgPoint, &origin) { AXUIElementSetAttributeValue(element, kAXPositionAttribute as CFString, position) }
        if let value = AXValueCreate(.cgSize, &size) { AXUIElementSetAttributeValue(element, kAXSizeAttribute as CFString, value) }
    }

    private static func frame(of element: AXUIElement) -> CGRect? {
        var position: CFTypeRef?, size: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXPositionAttribute as CFString, &position) == .success,
              AXUIElementCopyAttributeValue(element, kAXSizeAttribute as CFString, &size) == .success,
              let position, let size else { return nil }
        var origin = CGPoint.zero, extent = CGSize.zero
        AXValueGetValue(position as! AXValue, .cgPoint, &origin)
        AXValueGetValue(size as! AXValue, .cgSize, &extent)
        return CGRect(origin: origin, size: extent)
    }

    /// The capture's window for this one: the app's on-screen window whose frame is nearest.
    func captureWindow() -> SCWindow? {
        let done = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var windows: [SCWindow] = []
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { content, _ in
            windows = content?.windows ?? []
            done.signal()
        }
        done.wait()
        guard let frame else { return nil }
        return windows
            .filter { $0.owningApplication?.processID == pid && $0.windowLayer == 0 }
            .min { abs($0.frame.minX - frame.minX) + abs($0.frame.minY - frame.minY) < abs($1.frame.minX - frame.minX) + abs($1.frame.minY - frame.minY) }
    }
}

// MARK: - One viewer

/// MEXERICA_SCREEN_CLASSIC=1, read once: the bit rate stays where the viewer's quality puts it and the cursor stays
/// in the picture, as before the adaptive window and the viewer-drawn cursor.
let classicScreen = ProcessInfo.processInfo.environment["MEXERICA_SCREEN_CLASSIC"] == "1"

/// The shortest round trip in the last 10 to 20 seconds: the link with nothing queued on it,
/// learned again when the route changes or after 20 quiet seconds.
struct Shortest {
    private var current = Double.infinity, previous = Double.infinity, since: TimeInterval = 0

    var value: TimeInterval? { min(current, previous).isFinite ? min(current, previous) : nil }

    mutating func add(_ trip: TimeInterval, at now: TimeInterval) {
        if now - since > 10 { (previous, current, since) = (now - since > 20 ? .infinity : current, .infinity, now) }
        current = min(current, trip)
    }
}

/// A FramebufferUpdate with one Cursor pseudo-encoding rectangle: colours in the pixel format the
/// handshake declared (blue, green, red, unused), then a bit mask of the pixels that are drawn.
func cursorUpdate(hotspot: (x: Int, y: Int), width: Int, height: Int, pixels: [UInt8], mask: [UInt8]) -> [UInt8] {
    [0, 0] + be16(1) + be16(hotspot.x) + be16(hotspot.y) + be16(width) + be16(height) + be32(-239) + pixels + mask
}

/// The Mac's cursor as it looks now, at its size in points, as the picture is.
func currentCursor() -> [UInt8]? {
    guard let cursor = NSCursor.currentSystem else { return nil }
    let w = Int(cursor.image.size.width.rounded(.up)), h = Int(cursor.image.size.height.rounded(.up))
    guard (1...256).contains(w), (1...256).contains(h),
          let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
                                        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: w * 4, bitsPerPixel: 32),
          let context = NSGraphicsContext(bitmapImageRep: bitmap), let data = bitmap.bitmapData else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    cursor.image.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
    NSGraphicsContext.restoreGraphicsState()
    let row = (w + 7) / 8
    var pixels: [UInt8] = [], mask = [UInt8](repeating: 0, count: row * h)
    pixels.reserveCapacity(w * h * 4)
    for y in 0..<h {
        for x in 0..<w {
            let rgba = data + (y * w + x) * 4
            pixels += [rgba[2], rgba[1], rgba[0], 0]
            if rgba[3] > 127 { mask[y * row + x / 8] |= 0x80 >> UInt8(x & 7) }
        }
    }
    let hotspot = (x: min(Int(cursor.hotSpot.x), w - 1), y: min(Int(cursor.hotSpot.y), h - 1))
    return cursorUpdate(hotspot: hotspot, width: w, height: h, pixels: pixels, mask: mask)
}

nonisolated final class Viewer: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let connection: Connection
    private let display: SCDisplay
    private var width: Int
    private var height: Int
    /// Set while a window, not the whole display, is shown.
    private var fitted: FittedWindow?
    /// The next update starts with the picture's new size.
    private var resized = false
    private let lock = NSLock()
    private let input = Input()
    private var encoder: Encoder?
    private var stream: SCStream?
    private var latest: (image: CVPixelBuffer, time: CMTime)?
    private var fresh = false
    private var wanted = false
    private var keyframe = true
    private var encoding = false
    /// The viewer answers fences, so it was offered continuous updates.
    private var fenced = false
    /// It enabled them: frames are pushed as the screen changes.
    private var continuous = false
    /// When each pushed frame went out, and whether it was a keyframe, oldest first: the viewer
    /// answers their fences in order.
    private var unanswered: [(sent: TimeInterval, key: Bool)] = []
    private var shortest = Shortest()
    /// The most a pushed frame may wait in queues on the way, beyond the shortest round trip.
    private static let QUEUED = 0.1
    private static let LOWEST = 1_000_000
    /// The most the bit rate climbs to, from the viewer's QualityLevel: over WebRTC, what the link has room for.
    private var highest = Encoder.bitrates[6]
    private var bitrate = Encoder.bitrates[6]
    private var lastCut: TimeInterval = 0
    /// The viewer can draw the cursor itself (it asked for the Cursor pseudo-encoding).
    private var drawsCursor = false
    /// When the viewer last pointed, while it draws the cursor; nil while the cursor is in the picture.
    private var pointing: TimeInterval?
    /// Keeps the viewer's cursor in the Mac's shape while it draws it.
    private var cursorWatch: DispatchSourceTimer?
    private let queue = DispatchQueue(label: "mac-screen-host.capture")

    init(connection: Connection, display: SCDisplay) {
        self.connection = connection
        self.display = display
        width = display.width & ~1
        height = display.height & ~1
        super.init()
        let displayOrigin = CGDisplayBounds(display.displayID).origin
        input.origin = { [weak self] in self?.fittedOrigin() ?? displayOrigin }
    }

    private func fittedOrigin() -> CGPoint? {
        lock.lock()
        let window = fitted
        lock.unlock()
        return window?.frame?.origin
    }

    func run() {
        guard handshake() else { return finish() }
        startCapture()
        while let type = connection.read(1)?.first {
            switch type {
            case 0: guard connection.read(19) != nil else { return finish() }
            case 2:
                guard let head = connection.read(3), let list = connection.read((Int(head[1]) << 8 | Int(head[2])) * 4) else { return finish() }
                let encodings = stride(from: 0, to: list.count, by: 4).map { at in
                    Int32(bitPattern: list[at..<at + 4].reduce(0) { $0 << 8 | UInt32($1) })
                }
                let level = encodings.last(where: { (-32 ... -23).contains($0) })
                lock.lock()
                // The bit rate starts again there: a viewer that answers no fences, as over WebRTC, has no other way up.
                if let level { highest = Encoder.bitrates[Int(level + 32)]; bitrate = highest }
                let (retune, rate) = (level == nil ? nil : encoder, bitrate)
                // Fence and ContinuousUpdates: EndOfContinuousUpdates, once, says the viewer may enable them.
                let offer = !fenced && encodings.contains(-312) && encodings.contains(-313)
                if offer { fenced = true }
                drawsCursor = !classicScreen && encodings.contains(-239)
                lock.unlock()
                // Not under the lock: setting it waits on the encoder, whose output takes the lock.
                retune?.bitrate(rate)
                if offer { connection.send([150]) }
            case 150:
                guard let enable = connection.read(9) else { return finish() }
                lock.lock()
                continuous = fenced && enable[0] != 0
                if !continuous { unanswered = [] }
                let stopped = !continuous
                lock.unlock()
                if stopped { connection.send([150]) }
                pump()
            case 248:
                guard let head = connection.read(8), let payload = connection.read(Int(head[7])) else { return finish() }
                let flags = UInt32(head[3]) << 24 | UInt32(head[4]) << 16 | UInt32(head[5]) << 8 | UInt32(head[6])
                if flags & 1 << 31 != 0 {
                    // Messages are handled in order, so blocking before and after holds already.
                    connection.send([248, 0, 0, 0] + be32(Int(flags & 3)) + [head[7]] + payload)
                } else {
                    lock.lock()
                    let rate = unanswered.isEmpty ? nil : answered(unanswered.removeFirst())
                    let encoder = encoder
                    lock.unlock()
                    // Not under the lock: setting it waits on the encoder, whose output takes the lock.
                    if let rate { encoder?.bitrate(rate) }
                    pump()
                }
            case 3:
                guard let request = connection.read(9) else { return finish() }
                lock.lock()
                wanted = true
                if request[0] == 0 { keyframe = true; fresh = latest != nil }
                lock.unlock()
                pump()
            case 4:
                guard let event = connection.read(7) else { return finish() }
                input.key(UInt32(event[3]) << 24 | UInt32(event[4]) << 16 | UInt32(event[5]) << 8 | UInt32(event[6]), down: event[0] != 0)
            case 5:
                guard let event = connection.read(5) else { return finish() }
                lock.lock()
                let handing = drawsCursor && pointing == nil
                if drawsCursor { pointing = ProcessInfo.processInfo.systemUptime }
                lock.unlock()
                if handing { handCursor() }
                input.pointer(mask: event[0], x: Int(event[1]) << 8 | Int(event[2]), y: Int(event[3]) << 8 | Int(event[4]))
            case 251:
                // SetDesktopSize: screen 1 at w×h fits the frontmost window to it; anything else shows the display.
                guard let head = connection.read(7) else { return finish() }
                let count = Int(head[5])
                guard count <= 16, let screens = connection.read(count * 16) else { return finish() }
                let w = Int(head[1]) << 8 | Int(head[2]), h = Int(head[3]) << 8 | Int(head[4])
                let id = count > 0 ? Int(screens[0]) << 24 | Int(screens[1]) << 16 | Int(screens[2]) << 8 | Int(screens[3]) : 0
                show(window: id == 1 && w >= 64 && h >= 64 ? CGSize(width: w, height: h) : nil)
            case 6:
                guard let head = connection.read(7) else { return finish() }
                let length = Int(head[3]) << 24 | Int(head[4]) << 16 | Int(head[5]) << 8 | Int(head[6])
                guard length < 1 << 20, connection.read(length) != nil else { return finish() }
            default:
                return finish()
            }
        }
        finish()
    }

    private func handshake() -> Bool {
        connection.send(Array("RFB 003.008\n".utf8))
        guard connection.read(12) != nil else { return false }
        connection.send([1, 1])
        guard connection.read(1) == [1] else { return false }
        connection.send(be32(0))
        guard connection.read(1) != nil else { return false }
        // The name tells a Nuphos viewer it can ask for one window fitted to its pane (SetDesktopSize).
        let name = Array("Nuphos Mac".utf8)
        connection.send(be16(width) + be16(height) + [32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0] + be32(name.count) + name)
        return true
    }

    /// Called with the lock held.
    private func configuration() -> SCStreamConfiguration {
        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.queueDepth = 5
        config.showsCursor = pointing == nil
        config.colorSpaceName = CGColorSpace.sRGB
        return config
    }

    private func startCapture(window: SCWindow? = nil) {
        lock.lock()
        let config = configuration()
        lock.unlock()
        let filter = window.map { SCContentFilter(desktopIndependentWindow: $0) } ?? SCContentFilter(display: display, excludingWindows: [])
        nonisolated(unsafe) let stream = SCStream(filter: filter, configuration: config, delegate: self)
        do {
            try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        } catch {
            fputs("mac-screen-host: capture output failed: \(error)\n", stderr)
            return connection.hangUp()
        }
        lock.lock()
        self.stream = stream
        encoder = Encoder(width: width, height: height, bitrate: bitrate)
        latest = nil
        keyframe = true
        lock.unlock()
        stream.startCapture { [weak self] error in
            if let error { self?.stream(stream, didStopWithError: error) }
        }
    }

    /// The capture did not start, or macOS stopped it: no picture comes any more, so the viewer is
    /// let go and connects again, instead of keeping the last one (#7873).
    func stream(_ stream: SCStream, didStopWithError error: any Error) {
        fputs("mac-screen-host: capture failed: \(error)\n", stderr)
        // Stop Sharing, on this Mac: over for every viewer. The code tells Nuphos not to start again
        // for one that only reconnects (startHost in mac-screen.ts).
        if (error as? SCStreamError)?.code == .userStopped { leave(3) }
        lock.lock()
        let current = stream === self.stream
        lock.unlock()
        if current { connection.hangUp() }
    }

    /// One window fitted to `size` points, or with nil the whole display; the stream restarts at the
    /// new size, which the next update announces.
    private func show(window size: CGSize?) {
        let bounds = CGDisplayBounds(display.displayID)
        var window: SCWindow?
        lock.lock()
        let old = fitted
        lock.unlock()
        var next: FittedWindow?
        if let size {
            next = FittedWindow.fit(size, on: bounds, keeping: old)
            usleep(150_000) // The app takes its new size.
            window = next?.captureWindow()
            if window == nil { next = nil }
        }
        if next == nil { old?.restore() }
        let frame = window.map(\.frame) ?? bounds
        fittedLock.lock()
        fittedWindows[ObjectIdentifier(self)] = next
        fittedLock.unlock()
        lock.lock()
        let replaced = stream
        stream = nil
        fitted = next
        width = max(Int(frame.width.rounded()) & ~1, 2)
        height = max(Int(frame.height.rounded()) & ~1, 2)
        resized = true
        lock.unlock()
        replaced?.stopCapture { _ in }
        startCapture(window: window)
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let image = CMSampleBufferGetImageBuffer(sample),
              let info = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let status = (info.first?[.status] as? Int).flatMap(SCFrameStatus.init(rawValue:)), status == .complete else { return }
        lock.lock()
        guard stream === self.stream else { return lock.unlock() }
        latest = (image, CMSampleBufferGetPresentationTimeStamp(sample))
        fresh = true
        lock.unlock()
        pump()
    }

    /// The viewer pointed for the first time in a while: the cursor leaves the picture and the
    /// viewer draws it, in the Mac's shape, until it has not pointed for 3 s and the cursor goes
    /// back into the picture, where a viewer that only watches sees it.
    private func handCursor() {
        restream()
        var shape: [UInt8] = []
        let watch = DispatchSource.makeTimerSource(queue: .main)
        watch.schedule(deadline: .now(), repeating: 0.05)
        watch.setEventHandler { [weak self] in
            guard let self else { return }
            lock.lock()
            let done = !drawsCursor || ProcessInfo.processInfo.systemUptime - (pointing ?? 0) > 3
            if done { pointing = nil; cursorWatch?.cancel(); cursorWatch = nil }
            lock.unlock()
            if done {
                restream()
                // Nothing for the viewer to draw: 1×1 and transparent, as some viewers ignore 0×0.
                connection.send(cursorUpdate(hotspot: (0, 0), width: 1, height: 1, pixels: [0, 0, 0, 0], mask: [0]))
            } else if let now = currentCursor(), now != shape {
                shape = now
                connection.send(now)
            }
        }
        lock.lock()
        cursorWatch?.cancel()
        cursorWatch = watch
        lock.unlock()
        watch.resume()
    }

    /// The capture takes whether the cursor is in the picture now.
    private func restream() {
        lock.lock()
        let (stream, config) = (stream, configuration())
        lock.unlock()
        stream?.updateConfiguration(config) { error in
            if let error { fputs("mac-screen-host: capture update failed: \(error)\n", stderr) }
        }
    }

    /// A fence came back. Its round trip, beyond the shortest lately, is time spent queued on the
    /// way: the bit rate falls when that grows and creeps back up while it is small. Returns a new
    /// bit rate for the encoder, if any. Called with the lock held.
    private func answered(_ frame: (sent: TimeInterval, key: Bool)) -> Int? {
        let now = ProcessInfo.processInfo.systemUptime
        let trip = now - frame.sent
        shortest.add(trip, at: now)
        // A keyframe is many frames' worth of bytes: the wait it makes is its own, not the link's.
        guard !classicScreen, !frame.key, let floor = shortest.value else { return nil }
        let queued = trip - floor
        var rate = bitrate
        if queued > Self.QUEUED / 2, now - lastCut > trip {
            rate = rate * 4 / 5
            lastCut = now
        } else if queued < Self.QUEUED / 4 {
            rate += rate / 50
        }
        rate = min(max(rate, Self.LOWEST), highest)
        guard rate != bitrate else { return nil }
        bitrate = rate
        return rate
    }

    /// Whether another frame may be pushed: none waits, or the oldest waiting has not been queued
    /// for longer than QUEUED. Called with the lock held.
    private var roomToPush: Bool {
        guard continuous else { return false }
        guard let oldest = unanswered.first else { return true }
        guard let floor = shortest.value else { return false }
        return ProcessInfo.processInfo.systemUptime - oldest.sent < floor + Self.QUEUED
    }

    /// Encodes the newest frame when the viewer wants one, or takes pushed ones, and none is being encoded.
    private func pump() {
        lock.lock()
        guard wanted || roomToPush, fresh, !encoding, let frame = latest, let encoder else { return lock.unlock() }
        let fence = continuous
        wanted = false
        fresh = false
        encoding = true
        let key = keyframe
        keyframe = false
        let announce = resized
        resized = false
        let (w, h) = (width, height)
        lock.unlock()
        // Weak: a viewer that has gone is not kept alive, nor freed, by a frame still being encoded.
        encoder.encode(frame.image, at: frame.time, keyframe: key) { [weak self] data in
            guard let self else { return }
            if let data {
                // DesktopSize first when the picture changed size, then the frame (flags 1: a new stream).
                let size: [UInt8] = announce ? be16(0) + be16(0) + be16(w) + be16(h) + be32(-223) : []
                if fence {
                    lock.lock()
                    unanswered.append((ProcessInfo.processInfo.systemUptime, key))
                    lock.unlock()
                }
                // A pushed frame is followed by a fence the viewer answers once it has read the frame.
                connection.send([0, 0] + be16(announce ? 2 : 1) + size + be16(0) + be16(0) + be16(w) + be16(h) + be32(50)
                                + be32(data.count) + be32(announce ? 1 : 0) + data + (fence ? [248, 0, 0, 0] + be32(1 << 31) + [0] : []))
            } else if announce {
                lock.lock()
                resized = true
                lock.unlock()
            }
            lock.lock()
            encoding = false
            if data == nil { wanted = true; keyframe = true }
            lock.unlock()
            // Not on VideoToolbox's callback: encoding there waits for the encode that waits for this callback to return.
            queue.async { self.pump() }
        }
    }

    private func finish() {
        lock.lock()
        let ending = stream
        stream = nil
        cursorWatch?.cancel()
        cursorWatch = nil
        let window = fitted
        fitted = nil
        lock.unlock()
        ending?.stopCapture { _ in }
        window?.restore()
        fittedLock.lock()
        fittedWindows[ObjectIdentifier(self)] = nil
        fittedLock.unlock()
        connection.close()
    }
}

// MARK: - Display

/// A sleeping display is not there to capture, so a screen opened then showed nothing (#4518).
/// `wake` wakes it, and `find` is asked again while it comes back. The answer is nil after five
/// seconds whatever a lookup does: one that never returns is left behind, not waited for (#4568).
func awakeDisplay<Display>(wake: @escaping () -> Void, find: @escaping () async throws -> Display?) async throws -> Display? {
    let (answer, give) = AsyncThrowingStream.makeStream(of: Display?.self)
    let search = Task {
        do {
            if let display = try await find() { give.yield(display); return }
            wake()
            while true {
                try await Task.sleep(nanoseconds: 250_000_000)
                if let display = try await find() { give.yield(display); return }
            }
        } catch {
            give.finish(throwing: error)
        }
    }
    let timer = Task {
        try await Task.sleep(nanoseconds: 5_000_000_000)
        give.yield(nil)
    }
    defer { search.cancel(); timer.cancel() }
    for try await display in answer { return display }
    return nil
}


// MARK: - Main

unlink(socketPath)
let server = socket(AF_UNIX, SOCK_STREAM, 0)
var address = sockaddr_un()
address.sun_family = sa_family_t(AF_UNIX)
let pathBytes = Array(socketPath.utf8)
guard pathBytes.count < MemoryLayout.size(ofValue: address.sun_path) else { fail("socket path too long") }
withUnsafeMutableBytes(of: &address.sun_path) { raw in
    raw.copyBytes(from: pathBytes)
    raw[pathBytes.count] = 0
}
let bound = withUnsafePointer(to: &address) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
}
guard bound == 0, listen(server, 4) == 0 else { fail("cannot listen on \(socketPath): \(String(cString: strerror(errno)))") }
chmod(socketPath, 0o600)
print("listening on \(socketPath)")

// With nobody watching for IDLE seconds the host exits; Nuphos starts it again for the next viewer.
let idle: Double = 60
nonisolated(unsafe) var viewers = 0
nonisolated(unsafe) var idleExit: DispatchWorkItem?

func viewerCount(_ change: Int) {
    DispatchQueue.main.async {
        viewers += change
        idleExit?.cancel()
        guard viewers == 0 else { return }
        let item = DispatchWorkItem { exit(0) }
        idleExit = item
        DispatchQueue.main.asyncAfter(deadline: .now() + idle, execute: item)
    }
}
viewerCount(0)

Thread.detachNewThread {
    while true {
        let fd = accept(server, nil, nil)
        guard fd >= 0 else { continue }
        // Another process of the same user would otherwise use Nuphos's Screen Recording and Accessibility.
        var peer: pid_t = 0
        var size = socklen_t(MemoryLayout<pid_t>.size)
        guard getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &peer, &size) == 0, peer == parent else {
            Darwin.close(fd)
            continue
        }
        Task {
            do {
                let display = try await awakeDisplay(wake: {
                    // What a key press does, and as little: the display sleeps again on its own timer.
                    var activity: IOPMAssertionID = 0
                    IOPMAssertionDeclareUserActivity("A viewer opened this Mac's screen" as CFString, kIOPMUserActiveLocal, &activity)
                }, find: {
                    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
                    return content.displays.first(where: { $0.displayID == CGMainDisplayID() }) ?? content.displays.first
                })
                guard let display else {
                    fputs("mac-screen-host: no display to show, even after waking it\n", stderr)
                    Darwin.close(fd)
                    return
                }
                let viewer = Viewer(connection: Connection(fd: fd), display: display)
                Thread.detachNewThread {
                    viewerCount(+1)
                    viewer.run()
                    viewerCount(-1)
                }
            } catch {
                fputs("mac-screen-host: no screen: \(error)\n", stderr)
                Darwin.close(fd)
            }
        }
    }
}
dispatchMain()

// MARK: - PID keyboard input

private struct PidRequest: Decodable {
    struct Action: Decodable {
        let kind: String
        let text: String?
        let key: String?
        let modifiers: [String]?
    }

    let version: Int
    let id: String
    let operation: String
    let deadline: Double
    let pid: Int32?
    let expectedBundleId: String?
    let expectedLaunchTime: Double?
    let windowId: UInt32?
    let action: Action?
    let mode: String?
    let allowActivation: Bool?
    let restoreFocus: Bool?
    // Mexerica (MEP-1241): the owner lets the Bot type in browsers; absent keeps them refused.
    let allowBrowsers: Bool?
}

private struct PidTarget: Encodable {
    let pid: Int32
    let bundleId: String
    let launchTime: Double
    let name: String?
    let path: String?

    init?(_ app: NSRunningApplication?) {
        guard let app, !app.isTerminated, app.processIdentifier > 0,
              app.activationPolicy == .regular, let bundleId = app.bundleIdentifier,
              !bundleId.isEmpty, let launchDate = app.launchDate else { return nil }
        pid = app.processIdentifier
        self.bundleId = bundleId
        launchTime = launchDate.timeIntervalSince1970 * 1000
        name = app.localizedName
        path = app.executableURL?.path
    }

    var isOwnDesktop: Bool {
        let bundle = bundleId.lowercased()
        return pid == getppid() || bundle == "computer.mexerica.desktop" ||
            bundle.hasPrefix("computer.mexerica.desktop.")
    }

    func valid() -> Bool {
        guard let current = PidTarget(NSRunningApplication(processIdentifier: pid)) else { return false }
        return current.pid == pid && current.bundleId == bundleId && current.launchTime == launchTime
    }

    func isFrontmost() -> Bool {
        NSWorkspace.shared.frontmostApplication?.processIdentifier == pid && valid()
    }
}

private struct PidResponse: Encodable {
    var version = 1
    let id: String
    var ok = false
    var target: PidTarget?
    var code: String?
    var delivery: String?
    var posted = false
    var focusChanged = false
    var focusRestored = false
}

private func pidRequest() -> PidRequest? {
    var bytes = Data()
    var byte: UInt8 = 0

    while bytes.count < 64 * 1024 {
        guard read(STDIN_FILENO, &byte, 1) == 1 else { return nil }
        if byte == 10 { return try? JSONDecoder().decode(PidRequest.self, from: bytes) }
        bytes.append(byte)
    }
    return nil
}

private func pidCancelled() -> Bool {
    var descriptor = pollfd(fd: STDIN_FILENO, events: Int16(POLLIN | POLLHUP | POLLERR), revents: 0)
    return poll(&descriptor, 1, 0) != 0
}

private func pidInterrupted(_ request: PidRequest) -> String? {
    if pidCancelled() { return "CANCELLED" }
    if Date().timeIntervalSince1970 * 1000 >= request.deadline { return "TIMEOUT" }
    return nil
}

private func pidAXValue(_ element: AXUIElement, _ attribute: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success ? value : nil
}

private func pidAXElement(_ element: AXUIElement, _ attribute: String) -> AXUIElement? {
    guard let value = pidAXValue(element, attribute), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

private func pidSensitive(_ target: PidTarget, allowBrowsers: Bool = false) -> Bool {
    let protected = [
        "com.apple.passwords", "com.apple.keychainaccess", "com.apple.securityagent",
        "com.apple.coreservices.uiagent", "com.apple.localauthentication.uiagent",
        "com.apple.localauthenticationuiservice", "com.1password.1password", "com.agilebits.onepassword7",
        "com.agilebits.onepassword", "com.bitwarden.desktop", "org.keepassxc.keepassxc",
        "com.dashlane.dashlanephonefinal", "com.dashlane.dashlane", "com.lastpass.lastpass",
    ]
    let bundle = target.bundleId.lowercased()
    if protected.contains(bundle) { return true }
    let name = (target.name ?? "").lowercased()
    if ["nuphos", "mexerica"].contains(where: { bundle.contains($0) || name.contains($0) }) { return true }
    if allowBrowsers { return false }
    let browsers = [
        "chrome", "chromium", "safari", "firefox", "edge", "brave", "vivaldi", "opera",
        "zen.browser", "zen-browser", "orion", "nuphos", "mexerica", "duckduckgo",
        "torbrowser", "tor browser", "librewolf", "waterfox", "comet", "thebrowser.dia",
    ]
    if bundle == "company.thebrowser.browser" || ["arc", "dia", "tor"].contains(name) { return true }
    return browsers.contains { bundle.contains($0) || name.contains($0) }
}

private func pidFocusedWindow(_ app: AXUIElement) -> AXUIElement? {
    pidAXElement(app, kAXFocusedWindowAttribute)
}

private func pidAXBounds(_ window: AXUIElement) -> CGRect? {
    guard let position = pidAXValue(window, kAXPositionAttribute),
          let size = pidAXValue(window, kAXSizeAttribute),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var xy = CGPoint.zero
    var dimensions = CGSize.zero
    guard AXValueGetValue(position as! AXValue, .cgPoint, &xy),
          AXValueGetValue(size as! AXValue, .cgSize, &dimensions) else { return nil }
    return CGRect(origin: xy, size: dimensions)
}

private func pidValidateWindow(_ windowId: UInt32, _ target: PidTarget, _ app: AXUIElement) -> String? {
    guard let windows = CGWindowListCopyWindowInfo(.optionAll, kCGNullWindowID) as? [[String: Any]],
          let window = windows.first(where: { ($0[kCGWindowNumber as String] as? NSNumber)?.uint32Value == windowId }),
          let owner = window[kCGWindowOwnerPID as String] as? NSNumber else { return "WINDOW_NOT_FOUND" }
    guard owner.int32Value == target.pid else { return "WINDOW_PID_MISMATCH" }
    guard let focused = pidFocusedWindow(app), let bounds = pidAXBounds(focused) else { return "FOCUS_REQUIRED" }
    let candidates = windows.filter {
        guard ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == target.pid,
              ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
              let raw = $0[kCGWindowBounds as String] as? [String: Any],
              let frame = CGRect(dictionaryRepresentation: raw as CFDictionary) else { return false }
        return frame == bounds
    }
    guard candidates.count == 1,
          (candidates[0][kCGWindowNumber as String] as? NSNumber)?.uint32Value == windowId else { return "FOCUS_REQUIRED" }
    return nil
}

private func pidFocusSafety(_ app: AXUIElement, _ pid: Int32) -> String? {
    guard var element = pidAXElement(app, kAXFocusedUIElementAttribute) else { return "FOCUS_REQUIRED" }
    var owner: pid_t = 0
    guard AXUIElementGetPid(element, &owner) == .success, owner == pid else { return "FOCUS_REQUIRED" }
    let forbidden = #"securetext|password|passcode|passphrase|one.?time|verification.?code|security.?code|\botp\b|\bmfa\b|card.?number|credit.?card|debit.?card|\bcvv\b|\bcvc\b|private.?key|api.?key|access.?token|secret"#

    for depth in 0..<12 {
        let role = pidAXValue(element, kAXRoleAttribute) as? String
        if depth == 0 && role == nil { return "FOCUS_REQUIRED" }
        let attributes = [kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute, "AXIdentifier", "AXPlaceholderValue"]
        for key in attributes {
            if let value = pidAXValue(element, key) as? String,
               value.range(of: forbidden, options: [.regularExpression, .caseInsensitive]) != nil {
                return "SENSITIVE_TARGET"
            }
        }
        if role == kAXApplicationRole { return nil }
        guard let parent = pidAXElement(element, kAXParentAttribute), !CFEqual(parent, element) else {
            return role == kAXWindowRole ? nil : "FOCUS_REQUIRED"
        }
        element = parent
    }
    return "FOCUS_REQUIRED"
}

private struct PidKeyboard {
    struct Batch {
        let events: [CGEvent]
        let recheckFocus: Bool
    }

    let source = CGEventSource(stateID: .privateState)

    func pair(_ key: CGKeyCode, text: String? = nil, flags: CGEventFlags = []) -> [CGEvent]? {
        guard let down = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false) else { return nil }
        for event in [down, up] {
            event.flags = flags
            if let text {
                let units = Array(text.utf16)
                event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            }
        }
        return [down, up]
    }

    func shortcut(_ key: String, _ modifiers: [String]) -> [CGEvent]? {
        let keys: [String: (CGEventFlags, CGKeyCode)] = [
            "command": (.maskCommand, 55), "control": (.maskControl, 59),
            "option": (.maskAlternate, 58), "shift": (.maskShift, 56),
        ]
        guard Set(modifiers).count == modifiers.count, let keyCode = Input.pidKeyCode(key) else { return nil }
        var flags: CGEventFlags = []
        var events: [CGEvent] = []
        let transitions = modifiers.map { ($0, true) } + modifiers.reversed().map { ($0, false) }
        for (index, transition) in transitions.enumerated() {
            if index == modifiers.count {
                guard let pair = pair(keyCode, flags: flags) else { return nil }
                events.append(contentsOf: pair)
            }
            guard let (flag, code) = keys[transition.0],
                  let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: transition.1)
            else { return nil }
            if transition.1 { flags.insert(flag) } else { flags.remove(flag) }
            event.type = .flagsChanged
            event.flags = flags
            events.append(event)
        }
        return modifiers.isEmpty ? pair(keyCode) : events
    }

    func batches(_ action: PidRequest.Action) -> [Batch]? {
        if action.kind == "shortcut" {
            guard let key = action.key, let events = shortcut(key, action.modifiers ?? []) else { return nil }
            return [Batch(events: events, recheckFocus: false)]
        }
        guard action.kind == "text", let text = action.text, !text.isEmpty, text.utf16.count <= 4096 else { return nil }
        var batches: [Batch] = []
        for character in text {
            let value = String(character)
            guard value.utf16.count <= 20, let events = pair(0, text: value) else { return nil }
            let recheckFocus = character.isWhitespace ||
                character.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) }
            batches.append(Batch(events: events, recheckFocus: recheckFocus))
        }
        return batches
    }
}

private final class PidFocus: @unchecked Sendable {
    private let lock = NSLock()
    private var interrupted = false
    private var observer: NSObjectProtocol?
    private let target: PidTarget
    private let previous: PidTarget
    private let previousWindow: AXUIElement?
    private(set) var activated = false

    init?(_ target: PidTarget) {
        guard let previous = PidTarget(NSWorkspace.shared.frontmostApplication),
              previous.pid != target.pid else { return nil }
        self.target = target
        self.previous = previous
        previousWindow = pidFocusedWindow(AXUIElementCreateApplication(previous.pid))
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: nil
        ) { [weak self] notification in
            guard let self,
                  let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                  app.processIdentifier != target.pid else { return }
            self.lock.lock()
            self.interrupted = true
            self.lock.unlock()
        }
    }

    deinit {
        if let observer { NSWorkspace.shared.notificationCenter.removeObserver(observer) }
    }

    func clean() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return !interrupted
    }

    func activate(_ request: PidRequest) -> String? {
        guard clean(), previous.isFrontmost(), target.valid(), pidInterrupted(request) == nil,
              let app = NSRunningApplication(processIdentifier: target.pid),
              app.activate(options: []) else { return "FOCUS_REQUIRED" }
        let until = Date().addingTimeInterval(0.35)
        repeat {
            RunLoop.current.run(until: Date().addingTimeInterval(0.01))
            if target.isFrontmost() { activated = true }
            if !clean() { return "USER_INTERRUPTED" }
            if let error = pidInterrupted(request) { return error }
            if activated { return nil }
            if !previous.isFrontmost() { return "USER_INTERRUPTED" }
        } while Date() < until
        return "FOCUS_REQUIRED"
    }

    func restore() -> Bool {
        if activated { RunLoop.current.run(until: Date().addingTimeInterval(0.01)) }
        guard activated, clean(), target.isFrontmost(), previous.valid(),
              let app = NSRunningApplication(processIdentifier: previous.pid) else { return false }
        if let previousWindow {
            guard let current = pidFocusedWindow(AXUIElementCreateApplication(previous.pid)),
                  CFEqual(current, previousWindow) else { return false }
        }
        guard app.activate(options: []) else { return false }
        let until = Date().addingTimeInterval(0.25)
        repeat {
            RunLoop.current.run(until: Date().addingTimeInterval(0.01))
            if previous.isFrontmost() { return true }
            if !target.isFrontmost() { return false }
        } while Date() < until
        return false
    }
}

private func pidDeliver(_ request: PidRequest, _ target: PidTarget, _ response: inout PidResponse) -> String? {
    guard !target.isOwnDesktop, !pidSensitive(target, allowBrowsers: request.allowBrowsers == true) else { return "SENSITIVE_TARGET" }
    guard target.valid(), request.expectedBundleId == target.bundleId,
          request.expectedLaunchTime == target.launchTime else { return "PROCESS_CHANGED" }
    guard AXIsProcessTrusted() else { return "ACCESSIBILITY_REQUIRED" }
    guard let mode = request.mode, ["background", "foreground"].contains(mode),
          let action = request.action, let batches = PidKeyboard().batches(action) else { return "UNSUPPORTED_KEY" }
    let background = mode == "background"
    let ax = AXUIElementCreateApplication(target.pid)
    AXUIElementSetMessagingTimeout(ax, 0.1)
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
    var focus: PidFocus?
    func focusError() -> String? {
        if let error = pidFocusSafety(ax, target.pid) { return error }
        if let window = request.windowId { return pidValidateWindow(window, target, ax) }
        return nil
    }
    defer {
        response.focusChanged = focus?.activated == true ||
            NSWorkspace.shared.frontmostApplication?.processIdentifier != front
        if request.restoreFocus == true { response.focusRestored = focus?.restore() == true }
    }

    if let error = pidInterrupted(request) { return error }
    if let window = request.windowId, let error = pidValidateWindow(window, target, ax) { return error }
    if pidFocusSafety(ax, target.pid) == "SENSITIVE_TARGET" { return "SENSITIVE_TARGET" }
    if !background && !target.isFrontmost() {
        guard request.allowActivation == true, let transaction = PidFocus(target) else { return "FOCUS_REQUIRED" }
        focus = transaction
        if let error = transaction.activate(request) { return error }
    }
    for (index, batch) in batches.enumerated() {
        if let error = pidInterrupted(request) { return response.posted ? "DELIVERY_UNVERIFIED" : error }
        // AX checks can require several round trips to the target. Recheck at
        // bounded intervals, and verify process identity before every event.
        if index.isMultiple(of: 16), let error = focusError() {
            return response.posted ? "DELIVERY_UNVERIFIED" : error
        }
        guard target.valid() else { return "PROCESS_CHANGED" }
        if !background && (!target.isFrontmost() || focus?.clean() == false) { return "USER_INTERRUPTED" }
        // Each batch is balanced before checking for cancellation again. A PID
        // change invalidates even the releases to avoid typing into its replacement.
        for event in batch.events {
            guard target.valid(), !target.isOwnDesktop else { return "PROCESS_CHANGED" }
            event.postToPid(target.pid)
            response.posted = true
        }
        // Whitespace and control characters can commit or advance a field.
        if batch.recheckFocus || (batches.count > 1 && index == batches.count - 1) {
            if pidInterrupted(request) != nil || focusError() != nil { return "DELIVERY_UNVERIFIED" }
        }
    }
    response.delivery = background ? "posted_to_pid" : "foreground_posted"
    return nil
}

private func runPidInput() -> Never {
    guard let request = pidRequest(), request.version == 1 else { exit(64) }
    var response = PidResponse(id: request.id)
    if let error = pidInterrupted(request) {
        response.code = error
    } else if request.operation == "version" {
        response.ok = true
    } else if request.operation == "screenPermission" || request.operation == "requestScreenPermission" {
        if request.operation == "requestScreenPermission" && !CGPreflightScreenCaptureAccess() {
            _ = CGRequestScreenCaptureAccess()
        }
        response.ok = CGPreflightScreenCaptureAccess()
        if !response.ok { response.code = "SCREEN_RECORDING_REQUIRED" }
    } else if let pid = request.pid, pid <= 0 {
        response.code = "INVALID_PID"
    } else {
        let app = request.pid == nil ? NSWorkspace.shared.frontmostApplication : request.pid.flatMap { NSRunningApplication(processIdentifier: $0) }
        if let target = PidTarget(app), request.pid == nil || request.pid == target.pid {
            if request.operation == "identify" {
                response.ok = true
                response.target = target
            } else if request.operation == "input", request.pid != nil {
                response.code = pidDeliver(request, target, &response)
                response.ok = response.code == nil
            } else {
                response.code = "INVALID_PID"
            }
        } else {
            response.code = "PROCESS_NOT_FOUND"
        }
    }
    guard let data = try? JSONEncoder().encode(response) else { exit(1) }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([10]))
    exit(0)
}
