// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import ApplicationServices
import Carbon
import CoreImage
import Darwin
import Foundation
import ScreenCaptureKit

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

private struct Bounds: Decodable {
    let x, y, width, height: Double

    var rect: CGRect? {
        guard [x, y, width, height].allSatisfy(\.isFinite),
              width > 0, height > 0, width <= 8192, height <= 8192,
              abs(x) <= 100_000, abs(y) <= 100_000 else { return nil }
        return CGRect(x: x, y: y, width: width, height: height)
    }
}

private struct Request: Decodable {
    let process: ProcessIdentity
    let windowId: CGWindowID
    let bounds: Bounds
    let excludedWindows: [CGWindowID]
    let excludedProcess: Int32
    let grid: Bool
    let protectedApps: [String]?
    /// The places the window tells of: what it draws anywhere else is answered, and not the picture.
    let known: [[Double]]?
}

private enum Refused: String, Error {
    case permission, secureInput, processChanged, overlap, windowBinding, frameChanged, invalidExtent, encoding, surfaceAfter
}

private let context = CIContext(options: [.cacheIntermediates: false])
private let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!

// Restrict the source before applying the mask. Only the exact admitted window ever enters this
// pipeline; a composited display frame can contain another app's pixels inside the same bounds.
private func mask(_ image: CIImage, extent: CGRect, permitted: CGRect) -> CIImage {
    let black = CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: extent)
    let inset = permitted.intersection(extent)
    guard !inset.isNull, !inset.isEmpty else { return black }
    return image.cropped(to: inset).composited(over: black).cropped(to: extent)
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
    // Inspect foreign overlaps independently. The single-window filter excludes their pixels,
    // but a protected overlap also revokes the meaning of the selected target.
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
        let sensitive = #"1password|bitwarden|keychain|keepass|lastpass|dashlane|proton pass|passwords|securityagent|authorization|authenticat|accesso as chaves|acesso as chaves|systempreferences|systemsettings|system settings|ajustes do sistema|privacy.?security|bank|banco|nubank|itau|bradesco|santander|chase|hsbc|revolut|wise|caixa economica"#
        if text.range(of: sensitive, options: .regularExpression) != nil ||
           (request.protectedApps ?? []).contains(where: { value in
               let key = value.lowercased()
               return !key.isEmpty && (bundle == key || bundle.hasPrefix(key + "."))
           }) { throw Refused.overlap }
    }
    return window
}

/// Whether macOS has a question of its own on the screen, such as whether the app may go on seeing it.
private func systemAsks() -> Bool {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    return (windows as? [[String: Any]] ?? []).contains { $0[kCGWindowOwnerName as String] as? String == "UserNotificationCenter" }
}

private func raster(_ image: CIImage, bounds: CGRect) -> Data {
    var bytes = Data(count: Int(bounds.width * bounds.height) * 4)
    bytes.withUnsafeMutableBytes { region in
        if let base = region.baseAddress {
            context.render(image, toBitmap: base, rowBytes: Int(bounds.width) * 4,
                           bounds: bounds, format: .RGBA8, colorSpace: colorSpace)
        }
    }
    return bytes
}

/// What is drawn near the field and no part of the window accounts for, such as a photo that a page shows
/// without a word. Plain surfaces, lines and letters do not count.
private enum Drawn {
    static func find(_ image: CGImage, at area: CGRect, known: [CGRect]) -> [CGRect]? {
        let wide = Int(area.width), high = Int(area.height)
        guard wide > 0, high > 0, wide * high <= 8_000_000 else { return nil }
        var pixels = [UInt32](repeating: 0, count: wide * high)
        let made = pixels.withUnsafeMutableBytes { bytes -> Bool in
            guard let context = CGContext(data: bytes.baseAddress, width: wide, height: high, bitsPerComponent: 8,
                                          bytesPerRow: wide * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                          bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
            context.interpolationQuality = .low
            context.draw(image, in: CGRect(x: 0, y: 0, width: wide, height: high))
            return true
        }
        guard made else { return nil }
        // A surface fills much of the area with one colour.
        var counts: [UInt32: Int] = [:]
        for at in stride(from: 0, to: pixels.count, by: 3) { counts[pixels[at] & 0xF8F8F8, default: 0] += 1 }
        let surfaces = Set(counts.filter { $0.value * 3 * 12 >= pixels.count }.keys)
        var marked = [Bool](repeating: false, count: pixels.count)
        for at in pixels.indices { marked[at] = !surfaces.contains(pixels[at] & 0xF8F8F8) }
        for rect in known {
            let inner = rect.offsetBy(dx: -area.minX, dy: -area.minY).insetBy(dx: -3, dy: -3)
                .intersection(CGRect(x: 0, y: 0, width: wide, height: high))
            guard !inner.isNull else { continue }
            for y in Int(inner.minY)..<Int(inner.maxY) { for x in Int(inner.minX)..<Int(inner.maxX) { marked[y * wide + x] = false } }
        }
        // Cells of 8 points, at least half drawn, that touch one another.
        let cell = 8, columns = wide / cell, rows = high / cell
        var full = [Bool](repeating: false, count: columns * rows)
        for row in 0..<rows { for column in 0..<columns {
            var drawn = 0
            for y in 0..<cell { for x in 0..<cell where marked[(row * cell + y) * wide + column * cell + x] { drawn += 1 } }
            full[row * columns + column] = drawn * 2 >= cell * cell
        } }
        var found: [CGRect] = []
        for start in full.indices where full[start] {
            var stack = [start], box = (columns, rows, 0, 0), size = 0
            full[start] = false
            while let at = stack.popLast() {
                let x = at % columns, y = at / columns
                size += 1
                box = (min(box.0, x), min(box.1, y), max(box.2, x), max(box.3, y))
                for (a, b) in [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)]
                where a >= 0 && b >= 0 && a < columns && b < rows && full[b * columns + a] {
                    full[b * columns + a] = false
                    stack.append(b * columns + a)
                }
            }
            let across = box.2 - box.0 + 1, down = box.3 - box.1 + 1
            guard across >= 3, down >= 3, size * 2 >= across * down else { continue }
            found.append(CGRect(x: area.minX + CGFloat(box.0 * cell), y: area.minY + CGFloat(box.1 * cell),
                                width: CGFloat(across * cell), height: CGFloat(down * cell)))
        }
        return found
    }
}

@MainActor
private func capture(_ request: Request) async throws -> Data {
    guard CGPreflightScreenCaptureAccess() else { throw Refused.permission }
    let frame = try frontWindow(request)
    guard let requested = request.bounds.rect, requested.intersects(frame) else { throw Refused.invalidExtent }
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
    let scale = min(2, 4096 / max(frame.width, frame.height))
    config.width = max(1, Int((frame.width * scale).rounded()))
    config.height = max(1, Int((frame.height * scale).rounded()))
    let captured = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard try frontWindow(request) == frame, captured.width == config.width, captured.height == config.height
    else { throw Refused.frameChanged }

    let extent = CGRect(x: 0, y: 0, width: ceil(requested.width * scale),
                        height: ceil(requested.height * scale))
    guard extent.width <= 4096, extent.height <= 4096 else { throw Refused.invalidExtent }
    let image = CIImage(cgImage: captured)
    let x = (frame.minX - requested.minX) * scale
    let y = (requested.maxY - frame.maxY) * scale
    let sx = frame.width * scale / CGFloat(captured.width)
    let sy = frame.height * scale / CGFloat(captured.height)
    // Round the allowed interval inward to prevent antialiasing into a disallowed pixel.
    let permitted = CGRect(x: ceil(x), y: ceil(y),
                           width: floor(x + frame.width * scale) - ceil(x),
                           height: floor(y + frame.height * scale) - ceil(y))
    let safe = mask(image.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
                    .transformed(by: CGAffineTransform(translationX: x, y: y)),
                    extent: extent, permitted: permitted)
    let output: Data
    if let known = request.known {
        guard !systemAsks() else { throw Refused.permission }
        guard let picture = context.createCGImage(safe, from: extent, format: .RGBA8, colorSpace: colorSpace),
              let found = Drawn.find(picture, at: requested, known: known.compactMap { place in
                  place.count == 4 ? CGRect(x: place[0], y: place[1], width: place[2], height: place[3]) : nil
              }) else { throw Refused.encoding }
        output = try JSONEncoder().encode(found.map { place in
            ["x": place.minX, "y": place.minY, "width": place.width, "height": place.height]
        })
    } else if request.grid {
        let grid = CGRect(x: 0, y: 0, width: 256, height: 160)
        let transform = CGAffineTransform(scaleX: grid.width / extent.width, y: grid.height / extent.height)
        let allowed = permitted.applying(transform)
        let inner = CGRect(x: ceil(allowed.minX), y: ceil(allowed.minY),
                           width: floor(allowed.maxX) - ceil(allowed.minX),
                           height: floor(allowed.maxY) - ceil(allowed.minY))
        output = raster(mask(safe.transformed(by: transform), extent: grid, permitted: inner), bounds: grid)
    } else {
        guard let png = context.pngRepresentation(of: safe, format: .RGBA8, colorSpace: colorSpace)
        else { throw Refused.encoding }
        output = png
    }
    guard try frontWindow(request) == frame else { throw Refused.surfaceAfter }
    return output
}

/// Started ahead of the request, so the system services are already awake when it comes. It asks
/// for the list of windows only: no picture is taken before the request names a window.
private func prepare() async {
    guard CGPreflightScreenCaptureAccess() else { return }
    _ = try? await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    let black = CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: CGRect(x: 0, y: 0, width: 2, height: 2))
    _ = context.pngRepresentation(of: black, format: .RGBA8, colorSpace: colorSpace)
}

private func selfTest() {
    let extent = CGRect(x: 0, y: 0, width: 256, height: 160)
    let window = CGRect(x: 31, y: 23, width: 95, height: 70)
    let white = CIImage(color: CIColor(red: 1, green: 1, blue: 1))
    let pixels = raster(mask(white, extent: extent, permitted: window), bounds: extent)
    var insideLit = 0, outsideLit = 0, outside = 0
    for y in 0..<160 {
        for x in 0..<256 {
            let at = (y * 256 + x) * 4
            let lit = (pixels[at] | pixels[at + 1] | pixels[at + 2]) != 0
            if window.contains(CGPoint(x: x, y: 159 - y)) {
                if lit { insideLit += 1 }
            } else {
                outside += 1
                if lit { outsideLit += 1 }
            }
        }
    }
    precondition(insideLit == 95 * 70 && outsideLit == 0)
    let photo = CGRect(x: 24, y: 40, width: 64, height: 64)
    let page = white.cropped(to: extent)
    let shown = CIImage(color: CIColor(red: 0.8, green: 0.2, blue: 0.3))
        .cropped(to: CGRect(x: photo.minX, y: 160 - photo.maxY, width: 64, height: 64)).composited(over: page)
    let picture = context.createCGImage(shown, from: extent, format: .RGBA8, colorSpace: colorSpace)!
    precondition(Drawn.find(picture, at: extent, known: []) == [photo])
    precondition(Drawn.find(picture, at: extent, known: [photo]) == [])
    print("Skyberga mask leak: \(outsideLit)/\(outside) outside pixels lit (0%)")
}

@main
private struct Capture {
    @MainActor static func main() async {
        switch Array(CommandLine.arguments.dropFirst()) {
        case ["--self-test"]: selfTest()
        case ["--asks"]: print(systemAsks())
        case ["--permissions"]:
            print("{\"screenRecording\":\(CGPreflightScreenCaptureAccess()),\"accessibility\":\(AXIsProcessTrusted())}")
        case [], ["--ready"], ["--drawn"]:
            if CommandLine.arguments.last == "--ready" { await prepare() }
            guard let line = readLine(), line.utf8.count <= 65_536 else { exit(1) }
            do {
                let request = try JSONDecoder().decode(Request.self, from: Data(line.utf8))
                var bytes = try await capture(request)
                FileHandle.standardOutput.write(bytes)
                bytes.resetBytes(in: 0..<bytes.count)
            } catch {
                let reason = (error as? Refused)?.rawValue ?? "ScreenCaptureKit \((error as NSError).code)"
                FileHandle.standardError.write(Data((reason + "\n").utf8))
                exit(1)
            }
        default: exit(1)
        }
    }
}
