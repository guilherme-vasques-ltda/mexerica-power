import CoreGraphics
import Foundation
// Throwaway proof: the executor. Types real keys once told to, one character at a time.
let texto = CommandLine.arguments[1]
let pausa = UInt32(CommandLine.arguments[2])! * 1000
let marca = Int64(CommandLine.arguments[3])!
let fonte = CGEventSource(stateID: .privateState)
guard readLine() == "vai" else { exit(2) }
for letra in texto {
  let u = Array(String(letra).utf16)
  for baixo in [true, false] {
    let e = CGEvent(keyboardEventSource: fonte, virtualKey: 0, keyDown: baixo)!
    e.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
    e.setIntegerValueField(.eventSourceUserData, value: marca)
    e.post(tap: .cghidEventTap)
  }
  usleep(pausa)
}
print("feito")
fflush(stdout)
_ = readLine()
