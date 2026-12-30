import Foundation

/// Connect your AI on the phone: the cards OpenCode's sign-in offers on a computer
/// (apps/runtime/image/mexerica/connect-ai-login.mjs), drawn with each card's mark and name.
/// A card's own OpenCode runtime is the one added under the card's name.
enum ConnectAiCards {
    struct Card: Equatable {
        let id: String
        /// Nil for "Other compatible AI", whose name is translated.
        let name: String?
        /// The asset of its mark (sources in the Desktop's connect-ai/logos/ORIGEM.md).
        let asset: String?

        var displayName: String { name ?? String(localized: "Other compatible AI") }
    }

    static let prefix = "mexerica-card:"
    static let cards: [Card] = [
        Card(id: "maritaca", name: "Maritaca AI", asset: "connect-ai-maritaca"),
        Card(id: "fireworks", name: "Fireworks", asset: "connect-ai-fireworks"),
        Card(id: "kimi", name: "Kimi", asset: "connect-ai-kimi"),
        Card(id: "glm", name: "GLM", asset: "connect-ai-glm"),
        Card(id: "openrouter", name: "OpenRouter", asset: "connect-ai-openrouter"),
        Card(id: "other", name: nil, asset: nil),
    ]

    /// The cards this server offers on the iPhone and iPad: one that limits the models here has no
    /// "Other compatible AI", whose models it cannot name.
    static func offered(_ capabilities: Data?) -> [Card] {
        struct Answer: Decodable { let iosModelLimits: Int? }
        let limits = capabilities.flatMap { try? JSONDecoder().decode(Answer.self, from: $0) }?.iosModelLimits
        return (limits ?? 0) > 0 ? cards.filter { $0.id != "other" } : cards
    }

    /// The card a sign-in option stands for.
    static func option(_ value: String) -> Card? { cards.first { prefix + $0.id == value } }

    /// The card an OpenCode runtime was added for: it carries the card's name, maybe numbered.
    static func of(provider: String?, label: String?, otherName: String = String(localized: "Other compatible AI")) -> Card? {
        guard provider == "opencode", let text = label?.trimmingCharacters(in: .whitespaces) else { return nil }
        return cards.first { card in
            let name = card.name ?? otherName
            guard text.hasPrefix(name) else { return false }
            let rest = text.dropFirst(name.count)
            return rest.isEmpty || (rest.first == " " && rest.dropFirst().allSatisfy(\.isNumber) && rest.count > 1)
        }
    }

    /// The option a card's own runtime answers by itself, when its sign-in offers it.
    static func answer(_ card: Card?, options: [String]) -> String? {
        guard let card else { return nil }
        let value = prefix + card.id
        return options.contains(value) ? value : nil
    }
}
