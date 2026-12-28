package ai.nuphos.android.mexerica.moderation

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.BotStoragePaths.safeId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import java.io.IOException

internal sealed interface ReportTarget {
    data class Message(val conversationId: String, val messageId: String) : ReportTarget
    data class Member(val memberId: String) : ReportTarget
    data class Page(val url: String = "") : ReportTarget

    fun json() = buildJsonObject {
        when (val target = this@ReportTarget) {
            is Message -> {
                put("kind", "message")
                put("conversationId", target.conversationId)
                put("messageId", target.messageId)
            }
            is Member -> {
                put("kind", "member")
                put("memberId", target.memberId)
            }
            is Page -> {
                put("kind", "page")
                put("url", target.url)
            }
        }
    }
}

internal fun publicPageLink(url: String) =
    Regex("""https://[a-z0-9][a-z0-9-]{0,62}\.mexerica\.page/?""").matches(url.trim())

internal data class ModerationFeatures(val reports: Boolean = false, val pages: Boolean = false, val blocks: Boolean = false)
internal data class DirectBlock(val memberId: String, val blocked: Boolean)

internal class ModerationApi(
    token: String,
    client: OkHttpClient = Http.client,
    origin: String = BackendOrigin.forToken(token),
) {
    private val http = BotStorageApi(token, null, "", client, origin)

    suspend fun features(): ModerationFeatures {
        val answer = try {
            http.send("GET", "$PATH/capabilities")
        } catch (e: BotStorageApi.Failed) {
            if (e.status == 404) return ModerationFeatures()
            throw e
        }
        val json = Json.parseToJsonElement(answer).jsonObject
        fun enabled(key: String) = json[key]?.jsonPrimitive?.booleanOrNull == true
        return ModerationFeatures(enabled("reports"), enabled("pages"), enabled("blocks"))
    }

    suspend fun report(teamId: String?, target: ReportTarget, reason: String) {
        val json = buildJsonObject {
            put("target", target.json())
            put("reason", reason)
        }
        val response = http.send("POST", "$PATH/reports${query(teamId)}", json.toString())
        if (Json.parseToJsonElement(response).jsonObject["received"]?.jsonPrimitive?.booleanOrNull != true)
            throw IOException("Report not accepted")
    }

    suspend fun direct(teamId: String, id: String, blocked: Boolean? = null): DirectBlock {
        val body = blocked?.let { buildJsonObject { put("blocked", it) }.toString() }
        val response = http.send(if (body == null) "GET" else "PUT", "$PATH/direct/${safeId(id)}${query(teamId)}", body)
        val json = Json.parseToJsonElement(response).jsonObject
        val member = json["memberId"]?.jsonPrimitive?.content?.takeIf { it.isNotEmpty() }
        val state = json["blocked"]?.jsonPrimitive?.booleanOrNull
        return DirectBlock(member ?: throw IOException("Missing member"), state ?: throw IOException("Missing block state"))
    }

    private fun query(teamId: String?) = teamId?.let { "?teamId=${safeId(it)}" }.orEmpty()

    private companion object { const val PATH = "/agent/mexerica-moderation" }
}
