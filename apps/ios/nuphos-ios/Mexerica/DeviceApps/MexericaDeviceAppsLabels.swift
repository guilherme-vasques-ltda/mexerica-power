import Foundation

/// The words the iPhone shows for device apps, in the app's language.
enum MexericaDeviceAppsLabels {
    static func app(_ app: String) -> String {
        switch app {
        case "calendar": String(localized: "Calendar")
        case "reminders": String(localized: "Reminders")
        case "notes": String(localized: "Notes")
        case "contacts": String(localized: "Contacts")
        case "location": String(localized: "Location")
        case "health": String(localized: "Health")
        default: String(localized: "This app")
        }
    }

    /// What a device can connect: its apps, none, or not verified.
    static func connects(_ apps: [String]?) -> String {
        guard let apps else { return String(localized: "Could not verify compatible apps.") }
        if apps.isEmpty { return String(localized: "No compatible apps.") }
        return String(localized: "Can connect: \(apps.map(app).formatted(.list(type: .and)))")
    }

    static func access(_ access: MexericaDeviceAppsModel.Access) -> String {
        switch access {
        case .none: String(localized: "No access")
        case .read: String(localized: "Read only")
        case .readWrite: String(localized: "Read and write")
        }
    }

    static func system(_ row: MexericaDeviceAppsModel.Row) -> String {
        row.app == "health" && row.system == "authorized"
            ? String(localized: "You chose in iOS what to share. To change it, open the Health app.") : system(row.system)
    }

    static let healthLine = String(localized: "Steps, sleep and workouts by day. Read only.")
    static let healthConsent = String(
        localized: "When you ask, the daily totals of your steps, sleep and workouts go to the AI you connected to this Bot. Its answers, with the numbers, stay in the conversation. You can turn this off at any time. After reading Health, this Bot stays only with you, even if you turn this off: it can’t join groups or Slack. The Bot does not replace a health professional.")

    static func system(_ status: String) -> String {
        switch status {
        case "authorized": String(localized: "Allowed by iOS")
        case "write_only": String(localized: "iOS allows adding only")
        case "limited": String(localized: "iOS allows some contacts only")
        case "denied": String(localized: "Blocked in iOS Settings")
        case "restricted": String(localized: "Restricted on this iPhone")
        case "not_determined": String(localized: "iOS has not been asked yet")
        case "checking": String(localized: "Checking…")
        default: String(localized: "Not available on this iPhone")
        }
    }

    static func available(_ row: MexericaDeviceAppsModel.Row) -> String {
        if row.access == .none { return String(localized: "Not allowed for this Bot") }
        if !row.available { return String(localized: "Allowed for this Bot, but iOS blocks it") }
        return String(localized: "Available now")
    }

    static func operation(_ operation: String) -> String {
        switch operation {
        case "create_event": String(localized: "Add an event")
        case "update_event": String(localized: "Change an event")
        case "delete_event": String(localized: "Delete an event")
        case "create_reminder": String(localized: "Add a reminder")
        case "update_reminder": String(localized: "Change or complete a reminder")
        case "delete_reminder": String(localized: "Delete a reminder")
        case "create_note": String(localized: "Add a note")
        case "current_location": String(localized: "Read your approximate location once")
        default: String(localized: "Change something in this app")
        }
    }

    static func cardState(_ state: MexericaDeviceAppsModel.CardState) -> String {
        switch state {
        case .open: String(localized: "Waiting for your answer")
        case .approved: String(localized: "Approved once")
        case .declined: String(localized: "Not approved. Nothing was changed.")
        case .expired: String(localized: "This request expired. Nothing was changed.")
        }
    }

    /// The reason a write outside the released calendars or lists answers with: its code, then words.
    static func notReleased(_ kind: MexericaDeviceAppsRules.Destination) -> String {
        let text = switch kind {
        case .calendar: String(localized: "This calendar is not released to Bots")
        case .list: String(localized: "This list is not released to Bots")
        }
        return "\(kind.notReleased): \(text)"
    }

    static func destinationsTitle(_ app: String) -> String {
        app == "calendar"
            ? String(localized: "Calendars where Bots can write") : String(localized: "Reminder lists where Bots can write")
    }

    /// The line under a calendar or list not kept on this iPhone alone; none otherwise.
    static func sharedLine(_ app: String, _ item: MexericaDeviceAppsWire.DestinationItem) -> String? {
        if !item.mayBeShared { return nil }
        return app == "calendar"
            ? String(localized: "If this calendar is shared, whoever has access sees what the Bot creates.")
            : String(localized: "If this list is shared, whoever has access sees what the Bot creates.")
    }

    /// The item a removal deletes, in one line: its title and, for an event, when it starts.
    nonisolated static func item(_ item: MexericaDeviceAppsModel.Item) -> String {
        [item.title, item.start?.formatted(date: .abbreviated, time: .shortened) ?? ""]
            .filter { !$0.isEmpty }.joined(separator: " · ")
    }

    static func summary(_ card: MexericaDeviceAppsModel.Card, bot: String) -> String {
        String(localized: "\(bot) asks to use \(app(card.app)) on \(card.device): \(operation(card.operation)).")
    }
}
