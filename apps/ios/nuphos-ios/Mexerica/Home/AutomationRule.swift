import Foundation

/// An automation's repeat rule in the app's language (MEP-413), built from its cron and time zone with
/// the time in the device's zone, the same zone as the Agenda's runs. A cron it doesn't recognize gives
/// nil, and the screen falls back to the server's description.
enum AutomationRule: Equatable, Sendable {
    case daily(hour: Int, minute: Int)
    case weekdays(hour: Int, minute: Int)
    /// Calendar weekdays, 1 is Sunday, in the order Monday to Sunday.
    case onDays([Int], hour: Int, minute: Int)
    case monthly(day: Int, hour: Int, minute: Int)
    case everyHours(Int)

    /// The format strings from the catalog, so the words follow the app's language.
    struct Words: Sendable {
        var daily: String
        var weekdays: String
        var onDays: String
        var monthly: String
        var everyHour: String
        var everyHours: String
        var join: String
        var joinLast: String
    }

    private static let workWeek = [2, 3, 4, 5, 6]

    static func parse(cron: String?, timeZone: String?, device: TimeZone, today: Date) -> AutomationRule? {
        guard let fields = cron?.split(whereSeparator: \.isWhitespace).map(String.init), fields.count == 5 else { return nil }
        let (minuteField, hourField, dayField, monthField, weekField) = (fields[0], fields[1], fields[2], fields[3], fields[4])
        guard monthField == "*", let minute = Int(minuteField), (0...59).contains(minute) else { return nil }
        if dayField == "*" && weekField == "*" {
            if hourField == "*" { return .everyHours(1) }
            if hourField.hasPrefix("*/"), let every = Int(hourField.dropFirst(2)), (1...23).contains(every) {
                return .everyHours(every)
            }
        }
        guard let hour = Int(hourField), (0...23).contains(hour),
              let zone = timeZone.flatMap(TimeZone.init(identifier:)) else { return nil }

        var local = Calendar(identifier: .gregorian)
        local.timeZone = device
        var source = local
        source.timeZone = zone
        var start = local.dateComponents([.year, .month, .day], from: today)
        start.hour = hour
        start.minute = minute
        guard let at = source.date(from: start) else { return nil }
        let moved = local.dateComponents([.year, .month, .day, .hour, .minute], from: at)
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        guard let from = utc.date(from: DateComponents(year: start.year, month: start.month, day: start.day)),
              let to = utc.date(from: DateComponents(year: moved.year, month: moved.month, day: moved.day)),
              let shift = utc.dateComponents([.day], from: from, to: to).day,
              let h = moved.hour, let m = moved.minute else { return nil }

        if dayField == "*" && weekField == "*" { return .daily(hour: h, minute: m) }
        if dayField == "*" {
            guard let days = weekDays(weekField) else { return nil }
            let moved: [Int] = days.map { day in ((day - 1 + shift) % 7 + 7) % 7 + 1 }
            let shifted = Set(moved).sorted { mondayFirst($0) < mondayFirst($1) }
            return shifted == workWeek ? .weekdays(hour: h, minute: m) : .onDays(shifted, hour: h, minute: m)
        }
        if weekField == "*", shift == 0, let day = Int(dayField), (1...31).contains(day) {
            return .monthly(day: day, hour: h, minute: m)
        }
        return nil
    }

    private static func mondayFirst(_ weekday: Int) -> Int { (weekday + 5) % 7 }

    /// "1-5", "1,3,5", "0", "7", "MON-FRI": the calendar weekdays of a cron's day-of-week field.
    private static func weekDays(_ field: String) -> [Int]? {
        let names = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
        func day(_ token: Substring) -> Int? {
            if let n = Int(token) { return (0...7).contains(n) ? n : nil }
            return names.firstIndex(of: token.uppercased())
        }
        var days: [Int] = []
        for part in field.split(separator: ",", omittingEmptySubsequences: false) {
            let bounds = part.split(separator: "-", omittingEmptySubsequences: false)
            switch bounds.count {
            case 1:
                guard let d = day(bounds[0]) else { return nil }
                days.append(d)
            case 2:
                guard let from = day(bounds[0]), let to = day(bounds[1]), from <= to else { return nil }
                days += Array(from...to)
            default:
                return nil
            }
        }
        return days.map { $0 % 7 + 1 }
    }

    func text(_ words: Words, locale: Locale, device: TimeZone) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = locale
        calendar.timeZone = device
        let clock = DateFormatter()
        clock.locale = locale
        clock.timeZone = device
        clock.dateStyle = .none
        clock.timeStyle = .short
        func time(_ hour: Int, _ minute: Int) -> String {
            clock.string(from: calendar.date(from: DateComponents(year: 2026, month: 1, day: 1, hour: hour, minute: minute))!)
        }
        func format(_ template: String, _ args: CVarArg...) -> String {
            String(format: template, locale: locale, arguments: args)
        }
        let text: String
        switch self {
        case let .daily(hour, minute):
            text = format(words.daily, time(hour, minute))
        case let .weekdays(hour, minute):
            text = format(words.weekdays, time(hour, minute))
        case let .onDays(days, hour, minute):
            let names = days.map { calendar.weekdaySymbols[$0 - 1] }
            let list = names.count == 1 ? names[0]
                : format(words.joinLast, names.dropLast().dropFirst().reduce(names[0]) { format(words.join, $0, $1) }, names[names.count - 1])
            text = format(words.onDays, list, time(hour, minute))
        case let .monthly(day, hour, minute):
            text = format(words.monthly, day, time(hour, minute))
        case let .everyHours(hours):
            text = hours == 1 ? words.everyHour : format(words.everyHours, hours)
        }
        return text.prefix(1).uppercased(with: locale) + text.dropFirst()
    }
}
