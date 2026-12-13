import Foundation

@main struct MexericaTwoFactorAvailabilityTests {
    static func main() {
        // A server that announces no storage turns the button off.
        precondition(!MexericaTwoFactorAvailability.canTurnOn(available: false, refused: false))
        // One that announces storage, or an older one that says nothing, leaves it on.
        precondition(MexericaTwoFactorAvailability.canTurnOn(available: true, refused: false))
        precondition(MexericaTwoFactorAvailability.canTurnOn(available: nil, refused: false))
        // An older server that refuses setup turns it off for this visit.
        precondition(!MexericaTwoFactorAvailability.canTurnOn(available: nil, refused: true))
        // Only the stable storage code counts as that refusal.
        precondition(MexericaTwoFactorAvailability.isStorageRefusal(serverCode: "credential_key_unavailable"))
        precondition(!MexericaTwoFactorAvailability.isStorageRefusal(serverCode: "mfa_already_enabled"))
        precondition(!MexericaTwoFactorAvailability.isStorageRefusal(serverCode: nil))
        // The status decodes with and without the new field.
        let json = Data(#"{"enabled":false,"enabledAt":null,"recoveryCodesRemaining":0}"#.utf8)
        let withField = Data(#"{"enabled":false,"available":false,"enabledAt":null,"recoveryCodesRemaining":0}"#.utf8)
        precondition(try! JSONDecoder().decode(MexericaTwoFactorStatusProbe.self, from: json).available == nil)
        precondition(try! JSONDecoder().decode(MexericaTwoFactorStatusProbe.self, from: withField).available == false)
        print("Two-factor availability check passed")
    }
}

private struct MexericaTwoFactorStatusProbe: Decodable { let enabled: Bool; var available: Bool? = nil }
