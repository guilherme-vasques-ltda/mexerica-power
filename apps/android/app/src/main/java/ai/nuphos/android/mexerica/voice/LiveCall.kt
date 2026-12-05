package ai.nuphos.android.mexerica.voice

import android.content.Context
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * One live call with the Bot of a conversation. The provider's socket gets only the call's short
 * secret, never the person's key or session; nothing said, heard or sent is logged.
 */
class LiveCall(context: Context, private val chat: LiveCallChat, private val api: VoiceApi) {
    enum class Phase { Connecting, Live, Ended }
    enum class Ending { Hangup, TimeLimit, Silence }

    var phase by mutableStateOf(Phase.Connecting)
        private set
    var problem by mutableStateOf<LiveCallProblem?>(null)
        private set
    var ending by mutableStateOf<Ending?>(null)
        private set
    var speaking by mutableStateOf(false)
        private set
    var muted by mutableStateOf(false)
        private set

    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    /** Events read but not yet handled. Bounded: past it, voice is dropped and anything else ends the call. */
    private val events = Channel<LiveCallEvent>(MAX_PENDING_EVENTS)
    /** How the socket ended, kept apart from the bounded events so it is never lost; set once. */
    private val lost = AtomicReference<SocketLost?>(null)
    private var socket: WebSocket? = null
    private var audio: LiveCallAudio? = null

    private class SocketLost(val status: Int?)

    fun toggleMute() {
        muted = !muted
    }

    fun start(provider: String, model: String?, voice: String?, language: String) {
        scope.launch {
            val session = try {
                try { api.liveSession(provider, model, voice, language) } catch (refused: VoiceApi.Refused) {
                    // A saved model or voice the account no longer has: the server's default instead.
                    if (refused.code != "voice_model_unavailable" && refused.code != "voice_voice_unavailable") throw refused
                    api.liveSession(provider, null, null, language)
                }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { fail(LiveCallProblem.of(e)); return@launch }
            if (phase == Phase.Ended) return@launch
            // The secret opens only the socket of the provider asked for and answered for.
            val url = session.socketUrl(provider) ?: run { fail(LiveCallProblem.NotAvailable); return@launch }
            open(session, url)
        }
    }

    private suspend fun open(session: LiveCallSession, url: String) {
        val sound = LiveCallAudio(app, muted = { muted }) { pcm, length -> socket?.send(LiveCallEvents.audio(pcm, length)) }
        audio = sound
        val operator = LiveCallOperator(chat, send = { socket?.send(it) }, play = sound::play, silence = sound::silence,
            now = SystemClock::elapsedRealtime)
        val request = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer ${session.secret}")
            .build()
        socket = PROVIDER.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                // A frame far larger than any real event ends the call instead of being held in memory.
                if (text.length > LiveCallEvent.MAX_FRAME_CHARS) { lose(null); webSocket.cancel(); return }
                val event = LiveCallEvent.parse(text)
                if (events.trySend(event).isSuccess || event is LiveCallEvent.Audio) return
                lose(null)
                webSocket.cancel()
            }
            override fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) { lose(null); webSocket.cancel() }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { lose(null); webSocket.close(1000, null) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { lose(null) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                lose(response?.code)
                response?.close()
            }
        })
        val startedAt = SystemClock.elapsedRealtime()
        scope.launch { watchBot(operator) }
        scope.launch {
            while (isActive && phase != Phase.Ended) {
                delay(250)
                val now = SystemClock.elapsedRealtime()
                speaking = now < sound.playsUntil
                when {
                    phase != Phase.Live -> Unit
                    now - startedAt >= session.maxCallSeconds * 1000L -> end(Ending.TimeLimit)
                    operator.silentFor(now, sound.playsUntil) >= session.silenceSeconds * 1000L -> end(Ending.Silence)
                }
            }
        }
        for (event in events) {
            if (phase == Phase.Ended || lost.get() != null) break
            if (event == LiveCallEvent.Ready && phase == Phase.Connecting) {
                if (!sound.start()) { fail(LiveCallProblem.Microphone); break }
                phase = Phase.Live
            }
            operator.handle(event)
            if (operator.failed) { fail(LiveCallProblem.ConnectionLost); break }
            if (operator.endRequested) { scope.launch { hangUpAfterVoice(sound) }; }
        }
        lost.get()?.let { fail(if (phase == Phase.Live) LiveCallProblem.ConnectionLost else LiveCallProblem.ofSocket(it.status)) }
    }

    /** The socket ended: noted once, and the event wait (connecting or live) stops without needing room in the queue. */
    private fun lose(status: Int?) {
        if (lost.compareAndSet(null, SocketLost(status))) events.close()
    }

    /** "End the call" waits for the goodbye to be heard, three seconds at most. */
    private var hangingUp = false
    private suspend fun hangUpAfterVoice(sound: LiveCallAudio) {
        if (hangingUp) return
        hangingUp = true
        val deadline = SystemClock.elapsedRealtime() + 3000
        while (SystemClock.elapsedRealtime() < minOf(deadline, sound.playsUntil)) delay(100)
        end(Ending.Hangup)
    }

    /** Tells the voice when the Bot finishes a turn with a new reply, or an approval card shows. */
    private suspend fun watchBot(operator: LiveCallOperator) {
        val firstReply = chat.latestReply
        var reported: Pair<String, String>? = firstReply
        var lastCards = chat.approvals.map { it.card }
        snapshotFlow { Triple(chat.working, chat.latestReply, chat.approvals to chat.toolIds) }.collect { (working, reply, seen) ->
            val (approvals, toolIds) = seen
            val cards = approvals.map { it.card }
            operator.cardsChanged(approvals.map { it.signature }, toolIds)
            val approval = approvals.lastOrNull()
            if (approval != null && approval.card !in lastCards) LiveCallApproval.announcement(approvals)?.let(operator::botUpdate)
            lastCards = cards
            if (!working && reply != null && reply != reported) {
                reported = reply
                operator.botUpdate(reply.second)
            }
        }
    }

    private fun fail(reason: LiveCallProblem) {
        if (phase == Phase.Ended) return
        problem = reason
        end(null)
    }

    /** Closes the microphone, the speaker and the socket; safe to call more than once. */
    fun end(reason: Ending? = Ending.Hangup) {
        if (phase == Phase.Ended) return
        if (problem == null) ending = reason
        phase = Phase.Ended
        speaking = false
        socket?.close(1000, null)
        socket = null
        audio?.stop()
        audio = null
        events.close()
        scope.cancel()
    }

    companion object {
        private const val MAX_PENDING_EVENTS = 64
        /** A plain client for the provider: none of this app's headers, no redirects. */
        private val PROVIDER: OkHttpClient = OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(15, TimeUnit.SECONDS)
            .pingInterval(20, TimeUnit.SECONDS)
            .build()
    }
}
