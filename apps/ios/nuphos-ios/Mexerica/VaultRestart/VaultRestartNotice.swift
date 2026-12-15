import Foundation

/// What this iPhone says once the Vault was started again on another device (MEP-731): any Vault write it
/// makes is refused with 403 `vault_restarted`, and the notice says when, and which generation is current.
enum VaultRestartNotice {
    static let restarted = "vault_restarted"

    static func isRetired(_ error: Error) -> Bool {
        if case NuphosAPI.Failure.http(403, _, let code) = error { return code == restarted }
        return false
    }

    /// The notice for a failed write, or nil when `error` is not this iPhone being retired.
    static func forFailure(_ error: Error, routes: VaultRestartRoutes, format: (Date) -> String = localTime) async -> String? {
        guard isRetired(error) else { return nil }
        return text(try? await routes.notice(), format: format)
    }

    /// What the Vault screen learns when it opens: whether the server offers starting again, and the notice on a retired iPhone.
    struct Opened: Equatable {
        let announced: Bool
        let notice: String?
    }

    /// Without the announcement nothing else is asked, and nothing is offered.
    static func onOpen(routes: VaultRestartRoutes, format: (Date) -> String = localTime) async -> Opened {
        guard await routes.announced() else { return Opened(announced: false, notice: nil) }
        let notice = try? await routes.notice()
        return Opened(announced: true, notice: notice.flatMap { $0.retiredHere ? text($0, format: format) : nil })
    }

    static func text(_ notice: VaultRestart.Notice?, format: (Date) -> String = localTime) -> String {
        if let notice, let at = notice.restartedAt.flatMap(parse) {
            let when = format(at)
            let generation = notice.generation
            return String(localized: "Your Vault was started again on \(when) (generation \(generation)). This device is no longer in it, so it cannot change the Vault.")
        }
        return String(localized: "Your Vault was started again on another device. This device is no longer in it.")
    }

    /// Offered on the Vault screen only when the server announces it and this iPhone is not in the Vault.
    static func offered(announced: Bool, thisDevice: VaultAPI.Device?) -> Bool {
        announced && thisDevice?.state != .enrolled
    }

    private static func parse(_ text: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return withFraction.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    static func localTime(_ at: Date) -> String {
        at.formatted(date: .abbreviated, time: .shortened)
    }
}
