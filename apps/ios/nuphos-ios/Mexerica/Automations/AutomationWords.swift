#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import Foundation

/// An automation in the app's language: when it starts and how each run went.
extension MexericaAutomation {
    var startText: String {
        switch kind {
        case .place:
            return placeEvent == .leave ? String(localized: "When I leave") : String(localized: "When I arrive")
        case .time:
            return AutomationRule.parse(cron: cronExpression, timeZone: timeZone, device: .current, today: .now)?
                .text(.app, locale: AutomationMoment.locale, device: .current) ?? scheduleDescription ?? String(localized: "At a time")
        case .notice:
            switch composio?.event {
            case "gmail.new_message": return String(localized: "When a new email arrives")
            case "google-calendar.event_starting_soon": return String(localized: "When a calendar event is about to start")
            case "google-calendar.event_created": return String(localized: "When a calendar event is created")
            case "google-calendar.event_updated": return String(localized: "When a calendar event changes")
            case "google-calendar.event_canceled": return String(localized: "When a calendar event is canceled")
            default: return String(localized: "When a webhook arrives")
            }
        }
    }
}

extension AutomationTime.Outcome {
    var text: String {
        switch self {
        case .ran: String(localized: "Ran")
        case .waiting: String(localized: "Waiting for internet")
        case .paused: String(localized: "Didn't run: it was paused")
        case .offline: String(localized: "Didn't run: no internet")
        case .refused: String(localized: "Didn't run: the server refused it")
        case .didNotRun: String(localized: "Didn't run")
        case .cutOff: String(localized: "Stopped halfway")
        case .timedOut: String(localized: "Took too long")
        }
    }
}

enum AutomationMoment {
    /// The app's language with the 12 or 24 hours chosen in it.
    static var locale: Locale {
        let clock = ClockPreference.shared
        return clock.selection.locale(HistoryTime.appLanguage, systemCycle: clock.systemCycle)
    }

    static func text(_ date: Date) -> String {
        date.formatted(Date.RelativeFormatStyle(presentation: .named, unitsStyle: .wide, locale: HistoryTime.appLanguage))
    }

    static func clock(_ date: Date) -> String {
        date.formatted(.dateTime.weekday(.wide).day().month().hour().minute().locale(locale))
    }
}
#endif
