#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import Contacts
import CoreLocation
import CryptoKit
import EventKit
import Foundation

/// Answers device app calls on this iPhone: Calendar and Reminders through EventKit, Contacts read
/// only, and one reduced-accuracy location reading (MEP-194). The same operations, limits and
/// expected/conflict/read_only rules as the Mac's helper. It never raises a system permission
/// prompt: without access the answer is `not_authorized`, and asking is the app's own screen.
@MainActor
final class MexericaDeviceAppsRunner {
    typealias Failure = MexericaDeviceAppsWire.Failure
    typealias Args = [String: Any]

    private let store = EKEventStore()
    private let maxText = 4000
    private let noAccess = "iOS has not given Mexerica access"
    private let health = MexericaDeviceAppsHealth()
    private let destinationStore = MexericaDeviceAppsDestinations(file: MexericaDeviceAppsDestinations.standardFile)
    private let writes = MexericaDeviceAppsWrites(
        file: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("Mexerica/device-app-writes.json"),
        hash: { SHA256.hash(data: Data($0.utf8)).map { String(format: "%02x", $0) }.joined() })

    func run(app: String, op: String, args: Args) async -> Result<[String: Any], Failure> {
        let key: String?
        do { key = try MexericaDeviceAppsWire.writeKey(op, args) } catch let failure as Failure {
            return .failure(failure)
        } catch { return .failure(fail("invalid", "idempotencyKey is required")) }
        return await writes.run(key: key) { await self.execute(app: app, op: op, args: args) }
    }

    private func execute(app: String, op: String, args: Args) async -> Result<[String: Any], Failure> {
        do {
            guard MexericaDeviceAppsWire.operations[app]?.contains(op) == true else {
                throw fail("unsupported", "unknown operation")
            }
            if op == "status" { return .success(app == "health" ? ["apps": ["health": await health.status()]] : status()) }
            switch app {
            case "calendar": return .success(try calendarOp(op, args))
            case "reminders": return .success(try await remindersOp(op, args))
            case "contacts": return .success(try await contactsOp(op, args))
            case "location": return .success(try await locationOp())
            case "health": return .success(try await health.dailySummary(args))
            default: throw fail("unsupported", "unknown app")
            }
        } catch let failure as Failure {
            return .failure(failure)
        } catch {
            return .failure(fail("failed", "the request failed"))
        }
    }

    private func fail(_ code: String, _ message: String) -> Failure { Failure(code: code, message: message) }

    private func cut(_ text: String) -> String { text.count > maxText ? String(text.prefix(maxText)) : text }

    private static let isoOut: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        formatter.timeZone = TimeZone.current
        return formatter
    }()

    private func iso(_ date: Date) -> String { Self.isoOut.string(from: date) }

    private func date(_ value: Any?) throws -> Date? {
        guard let value else { return nil }
        guard let text = value as? String, let parsed = MexericaDeviceAppsRules.date(text) else {
            throw fail("invalid", "not an ISO 8601 date")
        }
        return parsed
    }

    private func string(_ args: Args, _ key: String) -> String? { args[key] as? String }

    private func limitOf(_ args: Args) -> Int { min(max(args["limit"] as? Int ?? 20, 1), 100) }

    // MARK: Status

    private func eventKitStatus(_ type: EKEntityType) -> String {
        switch EKEventStore.authorizationStatus(for: type) {
        case .fullAccess: return "authorized"
        case .writeOnly: return "write_only"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not_determined"
        @unknown default: return "restricted"
        }
    }

    private func contactsStatus() -> String {
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized: return "authorized"
        case .limited: return "limited"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not_determined"
        @unknown default: return "restricted"
        }
    }

    private func locationStatus() -> String {
        switch CLLocationManager().authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not_determined"
        @unknown default: return "restricted"
        }
    }

    private func status() -> [String: Any] {
        [
            "apps": [
                "calendar": eventKitStatus(.event),
                "reminders": eventKitStatus(.reminder),
                "contacts": contactsStatus(),
                "notes": "unsupported",
                "location": locationStatus(),
            ]
        ]
    }

    /// What iOS allows for each app, read without ever asking.
    func systemStatus() -> [String: String] {
        (status()["apps"] as? [String: String]) ?? [:]
    }

    /// Health answers on its own time, so nothing else waits for it.
    func healthStatus() async -> String { await health.status() }

    /// The system prompt, only from the screen's own button with the app in front; a Bot's call
    /// never reaches here. iOS shows it once: after that the answer comes back without a prompt.
    func requestAccess(_ app: String) async -> String {
        switch app {
        case "calendar":
            _ = try? await store.requestFullAccessToEvents()
            return eventKitStatus(.event)
        case "reminders":
            _ = try? await store.requestFullAccessToReminders()
            return eventKitStatus(.reminder)
        case "contacts":
            _ = try? await CNContactStore().requestAccess(for: .contacts)
            return contactsStatus()
        case "location":
            await MexericaLocationAsk().ask()
            return locationStatus()
        case "health":
            await health.ask()
            return await health.status()
        default:
            return "unsupported"
        }
    }

    // MARK: Calendar and Reminders

    private func requireFull(_ type: EKEntityType) throws {
        if EKEventStore.authorizationStatus(for: type) != .fullAccess { throw fail("not_authorized", noAccess) }
    }

    /// A write needs full access too: with write-only access the calendar cannot be checked against
    /// the ones the person released.
    private func requireWrite(_ type: EKEntityType) throws {
        if EKEventStore.authorizationStatus(for: type) != .fullAccess { throw fail("not_authorized", noAccess) }
    }

    /// Whether this is the person's default calendar for events, or default list for reminders, now.
    private func isDefault(_ calendar: EKCalendar, _ type: EKEntityType) -> Bool {
        let current = type == .event ? store.defaultCalendarForNewEvents : store.defaultCalendarForNewReminders()
        return current?.calendarIdentifier == calendar.calendarIdentifier
    }

    private func releasedFor(_ type: EKEntityType) -> Set<String> {
        destinationStore.released(type == .event ? "calendar" : "reminders")
    }

    /// Only a calendar or list the person released takes a write (see the rule in the wire).
    private func mayWrite(_ calendar: EKCalendar, _ type: EKEntityType) -> Bool {
        MexericaDeviceAppsRules.isReleased(
            id: calendar.calendarIdentifier, isDefault: isDefault(calendar, type), writable: writable(calendar),
            released: releasedFor(type))
    }

    private func checkWrite(_ calendar: EKCalendar?, _ type: EKEntityType) throws {
        let kind: MexericaDeviceAppsRules.Destination = type == .event ? .calendar : .list
        guard let calendar else { throw fail("unsupported", MexericaDeviceAppsLabels.notReleased(kind)) }
        try MexericaDeviceAppsRules.checkDestination(
            kind, id: calendar.calendarIdentifier, isDefault: isDefault(calendar, type), writable: writable(calendar),
            released: releasedFor(type), reason: MexericaDeviceAppsLabels.notReleased)
    }

    /// The writable calendars or lists for the Device apps screen, each marked by whether the person
    /// released it. Never a Bot's call, and never a prompt: without full access the list is empty.
    func destinations(_ app: String) -> [MexericaDeviceAppsWire.DestinationItem] {
        let type: EKEntityType = app == "calendar" ? .event : .reminder
        guard MexericaDeviceAppsDestinations.apps.contains(app),
              EKEventStore.authorizationStatus(for: type) == .fullAccess
        else { return [] }
        return store.calendars(for: type).filter { writable($0) }.map { calendar in
            MexericaDeviceAppsWire.DestinationItem(
                id: calendar.calendarIdentifier, title: cut(calendar.title), isDefault: isDefault(calendar, type),
                local: calendar.type == .local && calendar.source?.sourceType == .local,
                released: mayWrite(calendar, type))
        }
    }

    /// Releases a calendar or list to Bots' writes, or takes it back; false when it was not saved.
    func release(_ app: String, _ item: MexericaDeviceAppsWire.DestinationItem, on: Bool) -> Bool {
        destinationStore.set(app, MexericaDeviceAppsWire.releaseTargets(item, on: on), on: on)
    }

    private func version(_ item: EKCalendarItem) -> Date? { item.lastModifiedDate ?? item.creationDate }

    /// Subscribed, birthday and read-only calendars never take a write.
    private func writable(_ calendar: EKCalendar) -> Bool {
        calendar.allowsContentModifications && !calendar.isSubscribed && !calendar.isImmutable
            && calendar.type != .birthday
    }

    private func calendarJSON(_ calendar: EKCalendar, _ type: EKEntityType) -> [String: Any] {
        ["id": calendar.calendarIdentifier, "title": cut(calendar.title), "writable": mayWrite(calendar, type)]
    }

    private func eventJSON(_ event: EKEvent) -> [String: Any] {
        var out: [String: Any] = [
            "id": event.eventIdentifier ?? event.calendarItemIdentifier,
            "calendarId": event.calendar?.calendarIdentifier ?? "",
            "title": cut(event.title ?? ""),
            "start": iso(event.startDate),
            "end": iso(event.endDate),
            "allDay": event.isAllDay,
            "recurring": event.hasRecurrenceRules,
        ]
        if let modified = version(event) { out["modified"] = MexericaDeviceAppsRules.versionText(modified) }
        if let location = event.location, !location.isEmpty { out["location"] = cut(location) }
        if let notes = event.notes, !notes.isEmpty { out["notes"] = cut(notes) }
        return out
    }

    private func matches(_ query: String?, _ fields: [String?]) -> Bool {
        guard let query, !query.isEmpty else { return true }
        return fields.contains { $0?.localizedCaseInsensitiveContains(query) == true }
    }

    private func calendars(_ ids: Any?, _ type: EKEntityType) -> [EKCalendar]? {
        guard let ids = ids as? [String] else { return nil }
        return ids.compactMap { store.calendar(withIdentifier: $0) }.filter {
            $0.allowedEntityTypes.contains(type == .event ? .event : .reminder)
        }
    }

    private func saveError(_ error: Error) -> Failure {
        let error = error as NSError
        if error.domain == EKErrorDomain, let code = EKError.Code(rawValue: error.code),
           [.calendarReadOnly, .calendarDoesNotAllowEvents, .calendarDoesNotAllowReminders].contains(code) {
            return fail("read_only", "the calendar or list cannot be changed")
        }
        if error.domain == EKErrorDomain, let code = EKError.Code(rawValue: error.code),
           code == .datesInverted || code == .durationGreaterThanRecurrence || code == .noStartDate
            || code == .noEndDate {
            return fail("invalid", "the dates do not fit this item")
        }
        return fail("failed", "the change could not be saved")
    }

    /// The one occurrence the caller read: same id and start, and the title it saw.
    private func occurrence(_ op: String, _ args: Args) throws -> EKEvent {
        let expected = try MexericaDeviceAppsWire.expected(op, args)
        let id = string(args, "id") ?? ""
        guard let start = try date(expected["start"]) else { throw fail("invalid", "expected.start is required") }
        guard let any = store.event(withIdentifier: id) else { throw fail("not_found", "no such event") }
        let predicate = store.predicateForEvents(
            withStart: start.addingTimeInterval(-1), end: start.addingTimeInterval(1),
            calendars: any.calendar.map { [$0] })
        let found = store.events(matching: predicate)
        guard let index = MexericaDeviceAppsRules.occurrence(
            id: id, start: start, among: found.map { ($0.eventIdentifier, $0.startDate) })
        else { throw fail("conflict", MexericaDeviceAppsRules.changedSinceRead) }
        let event = found[index]
        try MexericaDeviceAppsRules.checkTitle(have: event.title, expected: expected)
        try MexericaDeviceAppsRules.checkVersion(have: version(event), expected: expected)
        if event.hasAttendees { throw fail("read_only", "an event with invitees is not changed here") }
        return event
    }

    private func applyEvent(_ event: EKEvent, _ args: Args) throws {
        if let title = string(args, "title") { event.title = title }
        if let location = string(args, "location") { event.location = location.isEmpty ? nil : location }
        if let notes = string(args, "notes") { event.notes = notes.isEmpty ? nil : notes }
        if let dates = try MexericaDeviceAppsRules.changedEventDates(
            start: date(args["start"]), end: date(args["end"]), allDay: args["allDay"] as? Bool,
            stored: (event.startDate, event.endDate, event.isAllDay), calendar: .current) {
            event.isAllDay = dates.allDay
            (event.startDate, event.endDate) = (dates.start, dates.end)
        }
    }

    private func calendarOp(_ op: String, _ args: Args) throws -> [String: Any] {
        switch op {
        case "list_calendars":
            try requireFull(.event)
            return ["calendars": store.calendars(for: .event).map { calendarJSON($0, .event) }]
        case "list_events":
            try requireFull(.event)
            guard let from = try date(args["from"]), let to = try date(args["to"]) else {
                throw fail("invalid", "from and to are required")
            }
            try MexericaDeviceAppsWire.checkRange(from: from, to: to)
            let query = string(args, "query")
            let predicate = store.predicateForEvents(withStart: from, end: to, calendars: calendars(args["calendarIds"], .event))
            let found = store.events(matching: predicate)
                .filter { matches(query, [$0.title, $0.location, $0.notes]) }
                .sorted { $0.startDate < $1.startDate }
            let page = MexericaDeviceAppsWire.page(found, limit: limitOf(args))
            return ["events": page.items.map(eventJSON), "truncated": page.truncated]
        case "create_event":
            try requireWrite(.event)
            let calendar = try string(args, "calendarId").map {
                guard let found = store.calendar(withIdentifier: $0) else { throw fail("not_found", "no such calendar") }
                return found
            } ?? store.defaultCalendarForNewEvents
            guard let calendar else { throw fail("not_found", "no calendar to add the event to") }
            try checkWrite(calendar, .event)
            let event = EKEvent(eventStore: store)
            event.calendar = calendar
            try applyEvent(event, args)
            do { try store.save(event, span: .thisEvent, commit: true) } catch { throw saveError(error) }
            return ["event": eventJSON(event)]
        case "update_event", "delete_event":
            try requireFull(.event)
            let event = try occurrence(op, args)
            try checkWrite(event.calendar, .event)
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

    private func dueDate(_ reminder: EKReminder) -> Date? {
        guard let components = reminder.dueDateComponents else { return nil }
        return (components.calendar ?? Calendar.current).date(from: components)
    }

    private func reminderJSON(_ reminder: EKReminder) -> [String: Any] {
        var out: [String: Any] = [
            "id": reminder.calendarItemIdentifier,
            "listId": reminder.calendar?.calendarIdentifier ?? "",
            "title": cut(reminder.title ?? ""),
            "completed": reminder.isCompleted,
            "priority": reminder.priority,
        ]
        if let modified = version(reminder) { out["modified"] = MexericaDeviceAppsRules.versionText(modified) }
        if let due = dueDate(reminder) { out["due"] = iso(due) }
        if let notes = reminder.notes, !notes.isEmpty { out["notes"] = cut(notes) }
        return out
    }

    private func reminder(_ op: String, _ args: Args) throws -> EKReminder {
        let expected = try MexericaDeviceAppsWire.expected(op, args)
        guard let found = store.calendarItem(withIdentifier: string(args, "id") ?? "") as? EKReminder,
              found.refresh()
        else { throw fail("not_found", "no such reminder") }
        try MexericaDeviceAppsRules.checkReminderChange(repeats: found.hasRecurrenceRules)
        try MexericaDeviceAppsRules.checkTitle(have: found.title, expected: expected)
        try MexericaDeviceAppsRules.checkVersion(have: version(found), expected: expected)
        return found
    }

    private func applyReminder(_ reminder: EKReminder, _ args: Args) throws {
        if let title = string(args, "title") { reminder.title = title }
        if let due = try date(args["due"]) {
            reminder.dueDateComponents = Calendar.current.dateComponents(
                [.calendar, .timeZone, .year, .month, .day, .hour, .minute, .second], from: due)
        }
        if let notes = string(args, "notes") { reminder.notes = notes.isEmpty ? nil : notes }
        if let completed = args["completed"] as? Bool { reminder.isCompleted = completed }
        if let priority = args["priority"] as? Int { reminder.priority = priority }
    }

    private func fetchReminders(_ predicate: NSPredicate) async -> [EKReminder] {
        await withCheckedContinuation { done in
            store.fetchReminders(matching: predicate) { done.resume(returning: $0 ?? []) }
        }
    }

    private func remindersOp(_ op: String, _ args: Args) async throws -> [String: Any] {
        switch op {
        case "list_lists":
            try requireFull(.reminder)
            return ["lists": store.calendars(for: .reminder).map { calendarJSON($0, .reminder) }]
        case "list_reminders":
            try requireFull(.reminder)
            let completed = args["completed"] as? Bool
            let before = try date(args["dueBefore"])
            let query = string(args, "query")
            let all = await fetchReminders(store.predicateForReminders(in: calendars(args["listIds"], .reminder)))
            let found = all.filter { item in
                (completed == nil || item.isCompleted == completed)
                    && (before.map { limit in dueDate(item).map { $0 < limit } == true } ?? true)
                    && matches(query, [item.title, item.notes])
            }.sorted { left, right in
                switch (dueDate(left), dueDate(right)) {
                case let (l?, r?): return l < r
                case (.some, nil): return true
                case (nil, .some): return false
                default: return (left.title ?? "") < (right.title ?? "")
                }
            }
            let page = MexericaDeviceAppsWire.page(found, limit: limitOf(args))
            return ["reminders": page.items.map(reminderJSON), "truncated": page.truncated]
        case "create_reminder":
            try requireWrite(.reminder)
            let list = try string(args, "listId").map {
                guard let found = store.calendar(withIdentifier: $0) else { throw fail("not_found", "no such list") }
                return found
            } ?? store.defaultCalendarForNewReminders()
            guard let list else { throw fail("not_found", "no list to add the reminder to") }
            try checkWrite(list, .reminder)
            let item = EKReminder(eventStore: store)
            item.calendar = list
            try applyReminder(item, args)
            do { try store.save(item, commit: true) } catch { throw saveError(error) }
            return ["reminder": reminderJSON(item)]
        case "update_reminder", "delete_reminder":
            try requireFull(.reminder)
            let item = try reminder(op, args)
            try checkWrite(item.calendar, .reminder)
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

    private func contactsOp(_ op: String, _ args: Args) async throws -> [String: Any] {
        guard op == "search_contacts" else { throw fail("unsupported", "unknown operation") }
        // Fetching before the person decided would raise the system prompt. With limited access the
        // store holds only the contacts the person picked, so a search finds only those.
        if !MexericaDeviceAppsRules.mayReadContacts(contactsStatus()) { throw fail("not_authorized", noAccess) }
        let search = try MexericaDeviceAppsRules.contactSearch(args)
        do {
            // A large address book is walked off the main thread, so it never holds the app.
            return try await Task.detached(priority: .userInitiated) { try Self.searchContacts(search) }.value.json
        } catch {
            let error = error as NSError
            if error.domain == CNErrorDomain && error.code == CNError.Code.authorizationDenied.rawValue {
                throw fail("not_authorized", noAccess)
            }
            throw fail("failed", "contacts could not be searched")
        }
    }

    /// At most `limit + 1` contacts matching the term, each with only the keys asked for. The store is
    /// made and read here, off the main thread.
    nonisolated private static func searchContacts(
        _ search: MexericaDeviceAppsRules.ContactSearch
    ) throws -> MexericaDeviceAppsRules.ContactsPage {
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
            items.map { MexericaDeviceAppsRules.Labelled(label: label($0.label), value: $0.value) }
        }
        return try MexericaDeviceAppsRules.contactsPage(search) { visit in
            try store.enumerateContacts(with: request) { contact, stop in
                if !visit(contact) { stop.pointee = true }
            }
        } read: { (contact: CNContact) in
            // A key not fetched must not be read, so each field is read only when it was asked for.
            MexericaDeviceAppsRules.Contact(
                id: contact.identifier, name: CNContactFormatter.string(from: contact, style: .fullName) ?? "",
                phones: search.fields.contains("phones")
                    ? labelled(contact.phoneNumbers.map { ($0.label, $0.value.stringValue) }) : nil,
                emails: search.fields.contains("emails")
                    ? labelled(contact.emailAddresses.map { ($0.label, $0.value as String) }) : nil,
                organization: search.fields.contains("organization") ? contact.organizationName : nil)
        }
    }

    // MARK: Location

    /// One reading, never tracking: an approximate place, its age and its uncertainty.
    private func locationOp() async throws -> [String: Any] {
        let reading = MexericaOneLocation()
        let location = try await reading.read()
        let accuracy = max(location.horizontalAccuracy, MexericaOneLocation.coarsestMeters)
        return [
            "latitude": (location.coordinate.latitude * 100).rounded() / 100,
            "longitude": (location.coordinate.longitude * 100).rounded() / 100,
            "accuracyMeters": accuracy.rounded(),
            "at": iso(location.timestamp),
        ]
    }
}

/// A single `requestLocation` at reduced accuracy, only when access was already given.
@MainActor
private final class MexericaOneLocation: NSObject, CLLocationManagerDelegate {
    static let coarsestMeters: CLLocationDistance = 1000
    nonisolated static let maxAge: TimeInterval = 60
    static let timeout: Duration = .seconds(20)

    private let manager = CLLocationManager()
    private var waiting: CheckedContinuation<CLLocation, Error>?

    func read() async throws -> CLLocation {
        try Task.checkCancellation()
        let status = manager.authorizationStatus
        guard status == .authorizedWhenInUse || status == .authorizedAlways else {
            throw MexericaDeviceAppsWire.Failure(code: "not_authorized", message: "iOS has not given Mexerica access")
        }
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyReduced
        let timer = Task { [weak self] in
            try? await Task.sleep(for: Self.timeout)
            self?.finish(.failure(MexericaDeviceAppsWire.Failure(code: "busy", message: "no location in time")))
        }
        defer { timer.cancel() }
        // The wait cancelled (background, another account): the reading stops and nothing comes back.
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                waiting = continuation
                if Task.isCancelled {
                    finish(.failure(CancellationError()))
                } else {
                    manager.requestLocation()
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in self?.finish(.failure(CancellationError())) }
        }
    }

    private func finish(_ outcome: Result<CLLocation, Error>) {
        guard let waiting else { return }
        self.waiting = nil
        manager.stopUpdatingLocation()
        waiting.resume(with: outcome)
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let fresh = locations.last(where: { $0.horizontalAccuracy >= 0 && -$0.timestamp.timeIntervalSinceNow <= Self.maxAge })
        Task { @MainActor in
            if let fresh { self.finish(.success(fresh)) } else {
                self.finish(.failure(MexericaDeviceAppsWire.Failure(code: "failed", message: "no recent location")))
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let denied = (error as? CLError)?.code == .denied
        Task { @MainActor in
            self.finish(.failure(MexericaDeviceAppsWire.Failure(
                code: denied ? "not_authorized" : "failed",
                message: denied ? "iOS has not given Mexerica access" : "no location")))
        }
    }
}

/// The When In Use prompt, waiting for iOS's answer.
@MainActor
private final class MexericaLocationAsk: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var waiting: CheckedContinuation<Void, Never>?

    func ask() async {
        guard manager.authorizationStatus == .notDetermined else { return }
        manager.delegate = self
        await withCheckedContinuation { continuation in
            waiting = continuation
            manager.requestWhenInUseAuthorization()
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            guard status != .notDetermined, let waiting = self.waiting else { return }
            self.waiting = nil
            waiting.resume()
        }
    }
}
#endif
