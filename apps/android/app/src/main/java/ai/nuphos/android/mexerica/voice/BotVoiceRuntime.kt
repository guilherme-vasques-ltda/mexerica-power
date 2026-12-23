package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.session.ChatSession
import androidx.compose.runtime.mutableStateMapOf

/** The owner's own Bot in its own chat: the only chat whose replies and calls use the Bot's saved voice. */
data class BotVoiceTarget(val botId: String, val teamId: String) {
    companion object {
        /** Only once the chat's own read says this person owns this Bot; an assistant or listener never gets it. */
        fun of(session: ChatSession): BotVoiceTarget? =
            if (session.loaded && session.loadError == null && session.isOwner && session.isBot) BotVoiceTarget(session.sessionId, session.teamId) else null
    }
}

/** Who reads a reply: the account's own choice, this phone's voice, or the Bot's saved provider voice. */
sealed interface BotReader {
    data object Account : BotReader
    data class Device(val voice: String?) : BotReader
    data class Bot(val target: BotVoiceTarget) : BotReader

    companion object {
        suspend fun current(api: BotVoiceAreasApi, token: String, target: BotVoiceTarget): BotReader {
            val view = api.view(BotVoiceAreasApi.READ, target.botId, target.teamId) ?: throw BotVoiceUnknown
            BotVoiceViews.remember(token, target, view)
            return of(view.value, target) ?: throw BotVoiceUnknown
        }

        /** Null when the Bot's reading is off: no listen button and nothing is synthesized. */
        fun of(value: ReadAloudValue, target: BotVoiceTarget): BotReader? = if (!value.enabled) null else when (val choice = value.choice) {
            null -> Account
            is ReadChoice.Device -> Device(choice.voice)
            is ReadChoice.Cloud -> Bot(target)
        }
    }
}

/**
 * One reading of a Bot's reply: every part goes with the revision of the Bot's reading area the reading started
 * from, and with its reserve only when that reserve was read at the same revision. A change meanwhile makes the
 * server refuse the next part; it is never asked again.
 */
class BotReading private constructor(val target: BotVoiceTarget, val revision: String, val mark: ReserveMark?) {
    suspend fun part(api: VoiceApi, text: String): VoiceApi.VoiceAudio =
        api.botSpeech(target.botId, target.teamId, text, revision, mark?.revision)

    companion object {
        /** Null while the Bot's reading area is not read: nothing is synthesized then. */
        fun start(target: BotVoiceTarget, reserves: Boolean): BotReading? {
            val revision = BotVoiceViews.readRevision[target] ?: return null
            val mark = BotVoiceViews.readReserve[target]?.takeIf { reserves && it.revision == revision }
            return BotReading(target, revision, mark)
        }
    }
}

/** How the owner's Bot's live area places a call; a provider without a working key is never swapped for another. */
object BotCall {
    /** Why the Bot's own live area keeps a call from starting; the button stays and says it, as on iOS. */
    enum class Blocker { Unread, Off, Key }

    fun blocker(value: LiveValue?, usable: List<String>): Blocker? = when {
        value == null -> Blocker.Unread
        !value.enabled -> Blocker.Off
        provider(value, usable, "") == null -> Blocker.Key
        else -> null
    }

    /** The provider to call with: the Bot's own while it has a working key, else the account's when the Bot follows it. */
    fun provider(value: LiveValue, usable: List<String>, account: String?): String? = when {
        !value.enabled -> null
        value.choice == null -> account
        else -> value.choice.provider.takeIf(usable::contains)
    }

    /** The call as the Bot's area asks for it, with the account's saved model and voice only when the Bot follows it. */
    fun request(
        value: LiveValue, provider: String, base: RelayCallRequest, silenceChoices: List<Int>,
    ): RelayCallRequest = base.copy(
        provider = provider,
        model = value.choice?.model ?: base.model,
        voice = value.choice?.voice ?: base.voice,
        silenceSeconds = value.silenceSeconds?.takeIf(silenceChoices::contains) ?: base.silenceSeconds,
        useBotSettings = true,
    )
}

/**
 * What the chat knows of the owner's Bots' read-aloud and live areas, per sign-in. A read that failed stays
 * unknown: nothing is synthesized or called until it is read, and no other voice is used meanwhile.
 */
object BotVoiceViews {
    sealed interface State<out T> {
        data object Loading : State<Nothing>
        data object Failed : State<Nothing>
        data class Known<T>(val value: T) : State<T>
    }

    private var session: String? = null
    val read = mutableStateMapOf<BotVoiceTarget, State<ReadAloudValue>>()
    val live = mutableStateMapOf<BotVoiceTarget, State<LiveValue>>()
    /** The reading reserve that stands for each Bot's own voice, read only where the server offers it. */
    val readReserve = mutableStateMapOf<BotVoiceTarget, ReserveMark>()
    /** The revision each Bot's reading area was read at; a reading sends it with every part. */
    val readRevision = mutableStateMapOf<BotVoiceTarget, String>()

    suspend fun loadRead(token: String, offer: BotVoiceAreasOffer, target: BotVoiceTarget, force: Boolean = false, reserve: Boolean = false) =
        load(token, offer, target, read, BotVoiceAreasApi.READ, force, reserve) { view -> mark(target, view) }

    suspend fun loadLive(token: String, offer: BotVoiceAreasOffer, target: BotVoiceTarget, force: Boolean = false) =
        load(token, offer, target, live, BotVoiceAreasApi.LIVE, force)

    /** A change saved in Settings shows in the chat at once. */
    fun remember(token: String?, target: BotVoiceTarget, view: BotVoiceView<*>) {
        if (token != session) return
        when (val value = view.value) {
            is ReadAloudValue -> { read[target] = State.Known(value); @Suppress("UNCHECKED_CAST") mark(target, view as BotVoiceView<ReadAloudValue>) }
            is LiveValue -> live[target] = State.Known(value)
        }
    }

    /** Only a reserve authorized for the Bot's own provider voice, with the revision it was read at; nothing else. */
    fun reserveOf(view: BotVoiceView<ReadAloudValue>): ReserveMark? {
        val primary = (view.value.choice as? ReadChoice.Cloud)?.provider?.takeIf { view.value.enabled } ?: return null
        return view.reserve?.takeIf { it.appliesTo(primary) }?.let { ReserveMark(view.revision, it.value.destination) }
    }

    private fun mark(target: BotVoiceTarget, view: BotVoiceView<ReadAloudValue>) {
        readRevision[target] = view.revision
        reserveOf(view)?.let { readReserve[target] = it } ?: readReserve.remove(target)
    }

    private suspend fun <T> load(
        token: String, offer: BotVoiceAreasOffer, target: BotVoiceTarget,
        states: MutableMap<BotVoiceTarget, State<T>>, area: BotVoiceAreasApi.Area<T>, force: Boolean,
        reserve: Boolean = false, onView: (BotVoiceView<T>) -> Unit = {},
    ) {
        if (token != session) { read.clear(); live.clear(); readReserve.clear(); readRevision.clear(); session = token }
        val known = states[target]
        if (known is State.Loading || (!force && known is State.Known)) return
        states[target] = State.Loading
        val view = try {
            BotVoiceAreasApi(VoiceApi(token), offer.maxBots, reserve).view(area, target.botId, target.teamId)
        } catch (e: kotlinx.coroutines.CancellationException) {
            if (session == token) states.remove(target)
            throw e
        } catch (_: Exception) {
            if (session == token) states[target] = State.Failed
            return
        }
        if (session != token) return
        // A 404 is a Bot this person no longer owns here: unknown, never another person's voice.
        if (view == null) { readReserve.remove(target); readRevision.remove(target) } else onView(view)
        states[target] = view?.let { State.Known(it.value) } ?: State.Failed
    }
}
