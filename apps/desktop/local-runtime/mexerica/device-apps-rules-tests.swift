// Checks device-apps-rules.swift on its own, on any system with Swift:
// swiftc -parse-as-library device-apps-rules.swift device-apps-rules-tests.swift -o rules && ./rules
import Foundation

@main
enum DeviceAppsRulesTests {
  static func check(_ condition: Bool, _ message: String) {
    if !condition {
      print("FAIL: \(message)")
      exit(1)
    }
  }

  static func main() {
    check(
      provenPrivate(writable: true, calendarIsLocal: true, sourceIsLocal: true),
      "a calendar kept on this Mac alone")
    check(
      !provenPrivate(writable: true, calendarIsLocal: false, sourceIsLocal: false),
      "the person's own iCloud calendar may be shared: not proven private")
    check(
      !provenPrivate(writable: true, calendarIsLocal: true, sourceIsLocal: false),
      "a calendar in an account is not proven private")
    check(
      !provenPrivate(writable: false, calendarIsLocal: true, sourceIsLocal: true),
      "read-only, subscribed or birthday never")
    check((try? checkReminderChange(repeats: false)) != nil, "a one-time reminder may change")
    do {
      try checkReminderChange(repeats: true)
      check(false, "a repeating reminder must not be changed, completed or deleted")
    } catch let failure as Failure {
      check(failure.code == "unsupported", "a repeating reminder: unsupported")
    } catch {
      check(false, "unexpected error")
    }
    print("Mexerica device apps helper rules passed")
  }
}
