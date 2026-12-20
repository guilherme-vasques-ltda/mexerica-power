import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// Swipe actions on Bots rows: the current defaults, saved values, RTL and unavailable actions (MEP-1354).
@main enum ConversationSwipePreferenceTests {
    static func main() {
        defaultsMatchTheCurrentSwipes()
        savedValuesReadBackAndUnknownValuesFallBackToDefaults()
        rightAndLeftMapToTheEdgesInLtrAndRtl()
        unavailableActionsAreOmitted()
        archivingABotAsksForConfirmation()
        print("Conversation swipe preference passed")
    }

    private static func defaultsMatchTheCurrentSwipes() {
        let defaults = ConversationSwipePreference.settings(leading: nil, trailing: nil, fullSwipe: false)
        check(defaults.leading == .pin, "leading defaults to Pin")
        check(defaults.trailing == .archive, "trailing defaults to Archive")
        check(!defaults.fullSwipe, "full swipe defaults to off")
        check(ConversationSwipePreference.settings(leading: nil, trailing: nil, fullSwipe: false) == ConversationSwipeSettings(),
              "the explicit defaults equal the struct defaults")
    }

    private static func savedValuesReadBackAndUnknownValuesFallBackToDefaults() {
        let saved = ConversationSwipePreference.settings(leading: "archive", trailing: "none", fullSwipe: true)
        check(saved.leading == .archive && saved.trailing == .none && saved.fullSwipe, "saved values read back")
        let invalid = ConversationSwipePreference.settings(leading: "bogus", trailing: "", fullSwipe: false)
        check(invalid.leading == .pin && invalid.trailing == .archive && !invalid.fullSwipe,
              "unknown values fall back to the defaults")
    }

    private static func rightAndLeftMapToTheEdgesInLtrAndRtl() {
        check(ConversationSwipePreference.edge(for: .right, rightToLeft: false) == .leading, "LTR right is leading")
        check(ConversationSwipePreference.edge(for: .left, rightToLeft: false) == .trailing, "LTR left is trailing")
        check(ConversationSwipePreference.edge(for: .right, rightToLeft: true) == .trailing, "RTL right is trailing")
        check(ConversationSwipePreference.edge(for: .left, rightToLeft: true) == .leading, "RTL left is leading")
    }

    private static func unavailableActionsAreOmitted() {
        let noPin = ConversationSwipeRowCapabilities(canPin: false, canArchive: true, isBot: false)
        let noArchive = ConversationSwipeRowCapabilities(canPin: true, canArchive: false, isBot: true)
        check(ConversationSwipePreference.resolve(.pin, row: noPin) == nil, "Pin is omitted without pin support")
        check(ConversationSwipePreference.resolve(.archive, row: noArchive) == nil, "Archive is omitted without archive support")
        check(ConversationSwipePreference.resolve(.none, row: ConversationSwipeRowCapabilities(canPin: true, canArchive: true, isBot: false)) == nil,
              "None omits the action")
        check(ConversationSwipePreference.resolve(.pin, row: noArchive) == .pin, "an available action stays")
    }

    private static func archivingABotAsksForConfirmation() {
        let bot = ConversationSwipeRowCapabilities(canPin: true, canArchive: true, isBot: true)
        let chat = ConversationSwipeRowCapabilities(canPin: true, canArchive: true, isBot: false)
        check(ConversationSwipePreference.resolve(.archive, row: bot) == .archive(confirm: true), "Archive Bot confirms")
        check(ConversationSwipePreference.resolve(.archive, row: chat) == .archive(confirm: false), "Archive chat acts at once")
    }
}
