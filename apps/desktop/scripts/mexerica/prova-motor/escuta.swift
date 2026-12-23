import CoreGraphics
import Foundation
// Throwaway proof: says how the system labels each Escape: sender process and event source.
let toque = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
  eventsOfInterest: 1 << CGEventType.keyDown.rawValue, callback: { _, _, e, _ in
    print("tecla", e.getIntegerValueField(.keyboardEventKeycode), "pid", e.getIntegerValueField(.eventSourceUnixProcessID), "fonte", e.getIntegerValueField(.eventSourceStateID))
    fflush(stdout)
    return nil
  }, userInfo: nil)
guard let toque else { print("sem permissao"); exit(1) }
CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, toque, 0), .commonModes)
print("ouvindo"); fflush(stdout)
DispatchQueue.main.asyncAfter(deadline: .now() + 6) { exit(0) }
CFRunLoopRun()
