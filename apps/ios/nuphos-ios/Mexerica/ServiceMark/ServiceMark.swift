import SwiftUI

/// Our mark for another company's AI or service, beside its written name.
struct ServiceMark: View {
    /// The two looks to choose from. Tests pick one with `-service-marks initial`.
    enum Look: String {
        case icon, initial

        static let current: Look = {
            #if DEBUG
            UserDefaults.standard.string(forKey: "service-marks").flatMap { Look(rawValue: $0) } ?? .icon
            #else
            .icon
            #endif
        }()
    }

    let kind: ServiceMarks.Kind
    let initial: String
    let tint: Int
    var size: CGFloat = 16

    private static let tints = BotAvatars.backgrounds.keys.sorted()

    /// `name` is what the models carry for a service, such as `logo-linear`.
    init(_ name: String, size: CGFloat = 16) {
        self.init(kind: ServiceMarks.known(name) ?? .plugin, name: name, size: size)
    }

    init(kind: ServiceMarks.Kind, name: String, size: CGFloat = 16) {
        self.kind = kind
        // The AI that comes with the app goes by its translated name.
        self.initial = name == "logo-opencode" ? RuntimeInstance.Provider.builtInName.prefix(1).uppercased() : ServiceMarks.initial(name)
        self.tint = ServiceMarks.tint(name, of: Self.tints.count)
        self.size = size
    }

    var body: some View {
        Group {
            switch Look.current {
            case .icon:
                Image(kind.asset).renderingMode(.template).resizable().scaledToFit().foregroundStyle(Theme.brandAccent)
            case .initial:
                Text(verbatim: initial)
                    .font(.system(size: size * 0.62, weight: .heavy, design: .rounded))
                    .foregroundStyle(Color(hex: 0x5A2E0E))
                    .frame(width: size, height: size)
                    .background(Theme.avatarBackground(Self.tints[tint]), in: RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The mark on a tile with a border, like an app icon in Settings; an initial fills the tile itself.
struct ServiceTile: View {
    let name: String?
    var size: CGFloat = 30

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 0.225, style: .continuous)
        if let name, ServiceMark.Look.current == .initial {
            ServiceMark(name, size: size)
        } else {
            BrandLogo(name: name, size: size * 0.62)
                .frame(width: size, height: size)
                .background(Theme.surface, in: shape)
                .overlay(shape.strokeBorder(Theme.hairline))
        }
    }
}
