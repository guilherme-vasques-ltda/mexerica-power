import SwiftUI

/// The peel stays put while the pulp pulses. The label carries the status even without motion.
struct MexericaSegment: View {
    let working: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scene

    var body: some View {
        let moving = working && !reduceMotion && scene == .active
        ZStack {
            if moving {
                TimelineView(.animation(minimumInterval: 1 / 20)) { time in
                    pulp(phase: time.date.timeIntervalSinceReferenceDate * 4)
                }
            } else {
                pulp(phase: nil)
            }
            Circle().trim(from: 0, to: 0.5).stroke(Theme.brandAccent, lineWidth: 1.4)
            Image(systemName: "leaf.fill").font(.system(size: 8)).foregroundStyle(Theme.success)
                .offset(x: 4, y: -5)
        }
        .rotationEffect(.degrees(-12))
        .frame(width: 18, height: 18)
        .accessibilityHidden(true)
    }

    private func pulp(phase: Double?) -> some View {
        ForEach(0..<5) { i in
            let angle = CGFloat(i) / 10
            let intensity = phase.map { 0.72 + 0.28 * sin($0 - Double(i)) } ?? 1
            Circle().trim(from: angle + 0.012, to: angle + 0.088)
                .stroke(Theme.brandAccent, lineWidth: 5)
                .padding(5).opacity(intensity)
        }
    }
}
