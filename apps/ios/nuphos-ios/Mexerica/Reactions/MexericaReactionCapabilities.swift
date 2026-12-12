import Foundation

/// What a Mexerica server announces for emoji reactions. Each key is present
/// only when on. An older server answers 404; that, any other error, or an
/// answer that cannot be read leave reactions and their setting off.
struct MexericaReactionCapabilities: Equatable, Sendable {
    var reactions = false
    var botReactionsSetting = false

    static let off = MexericaReactionCapabilities()

    static func decode(_ data: Data) -> MexericaReactionCapabilities {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = json else { return .off }
        func on(_ key: String) -> Bool { json[key]?.boolValue == true }
        return MexericaReactionCapabilities(reactions: on("reactions"), botReactionsSetting: on("botReactionsSetting"))
    }
}

enum MexericaBotReactions {
    /// The person's bot reactions setting: on unless the server says `false`.
    static func decode(_ data: Data) -> Bool {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return true }
        return json["botReactions"]?.boolValue != false
    }
}
