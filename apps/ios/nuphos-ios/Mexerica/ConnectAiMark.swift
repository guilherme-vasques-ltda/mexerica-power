import SwiftUI

extension ConnectAiCards {
    static func of(_ runtime: RuntimeInstance?) -> Card? {
        of(provider: runtime?.provider.rawValue, label: runtime?.local?.agentLabel ?? runtime?.label)
    }

    /// What kind of runtime a list shows: a card's runtime is its card, not OpenCode.
    static func kindName(_ runtime: RuntimeInstance) -> String { of(runtime)?.displayName ?? runtime.providerName }
}

/// A card's mark, else its initial in a color.
struct ConnectAiMark: View {
    let card: ConnectAiCards.Card
    var size: CGFloat = 30

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.225, style: .continuous)
        Group {
            if let initial = card.initial, let name = card.name {
                Text(String(name.prefix(1))).font(.system(size: size * 0.5, weight: .semibold)).foregroundStyle(.white)
                    .frame(width: size, height: size).background(Color(hex: initial), in: shape)
            } else if let asset = card.asset {
                LogoTile(asset: asset, size: size)
            } else {
                Image(systemName: "powerplug").font(.system(size: size * 0.45)).foregroundStyle(Theme.heading)
                    .frame(width: size, height: size).background(Theme.surface, in: shape)
                    .overlay(shape.strokeBorder(Theme.hairline))
            }
        }
        .accessibilityHidden(true)
    }
}

/// A service's logo on a white tile with a border, the same in light and dark.
struct LogoTile: View {
    let asset: String
    var size: CGFloat = 30

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.225, style: .continuous)
        Image(asset).resizable().scaledToFit().frame(width: size * 0.62, height: size * 0.62)
            .frame(width: size, height: size).background(Color.white, in: shape)
            .overlay(shape.strokeBorder(Theme.hairline))
            .accessibilityHidden(true)
    }
}

/// A runtime's mark in a list: its card's for a card's runtime, else the agent's own logo.
struct RuntimeOrCardLogo: View {
    let runtime: RuntimeInstance
    let size: CGFloat

    var body: some View {
        if let card = ConnectAiCards.of(runtime) {
            ConnectAiMark(card: card, size: size)
        } else {
            BrandLogo(name: RuntimeInstance.Provider.logo(runtime.provider.rawValue), size: size)
        }
    }
}

extension SelectorBox {
    /// A card's name, numbered past the runtimes this computer already has, as `defaultRuntimeName`.
    func freeRuntimeName(_ base: String) -> String {
        var n = 1
        while nameTaken(n == 1 ? base : "\(base) \(n)") { n += 1 }
        return n == 1 ? base : "\(base) \(n)"
    }
}
