package ai.nuphos.android.mexerica.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * One area of the owner's Bots on the Voice screen: their views, saving one Bot or all of them, and undo.
 * Every change carries the revision it was read at; a conflict reads again instead of overwriting, and a read
 * that fails keeps what was shown, so a server that does not answer never erases anyone's choices.
 */
class BotVoiceAreaModel<T>(private val api: BotVoiceAreasApi, private val area: BotVoiceAreasApi.Area<T>, val teamId: String) {
    enum class Problem { Read, Conflict, KeyMissing, Invalid, Gone, Failed }

    /** One Bot's value before the last change kept, with the revision that change left, to send it back. */
    data class Undo<T>(val botId: String, val before: T?, val revision: String)

    val views = mutableStateMapOf<String, BotVoiceView<T>>()
    var read by mutableStateOf(false)
        private set
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<Problem?>(null)
        private set
    /** Bots a change to all could not reach, by why. */
    var missed by mutableStateOf<Map<String, Problem>>(emptyMap())
        private set
    var undo by mutableStateOf<List<Undo<T>>>(emptyList())
        private set

    suspend fun load(bots: List<String>) {
        if (bots.isEmpty()) { read = true; return }
        try {
            val fresh = api.views(area, bots, teamId)
            views.keys.retainAll(fresh.keys)
            views.putAll(fresh)
            read = true
            if (problem == Problem.Read) problem = null
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            problem = Problem.Read
        }
    }

    /** Saves [value] for one Bot from the revision shown; null removes its own setting in this area. */
    suspend fun save(botId: String, value: T?) = change {
        val shown = views[botId] ?: return@change
        val saved = api.save(area, botId, teamId, value, shown.revision)
        views[botId] = saved.view
        undo = listOf(Undo(botId, saved.before, saved.view.revision))
    }

    /**
     * The same value for every listed Bot in one request per [BotVoiceAreasOffer.maxBots]; each Bot stands alone.
     * Only this area changes, and a Bot whose revision moved is read again, never overwritten.
     */
    suspend fun saveAll(bots: List<String>, value: T?) = change {
        val asked = bots.mapNotNull { id -> views[id]?.let { id to it.revision } }
        if (asked.isEmpty()) return@change
        settle(api.saveAll(area, teamId, value, asked))
    }

    /** Sends back what the last change replaced, from the revision it left; Bots alike go together. */
    suspend fun undoLast() = change {
        val pending = undo
        if (pending.isEmpty()) return@change
        val results = pending.groupBy { it.before }.flatMap { (before, group) ->
            api.saveAll(area, teamId, before, group.map { it.botId to it.revision })
        }
        settle(results)
        undo = emptyList()
    }

    private suspend fun settle(results: List<BotVoiceResult<T>>) {
        val kept = mutableListOf<Undo<T>>()
        val failed = mutableMapOf<String, Problem>()
        results.forEach { result ->
            when (result) {
                is BotVoiceResult.Saved -> {
                    views[result.botId] = result.saved.view
                    kept += Undo(result.botId, result.saved.before, result.saved.view.revision)
                }
                is BotVoiceResult.Failed -> failed[result.botId] = problem(result.code)
            }
        }
        undo = kept
        missed = failed
        if (failed.values.any { it == Problem.Conflict }) reread(failed.filterValues { it == Problem.Conflict }.keys)
        if (failed.isNotEmpty()) problem = failed.values.first()
    }

    private suspend fun reread(bots: Collection<String>) {
        runCatching { api.views(area, bots.toList(), teamId) }.onSuccess { views.putAll(it) }
            .onFailure { if (it is CancellationException) throw it }
    }

    private suspend fun change(work: suspend () -> Unit) {
        if (busy) return
        busy = true
        problem = null
        missed = emptyMap()
        try {
            work()
        } catch (e: CancellationException) {
            throw e
        } catch (e: VoiceApi.Refused) {
            problem = problem(e.code)
            if (problem == Problem.Conflict) reread(views.keys.toList())
        } catch (_: Exception) {
            problem = Problem.Failed
        } finally {
            busy = false
        }
    }

    companion object {
        fun problem(code: String?): Problem = when (code) {
            "bot_voice_conflict" -> Problem.Conflict
            "voice_key_missing", "voice_key_invalid" -> Problem.KeyMissing
            "bot_voice_invalid", "voice_choice_invalid" -> Problem.Invalid
            "not_found", "account_deletion_pending" -> Problem.Gone
            else -> Problem.Failed
        }
    }
}
