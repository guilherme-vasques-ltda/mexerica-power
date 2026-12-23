import Foundation

nonisolated enum ClockFormat: String, CaseIterable, Identifiable {
    case system
    case twelveHour = "12h"
    case twentyFourHour = "24h"

    var id: String { rawValue }

    static let key = "mexerica.clockFormat"
    static var deviceDefaults: UserDefaults {
        UserDefaults(suiteName: "group.computer.mexerica.appios") ?? .standard
    }

    static func read(_ defaults: UserDefaults) -> Self {
        Self(rawValue: defaults.string(forKey: key) ?? "") ?? .system
    }

    /// "12h" or "24h", for a server that writes the times itself.
    func requestValue(systemCycle: Locale.HourCycle) -> String {
        switch self {
        case .twelveHour, .twentyFourHour: rawValue
        case .system: [.zeroToTwentyThree, .oneToTwentyFour].contains(systemCycle) ? "24h" : "12h"
        }
    }

    func locale(_ language: Locale, systemCycle: Locale.HourCycle) -> Locale {
        var components = Locale.Components(locale: language)
        switch self {
        case .system: components.hourCycle = systemCycle
        case .twelveHour: components.hourCycle = .oneToTwelve
        case .twentyFourHour: components.hourCycle = .zeroToTwentyThree
        }
        return Locale(components: components)
    }
}

nonisolated struct NoticeClock: Decodable {
    let start: String
    let before: String?
    let zone: String
    let language: String?
    let time: String

    static func body(
        _ raw: String?,
        original: String,
        format: ClockFormat = .read(ClockFormat.deviceDefaults),
        systemCycle: Locale.HourCycle = Locale.autoupdatingCurrent.hourCycle
    ) -> String? {
        guard let raw, raw.utf8.count <= 700,
              let notice = try? JSONDecoder().decode(Self.self, from: Data(raw.utf8)),
              !notice.time.isEmpty, original.hasSuffix(notice.time) else { return nil }

        let zone = TimeZone(identifier: notice.zone) ?? TimeZone(secondsFromGMT: 0)!
        let locale = format.locale(Locale(identifier: notice.language ?? "en"), systemCycle: systemCycle)
        let style = Date.FormatStyle(locale: locale, timeZone: zone).weekday(.abbreviated)
            .month(.abbreviated).day().hour().minute()
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let current = iso.date(from: notice.start) else { return nil }
        var time = style.format(current)
        if let before = notice.before {
            guard let previous = iso.date(from: before) else { return nil }
            time = "\(style.format(previous)) → \(time)"
        }
        return String(original.dropLast(notice.time.count)) + time
    }
}
