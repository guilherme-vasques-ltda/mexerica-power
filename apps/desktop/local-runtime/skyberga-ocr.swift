// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Local on-device OCR helper for Skyberga Quick exact-label clicks on macOS.
// Reads ONLY the admitted target window via ScreenCaptureKit + Apple Vision; never writes to disk.
import AppKit
import ApplicationServices
import Carbon
import Darwin
import Foundation
import ScreenCaptureKit
import Vision

private let maxLabelsCap = 200
private let maxTextChars = 200
private let defaultTimeoutMs = 400

private struct ProcessIdentity: Equatable, Decodable {
    let pid: Int32
    let startTime: String

    static func sample(_ pid: Int32) -> Self? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard pid > 1, proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size,
              info.pbi_status != SZOMB else { return nil }
        return Self(pid: pid, startTime: "\(info.pbi_start_tvsec):\(info.pbi_start_tvusec)")
    }
}

private struct Request: Decodable {
    let process: ProcessIdentity
    let windowId: CGWindowID
    let excludedWindows: [CGWindowID]
    let excludedProcess: Int32
    let protectedApps: [String]?
    let maxLabels: Int?
    let timeoutMs: Int?
    let accurate: Bool?
    /// A part of the window to read finely, in the same picture as the quick reading of all of it.
    let near: Near?
}

private struct Near: Decodable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

private struct RectOut: Encodable, Equatable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

private struct LabelOut: Encodable, Equatable {
    let text: String
    let rect: RectOut
    let windowId: CGWindowID
    let confidence: Double
}

private struct ResponseOut: Encodable {
    let ok: Bool
    let windowId: CGWindowID
    let count: Int
    let labels: [LabelOut]
}

private enum Refused: String, Error {
    case permission, secureInput, processChanged, overlap, windowBinding, timeout, vision
}

private func visionBoxToScreenRect(_ box: CGRect, windowFrame: CGRect) -> RectOut? {
    let x = windowFrame.minX + box.minX * windowFrame.width
    let y = windowFrame.minY + (1.0 - box.maxY) * windowFrame.height
    let w = box.width * windowFrame.width
    let h = box.height * windowFrame.height
    guard [x, y, w, h].allSatisfy(\.isFinite), w > 0, h > 0 else { return nil }
    return RectOut(
        x: (x * 100).rounded() / 100,
        y: (y * 100).rounded() / 100,
        width: (w * 100).rounded() / 100,
        height: (h * 100).rounded() / 100
    )
}

private func frontWindow(_ request: Request) throws -> CGRect {
    guard !IsSecureEventInputEnabled() else { throw Refused.secureInput }
    guard ProcessIdentity.sample(request.process.pid) == request.process else { throw Refused.processChanged }
    guard request.excludedProcess != request.process.pid,
          !request.excludedWindows.contains(request.windowId),
          let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                     kCGNullWindowID) as? [[String: Any]],
          let index = windows.firstIndex(where: { $0[kCGWindowNumber as String] as? CGWindowID == request.windowId }),
          windows[index][kCGWindowOwnerPID as String] as? Int32 == request.process.pid,
          windows[index][kCGWindowLayer as String] as? Int == 0,
          let info = windows[index][kCGWindowBounds as String] as? [String: Any],
          let window = CGRect(dictionaryRepresentation: info as CFDictionary),
          !window.isEmpty else { throw Refused.windowBinding }
    for entry in windows[..<index] {
        let owner = entry[kCGWindowOwnerPID as String] as? Int32
        let id = entry[kCGWindowNumber as String] as? CGWindowID
        if owner == request.excludedProcess || id.map(request.excludedWindows.contains) == true { continue }
        guard let details = entry[kCGWindowBounds as String] as? [String: Any],
              let frame = CGRect(dictionaryRepresentation: details as CFDictionary) else { throw Refused.overlap }
        guard frame.intersects(window), !frame.isEmpty else { continue }
        if (entry[kCGWindowAlpha as String] as? Double) == 0 { continue }
        let app = owner.flatMap(NSRunningApplication.init(processIdentifier:))
        let bundle = app?.bundleIdentifier?.lowercased() ?? ""
        let ownerName = entry[kCGWindowOwnerName as String] as? String ?? ""
        let title = entry[kCGWindowName as String] as? String ?? ""
        guard !ownerName.isEmpty || !bundle.isEmpty else { throw Refused.overlap }
        let text = "\(bundle) \(ownerName) \(title)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
        let sensitive = #"1password|bitwarden|keychain|keepass|lastpass|dashlane|proton pass|passwords|securityagent|authorization|authenticat|acesso as chaves|systempreferences|systemsettings|system settings|ajustes do sistema|privacy.?security|bank|banco|nubank|itau|bradesco|santander|chase|hsbc|revolut|wise|caixa economica"#
        if text.range(of: sensitive, options: .regularExpression) != nil ||
           (request.protectedApps ?? []).contains(where: { value in
               let key = value.lowercased()
               return !key.isEmpty && (bundle == key || bundle.hasPrefix(key + "."))
           }) { throw Refused.overlap }
    }
    return window
}

private func recognizeLabels(
    image: CGImage,
    windowFrame: CGRect,
    windowId: CGWindowID,
    limit: Int,
    timeoutMs: Int,
    accurate: Bool,
    near: CGRect? = nil
) throws -> [LabelOut] {
    let vnRequest = VNRecognizeTextRequest()
    vnRequest.recognitionLevel = accurate ? .accurate : .fast
    vnRequest.usesLanguageCorrection = false
    var langs = Array(Locale.preferredLanguages.prefix(2))
    for fallback in ["pt-BR", "en-US"] where !langs.contains(fallback) { langs.append(fallback) }
    vnRequest.recognitionLanguages = langs
    let fine = VNRecognizeTextRequest()
    fine.recognitionLevel = .accurate
    // Without it a word with an accent comes as hardly read, though it is right.
    fine.usesLanguageCorrection = true
    fine.recognitionLanguages = langs
    let part = near.map { near in
        CGRect(x: (near.minX - windowFrame.minX) / windowFrame.width, y: 1 - (near.maxY - windowFrame.minY) / windowFrame.height,
               width: near.width / windowFrame.width, height: near.height / windowFrame.height)
            .intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
    }
    if let part, !part.isEmpty { fine.regionOfInterest = part }

    let semaphore = DispatchSemaphore(value: 0)
    var performError: Error?
    DispatchQueue.global(qos: .userInitiated).async {
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform(near == nil ? [vnRequest] : [vnRequest, fine])
        } catch {
            performError = error
        }
        semaphore.signal()
    }
    let waitResult = semaphore.wait(timeout: .now() + .milliseconds(timeoutMs))
    if waitResult == .timedOut {
        vnRequest.cancel()
        fine.cancel()
        throw Refused.timeout
    }
    if performError != nil { throw Refused.vision }
    let whole = vnRequest.results ?? []
    // The finer words take the place of the quick ones there. Their boxes come told within the part.
    let observations: [(VNRecognizedTextObservation, CGRect)] = part.map { part in
        (fine.results ?? []).map { found in
            let box = found.boundingBox
            return (found, CGRect(x: part.minX + box.minX * part.width, y: part.minY + box.minY * part.height,
                                  width: box.width * part.width, height: box.height * part.height))
        } + whole.filter { !$0.boundingBox.intersects(part) }.map { ($0, $0.boundingBox) }
    } ?? whole.map { ($0, $0.boundingBox) }
    var labels: [LabelOut] = []
    labels.reserveCapacity(min(observations.count, limit))
    for (obs, box) in observations {
        if labels.count >= limit { break }
        guard let top = obs.topCandidates(1).first else { continue }
        let clean = top.string.precomposedStringWithCompatibilityMapping
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, clean.count <= maxTextChars else { continue }
        guard let rect = visionBoxToScreenRect(box, windowFrame: windowFrame) else { continue }
        labels.append(LabelOut(
            text: clean,
            rect: rect,
            windowId: windowId,
            confidence: min(1.0, max(0.0, Double(top.confidence)))
        ))
    }
    return labels
}

@MainActor
private func readWindowLabels(_ request: Request) async throws -> ResponseOut {
    guard CGPreflightScreenCaptureAccess() else { throw Refused.permission }
    let frame = try frontWindow(request)
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    guard let window = content.windows.first(where: { $0.windowID == request.windowId }),
          window.owningApplication?.processID == request.process.pid,
          window.frame == frame, try frontWindow(request) == frame else { throw Refused.windowBinding }

    let filter = SCContentFilter(desktopIndependentWindow: window)
    let config = SCStreamConfiguration()
    config.showsCursor = false
    // Without it, a window on a screen that is not Retina fills only a corner of the picture.
    config.scalesToFit = true
    config.ignoreShadowsSingleWindow = true
    let scale = min(2.0, 2048.0 / max(frame.width, frame.height))
    config.width = max(1, Int((frame.width * scale).rounded()))
    config.height = max(1, Int((frame.height * scale).rounded()))
    let captured = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard try frontWindow(request) == frame else { throw Refused.windowBinding }

    let limit = min(maxLabelsCap, max(1, request.maxLabels ?? maxLabelsCap))
    let accurate = request.accurate ?? false
    let timeoutMs = min(accurate || request.near != nil ? 2500 : 1000, max(50, request.timeoutMs ?? defaultTimeoutMs))
    let labels = try recognizeLabels(
        image: captured,
        windowFrame: frame,
        windowId: request.windowId,
        limit: limit,
        timeoutMs: timeoutMs,
        accurate: accurate,
        near: request.near?.rect.intersection(frame)
    )
    guard try frontWindow(request) == frame else { throw Refused.windowBinding }
    return ResponseOut(ok: true, windowId: request.windowId, count: labels.count, labels: labels)
}

private func selfTest() {
    let frame = CGRect(x: 100, y: 200, width: 400, height: 300)
    // Vision bottom-left (0.1, 0.7, 0.25, 0.1) -> top-left y = 200 + (1 - 0.8)*300 = 260
    let mapped = visionBoxToScreenRect(CGRect(x: 0.1, y: 0.7, width: 0.25, height: 0.1), windowFrame: frame)
    precondition(mapped == RectOut(x: 140, y: 260, width: 100, height: 30))
    precondition(visionBoxToScreenRect(CGRect(x: 0, y: 0, width: 0, height: 0.1), windowFrame: frame) == nil)
    print("Skyberga OCR self-test ok (cap=\(maxLabelsCap), timeoutMs=\(defaultTimeoutMs))")
}

@main
private struct SkybergaOcr {
    @MainActor static func main() async {
        switch Array(CommandLine.arguments.dropFirst()) {
        case ["--self-test"]:
            selfTest()
        case []:
            guard let line = readLine(), line.utf8.count <= 16_384 else { exit(1) }
            do {
                let request = try JSONDecoder().decode(Request.self, from: Data(line.utf8))
                let response = try await readWindowLabels(request)
                let encoded = try JSONEncoder().encode(response)
                FileHandle.standardOutput.write(encoded)
                FileHandle.standardOutput.write(Data("\n".utf8))
            } catch {
                let reason = (error as? Refused)?.rawValue ?? "vision"
                FileHandle.standardError.write(Data((reason + "\n").utf8))
                exit(1)
            }
        default:
            exit(1)
        }
    }
}
