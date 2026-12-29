import SwiftUI

/// The latest sample starts in the middle and travels to both edges. No clock or
/// simulated activity: a quiet microphone draws just a dotted line.
struct SpeechWaveform: View {
    let levels: [CGFloat]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let samples: [CGFloat] = reduceMotion ? [] : Array(levels.suffix(8).reversed())
        Canvas { context, size in
            let pitch: CGFloat = 3.5
            guard size.width >= 2.4, size.height >= 2.4 else { return }
            let radius = Int((size.width - 2.4) / (2 * pitch))
            let rows = Int((size.height - 2.4) / (2 * pitch))
            for column in -radius...radius {
                let distance = CGFloat(abs(column)) / CGFloat(max(1, radius))
                let position = distance * 7
                let newest = Int(position)
                let fraction = position - CGFloat(newest)
                let a = newest < samples.count ? samples[newest] : 0
                let b = newest + 1 < samples.count ? samples[newest + 1] : 0
                let level = (a + (b - a) * fraction) * (1 - distance * distance)
                let height = min(1, level * 1.5) * CGFloat(rows)
                let x = size.width / 2 + CGFloat(column) * pitch
                let extent = Int(ceil(height))
                for row in -extent...extent {
                    let strength = row == 0 ? min(1, 0.3 + level) : min(1, height - CGFloat(abs(row)) + 1)
                    let y = size.height / 2 + CGFloat(row) * pitch
                    let dot = CGRect(x: x - 1.2, y: y - 1.2, width: 2.4, height: 2.4)
                    context.fill(Path(ellipseIn: dot), with: .color(Theme.brandAccent.opacity(Double(strength))))
                }
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityHidden(true)
    }
}
