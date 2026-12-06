// Mexerica: reads and writes the Mac's Calendar, Reminders, Contacts and Notes for the
// Desktop's "device apps" stream (electron/main/mexerica/device-apps). One JSON request on stdin,
// one JSON answer on stdout, then it exits. It never raises a system permission prompt unless the
// request is "request_access", which only Desktop's own settings screen sends.

import AppKit
import Carbon
import Contacts
import EventKit
import Foundation

typealias Rules = MexericaDeviceAppsRules
typealias Failure = Rules.Failure

func fail(_ code: String, _ message: String) -> Failure { Failure(code: code, message: message) }

let maxText = 4000
let notesBundle = "com.apple.Notes"

func respond(_ object: [String: Any]) -> Never {
  let data =
    (try? JSONSerialization.data(withJSONObject: object, options: []))
    ?? Data(#"{"ok":false,"error":{"code":"failed","message":"unencodable answer"}}"#.utf8)
  FileHandle.standardOutput.write(data)
  exit(0)
}

func cut(_ text: String) -> String { text.count > maxText ? String(text.prefix(maxText)) : text }

let isoOut: ISO8601DateFormatter = {
  let formatter = ISO8601DateFormatter()
  formatter.formatOptions = [.withInternetDateTime]
  formatter.timeZone = TimeZone.current
  return formatter
}()

func iso(_ date: Date) -> String { isoOut.string(from: date) }

func date(_ value: Any?) throws -> Date? {
  guard let value else { return nil }
  guard let text = value as? String,
    let parsed = Rules.date(text)
  else { throw fail("invalid", "not an ISO 8601 date") }
  return parsed
}

func string(_ args: [String: Any], _ key: String) -> String? { args[key] as? String }

func object(_ args: [String: Any], _ key: String) -> [String: Any] {
  args[key] as? [String: Any] ?? [:]
}

func limitOf(_ args: [String: Any]) -> Int { min(max(args["limit"] as? Int ?? 20, 1), 100) }

/// Waits for a completion handler without blocking the run loop it may be delivered on.
func waitFor<T>(_ start: (@escaping (T) -> Void) -> Void) -> T {
  var result: T?
  start { result = $0 }
  while result == nil { RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
  return result!
}

// MARK: Status

func eventKitStatus(_ type: EKEntityType) -> String {
  switch EKEventStore.authorizationStatus(for: type) {
  case .fullAccess: return "authorized"
  case .writeOnly: return "write_only"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "not_determined"
  @unknown default: return "restricted"
  }
}

func contactsStatus() -> String {
  switch CNContactStore.authorizationStatus(for: .contacts) {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .restricted: return "restricted"
  case .notDetermined: return "not_determined"
  @unknown default: return "restricted"
  }
}

func notesRunning() -> Bool {
  !NSRunningApplication.runningApplications(withBundleIdentifier: notesBundle).isEmpty
}

/// Starts Notes hidden, without bringing it forward, so an Apple Event has somewhere to go.
func launchNotes() throws {
  if notesRunning() { return }
  guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: notesBundle) else {
    throw fail("unsupported", "Notes is not installed")
  }
  let configuration = NSWorkspace.OpenConfiguration()
  configuration.activates = false
  configuration.hides = true
  configuration.addsToRecentItems = false
  let opened: Error?? = waitFor { done in
    NSWorkspace.shared.openApplication(at: url, configuration: configuration) { _, error in
      done(.some(error))
    }
  }
  if case .some(.some) = opened { throw fail("failed", "Notes could not start") }
  let deadline = Date().addingTimeInterval(10)
  while !notesRunning() && Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.1))
  }
}

func notesStatus(ask: Bool) -> String {
  let target = NSAppleEventDescriptor(bundleIdentifier: notesBundle)
  guard let desc = target.aeDesc else { return "restricted" }
  let status = AEDeterminePermissionToAutomateTarget(
    desc, AEEventClass(typeWildCard), AEEventID(typeWildCard), ask)
  switch status {
  case noErr: return "authorized"
  case OSStatus(errAEEventNotPermitted): return "denied"
  case OSStatus(errAEEventWouldRequireUserConsent): return "not_determined"
  case OSStatus(procNotFound): return "not_determined"
  default: return "restricted"
  }
}

func allStatus() -> [String: Any] {
  [
    "apps": [
      "calendar": eventKitStatus(.event),
      "reminders": eventKitStatus(.reminder),
      "contacts": contactsStatus(),
      "notes": notesStatus(ask: false),
      "location": "unsupported",
    ]
  ]
}

func requestAccess(_ app: String) throws -> [String: Any] {
  switch app {
  case "calendar":
    let _: Bool = waitFor { done in EKEventStore().requestFullAccessToEvents { granted, _ in done(granted) } }
    return ["status": eventKitStatus(.event)]
  case "reminders":
    let _: Bool = waitFor { done in EKEventStore().requestFullAccessToReminders { granted, _ in done(granted) } }
    return ["status": eventKitStatus(.reminder)]
  case "contacts":
    let _: Bool = waitFor { done in CNContactStore().requestAccess(for: .contacts) { granted, _ in done(granted) } }
    return ["status": contactsStatus()]
  case "notes":
    try launchNotes()
    return ["status": notesStatus(ask: true)]
  default:
    throw fail("unsupported", "unknown app")
  }
}

// MARK: Calendar and Reminders

let store = EKEventStore()

func requireFull(_ type: EKEntityType) throws {
  if EKEventStore.authorizationStatus(for: type) != .fullAccess {
    throw fail("not_authorized", "macOS has not given this app access")
  }
}

/// A write needs full access too: with write-only access the calendar cannot be checked against
/// the ones the person released.
func requireWrite(_ type: EKEntityType) throws {
  if EKEventStore.authorizationStatus(for: type) != .fullAccess {
    throw fail("not_authorized", "macOS has not given this app full access, needed to write")
  }
}

/// Subscribed, birthday and read-only calendars never take a write.
func writable(_ calendar: EKCalendar) -> Bool {
  calendar.allowsContentModifications && !calendar.isSubscribed && !calendar.isImmutable
    && calendar.type != .birthday
}

/// Whether this is the person's default calendar for events, or default list for reminders, now.
func isDefault(_ calendar: EKCalendar, _ type: EKEntityType) -> Bool {
  let current = type == .event ? store.defaultCalendarForNewEvents : store.defaultCalendarForNewReminders()
  return current?.calendarIdentifier == calendar.calendarIdentifier
}

/// The calendars and lists the person released, which Desktop's main process sends with each call.
func released(_ args: [String: Any]) -> Set<String> { Set(args["released"] as? [String] ?? []) }

/// Only a calendar or list the person released takes a write (see MexericaDeviceAppsRules.swift).
func mayWrite(_ calendar: EKCalendar, _ type: EKEntityType, _ args: [String: Any]) -> Bool {
  Rules.isReleased(
    id: calendar.calendarIdentifier, isDefault: isDefault(calendar, type), writable: writable(calendar),
    released: released(args))
}

func checkWrite(_ calendar: EKCalendar?, _ type: EKEntityType, _ args: [String: Any]) throws {
  let kind: Rules.Destination = type == .event ? .calendar : .list
  guard let calendar else { throw fail("unsupported", kind.notReleased) }
  try Rules.checkDestination(
    kind, id: calendar.calendarIdentifier, isDefault: isDefault(calendar, type), writable: writable(calendar),
    released: released(args))
}

func calendarJSON(_ calendar: EKCalendar, _ type: EKEntityType, _ args: [String: Any]) -> [String: Any] {
  ["id": calendar.calendarIdentifier, "title": cut(calendar.title), "writable": mayWrite(calendar, type, args)]
}

/// The writable calendars or lists, for Desktop's own screen only: never a bot's call, and never a
/// prompt. Without full access the list is empty, with what macOS says. `local` is one kept on this
/// Mac alone; any other may be shared.
func destinations(_ type: EKEntityType) -> [String: Any] {
  guard EKEventStore.authorizationStatus(for: type) == .fullAccess else {
    return ["status": eventKitStatus(type), "items": [Any]()]
  }
  let items = store.calendars(for: type).filter(writable).map { calendar -> [String: Any] in
    [
      "id": calendar.calendarIdentifier, "title": cut(calendar.title), "default": isDefault(calendar, type),
      "local": calendar.type == .local && calendar.source?.sourceType == .local,
    ]
  }
  return ["status": eventKitStatus(type), "items": items]
}

/// The item's version: when it was last changed, or created when it never was.
func version(_ item: EKCalendarItem) -> Date? { item.lastModifiedDate ?? item.creationDate }

func eventJSON(_ event: EKEvent) -> [String: Any] {
  var out: [String: Any] = [
    "id": event.eventIdentifier ?? event.calendarItemIdentifier,
    "calendarId": event.calendar?.calendarIdentifier ?? "",
    "title": cut(event.title ?? ""),
    "start": iso(event.startDate),
    "end": iso(event.endDate),
    "allDay": event.isAllDay,
    "recurring": event.hasRecurrenceRules,
  ]
  if let modified = version(event) { out["modified"] = Rules.versionText(modified) }
  if let location = event.location, !location.isEmpty { out["location"] = cut(location) }
  if let notes = event.notes, !notes.isEmpty { out["notes"] = cut(notes) }
  return out
}

func matches(_ query: String?, _ fields: [String?]) -> Bool {
  guard let query, !query.isEmpty else { return true }
  return fields.contains { $0?.localizedCaseInsensitiveContains(query) == true }
}

func calendars(_ ids: Any?, _ type: EKEntityType) -> [EKCalendar]? {
  guard let ids = ids as? [String] else { return nil }
  return ids.compactMap { store.calendar(withIdentifier: $0) }.filter {
    $0.allowedEntityTypes.contains(type == .event ? .event : .reminder)
  }
}

func saveError(_ error: Error) -> Failure {
  let error = error as NSError
  if error.domain == EKErrorDomain,
    let code = EKError.Code(rawValue: error.code),
    [.calendarReadOnly, .calendarDoesNotAllowEvents, .calendarDoesNotAllowReminders].contains(code)
  {
    return fail("read_only", "the calendar or list cannot be changed")
  }
  if error.domain == EKErrorDomain, let code = EKError.Code(rawValue: error.code),
    code == .datesInverted || code == .durationGreaterThanRecurrence || code == .noStartDate
      || code == .noEndDate
  {
    return fail("invalid", "the dates do not fit this item")
  }
  return fail("failed", "the change could not be saved")
}

/// The one occurrence the caller read: same id and start, and the title it saw.
func occurrence(_ id: String, _ expected: [String: Any]) throws -> EKEvent {
  guard let any = store.event(withIdentifier: id) else { throw fail("not_found", "no such event") }
  guard let start = try date(expected["start"]) else { throw fail("invalid", "expected.start is required") }
  let predicate = store.predicateForEvents(
    withStart: start.addingTimeInterval(-1), end: start.addingTimeInterval(1),
    calendars: any.calendar.map { [$0] })
  let found = store.events(matching: predicate)
  guard
    let index = Rules.occurrence(
      id: id, start: start, among: found.map { ($0.eventIdentifier, $0.startDate) })
  else { throw fail("conflict", "the event changed since it was read") }
  let event = found[index]
  try Rules.checkTitle(have: event.title, expected: expected)
  try Rules.checkVersion(have: version(event), expected: expected)
  if event.hasAttendees { throw fail("read_only", "an event with invitees is not changed here") }
  return event
}

func applyEvent(_ event: EKEvent, _ args: [String: Any]) throws {
  if let title = string(args, "title") { event.title = title }
  if let location = string(args, "location") { event.location = location.isEmpty ? nil : location }
  if let notes = string(args, "notes") { event.notes = notes.isEmpty ? nil : notes }
  if let dates = try Rules.changedEventDates(
    start: date(args["start"]), end: date(args["end"]), allDay: args["allDay"] as? Bool,
    stored: (event.startDate, event.endDate, event.isAllDay), calendar: Calendar.current)
  {
    event.isAllDay = dates.allDay
    (event.startDate, event.endDate) = (dates.start, dates.end)
  }
}

func calendarOp(_ op: String, _ args: [String: Any]) throws -> [String: Any] {
  switch op {
  case "list_calendars":
    try requireFull(.event)
    return ["calendars": store.calendars(for: .event).map { calendarJSON($0, .event, args) }]
  case "list_destinations":
    return destinations(.event)
  case "list_events":
    try requireFull(.event)
    guard let from = try date(args["from"]), let to = try date(args["to"]) else {
      throw fail("invalid", "from and to are required")
    }
    let query = string(args, "query")
    let predicate = store.predicateForEvents(
      withStart: from, end: to, calendars: calendars(args["calendarIds"], .event))
    let found = store.events(matching: predicate)
      .filter { matches(query, [$0.title, $0.location, $0.notes]) }
      .sorted { $0.startDate < $1.startDate }
    let limit = limitOf(args)
    return ["events": found.prefix(limit).map(eventJSON), "truncated": found.count > limit]
  case "create_event":
    try requireWrite(.event)
    let calendar =
      try string(args, "calendarId").map {
        guard let found = store.calendar(withIdentifier: $0) else {
          throw fail("not_found", "no such calendar")
        }
        return found
      } ?? store.defaultCalendarForNewEvents
    guard let calendar else { throw fail("not_found", "no calendar to add the event to") }
    try checkWrite(calendar, .event, args)
    let event = EKEvent(eventStore: store)
    event.calendar = calendar
    try applyEvent(event, args)
    do { try store.save(event, span: .thisEvent, commit: true) } catch { throw saveError(error) }
    return ["event": eventJSON(event)]
  case "update_event", "delete_event":
    try requireFull(.event)
    let event = try occurrence(string(args, "id") ?? "", object(args, "expected"))
    try checkWrite(event.calendar, .event, args)
    if op == "delete_event" {
      do { try store.remove(event, span: .thisEvent, commit: true) } catch { throw saveError(error) }
      return ["deleted": true]
    }
    try applyEvent(event, args)
    do { try store.save(event, span: .thisEvent, commit: true) } catch { throw saveError(error) }
    return ["event": eventJSON(event)]
  default:
    throw fail("unsupported", "unknown operation")
  }
}

func dueDate(_ reminder: EKReminder) -> Date? {
  guard let components = reminder.dueDateComponents else { return nil }
  return (components.calendar ?? Calendar.current).date(from: components)
}

func reminderJSON(_ reminder: EKReminder) -> [String: Any] {
  var out: [String: Any] = [
    "id": reminder.calendarItemIdentifier,
    "listId": reminder.calendar?.calendarIdentifier ?? "",
    "title": cut(reminder.title ?? ""),
    "completed": reminder.isCompleted,
    "priority": reminder.priority,
  ]
  if let modified = version(reminder) { out["modified"] = Rules.versionText(modified) }
  if let due = dueDate(reminder) { out["due"] = iso(due) }
  if let notes = reminder.notes, !notes.isEmpty { out["notes"] = cut(notes) }
  return out
}

func reminder(_ id: String, _ expected: [String: Any]) throws -> EKReminder {
  guard let found = store.calendarItem(withIdentifier: id) as? EKReminder else {
    throw fail("not_found", "no such reminder")
  }
  try Rules.checkReminderChange(repeats: found.hasRecurrenceRules)
  try Rules.checkTitle(have: found.title, expected: expected)
  try Rules.checkVersion(have: version(found), expected: expected)
  return found
}

func applyReminder(_ reminder: EKReminder, _ args: [String: Any]) throws {
  if let title = string(args, "title") { reminder.title = title }
  if let due = try date(args["due"]) {
    reminder.dueDateComponents = Calendar.current.dateComponents(
      [.calendar, .timeZone, .year, .month, .day, .hour, .minute, .second], from: due)
  }
  if let notes = string(args, "notes") { reminder.notes = notes.isEmpty ? nil : notes }
  if let completed = args["completed"] as? Bool { reminder.isCompleted = completed }
  if let priority = args["priority"] as? Int { reminder.priority = priority }
}

func remindersOp(_ op: String, _ args: [String: Any]) throws -> [String: Any] {
  switch op {
  case "list_lists":
    try requireFull(.reminder)
    return ["lists": store.calendars(for: .reminder).map { calendarJSON($0, .reminder, args) }]
  case "list_destinations":
    return destinations(.reminder)
  case "list_reminders":
    try requireFull(.reminder)
    let predicate = store.predicateForReminders(in: calendars(args["listIds"], .reminder))
    let all: [EKReminder] = waitFor { done in
      store.fetchReminders(matching: predicate) { done($0 ?? []) }
    }
    let completed = args["completed"] as? Bool
    let before = try date(args["dueBefore"])
    let query = string(args, "query")
    let found = all.filter { item in
      (completed == nil || item.isCompleted == completed)
        && (before == nil || dueDate(item).map { $0 < before! } == true)
        && matches(query, [item.title, item.notes])
    }.sorted { left, right in
      switch (dueDate(left), dueDate(right)) {
      case let (l?, r?): return l < r
      case (.some, nil): return true
      case (nil, .some): return false
      default: return (left.title ?? "") < (right.title ?? "")
      }
    }
    let limit = limitOf(args)
    return ["reminders": found.prefix(limit).map(reminderJSON), "truncated": found.count > limit]
  case "create_reminder":
    try requireWrite(.reminder)
    let list =
      try string(args, "listId").map {
        guard let found = store.calendar(withIdentifier: $0) else {
          throw fail("not_found", "no such list")
        }
        return found
      } ?? store.defaultCalendarForNewReminders()
    guard let list else { throw fail("not_found", "no list to add the reminder to") }
    try checkWrite(list, .reminder, args)
    let item = EKReminder(eventStore: store)
    item.calendar = list
    try applyReminder(item, args)
    do { try store.save(item, commit: true) } catch { throw saveError(error) }
    return ["reminder": reminderJSON(item)]
  case "update_reminder", "delete_reminder":
    try requireFull(.reminder)
    let item = try reminder(string(args, "id") ?? "", object(args, "expected"))
    try checkWrite(item.calendar, .reminder, args)
    if op == "delete_reminder" {
      do { try store.remove(item, commit: true) } catch { throw saveError(error) }
      return ["deleted": true]
    }
    try applyReminder(item, args)
    do { try store.save(item, commit: true) } catch { throw saveError(error) }
    return ["reminder": reminderJSON(item)]
  default:
    throw fail("unsupported", "unknown operation")
  }
}

// MARK: Contacts

func contactsOp(_ op: String, _ args: [String: Any]) throws -> [String: Any] {
  guard op == "search_contacts" else { throw fail("unsupported", "unknown operation") }
  // Fetching before the person decided would raise the system prompt. macOS has no limited access.
  if !Rules.mayReadContacts(contactsStatus()) { throw fail("not_authorized", "macOS has not given this app access") }
  let search = try Rules.contactSearch(args)
  var keys: [CNKeyDescriptor] = [
    CNContactFormatter.descriptorForRequiredKeys(for: .fullName), CNContactIdentifierKey as CNKeyDescriptor,
  ]
  if search.fields.contains("phones") { keys.append(CNContactPhoneNumbersKey as CNKeyDescriptor) }
  if search.fields.contains("emails") { keys.append(CNContactEmailAddressesKey as CNKeyDescriptor) }
  if search.fields.contains("organization") { keys.append(CNContactOrganizationNameKey as CNKeyDescriptor) }
  let request = CNContactFetchRequest(keysToFetch: keys)
  request.predicate = CNContact.predicateForContacts(matchingName: search.query)
  let store = CNContactStore()
  let label = { (raw: String?) -> String in raw.map { CNLabeledValue<NSString>.localizedString(forLabel: $0) } ?? "" }
  let labelled = { (items: [(label: String?, value: String)]) in
    items.map { Rules.Labelled(label: label($0.label), value: $0.value) }
  }
  do {
    // The walk stops at one more than the limit, so no more than that is ever loaded.
    return try Rules.contactsPage(search) { visit in
      try store.enumerateContacts(with: request) { contact, stop in
        if !visit(contact) { stop.pointee = true }
      }
    } read: { (contact: CNContact) in
      // A key not fetched must not be read, so each field is read only when it was asked for.
      Rules.Contact(
        id: contact.identifier, name: CNContactFormatter.string(from: contact, style: .fullName) ?? "",
        phones: search.fields.contains("phones")
          ? labelled(contact.phoneNumbers.map { ($0.label, $0.value.stringValue) }) : nil,
        emails: search.fields.contains("emails")
          ? labelled(contact.emailAddresses.map { ($0.label, $0.value as String) }) : nil,
        organization: search.fields.contains("organization") ? contact.organizationName : nil)
    }.json
  } catch {
    let error = error as NSError
    if error.domain == CNErrorDomain && error.code == CNError.Code.authorizationDenied.rawValue {
      throw fail("not_authorized", "macOS has not given this app access")
    }
    throw fail("failed", "contacts could not be searched")
  }
}

// MARK: Notes

// Fixed at build time; every value the caller sends travels as an Apple Event parameter.
let notesSource = """
  on noteRecord(n, withText)
    tell application id "com.apple.Notes"
      set locked to password protected of n
      set noteText to ""
      if withText and not locked then set noteText to plaintext of n
      set f to container of n
      return {id of n, name of n, id of f, name of f, modification date of n, noteText, locked}
    end tell
  end noteRecord

  on searchnotes(q, folderId, maxCount)
    tell application id "com.apple.Notes"
      if folderId is "" then
        set found to every note whose name contains q or plaintext contains q
      else
        set found to every note of folder id folderId whose name contains q or plaintext contains q
      end if
      set out to {}
      repeat with i from 1 to count of found
        if i > maxCount then exit repeat
        set end of out to my noteRecord(item i of found, true)
      end repeat
      return {count of found, out}
    end tell
  end searchnotes

  on readnote(noteId)
    tell application id "com.apple.Notes" to return my noteRecord(note id noteId, true)
  end readnote

  -- A folder's id, whether it is the default one, and whether it is shared: missing value when
  -- Notes does not say.
  on folderstate(f)
    tell application id "com.apple.Notes"
      set isShared to missing value
      try
        set isShared to shared of f
      end try
      return {id of f, (id of f) is (id of default folder of default account), isShared, name of f}
    end tell
  end folderstate

  on namedfolder(folderId)
    tell application id "com.apple.Notes"
      if folderId is "" then return my folderstate(default folder of default account)
      return my folderstate(folder id folderId)
    end tell
  end namedfolder

  on listfolders()
    tell application id "com.apple.Notes"
      set out to {}
      repeat with f in folders
        set end of out to my folderstate(contents of f)
      end repeat
      return out
    end tell
  end listfolders

  -- What the helper checks before a change. Anything Notes does not answer stays missing value,
  -- which counts as not writable; a locked note's HTML is never read.
  on notestate(noteId)
    tell application id "com.apple.Notes"
      set n to note id noteId
      set locked to missing value
      set isShared to missing value
      set attachmentCount to missing value
      set noteBody to ""
      try
        set locked to password protected of n
      end try
      try
        set isShared to shared of n
      end try
      try
        set attachmentCount to count of attachments of n
      end try
      if locked is false then set noteBody to body of n
      return {name of n, modification date of n, my folderstate(container of n), locked, isShared, attachmentCount, noteBody}
    end tell
  end notestate

  -- In the same call as the write: the note is still the one the helper checked, with the same
  -- title, version, folder and HTML, and still not locked, shared or with attachments.
  on checkunchanged(n, theTitle, theDate, folderId, oldBody)
    tell application id "com.apple.Notes"
      set writable to false
      try
        set writable to (password protected of n) is false and (shared of n) is false and (count of attachments of n) is 0
      end try
      if not writable then error "unsupported" number 7001
      considering case
        if (name of n) is not theTitle or (modification date of n) is not theDate or (id of container of n) is not folderId or (body of n) is not oldBody then error "conflict" number 7002
      end considering
    end tell
  end checkunchanged

  on createnote(theTitle, theBody, folderId)
    tell application id "com.apple.Notes"
      set f to folder id folderId
      set isShared to missing value
      try
        set isShared to shared of f
      end try
      if isShared is not false then error "shared" number 7003
      set n to make new note at f with properties {name:theTitle, body:theBody}
      return my noteRecord(n, true)
    end tell
  end createnote

  on appendnote(noteId, theTitle, theDate, folderId, oldBody, newBody)
    tell application id "com.apple.Notes"
      set n to note id noteId
      my checkunchanged(n, theTitle, theDate, folderId, oldBody)
      set body of n to newBody
      return my noteRecord(n, true)
    end tell
  end appendnote

  on deletenote(noteId, theTitle, theDate, folderId, oldBody)
    tell application id "com.apple.Notes"
      set n to note id noteId
      my checkunchanged(n, theTitle, theDate, folderId, oldBody)
      delete n
    end tell
    return true
  end deletenote
  """

let notesScript: NSAppleScript? = NSAppleScript(source: notesSource)

func descriptor(_ value: Any) -> NSAppleEventDescriptor {
  switch value {
  case let value as String: return NSAppleEventDescriptor(string: value)
  case let value as Int: return NSAppleEventDescriptor(int32: Int32(clamping: value))
  case let value as Bool: return NSAppleEventDescriptor(boolean: value)
  case let value as Date: return NSAppleEventDescriptor(date: value)
  default: return NSAppleEventDescriptor.null()
  }
}

/// Runs one handler of the fixed script. A write that fails once its checks passed, a time-out
/// included, may have been saved: it answers `unconfirmed`, never `busy`, so it is not run again.
func runNotes(_ handler: String, _ params: [Any], write: Bool = false) throws -> NSAppleEventDescriptor {
  guard let script = notesScript else { throw fail("failed", "the Notes script is missing") }
  let event = NSAppleEventDescriptor(
    eventClass: AEEventClass(kASAppleScriptSuite), eventID: AEEventID(kASSubroutineEvent),
    targetDescriptor: NSAppleEventDescriptor.currentProcess(),
    returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
  event.setParam(NSAppleEventDescriptor(string: handler), forKeyword: AEKeyword(keyASSubroutineName))
  let list = NSAppleEventDescriptor.list()
  for (index, param) in params.enumerated() { list.insert(descriptor(param), at: index + 1) }
  event.setParam(list, forKeyword: keyDirectObject)
  var error: NSDictionary?
  let result = script.executeAppleEvent(event, error: &error)
  if let error {
    switch error[NSAppleScript.errorNumber] as? Int ?? 0 {
    case 7001: throw fail("unsupported", Rules.notPlainNote)
    case 7002: throw fail("conflict", Rules.changedSinceRead)
    case 7003: throw fail("unsupported", Rules.sharedFolder)
    case -1743, -1744: throw fail("not_authorized", "macOS has not given this app access to Notes")
    case -1728, -1719: throw fail("not_found", "no such note or folder")
    case _ where write: throw fail("unconfirmed", "whether this change was saved could not be confirmed")
    case -600, -609, -1712: throw fail("busy", "Notes did not answer")
    default: throw fail("failed", "Notes could not do this")
    }
  }
  return result
}

func item(_ list: NSAppleEventDescriptor, _ index: Int) -> NSAppleEventDescriptor? {
  index <= list.numberOfItems ? list.atIndex(index) : nil
}

/// A yes or no Notes answered; nil for missing value or anything else.
func flag(_ value: NSAppleEventDescriptor?) -> Bool? {
  guard let value, [DescType(typeTrue), DescType(typeFalse), DescType(typeBoolean)].contains(value.descriptorType)
  else { return nil }
  return value.booleanValue
}

/// A whole number Notes answered; nil for missing value or anything else.
func number(_ value: NSAppleEventDescriptor?) -> Int? {
  guard let value, value.descriptorType == DescType(typeSInt32) else { return nil }
  return Int(value.int32Value)
}

func noteJSON(_ record: NSAppleEventDescriptor, text: Bool, snippetOf query: String? = nil) -> [String: Any] {
  let modified = item(record, 5)?.dateValue
  var out: [String: Any] = [
    "id": item(record, 1)?.stringValue ?? "",
    "title": cut(item(record, 2)?.stringValue ?? ""),
    "folderId": item(record, 3)?.stringValue ?? "",
    "folder": cut(item(record, 4)?.stringValue ?? ""),
    "modified": modified.map(Rules.versionText) ?? "",
  ]
  let body = item(record, 6)?.stringValue ?? ""
  if text { out["text"] = cut(body) }
  if let query {
    let range = body.range(of: query, options: .caseInsensitive)
    let start = range.map { body.index($0.lowerBound, offsetBy: -60, limitedBy: body.startIndex) ?? body.startIndex } ?? body.startIndex
    out["snippet"] = String(body[start...].prefix(200)).replacingOccurrences(of: "\n", with: " ")
  }
  return out
}

struct NoteFolder {
  let id: String
  let isDefault: Bool
  let shared: Bool?
  let title: String
}

func noteFolder(_ record: NSAppleEventDescriptor?) throws -> NoteFolder {
  guard let record, let id = item(record, 1)?.stringValue, !id.isEmpty else {
    throw fail("not_found", "no such note or folder")
  }
  return NoteFolder(
    id: id, isDefault: flag(item(record, 2)) == true, shared: flag(item(record, 3)),
    title: item(record, 4)?.stringValue ?? "")
}

func noteState(_ record: NSAppleEventDescriptor) throws -> Rules.NoteState {
  guard let modified = item(record, 2)?.dateValue else { throw fail("failed", "Notes could not do this") }
  let folder = try noteFolder(item(record, 3))
  return Rules.NoteState(
    title: item(record, 1)?.stringValue ?? "", modified: modified, folderId: folder.id,
    folderIsDefault: folder.isDefault, folderShared: folder.shared, locked: flag(item(record, 4)),
    shared: flag(item(record, 5)), attachments: number(item(record, 6)), body: item(record, 7)?.stringValue ?? "")
}

/// The folders a note may go to, for Desktop's own screen only: never a bot's call, never a prompt,
/// and Notes is not started for it. With Notes closed or without access the list is empty, with
/// what macOS says. A shared folder is never offered.
func noteFolders() throws -> [String: Any] {
  let status = notesStatus(ask: false)
  guard notesRunning(), status == "authorized" else { return ["status": status, "items": [Any]()] }
  let found = try runNotes("listfolders", [])
  let items = try (0..<found.numberOfItems).map { try noteFolder(found.atIndex($0 + 1)) }
    .filter { $0.shared == false }
    .map { folder -> [String: Any] in ["id": folder.id, "title": cut(folder.title), "default": folder.isDefault] }
  return ["status": status, "items": items]
}

func notesOp(_ op: String, _ args: [String: Any]) throws -> [String: Any] {
  if op == "list_destinations" { return try noteFolders() }
  let known = ["search_notes", "read_note", "create_note", "append_note", "delete_note"]
  guard known.contains(op) else { throw fail("unsupported", "unknown operation") }
  try launchNotes()
  // Asking here would raise the system prompt on a bot's call.
  if notesStatus(ask: false) != "authorized" {
    throw fail("not_authorized", "macOS has not given this app access to Notes")
  }
  switch op {
  case "search_notes":
    let query = string(args, "query") ?? ""
    let limit = limitOf(args)
    let result = try runNotes("searchnotes", [query, string(args, "folderId") ?? "", limit])
    let total = Int(item(result, 1)?.int32Value ?? 0)
    let records = item(result, 2)
    let notes = (0..<(records?.numberOfItems ?? 0)).compactMap { records?.atIndex($0 + 1) }
      .map { noteJSON($0, text: false, snippetOf: query) }
    return ["notes": notes, "truncated": total > limit]
  case "read_note":
    let record = try runNotes("readnote", [string(args, "id") ?? ""])
    if item(record, 7)?.booleanValue == true { throw fail("unsupported", "the note is locked") }
    return ["note": noteJSON(record, text: true)]
  case "create_note":
    let folder = try noteFolder(runNotes("namedfolder", [string(args, "folderId") ?? ""]))
    try Rules.checkFolder(id: folder.id, isDefault: folder.isDefault, shared: folder.shared, released: released(args))
    let title = string(args, "title") ?? ""
    let body = Rules.newNoteBody(title: title, text: string(args, "text") ?? "")
    return ["note": noteJSON(try runNotes("createnote", [title, body, folder.id], write: true), text: true)]
  default:
    let id = string(args, "id") ?? ""
    let note = try noteState(runNotes("notestate", [id]))
    try Rules.checkNoteChange(note, expected: object(args, "expected"), released: released(args))
    let checked: [Any] = [id, note.title, note.modified, note.folderId, note.body]
    if op == "delete_note" {
      _ = try runNotes("deletenote", checked, write: true)
      return ["deleted": true]
    }
    let body = note.body + Rules.noteHTML(string(args, "text") ?? "")
    return ["note": noteJSON(try runNotes("appendnote", checked + [body], write: true), text: true)]
  }
}

// MARK: Entry

@main
enum DeviceAppsHelper {
  static func main() {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count <= 1_048_576,
      let request = (try? JSONSerialization.jsonObject(with: input)) as? [String: Any],
      let app = request["app"] as? String, let op = request["op"] as? String
    else {
      respond(["ok": false, "error": ["code": "invalid", "message": "unreadable request"]])
    }
    let args = request["args"] as? [String: Any] ?? [:]

    do {
      let data: [String: Any]
      switch (app, op) {
      case (_, "status"): data = allStatus()
      case (_, "request_access"): data = try requestAccess(app)
      case ("calendar", _): data = try calendarOp(op, args)
      case ("reminders", _): data = try remindersOp(op, args)
      case ("contacts", _): data = try contactsOp(op, args)
      case ("notes", _): data = try notesOp(op, args)
      default: throw fail("unsupported", "unknown app")
      }
      respond(["ok": true, "data": data])
    } catch let failure as Failure {
      respond(["ok": false, "error": ["code": failure.code, "message": failure.message]])
    } catch {
      respond(["ok": false, "error": ["code": "failed", "message": "the request failed"]])
    }
  }
}
