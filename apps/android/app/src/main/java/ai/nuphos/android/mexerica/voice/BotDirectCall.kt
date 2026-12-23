package ai.nuphos.android.mexerica.voice

/** Whether a direct chat with a Bot offers a live call with it, as iOS `BotDirectCall`. */
object BotDirectCall {
    fun allows(
        channelId: String, directBotId: String?, sessionId: String,
        channelTeamId: String, sessionTeamId: String, activeTeamId: String?,
        currentSignIn: Boolean, consent: Boolean, ownsChannelBot: Boolean,
        channelWritable: Boolean, botWritable: Boolean,
    ): Boolean =
        sessionId.isNotEmpty() && sessionId != channelId && directBotId == sessionId &&
            channelTeamId.isNotEmpty() && channelTeamId == activeTeamId && channelTeamId == sessionTeamId &&
            currentSignIn && consent && ownsChannelBot && channelWritable && botWritable
}
