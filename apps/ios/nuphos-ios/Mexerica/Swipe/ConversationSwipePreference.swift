// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// What a swipe on a Bots row does. Values are stored by `rawValue` only.
enum ConversationSwipeChoice: String, CaseIterable, Identifiable, Hashable {
    case pin
    case archive
    case none

    var id: String { rawValue }
}

enum ConversationSwipeEdge: Equatable {
    case leading
    case trailing
}

/// A physical swipe direction, as the person sees it.
enum ConversationSwipeSide: Equatable {
    case right
    case left
}

struct ConversationSwipeSettings: Equatable {
    var leading: ConversationSwipeChoice = .pin
    var trailing: ConversationSwipeChoice = .archive
    var fullSwipe: Bool = false

    func choice(for edge: ConversationSwipeEdge) -> ConversationSwipeChoice {
        edge == .leading ? leading : trailing
    }
}

struct ConversationSwipeRowCapabilities: Equatable {
    let canPin: Bool
    let canArchive: Bool
    let isBot: Bool
}

/// A resolved swipe action; archiving a Bot always asks for confirmation first.
enum ConversationSwipeCommand: Equatable {
    case pin
    case archive(confirm: Bool)
}

enum ConversationSwipePreference {
    static let leadingKey = "mexerica.swipe.leading"
    static let trailingKey = "mexerica.swipe.trailing"
    static let fullSwipeKey = "mexerica.swipe.fullSwipe"

    /// Missing or unknown saved values fall back to the defaults.
    static func settings(leading: String?, trailing: String?, fullSwipe: Bool) -> ConversationSwipeSettings {
        ConversationSwipeSettings(
            leading: ConversationSwipeChoice(rawValue: leading ?? "") ?? .pin,
            trailing: ConversationSwipeChoice(rawValue: trailing ?? "") ?? .archive,
            fullSwipe: fullSwipe
        )
    }

    static func load(_ defaults: UserDefaults = .standard) -> ConversationSwipeSettings {
        settings(
            leading: defaults.string(forKey: leadingKey),
            trailing: defaults.string(forKey: trailingKey),
            fullSwipe: defaults.bool(forKey: fullSwipeKey)
        )
    }

    /// Leading is the left edge in LTR and the right edge in RTL.
    static func edge(for side: ConversationSwipeSide, rightToLeft: Bool) -> ConversationSwipeEdge {
        switch (side, rightToLeft) {
        case (.right, false), (.left, true): return .leading
        case (.left, false), (.right, true): return .trailing
        }
    }

    static func resolve(_ choice: ConversationSwipeChoice, row: ConversationSwipeRowCapabilities) -> ConversationSwipeCommand? {
        switch choice {
        case .none: return nil
        case .pin: return row.canPin ? .pin : nil
        case .archive: return row.canArchive ? .archive(confirm: row.isBot) : nil
        }
    }
}
