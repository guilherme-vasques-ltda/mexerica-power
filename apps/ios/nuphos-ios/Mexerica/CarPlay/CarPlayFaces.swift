#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import UIKit

/// The Mexeriquinhas as the car's templates take them: one flat picture for each face, on its tint,
/// with the dot that says something waits (orange) or the Bot works (green) drawn on it. The words
/// beside it say the same. Every face ships with the app, so nothing is downloaded while driving.
@MainActor
enum CarPlayFaces {
    private struct Key: Hashable {
        let face: CarPlayFace
        let mark: CarPlayMark?
        let side: CGFloat
        let scale: CGFloat
    }

    private static var drawn: [Key: UIImage] = [:]

    static func image(_ face: CarPlayFace, mark: CarPlayMark? = nil, side: CGFloat, scale: CGFloat) -> UIImage {
        let key = Key(face: face, mark: mark, side: side, scale: scale)
        if let image = drawn[key] { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = max(1, scale)
        format.opaque = false
        let size = CGSize(width: side, height: side)
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            let disc = CGRect(origin: .zero, size: size)
            color(BotAvatars.backgroundHex(background(face))).setFill()
            context.cgContext.fillEllipse(in: disc)
            context.cgContext.saveGState()
            context.cgContext.addEllipse(in: disc)
            context.cgContext.clip()
            UIImage(named: asset(face))?.draw(in: disc.insetBy(dx: side * 0.06, dy: side * 0.06))
            context.cgContext.restoreGState()
            guard let mark else { return }
            let dot = CGRect(x: side * 0.70, y: side * 0.70, width: side * 0.28, height: side * 0.28)
            UIColor.black.setFill()
            context.cgContext.fillEllipse(in: dot)
            (mark == .waiting ? UIColor.systemOrange : UIColor.systemGreen).setFill()
            context.cgContext.fillEllipse(in: dot.insetBy(dx: side * 0.035, dy: side * 0.035))
        }
        drawn[key] = image
        return image
    }

    private static func asset(_ face: CarPlayFace) -> String {
        switch face {
        case .berga: "mexeriquinha-berga"
        case .bot(let id, let avatar, _): avatar.flatMap(BotAvatars.asset(named:)) ?? BotAvatars.asset(for: id)
        case .app: "NuphosMark"
        }
    }

    private static func background(_ face: CarPlayFace) -> String? {
        switch face {
        case .bot(_, _, let background): background
        case .berga, .app: nil
        }
    }

    private static func color(_ hex: UInt32) -> UIColor {
        UIColor(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
#endif
