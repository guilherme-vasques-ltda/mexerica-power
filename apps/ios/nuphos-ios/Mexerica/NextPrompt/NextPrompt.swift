import Foundation

struct NextPromptCapability: Decodable, Sendable {
    let version: Int
    let generationEnabled: Bool
    let canManageGeneration: Bool
    let shared: Bool
    let suggestionId: String?

    var mayChangeGeneration: Bool { version == 1 && canManageGeneration }
}

struct NextPromptOffer: Equatable, Sendable {
    let scope: String
    let id: String
    let text: String

    static func select(
        scope: String, legacyId: String?, text: String?, capability: NextPromptCapability?,
        dismissed: Self? = nil, shown: Bool = true
    ) -> Self? {
        guard shown, capability?.generationEnabled != false, let text, text.utf16.count <= 2_000 else { return nil }
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        let offer = Self(scope: scope, id: capability?.suggestionId ?? legacyId ?? value, text: value)
        return offer == dismissed ? nil : offer
    }

    static func canInsert(draft: String, attachments: Int, blocked: Bool, composing: Bool) -> Bool {
        draft.isEmpty && attachments == 0 && !blocked && !composing
    }

    /// The software keyboard writes through the editor binding, without a hardware key event.
    static func acceptsSpace(draft: String, edit: String, focused: Bool, composing: Bool) -> Bool {
        focused && !composing && draft.isEmpty && edit == " "
    }
}

struct NextPromptGeneration: Codable, Sendable {
    let version: Int
    let generationEnabled: Bool
}
