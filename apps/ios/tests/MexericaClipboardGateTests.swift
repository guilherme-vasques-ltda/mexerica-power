import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum MexericaClipboardGateTests {
    static func main() {
        let now = Date(timeIntervalSince1970: 1_000)
        var gate = MexericaClipboardGate()
        check(!gate.take(controlling: true, at: now), "nothing asked, nothing taken")
        gate.ask(controlling: false, at: now)
        check(!gate.take(controlling: true, at: now), "an ask without control opens nothing")
        gate.ask(controlling: true, at: now)
        check(!gate.take(controlling: false, at: now), "without control nothing reaches the phone")
        check(gate.take(controlling: true, at: now.addingTimeInterval(1)), "the copy asked for reaches the phone")
        check(!gate.take(controlling: true, at: now.addingTimeInterval(2)), "one ask takes one clipboard")
        gate.ask(controlling: true, at: now)
        gate.close()
        check(!gate.take(controlling: true, at: now), "handing back or disconnecting drops the ask")
        gate.ask(controlling: true, at: now)
        check(!gate.take(controlling: true, at: now.addingTimeInterval(3)), "a late clipboard is not taken")
        print("Clipboard gate passed")
    }
}
