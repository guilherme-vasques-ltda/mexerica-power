import Foundation
import Observation

@MainActor @Observable
final class NextPromptPreference {
    static let shared = NextPromptPreference()
    private var preferences: [String: Bool] = [:]
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func shows(account: String?) -> Bool {
        guard let account else { return true }
        return preferences[account] ?? !defaults.bool(forKey: "mexerica.nextPrompt.hidden.\(account)")
    }

    func setShows(_ show: Bool, account: String) {
        preferences[account] = show
        defaults.set(!show, forKey: "mexerica.nextPrompt.hidden.\(account)")
    }
}
