package ai.nuphos.android.mexerica.outsidecheck

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceKey
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import java.io.IOException

/** Why the check stopped using a key: the provider refused it, or its credit or limit ran out. */
enum class KeyProblem { Refused, Limit }

/** The person's own choice, off until they turn it on, and their two keys, shared with Voice (MEP-1744). */
data class OutsideCheckState(val enabled: Boolean, val keys: List<VoiceKey>, val problems: Map<String, KeyProblem>) {
    fun key(provider: String) = keys.find { it.provider == provider }
    fun works(provider: String) = key(provider)?.working == true

    companion object {
        const val GOOGLE = "google"
        const val OPENAI = "openai"
        val PROVIDERS = listOf(GOOGLE, OPENAI)

        /** Null for an answer this app cannot read, which is never shown as "off". */
        fun parse(body: String): OutsideCheckState? {
            val root = root(body) ?: return null
            val enabled = (root["enabled"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: return null
            val keys = VoiceKey.parseList(body, PROVIDERS) ?: return null
            val said = (root["keys"] as JsonArray).filterIsInstance<JsonObject>().associate { text(it, "provider") to text(it, "problem") }
            val problems = keys.mapNotNull { key ->
                when {
                    !key.working || said[key.provider] == "refused" -> key.provider to KeyProblem.Refused
                    said[key.provider] == "limit" -> key.provider to KeyProblem.Limit
                    else -> null
                }
            }
            return OutsideCheckState(enabled, keys, problems.toMap())
        }

        private fun text(entry: JsonObject, name: String) = (entry[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
        internal fun root(body: String) = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
    }
}

/** The routes of the check. Every change answers with the whole state. */
class OutsideCheckApi(private val http: suspend (method: String, path: String, body: String?) -> String) {
    private constructor(api: VoiceApi) : this({ method, path, body -> api.send(method, path, body) })
    constructor(token: String) : this(VoiceApi(token, routes = "mexerica-outside-check"))

    /** Texts a day where the server offers the check; null on an older one, or where it is off. */
    suspend fun readsPerDay(): Int? {
        val answer = try { http("GET", "capabilities", null) } catch (e: VoiceApi.Refused) { return null }
        val offer = OutsideCheckState.root(answer)?.get("outsideCheck") as? JsonObject
        return (offer?.get("readsPerDay") as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull?.takeIf { it > 0 }
    }

    suspend fun state() = read(http("GET", "", null))
    suspend fun turn(on: Boolean) = read(http("PUT", "", buildJsonObject { put("enabled", on) }.toString()))
    suspend fun saveKey(provider: String, key: String) = read(http("PUT", "keys/$provider", buildJsonObject { put("key", key) }.toString()))
    suspend fun testKey(provider: String) = read(http("POST", "keys/$provider/test", ""))
    suspend fun removeKey(provider: String) = read(http("DELETE", "keys/$provider", null))

    private fun read(body: String) = OutsideCheckState.parse(body) ?: throw IOException("unexpected outside check answer")
}

/** What a refused change says, by the server's code only. */
internal fun outsideCheckProblem(failure: Throwable): Int = when ((failure as? VoiceApi.Refused)?.reason) {
    "outside_check_needs_key" -> R.string.mexerica_outside_check_needs_key
    "key_invalid" -> R.string.mexerica_voice_key_invalid
    "key_malformed" -> R.string.mexerica_voice_key_malformed
    "key_checks_limited" -> R.string.mexerica_voice_key_limited
    "provider_limited" -> R.string.mexerica_voice_provider_limited
    "provider_unreachable" -> R.string.mexerica_outside_check_unreachable
    "insecure_server" -> R.string.mexerica_outside_check_insecure
    else -> R.string.mexerica_outside_check_failed
}
