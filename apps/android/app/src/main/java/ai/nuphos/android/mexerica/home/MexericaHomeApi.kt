package ai.nuphos.android.mexerica.home

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.ConversationTriggersApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationsPage
import kotlinx.coroutines.CancellationException
import java.time.Instant

/** Thrown when another device saved the Sessions first (HTTP 409 `bot_sections_changed`). */
class SectionsChanged : Exception()

/** The calls the home makes. An interface so the Sessions store and its tests share one shape. */
interface MexericaHomeSource {
    suspend fun capabilities(): MexericaHomeCapabilities
    suspend fun sections(): BotSectionsState
    suspend fun saveSections(expectedRevision: Long, sections: List<BotSection>): BotSectionsState
}

class MexericaHomeApi(
    private val teamId: String,
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) : MexericaHomeSource {
    constructor(token: String, teamId: String) : this(teamId, { method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private val base get() = "teams/${java.net.URLEncoder.encode(teamId, "UTF-8")}/mexerica-home"

    private suspend fun json(method: String, path: String, query: List<Pair<String, String>> = emptyList(), body: JsonValue? = null): JsonValue =
        http(method, "$base/$path", query, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) ?: JsonValue.Null }

    /** Any failure, a 404 from an older server included, reads as "nothing announced". */
    override suspend fun capabilities(): MexericaHomeCapabilities = try {
        MexericaHomeContract.parseCapabilities(json("GET", "capabilities"))
    } catch (e: CancellationException) { throw e } catch (e: Exception) { MexericaHomeCapabilities.None }

    override suspend fun sections(): BotSectionsState =
        MexericaHomeContract.parseSections(json("GET", "sections")) ?: throw IllegalStateException("sections")

    override suspend fun saveSections(expectedRevision: Long, sections: List<BotSection>): BotSectionsState = try {
        MexericaHomeContract.parseSections(json("PUT", "sections", body = MexericaHomeContract.encodeSections(expectedRevision, sections)))
            ?: throw IllegalStateException("sections")
    } catch (e: AgentChatApi.Conflict.Other) {
        if (e.status == 409 || e.code == MexericaHomeContract.SECTIONS_CHANGED) throw SectionsChanged() else throw e
    }

    suspend fun automationRuns(from: Instant, to: Instant): AutomationRuns =
        MexericaHomeContract.parseRuns(json("GET", "automation-runs", listOf("from" to from.toString(), "to" to to.toString())))

    companion object {
        /** Pauses or resumes an automation through the route that already exists. */
        suspend fun setAutomationEnabled(token: String, teamId: String, id: String, enabled: Boolean) =
            ConversationTriggersApi.toggle(token, teamId, id, enabled)

        /** Tasks whose title matches [text], through the existing conversation listing's `search`. */
        suspend fun searchTasks(token: String, teamId: String, text: String): List<AgentConversation> {
            val query = NuphosApi.conversationQuery(teamId, limit = 30) + ("search" to text.trim().take(200))
            val page = ai.nuphos.android.data.Http.json.decodeFromString(AgentConversationsPage.serializer(),
                AgentChatApi.send("GET", "agent/conversations", token, query))
            return page.conversations.filter { !it.isChannel && !it.isBot && !it.isProject && !it.isArchived }
        }
    }
}
