nonisolated enum BotDirectCall {
    static func allows(channelID: String, directBotID: String?, sessionID: String,
                       channelTeamID: String, sessionTeamID: String, activeTeamID: String?,
                       currentSignIn: Bool, consent: Bool, ownsChannelBot: Bool,
                       channelWritable: Bool, botWritable: Bool) -> Bool {
        !sessionID.isEmpty && sessionID != channelID && directBotID == sessionID
            && !channelTeamID.isEmpty && channelTeamID == activeTeamID && channelTeamID == sessionTeamID
            && currentSignIn && consent && ownsChannelBot && channelWritable && botWritable
    }
}
