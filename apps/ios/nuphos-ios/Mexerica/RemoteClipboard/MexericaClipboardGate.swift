import Foundation

/// MEP-364: the remote's clipboard reaches the phone only while the phone holds control and has just asked
/// for a copy. Anything that ends the control closes it.
struct MexericaClipboardGate {
    private var until = Date.distantPast

    mutating func ask(controlling: Bool, at now: Date = Date()) {
        until = controlling ? now.addingTimeInterval(3) : .distantPast
    }

    mutating func close() { until = .distantPast }

    /// Whether the clipboard just received was asked for. One ask takes one clipboard.
    mutating func take(controlling: Bool, at now: Date = Date()) -> Bool {
        guard controlling, now < until else { return false }
        close()
        return true
    }
}
