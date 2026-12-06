import Foundation

/// A bot's sticker: the `data-sticker` part a Mexerica server puts on its reply, right after
/// the text its mood's emoji closes. This app draws the art in the emoji's place; an app that
/// does not know the part shows the emoji.
struct BotSticker: Equatable, Sendable {
    static let moods: [String: String] = [
        "comemorar": "🎉", "combinado": "👍", "pensando": "🤔", "uau": "😮", "acenar": "👋",
    ]

    let art: String
    let mood: String

    var emoji: String { Self.moods[mood] ?? "" }
    /// The image in Figurinhas.xcassets (apps/ios/mexerica/render-figurinhas.py).
    var assetName: String { "figurinha-\(art)-\(mood)" }

    /// Only a part this app can draw: a known mood, and an art name that is a plain word.
    init?(name: String, data: JSONValue) {
        guard name == "sticker",
              let art = data["art"]?.stringValue, let mood = data["mood"]?.stringValue,
              Self.moods[mood] != nil,
              art.range(of: "^[a-z0-9-]{1,40}$", options: .regularExpression) != nil
        else { return nil }
        self.art = art
        self.mood = mood
    }

    /// `text` without the emoji that closes it, or nil when this sticker's emoji does not close it.
    func textBefore(_ text: String) -> String? {
        guard text.hasSuffix(emoji) else { return nil }
        var kept = text.dropLast(emoji.count)
        while kept.last?.isWhitespace == true { kept = kept.dropLast() }
        return String(kept)
    }

    /// The part index of the text row `rowId` drawn for message `messageId`.
    static func rowIndex(_ rowId: String, messageId: String) -> Int? {
        let prefix = "text.\(messageId)."
        guard rowId.hasPrefix(prefix) else { return nil }
        return Int(rowId.dropFirst(prefix.count))
    }
}
