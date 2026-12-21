import SwiftUI

/// What the Connectors page knows about the platform catalog: empty until the server announces it, and
/// then read-only. A failure or an older server leaves `cards` nil and the page as it was.
@MainActor @Observable
final class MexericaPlatformModel {
    private(set) var cards: [MexericaPlatformCatalog.Card]?
    private(set) var isEmpty = false
    private var loading = 0

    func load(token: String, teamId: String) async {
        loading += 1
        let mine = loading
        cards = nil
        isEmpty = false
        let result = await MexericaPlatformCatalog.read(teamId: teamId) { path in
            let data = try await AgentChatAPI.send("GET", path, query: [], token: token, body: Optional<Int>.none)
            return try JSONDecoder().decode(JSONValue.self, from: data)
        }
        guard mine == loading, case .available(let plugins) = result else { return }
        cards = MexericaPlatformCatalog.cards(plugins)
        isEmpty = plugins.isEmpty
    }
}

/// The read-only Mexerica Plugins group of the Connectors list.
struct MexericaPlatformSection: View {
    let model: MexericaPlatformModel

    var body: some View {
        if let cards = model.cards, !cards.isEmpty || model.isEmpty {
            Section("Mexerica Plugins") {
                if model.isEmpty {
                    Text("No Mexerica Plugins to show yet.")
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                }
                ForEach(cards) { card in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(card.name ?? PluginsCopy.name)
                            .font(.system(size: 15))
                            .foregroundStyle(Theme.heading)
                        Text("\(card.status.text) · \(card.originText) · \(card.version)")
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                        if !card.descriptionText.isEmpty {
                            Text(card.descriptionText)
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.heading)
                        }
                        Text(card.status.reason)
                            .font(.system(size: 12))
                            .foregroundStyle(Theme.muted)
                    }
                    .padding(.vertical, 2)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("mexericaPlatform.\(card.key)")
                }
            }
            .listRowBackground(Theme.surface)
        }
    }
}
