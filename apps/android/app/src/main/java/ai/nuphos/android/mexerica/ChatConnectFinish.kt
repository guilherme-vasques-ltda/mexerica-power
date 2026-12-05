package ai.nuphos.android.mexerica

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/** One Bot's write: the effects it may use, or null for all actions with the person's consent. */
private data class ChatConnectWrite(val botId: String, val effects: List<String>?, val revision: Long)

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
            val wanted = name.trim()
            return enableAndAnswer(api, teamId, sessionId, requestId, ChatConnectContract.connectionKey(connection.id), botIds, effects) {
                if (wanted.isNotEmpty() && wanted != connection.displayName) {
                    val named = api.names(connection.toolkit)?.firstOrNull { it.id == connection.id }
                    if (named?.editable == true) api.rename(connection.toolkit, named.id, wanted, named.revision)
                }
            }
        }

        /**
         * The same checks and writes for any connection the Bot permissions name, by its [key]. A connection
         * whose actions are not classified (no applicable effects) is enabled only with [allActions], the
         * person's consent to all of them, and is refused without it.
         */
        suspend fun enableAndAnswer(
            api: ChatConnectApi,
            teamId: String,
            sessionId: String,
            requestId: String,
            key: String,
            botIds: List<String>,
            effects: List<String>,
            allActions: Boolean = false,
            beforeWrites: suspend () -> Unit = {},
        ): ChatConnectFinish {
            if (botIds.size > ChatConnectContract.MAX_BOTS) return TooManyBots
            val writes = coroutineScope {
                botIds.map { botId ->
                    async {
                        val entry = api.policies(teamId, botId)?.firstOrNull { it.connection == key } ?: return@async null
                        if (entry.applicableEffects.isEmpty()) {
                            return@async if (allActions) ChatConnectWrite(botId, null, entry.revision) else null
                        }
                        val allowed = effects.filter { it in entry.applicableEffects }
                        if (allowed.isEmpty()) null else ChatConnectWrite(botId, allowed, entry.revision)
                    }
                }.awaitAll()
            }
            if (writes.any { it == null }) return Refused
            beforeWrites()
            var saved = 0
            return try {
                for (write in writes.filterNotNull()) {
                    if (write.effects == null) api.writeAllPolicy(teamId, write.botId, key, write.revision)
                    else api.writePolicy(teamId, write.botId, key, write.effects, write.revision)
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
