package ai.nuphos.android.mexerica.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

/** The two operations a reserve may serve; each is offered, saved and authorized on its own. */
enum class ReserveArea(val wire: String) { ReadAloud("readAloud"), Dictation("dictation") }

/** For one operation: the main providers a reserve may follow, and the providers that may receive the data instead. */
data class ReserveOffer(val primary: List<String>, val secondary: List<String>) {
    /** Where a reserve for [primary] may go: offered, never the primary itself, and only with a working key of this person. */
    fun destinations(primary: String, usable: List<String>): List<String> =
        if (primary !in this.primary) emptyList() else secondary.filter { it != primary && it in usable }
}

/** `voice.reserve`: version 1 with the notice this app shows, or no offer at all, which keeps the current flow. */
data class VoiceReserveOffer(val readAloud: ReserveOffer?, val dictation: ReserveOffer?) {
    companion object {
        const val VERSION = 1
        /** The notice this app words; another version is never accepted in its name. */
        const val NOTICE = 1
        val READ_PROVIDERS get() = BotVoiceCodec.READ_PROVIDERS
        val DICTATION_PROVIDERS get() = BotVoiceCodec.READ_PROVIDERS + "deepgram"

        fun parse(voice: JsonObject): VoiceReserveOffer? {
            val reserve = voice["reserve"] as? JsonObject ?: return null
            if (reserve.number("version") != VERSION || reserve.number("noticeVersion") != NOTICE) return null
            fun area(key: String, known: List<String>): ReserveOffer? {
                val raw = reserve[key] as? JsonObject ?: return null
                fun list(name: String) = (raw[name] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }.filter(known::contains).distinct()
                return ReserveOffer(list("primary"), list("secondary")).takeIf { it.primary.isNotEmpty() && it.secondary.isNotEmpty() }
            }
            val read = area("readAloud", READ_PROVIDERS)
            val dictation = area("dictation", DICTATION_PROVIDERS)
            return if (read == null && dictation == null) null else VoiceReserveOffer(read, dictation)
        }
    }
}

/** A reserve: the main provider it follows and the one provider that receives the data instead. */
sealed interface Reserve {
    val primaryProvider: String
    val destination: String
}

/** Reading: the destination's model, voice and adjustments, from the same catalog as the main voice. */
data class ReadReserve(override val primaryProvider: String, val choice: ReadChoice.Cloud) : Reserve {
    override val destination get() = choice.provider
}

/** Dictation: only the destination; its model, format and adapter are the ones the server already has. */
data class DictationReserve(override val primaryProvider: String, val provider: String) : Reserve {
    override val destination get() = provider
}

/** A saved reserve as the server shows it; [active] says the authorization and setting stand, not that the provider is up. */
data class ReserveView<R : Reserve>(val value: R, val noticeVersion: Int, val active: Boolean) {
    /** In effect for [primary]: authorized under the notice this app shows, for this very main provider. */
    fun appliesTo(primary: String?): Boolean = active && noticeVersion == VoiceReserveOffer.NOTICE && value.primaryProvider == primary
}

/** The account's reserve for one operation; [revision] is opaque and only sent back. */
data class AccountReserve<R : Reserve>(val view: ReserveView<R>?, val revision: String)

/** What a request carries to let the server use the reserve: the revision it was read at, and who would answer. */
data class ReserveMark(val revision: String, val destination: String)

/** A change of a reserve: [change] null removes it; anything else is sent with the notice this app showed. */
class ReserveWrite(val change: Reserve?)

/** How reserves are read from and written to the server; a shape this app does not fully know is no reserve. */
object ReserveCodec {
    fun read(raw: JsonElement?): ReadReserve? {
        val value = raw as? JsonObject ?: return null
        val primary = value.str("primaryProvider")?.takeIf(VoiceReserveOffer.READ_PROVIDERS::contains) ?: return null
        val choice = BotVoiceCodec.readChoice(value["choice"] as? JsonObject ?: return null) as? ReadChoice.Cloud ?: return null
        return ReadReserve(primary, choice).takeIf { choice.provider != primary }
    }

    fun dictation(raw: JsonElement?): DictationReserve? {
        val value = raw as? JsonObject ?: return null
        val primary = value.str("primaryProvider")?.takeIf(VoiceReserveOffer.DICTATION_PROVIDERS::contains) ?: return null
        val provider = (value["choice"] as? JsonObject)?.str("provider")?.takeIf(VoiceReserveOffer.DICTATION_PROVIDERS::contains) ?: return null
        return DictationReserve(primary, provider).takeIf { provider != primary }
    }

    /** One saved reserve; null when any part of it is not what this app knows. */
    fun <R : Reserve> view(raw: JsonElement?, parse: (JsonElement?) -> R?): ReserveView<R>? {
        val value = raw as? JsonObject ?: return null
        val notice = value.number("noticeVersion") ?: return null
        val active = (value["active"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: return null
        return ReserveView(parse(value) ?: return null, notice, active)
    }

    /** A field that may hold a reserve or null: [Unknown] when it holds something else. */
    fun <R : Reserve> field(raw: JsonElement?, parse: (JsonElement?) -> R?): Any? = when (raw) {
        null, is JsonNull -> null
        else -> view(raw, parse) ?: Unknown
    }

    object Unknown

    fun <R : Reserve> account(body: String, parse: (JsonElement?) -> R?): AccountReserve<R>? {
        val root = BotVoiceCodec.root(body) ?: return null
        val revision = root.str("revision")?.takeIf(String::isNotEmpty) ?: return null
        if ("value" !in root) return null
        val field = field(root["value"], parse)
        if (field === Unknown) return null
        @Suppress("UNCHECKED_CAST")
        return AccountReserve(field as ReserveView<R>?, revision)
    }

    fun json(change: Reserve?): JsonElement = when (change) {
        null -> JsonNull
        is ReadReserve -> buildJsonObject {
            put("primaryProvider", change.primaryProvider)
            put("choice", BotVoiceCodec.json(ReadAloudValue(true, change.choice))["choice"]!!)
            put("acceptedNoticeVersion", VoiceReserveOffer.NOTICE)
        }
        is DictationReserve -> buildJsonObject {
            put("primaryProvider", change.primaryProvider)
            put("choice", buildJsonObject { put("provider", change.provider) })
            put("acceptedNoticeVersion", VoiceReserveOffer.NOTICE)
        }
    }
}

/** The account's reserve routes, `/mexerica-voice/reserve/{readAloud,dictation}`. Each change is sent once, never retried. */
class ReserveApi(private val voice: VoiceApi) {
    class Kind<R : Reserve>(val area: ReserveArea, val parse: (JsonElement?) -> R?)

    companion object {
        val READ = Kind(ReserveArea.ReadAloud, ReserveCodec::read)
        val DICTATION = Kind(ReserveArea.Dictation, ReserveCodec::dictation)
    }

    suspend fun <R : Reserve> read(kind: Kind<R>): AccountReserve<R> =
        ReserveCodec.account(voice.send("GET", "reserve/${kind.area.wire}", expect = 200), kind.parse) ?: throw java.io.IOException("unexpected reserve answer")

    suspend fun <R : Reserve> save(kind: Kind<R>, change: R?, ifRevision: String): AccountReserve<R> {
        val body = buildJsonObject { put("value", ReserveCodec.json(change)); put("ifRevision", ifRevision) }.toString()
        return ReserveCodec.account(voice.send("PATCH", "reserve/${kind.area.wire}", body, expect = 200), kind.parse)
            ?: throw java.io.IOException("unexpected reserve answer")
    }
}

/**
 * The account's reserve for one operation, as shown and as used: a read that fails keeps what was shown and
 * marks nothing; a conflict reads again instead of overwriting.
 */
class AccountReserveModel<R : Reserve>(private val api: ReserveApi, private val kind: ReserveApi.Kind<R>) {
    var shown by mutableStateOf<AccountReserve<R>?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<BotVoiceAreaModel.Problem?>(null)
        private set

    suspend fun load() {
        try {
            shown = api.read(kind)
            if (problem == BotVoiceAreaModel.Problem.Read) problem = null
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            problem = BotVoiceAreaModel.Problem.Read
        }
    }

    /** Saves [change] from the revision shown; null turns the reserve off, which never needs an acceptance. */
    suspend fun save(change: R?) {
        val from = shown ?: return
        if (busy) return
        busy = true
        problem = null
        try {
            shown = api.save(kind, change, from.revision)
        } catch (e: CancellationException) { throw e } catch (e: VoiceApi.Refused) {
            problem = BotVoiceAreaModel.problem(e.code)
            if (problem == BotVoiceAreaModel.Problem.Conflict) load()
        } catch (_: Exception) {
            problem = BotVoiceAreaModel.Problem.Failed
        } finally {
            busy = false
        }
    }

    /** The mark for a request whose main provider is [primary]; null when no reserve stands for it. */
    fun mark(primary: String): ReserveMark? = shown?.let { saved ->
        saved.view?.takeIf { it.appliesTo(primary) }?.let { ReserveMark(saved.revision, it.value.destination) }
    }
}

/** The account's reserves per sign-in, shared by the Voice screen and the readings and dictations that use them. */
object VoiceReserves {
    private var session: String? = null
    private var read: AccountReserveModel<ReadReserve>? = null
    private var dictation: AccountReserveModel<DictationReserve>? = null

    private fun bind(token: String) {
        if (token == session) return
        session = token
        read = AccountReserveModel(ReserveApi(VoiceApi(token)), ReserveApi.READ)
        dictation = AccountReserveModel(ReserveApi(VoiceApi(token)), ReserveApi.DICTATION)
    }

    fun read(token: String): AccountReserveModel<ReadReserve> { bind(token); return read!! }

    fun dictation(token: String): AccountReserveModel<DictationReserve> { bind(token); return dictation!! }

    /** The mark for a request with [primary]; read once if never read, and nothing when it cannot be read. */
    suspend fun mark(model: AccountReserveModel<*>, primary: String): ReserveMark? {
        if (model.shown == null) model.load()
        return model.mark(primary)
    }

    /** Another main provider ends the reserve made for the previous one; it is never carried to another pair. */
    suspend fun <R : Reserve> primaryChanged(model: AccountReserveModel<R>, primary: String?) {
        if (model.shown == null) model.load()
        val saved = model.shown?.view ?: return
        if (saved.value.primaryProvider != primary) model.save(null)
    }
}

private fun JsonObject.str(key: String) = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonObject.number(key: String) = (this[key] as? JsonPrimitive)?.takeUnless { it.isString || it.booleanOrNull != null }?.intOrNull
