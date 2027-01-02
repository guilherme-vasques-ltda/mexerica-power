// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import QuartzCore

private let night = NSColor(srgbRed: 27 / 255, green: 21 / 255, blue: 17 / 255, alpha: 1)
private let orange = NSColor(srgbRed: 245 / 255, green: 138 / 255, blue: 31 / 255, alpha: 1)
private let cream = NSColor(srgbRed: 1, green: 248 / 255, blue: 238 / 255, alpha: 1)
private let brown = NSColor(srgbRed: 62 / 255, green: 35 / 255, blue: 22 / 255, alpha: 1)
private let green = NSColor(srgbRed: 92 / 255, green: 155 / 255, blue: 58 / 255, alpha: 1)

private struct OneEuroFilter {
    private var value: CGPoint?
    private var velocity = CGPoint.zero
    private var time: TimeInterval = 0

    mutating func smooth(_ sample: CGPoint, at now: TimeInterval) -> CGPoint {
        guard let last = value, now - time < 0.3 else {
            time = now
            value = sample
            velocity = .zero
            return sample
        }
        let dt = max(0.001, now - time)
        time = now
        func alpha(_ cutoff: CGFloat) -> CGFloat { 1 / (1 + 1 / (2 * .pi * cutoff * dt)) }
        func blend(_ a: CGFloat, _ b: CGFloat, _ factor: CGFloat) -> CGFloat { a + factor * (b - a) }
        velocity.x = blend(velocity.x, (sample.x - last.x) / dt, alpha(1))
        velocity.y = blend(velocity.y, (sample.y - last.y) / dt, alpha(1))
        let filtered = CGPoint(
            x: blend(last.x, sample.x, alpha(1.6 + 0.015 * hypot(velocity.x, velocity.y))),
            y: blend(last.y, sample.y, alpha(1.6 + 0.015 * hypot(velocity.x, velocity.y)))
        )
        value = filtered
        return filtered
    }
}

private struct WireRect: Decodable {
    let x: CGFloat
    let y: CGFloat
    let width: CGFloat
    let height: CGFloat

    var valid: Bool {
        [x, y, width, height].allSatisfy { $0.isFinite && abs($0) < 100_000 }
            && width > 0 && height > 0
    }

    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

private enum Motion {
    static let pulse: TimeInterval = 1.8
    static let pulseLimit: TimeInterval = 8
    static let fade: TimeInterval = 0.12
    static let entrance: TimeInterval = 0.28
    static let move: TimeInterval = 0.26
    static let exit: TimeInterval = 0.14
    static let preclick: TimeInterval = 0.45
    static let preclickSteps: [NSNumber] = [0, 0.25, 0.5, 0.75, 1]
}

private func preclickAnimation(reduced: Bool) -> CAPropertyAnimation {
    let progress: CAPropertyAnimation
    if reduced {
        let stepped = CAKeyframeAnimation(keyPath: "strokeEnd")
        // Hold four quarter-duration intervals. The model layer reaches 100% as the animation ends.
        stepped.values = Array(Motion.preclickSteps.dropLast())
        stepped.keyTimes = Motion.preclickSteps
        stepped.calculationMode = .discrete
        progress = stepped
    } else {
        let linear = CABasicAnimation(keyPath: "strokeEnd")
        linear.fromValue = 0
        linear.toValue = 1
        linear.timingFunction = CAMediaTimingFunction(name: .linear)
        progress = linear
    }
    progress.duration = Motion.preclick
    return progress
}

private struct LabelPlacement {
    let box: CGRect
    let arrow: Bool
    let below: Bool
}

private func labelPlacement(_ rect: CGRect, in bounds: CGRect, width: CGFloat,
                            large: Bool, shield: Bool) -> LabelPlacement {
    let usable = bounds.insetBy(dx: 12, dy: 12)
    let w = min(usable.width, width)
    let below = rect.maxY + 44 <= usable.maxY
    let wantsInside = large && !shield
    var x = shield ? rect.midX - w / 2 : wantsInside ? rect.minX + 12 : rect.minX
    var y = shield ? rect.midY - 16 : wantsInside ? rect.minY + 12 : below ? rect.maxY + 12 : rect.minY - 44
    var arrow = !shield && !wantsInside
    if arrow && !below && y < usable.minY {
        if rect.maxX + 12 + w <= usable.maxX { x = rect.maxX + 12 }
        else { x = rect.minX - 12 - w }
        y = rect.midY - 16
        arrow = false
    } else if arrow && x + w > usable.maxX {
        x = rect.maxX - w
    }
    let box = CGRect(x: min(max(usable.minX, x), usable.maxX - w),
                     y: min(max(usable.minY, y), usable.maxY - 32), width: w, height: 32)
    return LabelPlacement(box: box, arrow: arrow, below: below)
}

/// Beside the pointer and clear of it, on whichever side has room: what is under it stays in sight.
private func hintPlacement(_ point: CGPoint, _ size: CGSize, in bounds: CGRect) -> CGRect {
    let right = point.x + 20 + size.width <= bounds.maxX - 8
    let below = point.y + 26 + size.height <= bounds.maxY - 8
    return CGRect(origin: CGPoint(x: max(bounds.minX, right ? point.x + 20 : point.x - 20 - size.width),
                                  y: below ? point.y + 26 : point.y - 26 - size.height), size: size)
}

private func middleEllipsis(_ title: String) -> String {
    title.count <= 44 ? title : String(title.prefix(22)) + "…" + String(title.suffix(21))
}

private final class AnimationCompletion: NSObject, CAAnimationDelegate {
    private let completion: (Bool) -> Void
    init(_ completion: @escaping (Bool) -> Void) { self.completion = completion }
    func animationDidStop(_ animation: CAAnimation, finished: Bool) { completion(finished) }
}

private func uptimeMilliseconds() -> Double {
    Double(DispatchTime.now().uptimeNanoseconds) / 1_000_000
}

private func remainingGeometry(_ deadlineMs: Double, at now: Double) -> TimeInterval? {
    let ms = deadlineMs - now
    return ms.isFinite && ms > 0 && ms <= 1000 ? ms / 1000 : nil
}

private struct PointAnnotation: Decodable {
    let index: Int?
    let rect: WireRect
    let deadlineMs: Double

    // A region has no badge, and only the five contract indices may draw a pin.
    var valid: Bool {
        guard rect.valid, deadlineMs.isFinite, deadlineMs > 0 else { return false }
        if let index { return (1...5).contains(index) }
        return rect.width >= 16 && rect.height >= 16
    }

    var badge: String? { index.flatMap { (1...5).contains($0) ? String($0) : nil } }
}

private struct InkWirePoint: Decodable {
    let x: CGFloat
    let y: CGFloat
    var valid: Bool { x.isFinite && y.isFinite && abs(x) < 100_000 && abs(y) < 100_000 }
    var point: CGPoint { CGPoint(x: x, y: y) }
}

private struct InkWireOp: Decodable {
    let op: String
    let id: String?
    let rect: WireRect?
    let x: CGFloat?
    let y: CGFloat?
    let r: CGFloat?
    let x1: CGFloat?
    let y1: CGFloat?
    let x2: CGFloat?
    let y2: CGFloat?
    let k: Int?
    let text: String?
    let label: String?
    let color: String?
    let presentation: String?
    let width: CGFloat?
    let straight: Bool?
    let speed: Double?
    let keep: Bool?
    let ttlMs: Double?
    let icon: String?
    let points: [InkWirePoint]?
}

private struct InkWindow: Decodable {
    let appPid: Int32
    let windowId: CGWindowID
    let bounds: WireRect

    var permittedRect: CGRect? {
        guard bounds.valid, appPid > 1, appPid != getppid(),
              NSWorkspace.shared.frontmostApplication?.processIdentifier == appPid,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]],
              let front = list.first(where: { $0[kCGWindowLayer as String] as? Int == 0 }),
              front[kCGWindowOwnerPID as String] as? Int32 == appPid,
              front[kCGWindowNumber as String] as? CGWindowID == windowId,
              let info = front[kCGWindowBounds as String] as? NSDictionary,
              let rect = CGRect(dictionaryRepresentation: info as CFDictionary),
              rect == bounds.rect else { return nil }
        return rect
    }
}

private func inkColor(from value: String?) -> NSColor {
    switch value ?? "orange" {
    case "orange": return orange
    case "red": return NSColor(srgbRed: 220 / 255, green: 56 / 255, blue: 44 / 255, alpha: 1)
    case "amber": return NSColor(srgbRed: 235 / 255, green: 168 / 255, blue: 32 / 255, alpha: 1)
    case "green": return green
    case "blue": return NSColor(srgbRed: 46 / 255, green: 125 / 255, blue: 230 / 255, alpha: 1)
    case "white": return cream
    case "black": return night
    default:
        guard let hex = value, hex.hasPrefix("#"), (hex.count == 7 || hex.count == 9),
              let parsed = UInt64(hex.dropFirst(), radix: 16) else { return orange }
        if hex.count == 7 {
            return NSColor(
                srgbRed: CGFloat((parsed >> 16) & 0xff) / 255,
                green: CGFloat((parsed >> 8) & 0xff) / 255,
                blue: CGFloat(parsed & 0xff) / 255,
                alpha: 1
            )
        }
        return NSColor(
            srgbRed: CGFloat((parsed >> 24) & 0xff) / 255,
            green: CGFloat((parsed >> 16) & 0xff) / 255,
            blue: CGFloat((parsed >> 8) & 0xff) / 255,
            alpha: CGFloat(parsed & 0xff) / 255
        )
    }
}

/// A number to choose a control by, in the points of the whole screen space.
private struct NumberBadge: Decodable {
    let x: CGFloat
    let y: CGFloat
    let width: CGFloat
    let height: CGFloat
    let text: String
    let chosen: Bool?
    /// The control the chosen one stands for.
    let around: WireRect?

    var rect: CGRect? {
        guard [x, y, width, height].allSatisfy(\.isFinite), width > 0, width <= 60, height > 0, height <= 40,
              !text.isEmpty, text.count <= 3, text.allSatisfy(\.isNumber) else { return nil }
        return CGRect(x: x, y: y, width: width, height: height)
    }
}

private struct Command: Decodable {
    let numbers: [NumberBadge]?
    let op: String
    let displayId: String?
    let rect: WireRect?
    let x: CGFloat?
    let y: CGFloat?
    let label: String?
    let action: String?
    let step: Int?
    let id: Int?
    let inkId: Int?
    let reason: String?
    let inkOps: [InkWireOp]?
    let inkWindow: InkWindow?
    let inkFrameId: String?
    let sessionId: String?
    let generation: Int?
    let requestId: String?
    let deadlineMs: Double?
    let annotations: [PointAnnotation]?

    var geometryLifetime: TimeInterval? {
        deadlineMs.flatMap { remainingGeometry($0, at: uptimeMilliseconds()) }
    }

    func freshAnnotations(at now: Double = uptimeMilliseconds()) -> [PointAnnotation] {
        let values = annotations ?? []
        let pins = values.filter { $0.index != nil }
        let regions = values.filter { $0.index == nil }
        guard values.count <= 6, pins.count <= 5, regions.count <= 1,
              Set(pins.compactMap { $0.index }).count == pins.count else { return [] }
        return values.filter { $0.valid && remainingGeometry($0.deadlineMs, at: now) != nil }
    }
}

private final class OverlayPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class InkEntry {
    let id: String
    let keep: Bool
    let bounds: CGRect
    let layer: CALayer
    var timer: DispatchWorkItem?

    init(id: String, keep: Bool, bounds: CGRect, layer: CALayer) {
        self.id = id
        self.keep = keep
        self.bounds = bounds
        self.layer = layer
    }
}

private final class Display {
    let panel: OverlayPanel
    let canvas: CALayer
    private let annotations: CALayer
    private let inkLayer: CALayer
    private let numberLayer: CALayer
    private var annotationTimers: [DispatchWorkItem] = []
    private var inkEntries: [InkEntry] = []
    private var hintLayer: CALayer?
    let global: CGRect
    let screenId: CGDirectDisplayID
    let scale: CGFloat
    private var dismiss: DispatchWorkItem?
    private var drawing = 0
    private var previousTarget: CGRect?
    private var shownSince: TimeInterval?
    private let ease = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)
    private var filter = OneEuroFilter()
    private var trail: [(CGPoint, TimeInterval)] = []

    init(screen: NSScreen, id: CGDirectDisplayID) {
        screenId = id
        global = CGDisplayBounds(id)
        scale = screen.backingScaleFactor
        panel = OverlayPanel(contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel],
                             backing: .buffered, defer: false, screen: screen)
        panel.setFrame(screen.frame, display: false)
        panel.isReleasedWhenClosed = false
        panel.isOpaque = false
        panel.hasShadow = false
        panel.backgroundColor = .clear
        panel.ignoresMouseEvents = true
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.sharingType = .none
        panel.setAccessibilityElement(false)
        panel.setAccessibilityChildren([])
        let view = NSView(frame: CGRect(origin: .zero, size: screen.frame.size))
        view.setAccessibilityElement(false)
        view.setAccessibilityChildren([])
        view.wantsLayer = true
        let root = CALayer()
        root.frame = view.bounds
        root.contentsScale = scale
        canvas = CALayer()
        annotations = CALayer()
        inkLayer = CALayer()
        numberLayer = CALayer()
        for layer in [canvas, annotations, inkLayer, numberLayer] {
            layer.frame = view.bounds
            layer.contentsScale = scale
            layer.isGeometryFlipped = true
            layer.masksToBounds = true
            root.addSublayer(layer)
        }
        view.layer = root
        panel.contentView = view
    }

    /// The panel leaves the screen only when nothing is drawn on it.
    private func settle() {
        let drawn = [canvas, annotations, inkLayer, numberLayer].contains { $0.sublayers?.isEmpty == false }
        if !drawn && hintLayer == nil { panel.orderOut(nil) }
    }

    /// The words beside the pointer, or none with a nil title.
    func hint(_ title: String?, at point: CGPoint) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        guard let title else {
            guard hintLayer != nil else { return }
            hintLayer?.removeFromSuperlayer()
            hintLayer = nil
            return settle()
        }
        if hintLayer == nil {
            let width = (title as NSString).size(withAttributes: [.font: NSFont.boldSystemFont(ofSize: 13)]).width
            let layer = CALayer()
            layer.bounds = CGRect(x: 0, y: 0, width: min(width + 40, canvas.bounds.width), height: 30)
            layer.anchorPoint = .zero
            canvas.superlayer?.addSublayer(layer)
            layer.isGeometryFlipped = true
            _ = shape(round(layer.bounds, 10), cream.withAlphaComponent(0.55), 1, fill: night.withAlphaComponent(0.94), parent: layer)
            let dot = CGRect(x: 11, y: 11, width: 8, height: 8)
            _ = shape(CGPath(ellipseIn: dot, transform: nil), orange, fill: orange, parent: layer)
            text(title, frame: CGRect(x: 24, y: 6, width: layer.bounds.width - 32, height: 19), color: cream, size: 13, parent: layer)
            hintLayer = layer
            panel.orderFrontRegardless()
        }
        guard let layer = hintLayer else { return }
        let box = hintPlacement(local(CGRect(origin: point, size: .zero)).origin, layer.bounds.size, in: canvas.bounds)
        // The root layer has its origin at the bottom, and the pointer is measured from the top.
        layer.position = CGPoint(x: box.minX, y: canvas.bounds.height - box.maxY)
    }

    private var reduced: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    func hide(immediate: Bool = false) {
        drawing += 1
        if immediate { previousTarget = nil; shownSince = nil }
        canvas.removeAnimation(forKey: "shown")
        canvas.sublayers?.forEach { $0.removeAnimation(forKey: "progress") }
        dismiss?.cancel()
        dismiss = nil
        trail.removeAll()
        filter = OneEuroFilter()
        if immediate {
            canvas.removeAllAnimations()
            canvas.sublayers = nil
            settle()
        } else if canvas.sublayers?.isEmpty == false {
            let item = DispatchWorkItem { [weak self] in self?.hide(immediate: true) }
            dismiss = item
            let duration = reduced ? Motion.fade : Motion.exit
            animateOpacity(from: 1, to: 0, duration: duration)
            if !reduced {
                let zoom = CABasicAnimation(keyPath: "transform.scale")
                zoom.fromValue = 1
                zoom.toValue = 1.04
                zoom.duration = duration
                canvas.add(zoom, forKey: "exit")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + duration, execute: item)
        }
    }

    private func animateOpacity(from: Float, to: Float, duration: Double) {
        let opacity = CABasicAnimation(keyPath: "opacity")
        opacity.fromValue = from
        opacity.toValue = to
        opacity.duration = duration
        opacity.timingFunction = ease
        opacity.fillMode = .forwards
        opacity.isRemovedOnCompletion = false
        canvas.add(opacity, forKey: "visibility")
    }

    private func begin() {
        drawing += 1
        canvas.removeAllAnimations()
        canvas.sublayers?.forEach { $0.removeAllAnimations() }
        dismiss?.cancel()
        dismiss = nil
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        canvas.sublayers = nil
    }

    private func end(ttl: Double = 1) {
        CATransaction.commit()
        if !panel.isVisible { panel.orderFrontRegardless() }
        let item = DispatchWorkItem { [weak self] in self?.hide() }
        dismiss = item
        DispatchQueue.main.asyncAfter(deadline: .now() + ttl, execute: item)
    }

    private func shape(_ path: CGPath, _ color: NSColor, _ width: CGFloat = 0, fill: NSColor? = nil, parent: CALayer? = nil) -> CAShapeLayer {
        let layer = CAShapeLayer()
        layer.contentsScale = scale
        layer.path = path
        layer.lineWidth = width
        layer.lineJoin = .round
        layer.lineCap = .round
        layer.strokeColor = color.cgColor
        layer.fillColor = fill?.cgColor
        (parent ?? canvas).addSublayer(layer)
        return layer
    }

    private func round(_ rect: CGRect, _ radius: CGFloat) -> CGPath {
        CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)
    }

    private func clockwise(_ rect: CGRect, radius: CGFloat) -> CGPath {
        let p = CGMutablePath()
        p.move(to: CGPoint(x: rect.midX, y: rect.minY))
        p.addArc(tangent1End: CGPoint(x: rect.maxX, y: rect.minY), tangent2End: CGPoint(x: rect.maxX, y: rect.maxY), radius: radius)
        p.addArc(tangent1End: CGPoint(x: rect.maxX, y: rect.maxY), tangent2End: CGPoint(x: rect.minX, y: rect.maxY), radius: radius)
        p.addArc(tangent1End: CGPoint(x: rect.minX, y: rect.maxY), tangent2End: CGPoint(x: rect.minX, y: rect.minY), radius: radius)
        p.addArc(tangent1End: CGPoint(x: rect.minX, y: rect.minY), tangent2End: CGPoint(x: rect.maxX, y: rect.minY), radius: radius)
        p.closeSubpath()
        return p
    }

    private func text(_ title: String, frame: CGRect, color: NSColor, size: CGFloat, parent: CALayer? = nil) {
        let layer = CATextLayer()
        layer.contentsScale = scale
        layer.frame = frame
        let base = NSFont.systemFont(ofSize: size, weight: .bold)
        let font = base.fontDescriptor.withDesign(.rounded).flatMap { NSFont(descriptor: $0, size: size) } ?? base
        layer.string = NSAttributedString(string: title, attributes: [.font: font, .foregroundColor: color])
        layer.alignmentMode = .center
        layer.truncationMode = .middle
        (parent ?? canvas).addSublayer(layer)
    }

    private func looseInkText(_ title: String, frame: CGRect, size: CGFloat, parent: CALayer) {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .natural
        let layer = CATextLayer()
        layer.frame = frame
        layer.contentsScale = scale
        layer.isWrapped = true
        layer.alignmentMode = .natural
        layer.string = NSAttributedString(string: title, attributes: [
            .font: NSFont.systemFont(ofSize: size, weight: .semibold),
            .paragraphStyle: paragraph,
            .foregroundColor: cream,
            .strokeColor: night,
            .strokeWidth: -4,
        ])
        parent.addSublayer(layer)
    }

    private func naturalStroke(_ path: CGPath, in parent: CALayer) {
        let contrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
        let edge = shape(path, night, contrast ? 7 : 5, parent: parent)
        let line = shape(path, cream, contrast ? 3 : 2.5, parent: parent)
        for layer in [edge, line] {
            let animation = CABasicAnimation(keyPath: reduced ? "opacity" : "strokeEnd")
            animation.fromValue = 0
            animation.toValue = 1
            animation.duration = reduced ? Motion.fade : 0.28
            layer.add(animation, forKey: "annotationDraw")
        }
    }

    private func inkSignature(near mark: CGRect, in clip: CGRect, avoiding arrows: [CGRect], parent: CALayer) -> Bool {
        let width: CGFloat = 64
        guard clip.width >= width + 8, clip.height >= 48 else { return false }
        let room = CGRect(x: clip.minX + 4, y: clip.minY + 28,
                          width: clip.width - 8, height: clip.height - 32)
        let x = min(max(mark.minX, room.minX), room.maxX - width)
        let positions = [x] + arrows.flatMap { [$0.minX - width - 2, $0.maxX + 2] } +
            [room.minX, room.maxX - width]
        let rows = [mark.minY - 18, mark.maxY + 3, room.minY]
        let boxes = rows.flatMap { y in positions.map { CGRect(x: $0, y: y, width: width, height: 16) } }
        guard let box = boxes.first(where: { box in
            room.contains(box) && !mark.intersects(box) && !arrows.contains(where: { $0.intersects(box) })
        }) else { return false }
        let pip = CGRect(x: box.minX, y: box.minY + 5, width: 5, height: 5)
        _ = shape(CGPath(ellipseIn: pip, transform: nil), night, 1, fill: orange, parent: parent)
        looseInkText("Skyberga", frame: box.insetBy(dx: 8, dy: 0), size: 10, parent: parent)
        return true
    }

    private func label(_ title: String, by rect: CGRect, step: Int?, icon: String, protected: Bool = false,
                       large: Bool = false, first: Bool = false, moved: Bool = false) {
        guard canvas.bounds.width >= 64 && canvas.bounds.height >= 56 else { return }
        let start = canvas.sublayers?.count ?? 0
        let short = middleEllipsis(title)
        let textWidth = (short as NSString).size(withAttributes: [.font: NSFont.boldSystemFont(ofSize: 13)]).width
        let placement = labelPlacement(rect, in: canvas.bounds, width: max(64, textWidth + 44),
                                       large: large, shield: protected)
        let box = placement.box
        if placement.arrow {
            let below = placement.below
            let notch = CGMutablePath()
            let notchX = min(max(box.minX + 12, rect.midX), box.maxX - 12)
            let edge = below ? box.minY + 1 : box.maxY - 1
            notch.move(to: CGPoint(x: notchX - 6, y: edge))
            notch.addLine(to: CGPoint(x: notchX, y: edge + (below ? -8 : 8)))
            notch.addLine(to: CGPoint(x: notchX + 6, y: edge))
            notch.closeSubpath()
            _ = shape(notch, night, 1, fill: orange)
        }
        let layer = shape(round(box, 10), night, 1, fill: protected ? cream : orange)
        layer.shadowOffset = CGSize(width: 0, height: -6)
        layer.shadowOpacity = 0.32
        layer.shadowRadius = 9
        _ = shape(round(box.insetBy(dx: 1, dy: 1), 9), cream.withAlphaComponent(0.55), 1)
        let disk = CGRect(x: box.minX + 6, y: box.minY + 6, width: 20, height: 20)
        _ = shape(CGPath(ellipseIn: disk, transform: nil), brown, fill: brown)
        text(step.map(String.init) ?? icon, frame: disk.insetBy(dx: 1, dy: 2), color: cream, size: 12)
        text(short, frame: CGRect(x: box.minX + 29, y: box.minY + 7, width: box.width - 33, height: 19), color: brown, size: 13)
        if first || moved {
            let now = CACurrentMediaTime()
            for item in (canvas.sublayers ?? []).dropFirst(start) {
                let opacity = CABasicAnimation(keyPath: "opacity")
                opacity.fromValue = 0
                opacity.toValue = 1
                opacity.duration = reduced ? Motion.fade : moved ? 0.15 : 0.18
                opacity.beginTime = item.convertTime(now + (!reduced && first ? 0.08 : 0), from: nil)
                opacity.fillMode = .backwards
                opacity.timingFunction = ease
                item.add(opacity, forKey: "label-fade")
                if !reduced && first {
                    let slide = CABasicAnimation(keyPath: "transform.translation.y")
                    slide.fromValue = placement.below ? -6 : 6
                    slide.toValue = 0
                    slide.duration = opacity.duration
                    slide.beginTime = opacity.beginTime
                    slide.fillMode = .backwards
                    slide.timingFunction = ease
                    item.add(slide, forKey: "label-entrance")
                }
            }
        }
    }

    private func local(_ rect: CGRect) -> CGRect {
        rect.offsetBy(dx: -global.minX, dy: -global.minY)
    }

    private func ring(_ target: CGRect, phase: String, title: String, step: Int?, action: String?,
                      completion: ((Bool) -> Void)?) {
        let wide = target.width > 480 || target.height > 480
        let width = max(28, target.width + 12)
        let height = max(28, target.height + 12)
        let offset = 0.5 / scale
        let rect = CGRect(x: (target.midX - width / 2).rounded(.down) + offset,
                          y: (target.midY - height / 2).rounded(.down) + offset, width: width, height: height)
        let oldTarget = previousTarget
        let first = oldTarget == nil
        let moved = !first && oldTarget != rect
        let now = CACurrentMediaTime()
        previousTarget = rect
        if first || moved || phase != "show" { shownSince = phase == "show" ? now : nil }
        let outline = round(rect.insetBy(dx: -2, dy: -2), 11)
        let inner = round(rect.insetBy(dx: 2, dy: 2), 9)
        let path = clockwise(rect, radius: 10)
        let contrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
        let resting = phase == "show" || phase == "pointed"
        if resting && !contrast { _ = shape(path, orange.withAlphaComponent(0.18), 10) }
        if phase == "show", !reduced, !contrast, let started = shownSince, now - started < Motion.pulseLimit {
            let echo = shape(path, orange, 2)
            let expand = CABasicAnimation(keyPath: "path")
            expand.fromValue = path
            expand.toValue = clockwise(rect.insetBy(dx: -10, dy: -10), radius: 20)
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = 0.6
            fade.toValue = 0
            let pulse = CAAnimationGroup()
            pulse.animations = [expand, fade]
            pulse.duration = Motion.pulse
            expand.duration = pulse.duration
            fade.duration = pulse.duration
            pulse.repeatDuration = Motion.pulseLimit
            pulse.beginTime = echo.convertTime(started, from: nil)
            echo.opacity = 0
            echo.add(pulse, forKey: "pulse")
        }
        _ = shape(outline, night.withAlphaComponent(contrast ? 1 : 0.9), contrast ? 2 : 1)
        _ = shape(inner, cream.withAlphaComponent(0.95), 1)
        let line: CGFloat = contrast ? 4 : wide ? 2 : 3
        _ = shape(path, phase == "done" ? green : resting ? orange : orange.withAlphaComponent(0.35), line)
        if phase == "preclick" || phase == "approval" {
            let animated = shape(path, orange, line)
            if phase == "approval" { animated.strokeEnd = 0 }
            else {
                animated.strokeEnd = 1
                let progress = preclickAnimation(reduced: reduced)
                if let completion { progress.delegate = AnimationCompletion(completion) }
                animated.add(progress, forKey: "progress")
            }
            let point = CGRect(x: target.midX - 3.5, y: target.midY - 3.5, width: 7, height: 7)
            _ = shape(CGPath(ellipseIn: point.insetBy(dx: -1, dy: -1), transform: nil), night, 1)
            _ = shape(CGPath(ellipseIn: point, transform: nil), cream, 1, fill: orange)
        } else if phase == "pointed" {
            canvas.sublayers?.last.flatMap { $0 as? CAShapeLayer }?.lineDashPattern = [8, 5]
        }
        if phase != "preclick" && !reduced && (first || moved) {
            for layer in canvas.sublayers ?? [] {
                let spring = CASpringAnimation(keyPath: "transform")
                spring.mass = 1
                spring.stiffness = 210
                spring.damping = 24
                let source = oldTarget ?? rect
                let origin = CATransform3DMakeTranslation(source.midX, source.midY, 0)
                let scaleX = first ? 1.18 : source.width / rect.width
                let scaleY = first ? 1.18 : source.height / rect.height
                let scaled = CATransform3DScale(origin, scaleX, scaleY, 1)
                spring.fromValue = NSValue(caTransform3D: CATransform3DTranslate(scaled, -rect.midX, -rect.midY, 0))
                spring.toValue = NSValue(caTransform3D: CATransform3DIdentity)
                spring.duration = first ? Motion.entrance : Motion.move
                layer.add(spring, forKey: "ring-transition")
            }
        }
        let hint: String
        switch action {
        case "type_text", "browser_type": hint = "I’ll type here"
        case "scroll": hint = "I’ll scroll here"
        case "browser_navigate": hint = "I’ll open this page"
        default: hint = "I’ll click here"
        }
        let caption = phase == "approval" ? NSLocalizedString("Waiting for your approval", comment: "Skyberga overlay") :
            phase == "preclick" ? hint : title
        if !caption.isEmpty {
            label(caption, by: rect, step: step, icon: phase == "done" ? "✓" : phase == "preclick" ? "↗" : "•",
                  large: wide, first: first && phase != "preclick", moved: moved && phase != "preclick")
        }
    }

    private func confirmDrawing(_ completion: ((Bool) -> Void)?) -> ((Bool) -> Void)? {
        guard let completion else { return nil }
        let id = drawing
        return { [weak self] finished in
            guard let self else { completion(false); return }
            completion(finished && self.drawing == id && self.panel.isVisible && self.panel.occlusionState.contains(.visible))
        }
    }

    private func confirmShow(_ completion: ((Bool) -> Void)?) {
        guard let completion else { return }
        let animation = CABasicAnimation(keyPath: "opacity")
        animation.fromValue = 0
        animation.toValue = 1
        animation.duration = reduced ? Motion.fade : Motion.entrance
        animation.timingFunction = ease
        animation.delegate = AnimationCompletion(completion)
        canvas.add(animation, forKey: "shown")
    }

    func draw(_ command: Command, completion: ((Bool) -> Void)?) -> Bool {
        guard let wire = command.rect, wire.valid else { return false }
        let ttl = command.op == "shield" ? 1 : command.geometryLifetime ?? 0
        guard ttl > 0 else { return false }
        let clipped = local(wire.rect).intersection(canvas.bounds)
        guard !clipped.isNull && !clipped.isEmpty else { return false }
        begin()
        if command.op == "shield" {
            trail.removeAll()
            filter = OneEuroFilter()
            let rect = clipped.insetBy(dx: -8, dy: -8).intersection(canvas.bounds)
            let path = round(rect, 11)
            _ = shape(path, night, 1, fill: night.withAlphaComponent(0.94))
            let stripes = CGMutablePath()
            var x = rect.minX
            while x < rect.maxX + rect.height {
                stripes.move(to: CGPoint(x: x - rect.height, y: rect.maxY))
                stripes.addLine(to: CGPoint(x: x, y: rect.minY))
                x += 14
            }
            let hatching = shape(stripes, cream.withAlphaComponent(0.14), 7)
            let mask = CAShapeLayer()
            mask.path = path
            hatching.mask = mask
            _ = shape(round(rect.insetBy(dx: 2, dy: 2), 10), cream, 1.5)
            label(rect.width < 230 ? "Protected" : "Protected · nothing here is captured", by: rect, step: nil, icon: "◆", protected: true)
        } else {
            ring(local(wire.rect), phase: command.op, title: command.label ?? "", step: command.step, action: command.action,
                 completion: command.op == "preclick" ? confirmDrawing(completion) : nil)
            if command.op == "show" { confirmShow(confirmDrawing(completion)) }
        }
        end(ttl: command.op == "done" ? min(0.3, ttl) : ttl)
        return true
    }

    func offscreen(_ point: CGPoint, ttl: TimeInterval, completion: ((Bool) -> Void)?) {
        begin()
        let x = point.x - global.minX
        let y = point.y - global.minY
        let usable = canvas.bounds.insetBy(dx: 30, dy: 30)
        let horizontal = x < usable.minX || x > usable.maxX
        let arrow = horizontal ? (x < usable.minX ? "←" : "→") : (y < usable.minY ? "↑" : "↓")
        let center = CGPoint(x: min(max(x, usable.minX), usable.maxX), y: min(max(y, usable.minY), usable.maxY))
        let box = CGRect(x: center.x - 14, y: center.y - 14, width: 28, height: 28)
        _ = shape(round(box, 9), night, 1, fill: orange)
        _ = shape(round(box.insetBy(dx: 1, dy: 1), 8), cream, 1)
        text(arrow, frame: box.insetBy(dx: 2, dy: 2), color: brown, size: 19)
        let direction = horizontal ? (x < usable.minX ? "left" : "right") : (y < usable.minY ? "up" : "down")
        label("Scroll " + direction, by: box, step: nil, icon: arrow)
        confirmShow(confirmDrawing(completion))
        end(ttl: ttl)
    }

    func clearAnnotations() {
        annotationTimers.forEach { $0.cancel() }
        annotationTimers.removeAll()
        annotations.sublayers = nil
        settle()
    }

    /// They stay until the next list, which is empty when they go away.
    func drawNumbers(_ values: [NumberBadge]) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        numberLayer.sublayers = nil
        for value in values.prefix(30) {
            guard let rect = value.rect, global.contains(CGPoint(x: rect.midX, y: rect.midY)) else { continue }
            let box = local(rect)
            let chosen = value.chosen == true
            let dark = NSColor(srgbRed: 42 / 255, green: 28 / 255, blue: 20 / 255, alpha: 1)
            if chosen, let around = value.around, around.valid {
                let outline = local(around.rect).insetBy(dx: -4, dy: -4)
                _ = shape(round(outline, 9), orange, 3, parent: numberLayer)
            }
            _ = shape(round(box, box.height / 2), orange, 0, fill: orange, parent: numberLayer)
            if !chosen {
                let inner = box.insetBy(dx: 2, dy: 2)
                _ = shape(round(inner, inner.height / 2), night, 0, fill: night, parent: numberLayer)
            }
            let size: CGFloat = chosen ? 15.5 : 12.5
            text(value.text, frame: box.insetBy(dx: 0, dy: (box.height - size - 3) / 2),
                 color: chosen ? dark : cream, size: size, parent: numberLayer)
        }
        CATransaction.commit()
        if numberLayer.sublayers?.isEmpty == false { panel.orderFrontRegardless() }
        else { settle() }
    }

    func drawAnnotations(_ values: [PointAnnotation]) {
        annotationTimers.forEach { $0.cancel() }
        annotationTimers.removeAll()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        annotations.sublayers = nil
        for value in values {
            guard remainingGeometry(value.deadlineMs, at: uptimeMilliseconds()) != nil else { continue }
            let frame = local(value.rect.rect)
            if let _ = value.badge {
                guard global.contains(CGPoint(x: value.rect.rect.midX, y: value.rect.rect.midY)) else { continue }
            } else {
                guard annotations.bounds.intersects(frame) else { continue }
            }
            let group = CALayer()
            group.frame = annotations.bounds
            annotations.addSublayer(group)
            if let number = value.badge {
                let badge = CGRect(
                    x: min(max(frame.minX - 10, 4), annotations.bounds.maxX - 28),
                    y: min(max(frame.minY - 10, 4), annotations.bounds.maxY - 28),
                    width: 24, height: 24)
                _ = shape(round(badge, 12), night, 1, fill: orange, parent: group)
                _ = shape(round(badge.insetBy(dx: 2, dy: 2), 10), cream, 1, fill: night, parent: group)
                text(number, frame: badge.insetBy(dx: 1, dy: 3), color: cream, size: 13, parent: group)
            } else {
                let path = round(frame, 5)
                _ = shape(path, night, 5, fill: night.withAlphaComponent(0.13), parent: group)
                _ = shape(path, cream, 3, parent: group)
                let dashes = shape(path, orange, 2, parent: group)
                dashes.lineDashPattern = [7, 5]
            }
            let remove = DispatchWorkItem { [weak self, weak group] in
                guard let self, let group, group.superlayer === self.annotations else { return }
                group.removeFromSuperlayer()
                self.settle()
            }
            guard remainingGeometry(value.deadlineMs, at: uptimeMilliseconds()) != nil else {
                group.removeFromSuperlayer()
                continue
            }
            annotationTimers.append(remove)
            let deadline = DispatchTime(uptimeNanoseconds: UInt64(value.deadlineMs * 1_000_000))
            DispatchQueue.main.asyncAfter(deadline: deadline, execute: remove)
        }
        CATransaction.commit()
        if annotations.sublayers?.isEmpty == false { panel.orderFrontRegardless() }
        else { settle() }
    }

    func clearInk() -> Int {
        let removed = inkEntries.count
        inkEntries.forEach { $0.timer?.cancel(); $0.layer.removeFromSuperlayer() }
        inkEntries.removeAll()
        settle()
        return removed
    }

    func applyInk(_ ops: [InkWireOp], within window: CGRect) -> (drawnIds: [String], erased: Int, cleared: Int) {
        var drawnIds: [String] = []
        var erased = 0
        var cleared = 0
        let localPt: (CGPoint) -> CGPoint = { CGPoint(x: $0.x - self.global.minX, y: $0.y - self.global.minY) }
        let localRect: (CGRect) -> CGRect = { CGRect(x: $0.minX - self.global.minX, y: $0.minY - self.global.minY, width: $0.width, height: $0.height) }
        let clipped = localRect(window).intersection(inkLayer.bounds)
        guard !clipped.isNull && !clipped.isEmpty else { return ([], 0, 0) }
        let arrowBounds: [CGRect] = ops.compactMap { op in
            guard op.op == "arrow", let x1 = op.x1, let y1 = op.y1,
                  let x2 = op.x2, let y2 = op.y2 else { return nil }
            let a = localPt(CGPoint(x: x1, y: y1))
            let b = localPt(CGPoint(x: x2, y: y2))
            return CGRect(x: min(a.x, b.x), y: min(a.y, b.y),
                          width: abs(a.x - b.x), height: abs(a.y - b.y)).insetBy(dx: -22, dy: -22)
        }

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        for op in ops {
            if op.op == "clear" {
                cleared += clearInk()
                continue
            }
            if op.op == "erase" {
                if let targetId = op.id {
                    let before = inkEntries.count
                    inkEntries.removeAll { entry in
                        if entry.id == targetId {
                            entry.timer?.cancel()
                            entry.layer.removeFromSuperlayer()
                            return true
                        }
                        return false
                    }
                    erased += before - inkEntries.count
                } else if let r = op.rect, r.valid {
                    let region = localRect(r.rect)
                    let before = inkEntries.count
                    inkEntries.removeAll { entry in
                        if entry.bounds.intersects(region) {
                            entry.timer?.cancel()
                            entry.layer.removeFromSuperlayer()
                            return true
                        }
                        return false
                    }
                    erased += before - inkEntries.count
                }
                continue
            }

            guard inkEntries.count < 48 else { continue }
            let keep = op.keep == true
            if keep && inkEntries.filter(\.keep).count >= 32 { continue }
            let entryId = op.id ?? UUID().uuidString
            inkEntries.removeAll { entry in
                if entry.id == entryId {
                    entry.timer?.cancel()
                    entry.layer.removeFromSuperlayer()
                    return true
                }
                return false
            }

            let guided = op.presentation == "guide"
            let color = op.presentation == nil ? inkColor(from: op.color) : orange
            let lineWidth = min(max(op.width ?? 3, 1), 24)
            let group = CALayer()
            group.frame = inkLayer.bounds
            group.contentsScale = scale
            var entryBounds = CGRect.zero

            switch op.op {
            case "box":
                guard let r = op.rect, r.valid else { continue }
                let f = localRect(r.rect)
                entryBounds = f
                if guided { naturalStroke(round(f, 8), in: group) }
                else { _ = shape(round(f, 8), color, lineWidth, parent: group) }
                if let lbl = op.label { drawInkPill(lbl, at: CGPoint(x: f.minX, y: max(4, f.minY - 26)), color: color, parent: group) }
            case "ellipse":
                guard let r = op.rect, r.valid else { continue }
                let f = localRect(r.rect)
                entryBounds = f
                let path = CGPath(ellipseIn: f, transform: nil)
                if guided { naturalStroke(path, in: group) }
                else { _ = shape(path, color, lineWidth, parent: group) }
                if let lbl = op.label { drawInkPill(lbl, at: CGPoint(x: f.minX, y: max(4, f.minY - 26)), color: color, parent: group) }
            case "circle":
                guard let x = op.x, let y = op.y, let r = op.r, x.isFinite, y.isFinite, r.isFinite, r > 0 else { continue }
                let c = localPt(CGPoint(x: x, y: y))
                let f = CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2)
                entryBounds = f
                _ = shape(CGPath(ellipseIn: f, transform: nil), color, lineWidth, fill: color.withAlphaComponent(0.10), parent: group)
                if let lbl = op.label { drawInkPill(lbl, at: CGPoint(x: f.minX, y: max(4, f.minY - 26)), color: color, parent: group) }
            case "line":
                guard let x1 = op.x1, let y1 = op.y1, let x2 = op.x2, let y2 = op.y2 else { continue }
                let p1 = localPt(CGPoint(x: x1, y: y1)), p2 = localPt(CGPoint(x: x2, y: y2))
                let path = CGMutablePath()
                path.move(to: p1); path.addLine(to: p2)
                entryBounds = path.boundingBox.insetBy(dx: -lineWidth, dy: -lineWidth)
                _ = shape(path, color, lineWidth, parent: group)
            case "arrow":
                guard let x1 = op.x1, let y1 = op.y1, let x2 = op.x2, let y2 = op.y2 else { continue }
                let p1 = localPt(CGPoint(x: x1, y: y1)), p2 = localPt(CGPoint(x: x2, y: y2))
                let path = CGMutablePath()
                path.move(to: p1)
                let mid = CGPoint(x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2)
                let dx = p2.x - p1.x, dy = p2.y - p1.y
                let length = max(1, hypot(dx, dy))
                let bow = min(18, length / 4)
                let ctrl = op.straight == true ? mid : CGPoint(x: mid.x - dy * bow / length, y: mid.y + dx * bow / length)
                if op.straight == true { path.addLine(to: p2) } else { path.addQuadCurve(to: p2, control: ctrl) }
                let angle = atan2(p2.y - ctrl.y, p2.x - ctrl.x)
                let head: CGFloat = max(10, lineWidth * 3.2)
                path.move(to: p2)
                path.addLine(to: CGPoint(x: p2.x - head * cos(angle - 0.45), y: p2.y - head * sin(angle - 0.45)))
                path.move(to: p2)
                path.addLine(to: CGPoint(x: p2.x - head * cos(angle + 0.45), y: p2.y - head * sin(angle + 0.45)))
                entryBounds = path.boundingBox.insetBy(dx: -lineWidth, dy: -lineWidth)
                if guided { naturalStroke(path, in: group) }
                else { _ = shape(path, color, lineWidth, parent: group) }
                if let lbl = op.label { drawInkPill(lbl, at: CGPoint(x: p1.x, y: max(4, p1.y - 24)), color: color, parent: group) }
            case "stroke", "pen", "marker":
                guard let pts = op.points, pts.count >= 2, pts.allSatisfy(\.valid) else { continue }
                let path = CGMutablePath()
                let mapped = pts.map { localPt($0.point) }
                path.move(to: mapped[0])
                for pt in mapped.dropFirst() { path.addLine(to: pt) }
                let strokeColor = op.op == "marker" ? color.withAlphaComponent(0.38) : color
                let strokeLayer = shape(path, strokeColor, lineWidth, parent: group)
                entryBounds = path.boundingBox.insetBy(dx: -lineWidth, dy: -lineWidth)
                if !reduced && (op.op == "pen" || op.op == "marker") {
                    let speed = max(50, min(op.speed ?? 750, 4000))
                    let anim = CABasicAnimation(keyPath: "strokeEnd")
                    anim.fromValue = 0; anim.toValue = 1
                    anim.duration = max(0.08, min(1.8, Double(entryBounds.width + entryBounds.height) / speed))
                    strokeLayer.add(anim, forKey: "inkDraw")
                }
            case "step":
                guard let x = op.x, let y = op.y, let k = op.k else { continue }
                let p = localPt(CGPoint(x: x, y: y))
                let badge = CGRect(x: p.x - 13, y: p.y - 13, width: 26, height: 26)
                entryBounds = badge
                _ = shape(round(badge, 13), night, guided ? 0 : 1.5, fill: color, parent: group)
                text(String(k), frame: badge.insetBy(dx: 1, dy: 4), color: night, size: 13, parent: group)
                if let lbl = op.label { drawInkPill(lbl, at: CGPoint(x: badge.maxX + 6, y: badge.minY), color: color, parent: group) }
            case "label":
                guard let x = op.x, let y = op.y, let txt = op.text else { continue }
                let p = localPt(CGPoint(x: x, y: y))
                entryBounds = drawInkPill(txt, at: p, color: color, parent: group)
            case "text":
                guard let x = op.x, let y = op.y, let txt = op.text else { continue }
                let p = localPt(CGPoint(x: x, y: y))
                let width = min(340, clipped.maxX - p.x - 12)
                let lines = min(3, max(1, Int(ceil(CGFloat(txt.count * 10) / max(1, width)))))
                let box = CGRect(x: p.x, y: p.y, width: width, height: CGFloat(lines * 24 + 4))
                guard width >= 60, clipped.contains(box) else { continue }
                entryBounds = box
                looseInkText(txt, frame: box, size: 18, parent: group)
            case "card", "answer":
                guard let x = op.x, let y = op.y, let txt = op.text else { continue }
                let p = localPt(CGPoint(x: x, y: y))
                let maxW: CGFloat = op.op == "answer" ? 420 : 320
                let lines = max(1, min(18, Int(ceil(Double(txt.count) / 42.0)) + txt.filter({ $0 == "\n" }).count))
                let box = CGRect(
                    x: min(max(8, p.x), max(8, inkLayer.bounds.maxX - maxW - 8)),
                    y: min(max(8, p.y), max(8, inkLayer.bounds.maxY - CGFloat(lines * 18 + 24) - 8)),
                    width: maxW,
                    height: CGFloat(lines * 18 + 24)
                )
                entryBounds = box
                _ = shape(round(box, 12), color.withAlphaComponent(0.75), 1.5, fill: night.withAlphaComponent(0.92), parent: group)
                let labelLayer = CATextLayer()
                labelLayer.contentsScale = scale
                labelLayer.frame = box.insetBy(dx: 12, dy: 10)
                labelLayer.isWrapped = true
                labelLayer.string = txt
                labelLayer.fontSize = 12.5
                labelLayer.foregroundColor = cream.cgColor
                group.addSublayer(labelLayer)
            default: continue
            }

            if drawnIds.isEmpty && !inkSignature(near: entryBounds, in: clipped, avoiding: arrowBounds, parent: group) { continue }
            let mask = CAShapeLayer()
            mask.path = CGPath(rect: clipped, transform: nil)
            group.mask = mask
            inkLayer.addSublayer(group)
            let entry = InkEntry(id: entryId, keep: keep, bounds: entryBounds, layer: group)
            if !keep {
                let ttl = max(1.0, (op.ttlMs ?? 6000) / 1000.0)
                let expire = DispatchWorkItem { [weak self, weak entry] in
                    guard let self, let entry else { return }
                    entry.layer.removeFromSuperlayer()
                    self.inkEntries.removeAll { $0 === entry }
                    self.settle()
                }
                entry.timer = expire
                DispatchQueue.main.asyncAfter(deadline: .now() + ttl, execute: expire)
            }
            inkEntries.append(entry)
            drawnIds.append(entryId)
        }
        CATransaction.commit()
        if !inkEntries.isEmpty { panel.orderFrontRegardless() }
        return (drawnIds, erased, cleared)
    }

    @discardableResult
    private func drawInkPill(_ title: String, at origin: CGPoint, color: NSColor, parent: CALayer) -> CGRect {
        let w = min(260, max(56, CGFloat(title.count) * 7.5 + 22))
        let box = CGRect(
            x: min(max(4, origin.x), max(4, inkLayer.bounds.maxX - w - 4)),
            y: min(max(4, origin.y), max(4, inkLayer.bounds.maxY - 26)),
            width: w,
            height: 24
        )
        _ = shape(round(box, 12), color, 1.5, fill: night.withAlphaComponent(0.9), parent: parent)
        text(middleEllipsis(title), frame: box.insetBy(dx: 8, dy: 3), color: cream, size: 12, parent: parent)
        return box
    }

    func pointer(_ position: CGPoint) {
        let now = ProcessInfo.processInfo.systemUptime
        let sample = filter.smooth(position, at: now)
        let point = CGPoint(x: sample.x - global.minX, y: sample.y - global.minY)
        trail.removeAll { now - $0.1 > 0.6 }
        if trail.count >= 72 { trail.removeFirst() }
        if !reduced { trail.append((point, now)) }
        begin()
        if !reduced && trail.count > 1 {
            for (prev, next) in zip(trail, trail.dropFirst()) {
                let fraction = max(0, 1 - (now - next.1) / 0.6)
                let path = CGMutablePath()
                path.move(to: prev.0)
                path.addLine(to: next.0)
                _ = shape(path, night.withAlphaComponent(0.5 * fraction), 6 * fraction)
                _ = shape(path, orange.withAlphaComponent(fraction), 5 * fraction)
                _ = shape(path, cream.withAlphaComponent(fraction), 1.5 * fraction)
            }
        }
        let circle = CGRect(x: point.x - 15, y: point.y - 15, width: 30, height: 30)
        _ = shape(CGPath(ellipseIn: circle.insetBy(dx: -2, dy: -2), transform: nil), night, 1)
        _ = shape(CGPath(ellipseIn: circle, transform: nil), orange, 3)
        _ = shape(CGPath(ellipseIn: circle.insetBy(dx: 2, dy: 2), transform: nil), cream, 1)
        end()
    }
}

private final class Overlay {
    private var displays = [Display]()
    private var hintTimer: Timer?
    private var inkWatch: (id: String, window: InkWindow, observer: AXObserver, expiry: TimeInterval)?
    private var inkInput: Any?

    func invalidateInk() {
        if let inkInput { NSEvent.removeMonitor(inkInput); self.inkInput = nil }
        guard let watch = inkWatch else { return }
        inkWatch = nil
        CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(watch.observer), .commonModes)
        displays.forEach { _ = $0.clearInk() }
        send(["inkRevoked": watch.id])
    }

    private func watchInk(_ id: String, window: InkWindow) -> Bool {
        invalidateInk()
        guard id.count == 32, id.allSatisfy({ $0.isASCII && $0.isHexDigit }),
              let rect = window.permittedRect else { return false }
        let app = AXUIElementCreateApplication(window.appPid)
        AXUIElementSetMessagingTimeout(app, 0.1)
        var focusedValue: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &focusedValue) == .success,
              let focusedValue, CFGetTypeID(focusedValue) == AXUIElementGetTypeID() else { return false }
        let focused = unsafeBitCast(focusedValue, to: AXUIElement.self)
        var positionValue: CFTypeRef?
        var sizeValue: CFTypeRef?
        var position = CGPoint.zero
        var size = CGSize.zero
        guard AXUIElementCopyAttributeValue(focused, kAXPositionAttribute as CFString, &positionValue) == .success,
              AXUIElementCopyAttributeValue(focused, kAXSizeAttribute as CFString, &sizeValue) == .success,
              let positionValue, CFGetTypeID(positionValue) == AXValueGetTypeID(),
              let sizeValue, CFGetTypeID(sizeValue) == AXValueGetTypeID(),
              AXValueGetValue(unsafeBitCast(positionValue, to: AXValue.self), .cgPoint, &position),
              AXValueGetValue(unsafeBitCast(sizeValue, to: AXValue.self), .cgSize, &size),
              rect == CGRect(origin: position, size: size) else { return false }
        var observer: AXObserver?
        let callback: AXObserverCallback = { _, _, _, context in
            if let context { Unmanaged<Overlay>.fromOpaque(context).takeUnretainedValue().invalidateInk() }
        }
        guard AXObserverCreate(window.appPid, callback, &observer) == .success, let observer else { return false }
        let context = Unmanaged.passUnretained(self).toOpaque()
        guard AXObserverAddNotification(observer, app, kAXFocusedWindowChangedNotification as CFString, context) == .success,
              AXObserverAddNotification(observer, focused, kAXMovedNotification as CFString, context) == .success,
              AXObserverAddNotification(observer, focused, kAXResizedNotification as CFString, context) == .success,
              AXObserverAddNotification(observer, focused, kAXUIElementDestroyedNotification as CFString, context) == .success,
              window.permittedRect == rect else { return false }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .commonModes)
        inkWatch = (id, window, observer, ProcessInfo.processInfo.systemUptime + 8)
        inkInput = NSEvent.addGlobalMonitorForEvents(matching: [.scrollWheel, .keyDown]) { [weak self] event in
            if event.type == .scrollWheel || event.keyCode == 53 { self?.invalidateInk() }
        }
        return true
    }

    func rebuild() {
        hide()
        displays = NSScreen.screens.compactMap { screen in
            guard let id = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value else { return nil }
            return Display(screen: screen, id: id)
        }
        send(["windows": displays.map { $0.panel.windowNumber }.filter { $0 > 0 },
              "uptimeMs": uptimeMilliseconds()])
    }

    /// Follows the pointer until the button goes down, pointing ends or its time is over.
    func hint(_ title: String?) {
        hintTimer?.invalidate()
        hintTimer = nil
        displays.forEach { $0.hint(nil, at: .zero) }
        guard let title, !title.isEmpty, title.count <= 80 else { return }
        let until = ProcessInfo.processInfo.systemUptime + 30
        let timer = Timer(timeInterval: 1 / 30, repeats: true) { [weak self] _ in
            guard let self else { return }
            guard ProcessInfo.processInfo.systemUptime < until,
                  !CGEventSource.buttonState(.hidSystemState, button: .left),
                  let point = CGEvent(source: nil)?.location else { return self.hint(nil) }
            self.displays.forEach { $0.hint($0.global.contains(point) ? title : nil, at: point) }
        }
        RunLoop.main.add(timer, forMode: .common)
        hintTimer = timer
    }

    func hide() {
        hint(nil)
        invalidateInk()
        displays.forEach { display in
            display.clearAnnotations()
            display.drawNumbers([])
            _ = display.clearInk()
            display.hide(immediate: true)
        }
    }

    func apply(_ command: Command) {
        let completion: ((Bool) -> Void)?
        if let id = command.id, let sessionId = command.sessionId, let generation = command.generation,
           let requestId = command.requestId, let action = command.action {
            completion = { [weak self] finished in
                self?.send(["ack": id, "sessionId": sessionId, "generation": generation, "requestId": requestId,
                            "action": action, "completed": finished, "uptimeMs": uptimeMilliseconds()])
            }
        } else {
            completion = nil
        }
        switch command.op {
        case "hide":
            invalidateInk()
            displays.forEach { $0.hide() }
        case "hint":
            hint(command.label)
            return
        case "clearInk":
            let cleared = displays.reduce(0) { $0 + $1.clearInk() }
            invalidateInk()
            send(["inkCleared": cleared, "reason": command.reason ?? "user"])
            return
        case "watchInk":
            let ok: Bool
            if let id = command.inkFrameId, let window = command.inkWindow {
                ok = watchInk(id, window: window)
            } else { ok = false }
            if let inkId = command.inkId { send(["inkAck": inkId, "ok": ok]) }
            return
        case "ink":
            let ops = command.inkOps ?? []
            let target = displays.first { String($0.screenId) == command.displayId }
            if let target, let watch = inkWatch, watch.id == command.inkFrameId,
               watch.expiry > ProcessInfo.processInfo.systemUptime,
               let window = watch.window.permittedRect {
                let res = target.applyInk(ops, within: window)
                if let inkId = command.inkId {
                    send(["inkAck": inkId, "ok": true, "drawnIds": res.drawnIds, "erased": res.erased, "cleared": res.cleared])
                }
            } else if let inkId = command.inkId {
                invalidateInk()
                send(["inkAck": inkId, "ok": false, "drawnIds": [], "erased": 0, "cleared": 0])
            }
            return
        case "numbers":
            let values = command.numbers ?? []
            displays.forEach { $0.drawNumbers(values) }
            return
        case "annotations":
            let values = command.freshAnnotations()
            displays.forEach { $0.drawAnnotations(values) }
        case "pointer":
            if let x = command.x, let y = command.y, x.isFinite, y.isFinite {
                let point = CGPoint(x: x, y: y)
                if let display = displays.first(where: { $0.global.contains(point) }) {
                    displays.filter { $0 !== display }.forEach { $0.hide(immediate: true) }
                    display.pointer(point)
                }
            }
        case "show", "approval", "preclick", "done", "shield", "pointed":
            if let rect = command.rect, rect.valid {
                let center = CGPoint(x: rect.rect.midX, y: rect.rect.midY)
                let display = displays.first { String($0.screenId) == command.displayId && $0.global.contains(center) }
                    ?? displays.first { $0.global.contains(center) }
                displays.filter { $0 !== display }.forEach { $0.hide(immediate: true) }
                if let display {
                    if display.draw(command, completion: completion) { return }
                } else if command.op == "show", let ttl = command.geometryLifetime, let closest = displays.min(by: { distance(center, $0.global) < distance(center, $1.global) }) {
                    closest.offscreen(center, ttl: ttl, completion: completion)
                    return
                }
            }
        default: break
        }
        completion?(false)
    }

    private func distance(_ point: CGPoint, _ rect: CGRect) -> CGFloat {
        let x = max(rect.minX - point.x, 0, point.x - rect.maxX)
        let y = max(rect.minY - point.y, 0, point.y - rect.maxY)
        return hypot(x, y)
    }

    private func send(_ value: [String: Any]) {
        guard let line = try? JSONSerialization.data(withJSONObject: value) else { return }
        FileHandle.standardOutput.write(line + Data([10]))
    }
}

#if SKYBERGA_TEST
let testScreen = CGRect(x: 0, y: 0, width: 900, height: 700)
let testTarget = CGRect(x: 100, y: 100, width: 600, height: 500)
private let testWide = labelPlacement(testTarget, in: testScreen, width: 160, large: true, shield: false)
precondition(testTarget.contains(testWide.box) && testWide.box.origin == CGPoint(x: 112, y: 112) && !testWide.arrow)
private let testSmall = labelPlacement(CGRect(x: 300, y: 610, width: 50, height: 50), in: testScreen, width: 160, large: false, shield: false)
precondition(!testSmall.below && testSmall.box.maxY == 598)
for point in [CGPoint(x: 5, y: 5), CGPoint(x: 450, y: 350), CGPoint(x: 895, y: 5), CGPoint(x: 895, y: 695), CGPoint(x: 5, y: 695)] {
    let box = hintPlacement(point, CGSize(width: 220, height: 30), in: testScreen)
    precondition(testScreen.contains(box) && !box.intersects(CGRect(x: point.x - 18, y: point.y - 24, width: 36, height: 48)))
}
let title = middleEllipsis(String(repeating: "あ", count: 40) + "EndOfLabel")
precondition(title.count == 44 && title.contains("…") && title.hasSuffix("EndOfLabel"))
let regularPreclick = preclickAnimation(reduced: false)
let reducedPreclick = preclickAnimation(reduced: true) as! CAKeyframeAnimation
precondition(regularPreclick.duration == 0.45 && reducedPreclick.duration == 0.45 && Motion.fade == 0.12)
precondition(reducedPreclick.calculationMode == .discrete)
precondition((reducedPreclick.values as? [NSNumber])?.map(\.doubleValue) == [0, 0.25, 0.5, 0.75])
precondition(reducedPreclick.keyTimes?.map(\.doubleValue) == [0, 0.25, 0.5, 0.75, 1])
private let testRegion = WireRect(x: 10, y: 12, width: 16, height: 16)
for index in 1...5 {
    let pin = PointAnnotation(index: index, rect: testRegion, deadlineMs: 900)
    precondition(pin.valid && pin.badge == String(index))
}
precondition(!PointAnnotation(index: 6, rect: testRegion, deadlineMs: 100).valid)
precondition(!PointAnnotation(index: 1, rect: testRegion, deadlineMs: 0).valid)
precondition(PointAnnotation(index: nil, rect: testRegion, deadlineMs: 100).valid)
precondition(!PointAnnotation(index: nil,
    rect: WireRect(x: 1, y: 2, width: 15, height: 50), deadlineMs: 100).valid)
private let decodedAt = uptimeMilliseconds()
private let queuedAnnotations = try JSONDecoder().decode(Command.self, from: JSONSerialization.data(withJSONObject: [
    "op": "annotations",
    "annotations": [
        ["index": 1, "rect": ["x": 10, "y": 12, "width": 16, "height": 16], "deadlineMs": decodedAt + 20],
        ["rect": ["x": 10, "y": 12, "width": 16, "height": 16], "deadlineMs": decodedAt + 950],
    ],
]))
precondition(queuedAnnotations.freshAnnotations(at: decodedAt).count == 2)
var queueTestRan = false
DispatchQueue.main.async {
    let fresh = queuedAnnotations.freshAnnotations()
    precondition(fresh.count == 1 && fresh[0].index == nil)
    queueTestRan = true
}
Thread.sleep(forTimeInterval: 0.213)
RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.05))
precondition(queueTestRan)
private let decodedInk = try JSONDecoder().decode(Command.self, from: JSONSerialization.data(withJSONObject: [
    "op": "ink",
    "inkId": 7,
    "inkOps": [
        ["op": "arrow", "id": "a1", "x1": 10, "y1": 10, "x2": 120, "y2": 80, "color": "orange", "keep": true],
        ["op": "card", "id": "c1", "x": 40, "y": 40, "text": "Click Save", "color": "#F58A1F"],
    ],
]))
precondition(decodedInk.op == "ink" && decodedInk.inkId == 7 && decodedInk.inkOps?.count == 2)
private let decodedClearInk = try JSONDecoder().decode(Command.self, from: JSONSerialization.data(withJSONObject: [
    "op": "clearInk",
    "reason": "user",
]))
precondition(decodedClearInk.op == "clearInk" && decodedClearInk.reason == "user")
precondition(inkColor(from: "#FF0000").redComponent > 0.9)
print("Skyberga overlay ink decode and palette checks passed")
print("Skyberga overlay discards expired geometry after a delayed main queue")
print("Skyberga point badge and drag-region checks passed")
print("Skyberga overlay layout and motion checks passed")
#else
let app = NSApplication.shared
do {
    guard CommandLine.arguments.count == 1 else { exit(2) }
    app.setActivationPolicy(.accessory)
    let overlay = Overlay()
    overlay.rebuild()
    let screens = NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { _ in overlay.rebuild() }
    let spaces = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { _ in overlay.rebuild() }
    let activation = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { _ in overlay.invalidateInk() }
    let session = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.sessionDidResignActiveNotification, object: nil, queue: .main) { _ in overlay.invalidateInk() }
    DispatchQueue.global(qos: .userInteractive).async {
        while let line = readLine() {
            if line.utf8.count <= 32768, let command = try? JSONDecoder().decode(Command.self, from: Data(line.utf8)) {
                DispatchQueue.main.async { overlay.apply(command) }
            }
        }
        DispatchQueue.main.async { app.stop(nil); exit(0) }
    }
    app.run()
    NotificationCenter.default.removeObserver(screens)
    NSWorkspace.shared.notificationCenter.removeObserver(spaces)
    NSWorkspace.shared.notificationCenter.removeObserver(activation)
    NSWorkspace.shared.notificationCenter.removeObserver(session)
}
#endif
