import Foundation
import Synchronization

/// One peak per UI update. Only the level crosses from audio capture to the view, never PCM.
nonisolated final class SpeechInputMeter: Sendable {
    private let peak = Mutex<CGFloat>(0)

    /// Live sends 24 kHz, mono, little-endian PCM16. Use the same -50 dB floor as dictation.
    func measure(_ frame: Data) {
        guard !frame.isEmpty, frame.count.isMultiple(of: 2) else { return }
        let power = frame.withUnsafeBytes { bytes -> Double in
            var sum = 0.0
            for offset in stride(from: 0, to: bytes.count, by: 2) {
                let value = Double(Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: offset, as: Int16.self)))
                sum += value * value
            }
            return sum / Double(bytes.count / 2) / (32768 * 32768)
        }
        guard power > 0.00001 else { return }
        let level = CGFloat((10 * log10(power) + 50) / 50)
        peak.withLock { $0 = max($0, level) }
    }

    func take() -> CGFloat {
        peak.withLock { value in
            defer { value = 0 }
            return value
        }
    }
}
