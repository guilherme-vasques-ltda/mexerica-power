package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.mexerica.bottools.BotTools
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * The Bot voice areas under `/mexerica-voice/bots` (`voice.botVoiceAreas`), for the Bot's owner in the chosen
 * team. Every change carries the revision it was read at: a different one is refused, never overwritten.
 */
class BotVoiceAreasApi(private val voice: VoiceApi, private val maxBots: Int = 50) {
    class Area<T>(val area: BotVoiceArea, val parse: (JsonElement?) -> T?)

    companion object {
        val READ = Area(BotVoiceArea.ReadAloud, BotVoiceCodec::readAloud)
        val LIVE = Area(BotVoiceArea.Live, BotVoiceCodec::live)
        val TOOLS = Area<BotTools>(BotVoiceArea.Tools, BotVoiceCodec::tools)
        private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")

        fun bot(botId: String): String = botId.also { require(ID.matches(it)) { "invalid bot id" } }
        fun team(teamId: String): String = "teamId=" + java.net.URLEncoder.encode(teamId, "UTF-8")
    }

    /** Null for a Bot this person does not own here (404): it is never shown as theirs. */
    suspend fun <T> view(area: Area<T>, botId: String, teamId: String): BotVoiceView<T>? = try {
        BotVoiceCodec.view(BotVoiceCodec.root(voice.send("GET", "bots/${bot(botId)}/settings/${area.area.wire}?${team(teamId)}", expect = 200)), area.parse)
            ?: throw java.io.IOException("unexpected bot voice answer")
    } catch (e: VoiceApi.Refused) {
        if (e.status == 404) null else throw e
    }

    /** The views of several Bots, asked at most [maxBots] at a time; a Bot left out is not this person's here. */
    suspend fun <T> views(area: Area<T>, ids: List<String>, teamId: String): Map<String, BotVoiceView<T>> =
        ids.distinct().map(::bot).chunked(maxBots).flatMap { chunk ->
            val ask = chunk.joinToString(",")
            val bots = BotVoiceCodec.root(voice.send("GET", "bots/settings/${area.area.wire}?${team(teamId)}&ids=$ask", expect = 200))
                ?.get("bots") as? JsonObject ?: throw java.io.IOException("unexpected bot voice answer")
            chunk.mapNotNull { id -> bots[id]?.let { id to (BotVoiceCodec.view(it, area.parse) ?: throw java.io.IOException("unexpected bot voice answer")) } }
        }.toMap()

    /** Saves one area of one Bot; [value] null removes its own setting there. Sent once, never retried. */
    suspend fun <T> save(area: Area<T>, botId: String, teamId: String, value: T?, ifRevision: String): BotVoiceSaved<T> {
        val body = buildJsonObject { put("value", BotVoiceCodec.element(value)); put("ifRevision", ifRevision) }.toString()
        return BotVoiceCodec.saved(BotVoiceCodec.root(voice.send("PATCH", "bots/${bot(botId)}/settings/${area.area.wire}?${team(teamId)}", body, expect = 200)), area.parse)
            ?: throw java.io.IOException("unexpected bot voice answer")
    }

    /** The same area of every listed Bot, each with the revision it was read at; one result per Bot, in order. */
    suspend fun <T> saveAll(area: Area<T>, teamId: String, value: T?, bots: List<Pair<String, String>>): List<BotVoiceResult<T>> =
        bots.distinctBy { it.first }.onEach { bot(it.first) }.chunked(maxBots).flatMap { chunk ->
            val body = buildJsonObject { put("value", BotVoiceCodec.element(value)); put("bots", BotVoiceCodec.list(chunk)) }.toString()
            BotVoiceCodec.results(voice.send("POST", "bots/settings/${area.area.wire}/batch?${team(teamId)}", body, expect = 200), area.parse)
                ?.takeIf { results -> results.map { it.botId } == chunk.map { it.first } }
                ?: throw java.io.IOException("unexpected bot voice answer")
        }
}
