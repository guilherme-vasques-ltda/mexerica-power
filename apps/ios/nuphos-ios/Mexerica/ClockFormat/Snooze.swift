import Foundation

enum Snooze {
    enum Preset: Hashable {
        case hour, tomorrow, nextMonday
    }

    struct Time: Hashable {
        let preset: Preset
        let until: Date

        @MainActor var label: String { label(in: ClockPreference.shared.deviceTimeZone) }

        @MainActor func label(in timeZone: TimeZone) -> String {
            switch preset {
            case .hour: return String(localized: "1 hour")
            case .tomorrow: return String(localized: "Tomorrow, \(ClockPreference.shared.label(until, timeZone: timeZone))")
            case .nextMonday: return String(localized: "Next Monday, \(ClockPreference.shared.label(until, timeZone: timeZone))")
            }
        }
    }

    static func times(from now: Date, calendar: Calendar = .autoupdatingCurrent) -> [Time] {
        let today = calendar.startOfDay(for: now)
        func at9(_ days: Int) -> Date? {
            calendar.date(byAdding: .day, value: days, to: today)
                .flatMap { calendar.date(bySettingHour: 9, minute: 0, second: 0, of: $0) }
        }
        let ahead = (9 - calendar.component(.weekday, from: now)) % 7
        let tomorrow = at9(1), monday = at9(ahead == 0 ? 7 : ahead)
        var times = [Time(preset: .hour, until: now.addingTimeInterval(3_600))]
        if let tomorrow { times.append(Time(preset: .tomorrow, until: tomorrow)) }
        if let monday, monday != tomorrow { times.append(Time(preset: .nextMonday, until: monday)) }
        return times
    }

    static let reasonLimit = 1_000

    static func reason(_ text: String) -> String? {
        let trimmed = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(reasonLimit))
        return trimmed.isEmpty ? nil : trimmed
    }

    @MainActor static func returnTime(_ date: Date, now: Date = .now, calendar: Calendar? = nil) -> String {
        let clock = ClockPreference.shared
        let calendar = calendar ?? clock.deviceCalendar
        return clock.label(
            date, date: calendar.isDate(date, inSameDayAs: now) ? .none : .weekday,
            timeZone: calendar.timeZone
        )
    }
}
