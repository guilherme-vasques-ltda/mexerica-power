package ai.nuphos.android.mexerica

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/** How Done ended: answered by the server, refused before anything changed, or stopped after [Saved.count] Bots. */
sealed interface ChatConnectFinish {
    data class Answered(val answered: ChatConnectAnswered) : ChatConnectFinish
    data object Refused : ChatConnectFinish
    data class Saved(val count: Int) : ChatConnectFinish
    /** More Bots than the server's answer takes ([ChatConnectContract.MAX_BOTS]); nothing was written. */
    data object TooManyBots : ChatConnectFinish

    companion object {
        /**
         * Desktop's `finish.ts`: checks every chosen Bot first, so nothing is enabled when one of them cannot
         * use the connection with any chosen effect; then names the connection (only when the server lets it be
         * renamed), enables it for each Bot with the effects its permissions accept, and has the server answer
         * the card. A failure after a Bot was enabled is not thrown: the result says how many were.
         */
        suspend fun run(
            api: ChatConnectApi,
            teamId: String,
            sessionId: String,
            requestId: String,
            connection: CatalogConnection,
            name: String,
            botIds: List<String>,
            effects: List<String>,
        ): ChatConnectFinish {
            if (botIds.size > ChatConnectContract.MAX_BOTS) return TooManyBots
            val key = ChatConnectContract.connectionKey(connection.id)
            val wanted = name.trim()
            val writes = coroutineScope {
                botIds.map { botId ->
                    async {
                        val entry = api.policies(teamId, botId)?.firstOrNull { it.connection == key }
                        val allowed = effects.filter { entry?.applicableEffects?.contains(it) == true }
                        if (entry == null || allowed.isEmpty()) null else Triple(botId, allowed, entry.revision)
                    }
                }.awaitAll()
            }
            if (writes.any { it == null }) return Refused
            if (wanted.isNotEmpty() && wanted != connection.displayName) {
                val named = api.names(connection.toolkit)?.firstOrNull { it.id == connection.id }
                if (named?.editable == true) api.rename(connection.toolkit, named.id, wanted, named.revision)
            }
            var saved = 0
            return try {
                for ((botId, allowed, revision) in writes.filterNotNull()) {
                    api.writePolicy(teamId, botId, key, allowed, revision)
                    saved += 1
                }
                Answered(api.answer(teamId, sessionId, requestId, key, botIds))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (saved == 0) throw e
                Saved(saved)
            }
        }
    }
}
