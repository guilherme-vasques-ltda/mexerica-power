// Mexerica: the checks the device-apps helper (device-apps-helper.swift) makes before a Calendar or
// Reminders write, free of EventKit so they test on their own (device-apps-rules-tests.swift). The
// iPhone keeps the same ones in MexericaDeviceAppsWire.swift.

struct Failure: Error {
  let code: String
  let message: String
}

func fail(_ code: String, _ message: String) -> Failure { Failure(code: code, message: message) }

let notPrivate =
  "a write goes only to a calendar or list kept on this Mac alone: one in an account may be shared, and that cannot be checked"
let repeatingReminder =
  "a repeating reminder is one item for all its repeats, so it is not changed, completed or deleted here"

/// Only a calendar or list kept on this Mac alone is shown to be private. One in an account
/// (iCloud, CalDAV, Exchange) may be shared or published, which EventKit does not tell, so it takes
/// no write; nor does a read-only, subscribed or birthday one.
func provenPrivate(writable: Bool, calendarIsLocal: Bool, sourceIsLocal: Bool) -> Bool {
  writable && calendarIsLocal && sourceIsLocal
}

/// A change to a repeating reminder would reach every repeat, so it is refused.
func checkReminderChange(repeats: Bool) throws {
  if repeats { throw fail("unsupported", repeatingReminder) }
}
