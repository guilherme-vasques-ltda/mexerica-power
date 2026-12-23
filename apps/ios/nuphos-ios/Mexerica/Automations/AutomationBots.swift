#if os(iOS) && !NUPHOS_SHARE_EXTENSION
/// The Bots an automation can be given to, and the name of the one it already has.
extension AgentStore {
    var automationBots: [AutomationBot] {
        var seen = Set<String>()
        return botsList.compactMap { row in
            guard let bot = bot(of: row), bot.isOwner != false, bot.readOnly != true, seen.insert(bot.sessionId).inserted else { return nil }
            return AutomationBot(id: bot.sessionId, name: title(of: row))
        }
    }

    func automationTarget(_ sessionId: String) -> String? {
        if let row = botsList.first(where: { $0.sessionId == sessionId || bot(of: $0)?.sessionId == sessionId }) { return title(of: row) }
        return conversations.first { $0.sessionId == sessionId }?.displayTitle
    }
}
#endif
