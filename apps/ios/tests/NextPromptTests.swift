import Foundation

@main enum NextPromptTests {
    @MainActor
    static func main() throws {
        struct Detail: Decodable {
            let promptSuggestion: String?
            let nextPrompt: NextPromptCapability?
        }
        let decoder = JSONDecoder()
        let previous = try decoder.decode(Detail.self, from: Data(#"{"promptSuggestion":"Review tests"}"#.utf8))
        precondition(previous.nextPrompt == nil)
        let offer = NextPromptOffer.select(scope: "task", legacyId: "first", text: previous.promptSuggestion, capability: nil)!
        precondition(offer.text == "Review tests")
        precondition(NextPromptOffer.select(scope: "task", legacyId: "first", text: offer.text, capability: nil, dismissed: offer) == nil)
        precondition(NextPromptOffer.select(scope: "task", legacyId: "second", text: offer.text, capability: nil, dismissed: offer) != nil)
        precondition(NextPromptOffer.select(scope: "other", legacyId: "first", text: offer.text, capability: nil, dismissed: offer) != nil)
        precondition(NextPromptOffer.select(scope: "task", legacyId: nil, text: offer.text, capability: nil, shown: false) == nil)
        let owner = try decoder.decode(NextPromptCapability.self, from: Data(#"{"version":1,"generationEnabled":true,"canManageGeneration":true,"shared":true,"suggestionId":"3"}"#.utf8))
        precondition(owner.mayChangeGeneration && owner.shared)
        let guest = NextPromptCapability(version: 1, generationEnabled: true, canManageGeneration: false, shared: true, suggestionId: "3")
        precondition(!guest.mayChangeGeneration)
        let disabled = NextPromptCapability(version: 1, generationEnabled: false, canManageGeneration: true, shared: true, suggestionId: "3")
        precondition(NextPromptOffer.select(scope: "task", legacyId: "first", text: offer.text, capability: disabled) == nil)
        let result = try decoder.decode(NextPromptGeneration.self, from: Data(#"{"version":1,"generationEnabled":false}"#.utf8))
        precondition(result.version == 1 && !result.generationEnabled)
        precondition(NextPromptOffer.canInsert(draft: "", attachments: 0, blocked: false, composing: false))
        precondition(!NextPromptOffer.canInsert(draft: " ", attachments: 0, blocked: false, composing: false))
        precondition(!NextPromptOffer.canInsert(draft: "", attachments: 1, blocked: false, composing: false))
        precondition(!NextPromptOffer.canInsert(draft: "", attachments: 0, blocked: true, composing: false))
        precondition(!NextPromptOffer.canInsert(draft: "", attachments: 0, blocked: false, composing: true))
        precondition(NextPromptOffer.acceptsSpace(draft: "", edit: " ", focused: true, composing: false))
        precondition(!NextPromptOffer.acceptsSpace(draft: "", edit: " ", focused: false, composing: false))
        precondition(!NextPromptOffer.acceptsSpace(draft: "", edit: " ", focused: true, composing: true))
        precondition(!NextPromptOffer.acceptsSpace(draft: "draft", edit: " ", focused: true, composing: false))
        for other in ["", "  ", "\u{00a0}", "\n", "a", "hello world"] {
            precondition(!NextPromptOffer.acceptsSpace(draft: "", edit: other, focused: true, composing: false))
        }
        precondition(NextPromptOffer.select(scope: "task", legacyId: nil, text: String(repeating: "😀", count: 1000), capability: nil) != nil)
        precondition(NextPromptOffer.select(scope: "task", legacyId: nil, text: String(repeating: "😀", count: 1001), capability: nil) == nil)
        let suite = "next-prompt-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let preference = NextPromptPreference(defaults: defaults)
        preference.setShows(false, account: "owner")
        precondition(!NextPromptPreference(defaults: defaults).shows(account: "owner"))
        precondition(preference.shows(account: "guest"))
        print("Next prompt contract and draft checks passed")
    }
}
