import Foundation
import Observation

enum ClockDate {
    case none, weekday, monthDay, monthDayYear, abbreviated
}

@Observable
@MainActor
final class ClockPreference {
    static let key = ClockFormat.key
    static let shared = ClockPreference()

    private let defaults: UserDefaults
    private(set) var selection: ClockFormat
    private(set) var systemCycle = Locale.autoupdatingCurrent.hourCycle
    private(set) var zone = TimeZone.autoupdatingCurrent.identifier
    var deviceTimeZone: TimeZone { TimeZone(identifier: zone) ?? .autoupdatingCurrent }

    var deviceCalendar: Calendar {
        var calendar = Calendar.autoupdatingCurrent
        calendar.timeZone = deviceTimeZone
        return calendar
    }

    init(defaults: UserDefaults = ClockFormat.deviceDefaults) {
        self.defaults = defaults
        selection = ClockFormat.read(defaults)
    }

    func set(_ value: ClockFormat) {
        defaults.set(value.rawValue, forKey: Self.key)
        selection = value
    }

    func refreshSystem() {
        systemCycle = Locale.autoupdatingCurrent.hourCycle
        zone = TimeZone.autoupdatingCurrent.identifier
    }

    func label(
        _ instant: Date,
        date: ClockDate = .none,
        locale: Locale = Locale(identifier: Bundle.main.preferredLocalizations.first ?? "en"),
        timeZone: TimeZone? = nil,
        format: ClockFormat? = nil
    ) -> String {
        let displayLocale = (format ?? selection).locale(locale, systemCycle: systemCycle)
        let displayZone = timeZone ?? deviceTimeZone
        let style = Date.FormatStyle(locale: displayLocale, timeZone: displayZone).hour().minute()
        switch date {
        case .none: return style.format(instant)
        case .weekday: return style.weekday(.abbreviated).format(instant)
        case .monthDay: return style.month(.twoDigits).day(.twoDigits).format(instant)
        case .monthDayYear: return style.month(.twoDigits).day(.twoDigits).year().format(instant)
        case .abbreviated: return style.month(.abbreviated).day().year().format(instant)
        }
    }

    func example(_ format: ClockFormat, locale: Locale) -> String {
        let displayZone = deviceTimeZone
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = displayZone
        let value = calendar.date(from: DateComponents(year: 2000, month: 1, day: 1, hour: 14, minute: 30))
        return value.map { label($0, locale: locale, timeZone: displayZone, format: format) } ?? ""
    }
}
