#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import Foundation

/// The sign-in the car uses, read without the phone's window: CarPlay opens the app while the iPhone is
/// locked. Only what the last launch kept and what the Keychain gives after the first unlock is read;
/// the Vault and anything else that needs the iPhone unlocked is never touched from the car.
@MainActor
struct CarPlayAccount {
    let token: String
    let userID: String
    /// The team the phone showed last, the one whose Bots the car lists.
    let teamId: String?

    var signIn: CarPlaySignIn { CarPlaySignIn(token: token, userID: userID, teamId: teamId) }

    /// nil when nobody is signed in, AI sharing was not accepted, or the Keychain cannot be read yet.
    static func current() -> CarPlayAccount? {
        let accounts = SavedAccounts()
        let token: String
        if let active = accounts.active, let saved = active.token {
            token = saved
            UserDefaults.standard.set(active.origin, forKey: NuphosAPI.baseURLKey)
        } else if !accounts.hasRegistry, accounts.error == nil, let legacy = Keychain.read(AuthSession.tokenKey) {
            token = legacy
        } else {
            return nil
        }
        guard let cached = LaunchCache.read(LaunchCache.User.self), cached.aiConsentVersion == AccountAPI.aiConsentVersion,
              accounts.active == nil || cached.user.id == accounts.active?.user.id else { return nil }
        let agents = LaunchCache.read(LaunchCache.Agents.self)
        let team = agents.flatMap { $0.accountKey == nil || $0.accountKey == LaunchCache.accountKey(token) ? $0.team.id : nil }
        return CarPlayAccount(token: token, userID: cached.user.id, teamId: team ?? BotWidgetSnapshot.load()?.bots.first?.teamId)
    }

    /// The Bots the widgets show, as the phone listed them last: names and state, and nothing they said.
    static func bots() -> [CarPlayBot] {
        (BotWidgetSnapshot.load()?.bots ?? []).map { bot in
            let state: CarPlayBot.State = switch bot.state {
            case .waiting: .waiting
            case .running: .working
            case .unread, .read: .idle
            }
            return CarPlayBot(teamId: bot.teamId, botId: bot.botId, name: bot.name, state: state)
        }
    }

    /// How many things wait on the person at Berga, nil where this server or account has none.
    func bergaWaiting() async -> Int? {
        guard let teamId else { return nil }
        let berga = MexericaBergaAPI(token: token, teamId: teamId)
        guard await berga.supported() else { return nil }
        return (try? await berga.waiting().count) ?? 0
    }
}
#endif
