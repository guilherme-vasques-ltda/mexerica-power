package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.mexerica.bottools.BotTools
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * The Bot voice areas under `/mexerica-voice/bots` (`voice.botVoiceAreas`), for the Bot's owner in the chosen
 * team. Every change carries the revision it was read at: a different one is refused, never overwritten.
 * With [reserve] (`voice.reserve.readAloud`), reading is asked with `reserveVersion=1` and carries its reserve;
 * without it, no reserve field is read or written.
 */
class BotVoiceAreasApi(private val voice: VoiceApi, private val maxBots: Int = 50, private val reserve: Boolean = false) {
    class Area<T>(val area: BotVoiceArea, val parse: (JsonElement?) -> T?)

    companion object {
        val READ = Area(BotVoiceArea.ReadAloud, BotVoiceCodec::readAloud)
        val LIVE = Area(BotVoiceArea.Live, BotVoiceCodec::live)
        val TOOLS = Area<BotTools>(BotVoiceArea.Tools, BotVoiceCodec::tools)
        private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")

        fun bot(botId: String): String = botId.also { require(ID.matches(it)) { "invalid bot id" } }
        fun team(teamId: String): String = "teamId=" + java.net.URLEncoder.encode(teamId, "UTF-8")
    }

    private fun reserves(area: Area<*>) = reserve && area.area == BotVoiceArea.ReadAloud

    private fun query(area: Area<*>, teamId: String) = team(teamId) + if (reserves(area)) "&reserveVersion=${VoiceReserveOffer.VERSION}" else ""

    /** Null for a Bot this person does not own here (404): it is never shown as theirs. */
    suspend fun <T> view(area: Area<T>, botId: String, teamId: String): BotVoiceView<T>? = try {
        BotVoiceCodec.view(BotVoiceCodec.root(voice.send("GET", "bots/${bot(botId)}/settings/${area.area.wire}?${query(area, teamId)}", expect = 200)), area.parse, reserves(area))
            ?: throw java.io.IOException("unexpected bot voice answer")
    } catch (e: VoiceApi.Refused) {
        if (e.status == 404) null else throw e
    }

    /** The views of several Bots, asked at most [maxBots] at a time; a Bot left out is not this person's here. */
    suspend fun <T> views(area: Area<T>, ids: List<String>, teamId: String): Map<String, BotVoiceView<T>> =
        ids.distinct().map(::bot).chunked(maxBots).flatMap { chunk ->
            val ask = chunk.joinToString(",")
            val bots = BotVoiceCodec.root(voice.send("GET", "bots/settings/${area.area.wire}?${query(area, teamId)}&ids=$ask", expect = 200))
                ?.get("bots") as? JsonObject ?: throw java.io.IOException("unexpected bot voice answer")
            chunk.mapNotNull { id -> bots[id]?.let { id to (BotVoiceCodec.view(it, area.parse, reserves(area)) ?: throw java.io.IOException("unexpected bot voice answer")) } }
        }.toMap()

    /**
     * Saves one area of one Bot; [value] null removes its own setting there. Without [withValue] only the reserve is
     * sent, and a [reserveWrite] left null keeps the saved reserve as it is. Sent once, never retried.
     */
    suspend fun <T> save(area: Area<T>, botId: String, teamId: String, value: T?, ifRevision: String, withValue: Boolean = true, reserveWrite: ReserveWrite? = null): BotVoiceSaved<T> {
        val body = buildJsonObject { change(area, value, withValue, reserveWrite); put("ifRevision", ifRevision) }.toString()
        return BotVoiceCodec.saved(BotVoiceCodec.root(voice.send("PATCH", "bots/${bot(botId)}/settings/${area.area.wire}?${query(area, teamId)}", body, expect = 200)), area.parse, reserves(area))
            ?: throw java.io.IOException("unexpected bot voice answer")
    }

    /** The same area of every listed Bot, each with the revision it was read at; one result per Bot, in order. */
    suspend fun <T> saveAll(area: Area<T>, teamId: String, value: T?, bots: List<Pair<String, String>>, withValue: Boolean = true, reserveWrite: ReserveWrite? = null): List<BotVoiceResult<T>> =
        bots.distinctBy { it.first }.onEach { bot(it.first) }.chunked(maxBots).flatMap { chunk ->
            val body = buildJsonObject { change(area, value, withValue, reserveWrite); put("bots", BotVoiceCodec.list(chunk)) }.toString()
            BotVoiceCodec.results(voice.send("POST", "bots/settings/${area.area.wire}/batch?${query(area, teamId)}", body, expect = 200), area.parse, reserves(area))
                ?.takeIf { results -> results.map { it.botId } == chunk.map { it.first } }
                ?: throw java.io.IOException("unexpected bot voice answer")
        }

    private fun kotlinx.serialization.json.JsonObjectBuilder.change(area: Area<*>, value: Any?, withValue: Boolean, reserveWrite: ReserveWrite?) {
        require(withValue || reserveWrite != null) { "nothing to change" }
        require(reserveWrite == null || reserves(area)) { "no reserve here" }
        if (withValue) put("value", BotVoiceCodec.element(value))
        reserveWrite?.let { put("reserve", ReserveCodec.json(it.change)) }
    }
}
