import Foundation

/// Whether "Turn on" can work against this server. A backend from before the
/// `available` field sends nothing, which means "try it": the refusal then
/// comes from setup itself and is remembered in `refused` for this visit.
enum MexericaTwoFactorAvailability {
    static let code = "credential_key_unavailable"

    static func canTurnOn(available: Bool?, refused: Bool) -> Bool {
        available != false && !refused
    }

    static func isStorageRefusal(serverCode: String?) -> Bool {
        serverCode == code
    }
}
