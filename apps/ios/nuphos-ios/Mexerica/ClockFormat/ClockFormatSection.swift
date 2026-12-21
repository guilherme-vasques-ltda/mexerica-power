import SwiftUI

/// Settings -> "Time format": System, 12-hour or 24-hour, saved on this device. The time zone never changes.
struct ClockFormatSection: View {
    private let preference = ClockPreference.shared
    private let locale = Locale(identifier: Bundle.main.preferredLocalizations.first ?? "en")

    var body: some View {
        Section {
            Picker("Time format", selection: Binding(get: { preference.selection }, set: { preference.set($0) })) {
                ForEach(ClockFormat.allCases) { format in
                    Text("\(name(format)) (\(preference.example(format, locale: locale)))").tag(format)
                }
            }
            .accessibilityIdentifier("appearance.timeFormat")
        } footer: {
            Text("Changes only how times look. Your time zone and scheduled times stay the same.")
        }
        .listRowBackground(Theme.surface)
    }

    private func name(_ format: ClockFormat) -> String {
        switch format {
        case .system: String(localized: "System")
        case .twelveHour: String(localized: "12-hour")
        case .twentyFourHour: String(localized: "24-hour")
        }
    }
}
