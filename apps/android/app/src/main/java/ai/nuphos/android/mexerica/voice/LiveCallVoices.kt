package ai.nuphos.android.mexerica.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * What a person picks on an open call and keeps for the next ones: the voice, and the pace the voice took.
 * Where the Bot has a live voice of its own, only that Bot changes; otherwise the voice is the person's usual
 * one, kept on this phone. The call in progress never changes its voice.
 */
class LiveCallVoices(
    private val api: VoiceApi,
    val provider: String,
    /** The person's own Bot, where the server keeps its live area; null calls with the person's own picks. */
    private val target: BotVoiceTarget?,
    live: LiveValue?,
    usual: String?,
    private val saveUsual: (String) -> Unit,
    private val onSaved: (BotVoiceTarget, BotVoiceView<LiveValue>) -> Unit,
) {
    private class ChangedElsewhere : Exception("the live voice changed elsewhere")

    /** One save at a time: a pace and a voice picked in a row would refuse each other over the same version. */
    private val turn = Mutex()
    private var live by mutableStateOf(live)
    private var usual by mutableStateOf(usual)
    var options by mutableStateOf<LiveCallOptions?>(null)
        private set
    var optionsFailed by mutableStateOf(false)
        private set
    /** The voice on its way to being kept. */
    var saving by mutableStateOf<String?>(null)
        private set
    var voiceNotSaved by mutableStateOf(false)
        private set
    var paceNotKept by mutableStateOf(false)
        private set

    /** Whether the Bot has a live voice of its own, which is then the one that changes. */
    val own get() = target != null && live?.choice != null
    val keepsPace get() = target != null && live?.choice?.provider == LiveCallOptions.OPENAI
    /** The voice the next call has; null while the voices are not read. */
    val voice: String? get() = saving ?: options?.let { live?.choice?.voice?.takeIf { own } ?: it.voice(usual) }

    suspend fun load() {
        if (options != null) return
        optionsFailed = false
        try { options = api.liveOptions(provider) } catch (e: CancellationException) { throw e } catch (_: Exception) { optionsFailed = true }
    }

    suspend fun pickVoice(voice: String) {
        if (saving != null) return
        voiceNotSaved = false
        if (!own) {
            saveUsual(voice)
            usual = voice
            return
        }
        saving = voice
        try { change { it.copy(voice = voice) } } catch (_: Exception) { voiceNotSaved = true } finally { saving = null }
    }

    /** Keeps a pace the call already took, when the Bot has a choice it can go into. */
    suspend fun keepPace(pace: String) {
        paceNotKept = false
        if (!keepsPace) return
        try { change { it.copy(pace = pace) } } catch (_: Exception) { paceNotKept = true }
    }

    /**
     * Over the choice as it is saved now: a Bot whose calls went off or to another provider meanwhile, or a save made
     * in between, is never overwritten. Hanging up right after does not lose it.
     */
    private suspend fun change(edit: (LiveVoiceChoice) -> LiveVoiceChoice) = withContext(NonCancellable) {
        val bot = target ?: return@withContext
        turn.withLock {
            val areas = BotVoiceAreasApi(api)
            val view = areas.view(BotVoiceAreasApi.LIVE, bot.botId, bot.teamId) ?: throw ChangedElsewhere()
            val choice = view.value.choice?.takeIf { view.value.enabled && it.provider == provider } ?: throw ChangedElsewhere()
            val next = edit(choice)
            val saved = if (next == choice) view
            else areas.save(BotVoiceAreasApi.LIVE, bot.botId, bot.teamId, view.value.copy(choice = next), view.revision).view
            live = saved.value
            onSaved(bot, saved)
        }
    }
}
