import Foundation

@main
struct ClockFormatTests {
    @MainActor static func main() {
        let defaults = UserDefaults(suiteName: "clock-format-tests-\(UUID())")!
        let preference = ClockPreference(defaults: defaults)
        let en = Locale(identifier: "en-US")
        let utc = TimeZone(secondsFromGMT: 0)!
        let midnight = Date(timeIntervalSince1970: 0)
        let noon = midnight.addingTimeInterval(43_200)
        func label(_ at: Date, _ format: ClockFormat, zone: TimeZone = utc) -> String {
            preference.label(at, locale: en, timeZone: zone, format: format)
        }

        precondition(preference.selection == .system)
        defaults.set("unknown", forKey: ClockPreference.key)
        precondition(ClockPreference(defaults: defaults).selection == .system)
        preference.set(.twelveHour)
        precondition(ClockPreference(defaults: defaults).selection == .twelveHour)
        precondition(ClockFormat.system.locale(en, systemCycle: .zeroToTwentyThree).hourCycle == .zeroToTwentyThree)
        precondition(ClockFormat.system.locale(Locale(identifier: "pt-BR"), systemCycle: .oneToTwelve).hourCycle == .oneToTwelve)

        precondition(label(midnight, .twelveHour).hasSuffix("AM"))
        precondition(label(noon, .twelveHour).hasSuffix("PM"))
        precondition(label(midnight, .twentyFourHour) == "00:00")
        precondition(label(noon, .twentyFourHour) == "12:00")
        precondition(label(midnight, .twentyFourHour, zone: TimeZone(identifier: "America/Sao_Paulo")!) == "21:00")
        precondition(midnight.timeIntervalSince1970 == 0)

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York")!
        let now = ISO8601DateFormatter().date(from: "2026-03-08T04:30:00Z")!
        let presets = Snooze.times(from: now, calendar: calendar)
        preference.set(.twentyFourHour)
        precondition(Snooze.times(from: now, calendar: calendar) == presets)
        precondition(ISO8601DateFormatter().string(from: presets[1].until) == "2026-03-08T13:00:00Z")
        precondition(label(presets[1].until, .twentyFourHour, zone: calendar.timeZone) == "09:00")
        precondition(label(presets[1].until, .twelveHour, zone: calendar.timeZone).hasSuffix("AM"))

        let raw = #"{"start":"2026-12-20T12:00:00.000Z","before":"2026-12-20T00:00:00.000Z","zone":"America/Sao_Paulo","language":"en","time":"Dec 19, 9:00 PM → Dec 20, 9:00 AM"}"#
        let original = "Example · Meeting · Dec 19, 9:00 PM → Dec 20, 9:00 AM"
        let body = NoticeClock.body(raw, original: original, format: .twentyFourHour)
        precondition(body?.hasPrefix("Example · Meeting · ") == true && body?.contains("21:00 → ") == true)
        precondition(body?.hasSuffix("09:00") == true)
        precondition(NoticeClock.body(nil, original: original, format: .twelveHour) == nil)
        precondition(NoticeClock.body("{}", original: original, format: .twelveHour) == nil)
        precondition(NoticeClock.body(raw.replacingOccurrences(of: "2026-12-20", with: "bad"), original: original, format: .twelveHour) == nil)
        precondition(NoticeClock.body(raw, original: "Other", format: .twelveHour) == nil)

        precondition(ClockFormat.twelveHour.requestValue(systemCycle: .zeroToTwentyThree) == "12h")
        precondition(ClockFormat.twentyFourHour.requestValue(systemCycle: .oneToTwelve) == "24h")
        precondition(ClockFormat.system.requestValue(systemCycle: .zeroToTwentyThree) == "24h")
        precondition(ClockFormat.system.requestValue(systemCycle: .oneToTwelve) == "12h")

        print("ClockFormatTests passed")
    }
}
