package ai.nuphos.android.mexerica.voice

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

/**
 * One live call with the Bot of a conversation, carried by this app's own server: `POST
 * /relay/calls` keeps a place and its socket carries the sound both ways. The person's key and the
 * provider stay on the server; this app sends only audio and the protocol's few controls.
 */
class LiveCall(
    private val api: VoiceApi,
    private val sound: (onFrame: (ByteArray) -> Unit) -> LiveCallSound,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val readyWithinMs: Long = READY_WITHIN_MS,
) {
    enum class Phase { Connecting, Live, Ended }

    /** A coming end the server announced: its reason code and seconds left. */
    data class Warning(val reason: String, val inSeconds: Int)

    /** The speaking pace of the call: [current] is the one the voice confirmed, [asked] the one it was asked for. */
    data class Pace(val current: String, val asked: String? = null, val refused: Boolean = false)

    var destination by mutableStateOf<String?>(null)
        private set
    var phase by mutableStateOf(Phase.Connecting)
        private set
    /** Why the call could not start or broke; null when it ended normally. */
    var problem by mutableStateOf<LiveCallProblem?>(null)
        private set
    /** The server's reason code when it ended the call, as `ended {reason}` said. */
    var endReason by mutableStateOf<String?>(null)
        private set
    var warning by mutableStateOf<Warning?>(null)
        private set
    /** The last approval card the server pointed to; the card itself is in the conversation. */
    var card by mutableStateOf<RelayMessage.Card?>(null)
        private set
    var notice by mutableStateOf<String?>(null)
        private set
    var speaking by mutableStateOf(false)
        private set
    var muted by mutableStateOf(false)
        private set
    /** Null when this call cannot change its pace: a Gemini call, or a server that does not offer it. */
    var pace by mutableStateOf<Pace?>(null)
        private set

    private sealed interface Event {
        class Text(val text: String) : Event
        class Binary(val bytes: ByteArray) : Event
        class Lost(val status: Int?) : Event
    }

    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val events = Channel<Event>(MAX_PENDING_EVENTS)
    @Volatile private var socket: WebSocket? = null
    @Volatile private var live = false
    @Volatile private var mutedNow = false
    private var audio: LiveCallSound? = null
    private var pendingSeq: Int? = null
    private var reportedSeq = 0
    private var lastPlayedAt: Long? = null
    private var heldPlayed: Job? = null
    private var onPace: (String) -> Unit = {}

    fun start(request: RelayCallRequest) {
        scope.launch {
            if (request.provider == LiveCallOptions.GOOGLE) geminiProblem()?.let { fail(it); return@launch }
            val ticket = try { claimPlace(request) } catch (e: CancellationException) { throw e } catch (e: Exception) {
                fail(LiveCallProblem.of(e)); return@launch
            }
            if (ticket == null || phase == Phase.Ended) return@launch
            if (ticket.protocol != VoiceCapabilities.Relay.PROTOCOL) { fail(LiveCallProblem.UpdateApp); return@launch }
            connect(ticket, request.teamId)
        }
    }

    /**
     * A Gemini call starts only on a fresh answer that this person accepted the terms in the
     * version this app shows; anything else, failures included, ends it before the microphone opens.
     */
    private suspend fun geminiProblem(): LiveCallProblem? {
        val terms = try { api.geminiTerms() } catch (e: CancellationException) { throw e } catch (e: Exception) { return LiveCallProblem.of(e) }
        return when {
            !GeminiTerms.known(terms.version) -> LiveCallProblem.UpdateApp
            !terms.accepted -> LiveCallProblem.GeminiTerms
            else -> null
        }
    }

    /**
     * The place kept for this call, or null when the person hung up meanwhile and it was given back
     * (MEP-240). Hanging up never cancels it, since the answer names the place; the next call waits for it.
     */
    private suspend fun claimPlace(request: RelayCallRequest): RelayTicket? = withContext(NonCancellable) {
        placing.withLock {
            if (phase == Phase.Ended) return@withLock null
            val ticket = open(request)
            if (phase != Phase.Ended) return@withLock ticket
            giveBack(ticket.id, request.teamId)
            null
        }
    }

    /** Connecting to an unused place and hanging up at once is what releases it, on any server. */
    private suspend fun giveBack(callId: String, teamId: String?) {
        val closed = CompletableDeferred<Unit>()
        val unused = try {
            api.relaySocket(callId, teamId, object : WebSocketListener() {
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(1000, null)
                    closed.complete(Unit)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    closed.complete(Unit)
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    closed.complete(Unit)
                }
            })
        } catch (e: Exception) {
            return
        }
        unused.send(RelayControl.hangup())
        if (withTimeoutOrNull(GIVE_BACK_WITHIN_MS) { closed.await() } == null) unused.cancel()
    }

    /** A saved model or voice the account no longer has: the server's default instead. */
    private suspend fun open(request: RelayCallRequest): RelayTicket = try {
        api.openRelayCall(request)
    } catch (refused: VoiceApi.Refused) {
        if (refused.code != "voice_model_unavailable" && refused.code != "voice_voice_unavailable") throw refused
        if (phase == Phase.Ended) throw refused
        api.openRelayCall(request.copy(model = null, voice = null))
    }

    private suspend fun connect(ticket: RelayTicket, teamId: String?) {
        socket = try { api.relaySocket(ticket.id, teamId, Listener()) } catch (e: CancellationException) { throw e } catch (e: Exception) { fail(LiveCallProblem.of(e)); return }
        val ready = withTimeoutOrNull(readyWithinMs) {
            for (event in events) if (handleBeforeReady(event)) return@withTimeoutOrNull true
            false
        }
        if (phase == Phase.Ended) return
        if (ready != true) { if (ready == null) fail(LiveCallProblem.NoAnswer); return }
        scope.launch { reportPlayed() }
        for (event in events) {
            handle(event)
            if (phase == Phase.Ended) break
        }
    }

    /** True once the server is ready and the sound is open; anything else ends or waits. */
    private fun handleBeforeReady(event: Event): Boolean {
        val message = (event as? Event.Text)?.let { RelayMessage.parse(it.text) }
        if (message !is RelayMessage.Ready) { handle(event); return false }
        if (message.protocol != VoiceCapabilities.Relay.PROTOCOL || message.audio != VoiceCapabilities.Relay.AUDIO) {
            fail(LiveCallProblem.UpdateApp); return false
        }
        val opened = sound { frame -> if (live && !mutedNow) socket?.send(frame.toByteString()) }
        audio = opened
        if (!opened.start()) { fail(LiveCallProblem.AudioFailed); return false }
        live = true
        destination = message.destination
        pace = message.pace?.let { Pace(it) }
        phase = Phase.Live
        return true
    }

    private fun handle(event: Event) {
        when (event) {
            is Event.Lost -> fail(when {
                phase == Phase.Live -> LiveCallProblem.ConnectionLost
                event.status == 426 -> LiveCallProblem.UpdateApp
                event.status == 404 -> LiveCallProblem.NotAvailable
                event.status == 409 || event.status == 403 -> LiveCallProblem.ConsentRequired
                else -> LiveCallProblem.ProviderUnreachable
            })
            is Event.Binary -> {
                val seq = pendingSeq ?: return
                pendingSeq = null
                audio?.play(seq, event.bytes)
            }
            is Event.Text -> RelayMessage.parse(event.text)?.let(::receive)
        }
    }

    private fun receive(message: RelayMessage) {
        when (message) {
            is RelayMessage.Audio -> pendingSeq = message.seq
            is RelayMessage.Flush -> {
                pendingSeq = null
                audio?.flush()
                // Nothing of it will be heard now: the server stops waiting for it.
                reportPlayed(message.seq)
            }
            is RelayMessage.Ping -> socket?.send(RelayControl.pong(message.n))
            is RelayMessage.Ending -> warning = Warning(message.reason, message.inSeconds)
            RelayMessage.EndingCancelled -> warning = null
            is RelayMessage.Card -> card = message
            is RelayMessage.Notice -> notice = message.code
            is RelayMessage.Pace -> paceAnswered(message.value, message.applied)
            is RelayMessage.Ended -> finish(message.reason)
            is RelayMessage.Ready, is RelayMessage.Phase -> Unit
        }
    }

    /** Tells the server, a few times a second at most, which stretch of the voice was heard to its end. */
    private suspend fun reportPlayed() {
        while (scope.isActive && phase == Phase.Live) {
            delay(PLAYED_EVERY_MS)
            val sound = audio ?: continue
            speaking = sound.playing()
            reportPlayed(sound.playedSeq())
        }
    }

    /**
     * The server ends a call told `played` more than 10 times a second, so sends are at least
     * [PLAYED_GAP_MS] apart: a newer seq inside the gap waits, and only the last one goes when it ends.
     */
    private fun reportPlayed(seq: Int) {
        if (seq <= reportedSeq) return
        reportedSeq = seq
        val wait = lastPlayedAt?.let { it + PLAYED_GAP_MS - nowMs() } ?: 0
        if (wait <= 0) sendPlayed()
        else if (heldPlayed?.isActive != true) heldPlayed = scope.launch { delay(wait); sendPlayed() }
    }

    private fun sendPlayed() {
        lastPlayedAt = nowMs()
        socket?.send(RelayControl.played(reportedSeq, 0))
    }

    private fun nowMs() = System.nanoTime() / 1_000_000

    fun toggleMute() {
        if (phase == Phase.Ended) return
        muted = !muted
        mutedNow = muted
        if (live) socket?.send(RelayControl.mute(muted))
    }

    /** Asks for a pace; [onApplied] runs only once the server says the voice took it. */
    fun setPace(value: String, onApplied: (String) -> Unit = {}) {
        val now = pace ?: return
        if (phase != Phase.Live || now.asked != null || now.current == value) return
        onPace = onApplied
        pace = Pace(now.current, asked = value)
        socket?.send(RelayControl.pace(value))
    }

    private fun paceAnswered(value: String, applied: Boolean) {
        val now = pace ?: return
        // A late answer to a pace asked for before: the one asked for now still waits for its own.
        if (now.asked != null && now.asked != value) {
            if (applied) pace = now.copy(current = value)
            return
        }
        pace = if (applied) Pace(value) else Pace(now.current, refused = true)
        if (applied) onPace(value)
    }

    /** Ends a call that must not start here, with the reason it shows. */
    fun refuse(reason: LiveCallProblem) = fail(reason)

    /** The person hangs up: the server is told, then everything closes. */
    fun hangUp() {
        if (phase == Phase.Ended) return
        socket?.send(RelayControl.hangup())
        finish("hangup")
    }

    private fun fail(reason: LiveCallProblem) {
        if (phase == Phase.Ended) return
        problem = reason
        socket?.send(RelayControl.hangup())
        finish(null)
    }

    /** Closes the microphone, the speaker and the socket; safe to call more than once. */
    private fun finish(reason: String?) {
        if (phase == Phase.Ended) return
        endReason = reason
        live = false
        speaking = false
        warning = null
        socket?.close(1000, null)
        socket = null
        audio?.stop()
        audio = null
        phase = Phase.Ended
        events.close()
        scope.cancel()
    }

    private inner class Listener : WebSocketListener() {
        override fun onMessage(webSocket: WebSocket, text: String) {
            if (events.trySend(Event.Text(text)).isFailure) lose(null)
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
            // A full queue drops voice rather than holding it.
            events.trySend(Event.Binary(bytes.toByteArray()))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(1000, null)
            lose(null)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = lose(null)

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = lose(response?.code)

        private fun lose(status: Int?) {
            if (events.trySend(Event.Lost(status)).isFailure) scope.launch { fail(LiveCallProblem.ConnectionLost) }
        }
    }

    companion object {
        /** The server has this long to say `ready` after the socket opens. */
        const val READY_WITHIN_MS = 15_000L
        private const val PLAYED_EVERY_MS = 250L
        const val PLAYED_GAP_MS = 125L
        private const val MAX_PENDING_EVENTS = 256
        private const val GIVE_BACK_WITHIN_MS = 5_000L
        private val placing = Mutex()
    }
}
