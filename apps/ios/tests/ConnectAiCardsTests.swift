import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum ConnectAiCardsTests {
    static func main() {
        let other = "Outra IA compatível"
        check(ConnectAiCards.option("mexerica-card:maritaca")?.id == "maritaca", "a card option maps to its card")
        check(ConnectAiCards.option("mexerica-card:other")?.id == "other", "the other card has an option")
        check(ConnectAiCards.option("openrouter") == nil, "an OpenCode provider is no card")
        check(ConnectAiCards.option("mexerica-card:unknown") == nil, "an unknown card is none")

        check(ConnectAiCards.of(provider: "opencode", label: "Kimi", otherName: other)?.id == "kimi", "a card's runtime has its name")
        check(ConnectAiCards.of(provider: "opencode", label: " GLM 2 ", otherName: other)?.id == "glm", "a second one is numbered")
        check(ConnectAiCards.of(provider: "opencode", label: "Outra IA compatível 3", otherName: other)?.id == "other", "the other card's name is translated")
        check(ConnectAiCards.of(provider: "opencode", label: "OpenCode", otherName: other) == nil, "a plain OpenCode is no card")
        check(ConnectAiCards.of(provider: "opencode", label: "Kimi work", otherName: other) == nil, "only a number may follow the name")
        check(ConnectAiCards.of(provider: "opencode", label: "Kimi 2x", otherName: other) == nil, "only digits follow the name")
        check(ConnectAiCards.of(provider: "codex", label: "Kimi", otherName: other) == nil, "only OpenCode runs a card")
        check(ConnectAiCards.of(provider: "opencode", label: nil, otherName: other) == nil, "no name, no card")

        let card = ConnectAiCards.of(provider: "opencode", label: "OpenRouter", otherName: other)
        let offered = ["mexerica-card:openrouter", "free", "openai"]
        check(ConnectAiCards.answer(card, options: offered) == "mexerica-card:openrouter", "a card's runtime answers its card")
        check(ConnectAiCards.answer(card, options: ["free", "openrouter"]) == nil, "an older runtime offers no card to answer")
        check(ConnectAiCards.answer(nil, options: offered) == nil, "another runtime answers nothing")
        let pi = ConnectAiCards.of(provider: "pi", label: "OpenRouter", otherName: other)
        check(ConnectAiCards.answer(pi, options: ["mexerica-card:openrouter", "fixture-model"]) == nil,
              "a Pi model question is never answered by the card, even under its name")
        for card in ConnectAiCards.cards where card.id != "other" {
            check(card.asset != nil, "\(card.id) shows its logo")
        }
        check(ConnectAiCards.cards.first { $0.id == "maritaca" }?.asset == "connect-ai-maritaca", "Maritaca has its logo")
        let ids = { (answer: String?) in ConnectAiCards.offered(answer.map { Data($0.utf8) }).map(\.id) }
        check(ids(#"{"iosModelLimits":1}"#) == ConnectAiCards.cards.map(\.id).filter { $0 != "other" },
              "a server that limits the models here offers no other compatible AI")
        for answer in [nil, "{}", "not json", #"{"iosModelLimits":0}"#] as [String?] {
            check(ids(answer).contains("other"), "any other server still offers it")
        }
        print("ConnectAiCardsTests passed")
    }
}
