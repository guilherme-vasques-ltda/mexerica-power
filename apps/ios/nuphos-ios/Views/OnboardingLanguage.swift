// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// The language the sign-in screens and the onboarding are shown in, picked before signing in.
/// Empty until someone picks one: the app then follows the system language.
enum OnboardingLanguage {
    static let preferenceKey = "onboarding.language"
    static let options = [
        ("en", "English (United States)"), ("zh-Hant", "繁體中文 (Taiwan)"), ("zh-Hans", "简体中文 (China)"),
        ("ja", "日本語 (Japan)"), ("ko", "한국어 (South Korea)"), ("th", "ไทย (Thailand)"),
        ("id", "Bahasa Indonesia (Indonesia)"), ("es", "Español (Spain)"), ("es-AR", "Español (Argentina)"),
        ("pt-BR", "Português (Brazil)"), ("pt-PT", "Português (Portugal)"), ("fr", "Français (France)"),
        ("hi", "हिन्दी (India)"), ("it", "Italiano (Italy)"), ("bn", "বাংলা (Bangladesh)"),
        ("ru", "Русский (Russia)"), ("ur", "اردو (Pakistan)"), ("gn", "Avañe'ẽ (Paraguay)"),
        ("de", "Deutsch (Germany)"), ("pl", "Polski (Poland)"), ("uk", "Українська (Ukraine)"),
    ]

    static func effectiveCode(_ selection: String) -> String {
        if !selection.isEmpty { return selection }
        for preferred in Locale.preferredLanguages {
            let lower = preferred.lowercased()
            if lower == "pt-pt" || lower.hasPrefix("pt-pt-") { return "pt-PT" }
            if lower == "pt" || lower.hasPrefix("pt-") { return "pt-BR" }
            if lower == "es-ar" || lower.hasPrefix("es-ar-") { return "es-AR" }
            if lower == "es" || lower.hasPrefix("es-") { return "es" }
            if lower == "zh-hant" || lower.hasPrefix("zh-hant-") || lower == "zh-tw" || lower == "zh-hk" || lower == "zh-mo" {
                return "zh-Hant"
            }
            if lower == "zh-hans" || lower.hasPrefix("zh-hans-") || lower == "zh" || lower.hasPrefix("zh-") {
                return "zh-Hans"
            }
            if let match = options.first(where: { lower == $0.0.lowercased() || lower.hasPrefix($0.0.lowercased() + "-") }) {
                return match.0
            }
        }
        return "en"
    }

    static func locale(_ selection: String) -> Locale {
        Locale(identifier: effectiveCode(selection))
    }

    /// The picked language, or nil while nothing is picked, so the system language (which can be
    /// one this menu does not list) stays in charge.
    static func picked(_ selection: String) -> Locale? {
        selection.isEmpty ? nil : locale(selection)
    }

    /// Records the pick where the bundle reads it at launch, so the whole app
    /// (not just the sign-in screens) follows it from the next launch on.
    static func persist(picked selection: String) {
        guard !selection.isEmpty else { return }
        UserDefaults.standard.set([selection], forKey: "AppleLanguages")
    }
}

struct OnboardingLanguageMenu: View {
    @Binding var selection: String

    var body: some View {
        let effective = OnboardingLanguage.effectiveCode(selection)
        let label = OnboardingLanguage.options.first { $0.0 == effective }?.1 ?? "English (United States)"
        Menu {
            ForEach(OnboardingLanguage.options, id: \.0) { option in
                Button {
                    selection = option.0
                    // The pick is for the whole app, not just these screens:
                    // AppleLanguages is what the bundle reads at next launch,
                    // and the root locale (NuphosApp) applies it right away.
                    OnboardingLanguage.persist(picked: option.0)
                } label: {
                    if effective == option.0 {
                        Label(option.1, systemImage: "checkmark")
                    } else {
                        Text(verbatim: option.1)
                    }
                }
            }
        } label: {
            Label(label, systemImage: "globe")
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
                .frame(minHeight: 44)
        }
        .accessibilityIdentifier("onboarding.language")
    }
}
