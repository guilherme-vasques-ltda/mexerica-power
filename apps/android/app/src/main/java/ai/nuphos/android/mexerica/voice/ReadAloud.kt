package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaDataSource
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.VolumeUp
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * What this server offers for voice and the person's working keys, fetched once per sign-in and
 * shared by every listen button instead of one request per reply.
 */
object VoiceOffer {
    var capabilities by mutableStateOf<VoiceCapabilities?>(null)
        private set
    var keys by mutableStateOf<List<VoiceKey>>(emptyList())
        private set
    /** Whether `keys` was read; after a failed read, [retryKeys] asks again. */
    var keysRead by mutableStateOf(KeysRead.Read)
        private set
    enum class KeysRead { Read, Loading, Failed }
    private var session: String? = null
    /** The team the offer was asked for: the Bot areas a server announces can differ per team. */
    var team: String? = null
        private set
    private var loadedAt = 0L
    private var loading: kotlinx.coroutines.Deferred<Unit>? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    /**
     * One request per sign-in at a time, run outside the asking row so it finishes even if that row
     * leaves the screen. Only an answer for the current sign-in is kept, and the cache starts when it lands.
     */
    suspend fun refresh(token: String?, force: Boolean = false, teamId: String? = team) {
        if (token != session) { capabilities = null; keys = emptyList(); keysRead = KeysRead.Read; loadedAt = 0L; loading?.cancel(); loading = null; session = token; team = null }
        if (token == null) return
        if (teamId != team) { team = teamId; refresh(token, force = true, teamId); return }
        if (!force && loadedAt != 0L && System.currentTimeMillis() - loadedAt < 300_000) return
        val running = loading?.takeIf { !force && it.isActive } ?: scope.async { load(token) }.also { loading = it }
        running.await()
    }

    /** Reads the saved keys again after a failed read; meanwhile they count as loading, never as absent. */
    suspend fun retryKeys(token: String?) {
        if (keysRead != KeysRead.Failed) return
        keysRead = KeysRead.Loading
        refresh(token, force = true)
    }

    /** Whether this sign-in's server answered the last read; a failed one leaves the offer unknown. */
    fun confirmed(token: String?): Boolean = token != null && session == token && loadedAt != 0L

    private suspend fun load(token: String) {
        val api = VoiceApi(token)
        val asked = team
        val offered = try { api.capabilities(asked) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
            if (session == token && keysRead == KeysRead.Loading) keysRead = KeysRead.Failed
            return
        }
        val saved = if (offered?.keys.isNullOrEmpty()) emptyList() else try { api.keys() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { null }
        if (session != token || team != asked) return
        capabilities = offered
        keys = saved.orEmpty()
        keysRead = if (saved == null) KeysRead.Failed else KeysRead.Read
        loadedAt = System.currentTimeMillis()
    }
}

/** Reads one reply at a time aloud. Provider audio is played from memory and never written to disk. */
object ReadAloud {
    private const val PREFS = "mexerica_voice"
    private const val CHOSEN = "readAloud"
    private const val BOT = "bot"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var job: Job? = null
    private var tts: TextToSpeech? = null
    private var player: MediaPlayer? = null
    internal val SPEECH = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    var readingId by mutableStateOf<String?>(null)
        private set

    /** Saved per account, so a paid voice one person picked is never used for another. */
    fun chosen(context: Context, userId: String?): String =
        userId?.takeIf { it.isNotEmpty() }
            ?.let { context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("$CHOSEN.$it", null) }
            ?: ReadAloudText.DEVICE

    fun choose(context: Context, userId: String?, voice: String) {
        if (userId.isNullOrEmpty()) return
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("$CHOSEN.$userId", voice).apply()
    }

    /**
     * Reads [text] aloud, or stops it when it is the one reading. A [preview] reads with that
     * provider, model and voice instead of the saved ones, without saving them. A [bot] reads with the owner's
     * Bot's own area: its saved provider voice on the server or a voice of this phone, never another one. Where the
     * person authorized a reserve, the request says so and the server alone may use it; [onReserveUsed] names the
     * destination the person chose when the server says it did. A failure is shown, never asked again elsewhere.
     */
    fun toggle(
        context: Context,
        id: String,
        text: String,
        session: ai.nuphos.android.session.AuthSession,
        preview: Pair<String, SpeechChoice>? = null,
        bot: BotReader? = null,
        target: BotVoiceTarget? = null,
        onReserveUsed: (String) -> Unit = {},
        onError: (Throwable) -> Unit,
    ) {
        val token = session.token
        val userId = session.user?.id
        if (readingId == id) { stop(); return }
        if (LiveCallRequest.active) return onError(LiveCallTalking)
        val parts = ReadAloudText.chunks(ReadAloudText.speakable(text))
        // Nothing to hear leaves whatever is playing alone.
        if (parts.isEmpty()) return
        stop()
        LivePreviewTurn.stopPlaying()
        val app = context.applicationContext
        readingId = id
        job = scope.launch {
            val mine = coroutineContext[Job]
            // Signing out or switching accounts stops the reading, so the next person never hears it.
            val watch = launch {
                snapshotFlow { session.user?.id to session.token }.first { it != userId to token }
                stop()
            }
            // Another app taking the sound stops the reading, so it never talks over it or asks for the next part.
            val audio = app.getSystemService(AudioManager::class.java)
            val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(SPEECH)
                .setOnAudioFocusChangeListener { change ->
                    // Speech is never ducked by the system, so even a "can duck" loss stops it.
                    if (change < 0) {
                        scope.launch { if (job === mine) stop() }
                    }
                }
                .build()
            try {
                val reserves = VoiceOffer.capabilities?.reserve?.readAloud
                val active = if (target == null) bot else {
                    val signedIn = token ?: throw BotVoiceUnknown
                    val api = BotVoiceAreasApi(VoiceApi(signedIn), reserve = reserves != null)
                    BotReader.current(api, signedIn, target)
                }
                ensureActive()
                if (session.token != token || session.user?.id != userId) return@launch
                if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return@launch
                val voice = preview?.first ?: when (active) {
                    is BotReader.Device -> ReadAloudText.DEVICE
                    is BotReader.Bot -> BOT
                    else -> ReadAloudText.voice(chosen(app, userId), VoiceOffer.capabilities, VoiceOffer.keys)
                }
                val named = (active as? BotReader.Device)?.voice
                // A preview and a phone voice never use a reserve; the account's applies only to its own reading.
                val accountMark = if (preview == null && token != null && (active == null || active is BotReader.Account) && reserves?.primary?.contains(voice) == true)
                    VoiceReserves.mark(VoiceReserves.read(token), voice) else null
                val botReading = (active as? BotReader.Bot)?.let { BotReading.start(it.target, reserves != null) ?: throw BotVoiceUnknown }
                suspend fun hear(sound: VoiceApi.VoiceAudio, mark: ReserveMark?) {
                    if (sound.reserveUsed && mark != null) onReserveUsed(mark.destination)
                    play(sound.bytes)
                }
                var reader = voice
                var index = 0
                while (index < parts.size) {
                    val part = parts[index]
                    ensureActive()
                    if (session.token != token) return@launch
                    if (reader == ReadAloudText.DEVICE) speak(app, part, named)
                    else if (botReading != null) hear(botReading.part(VoiceApi(token ?: return@launch), part), botReading.mark)
                    else try {
                        hear(VoiceApi(token ?: return@launch).speech(reader, part, preview?.second, accountMark?.revision), accountMark)
                    } catch (e: VoiceApi.Refused) {
                        if (!ReadAloudText.goesOnWithDevice(e.code, preview != null)) throw e
                        // The server stopped reading with this provider: the reply goes on with the phone from this part.
                        reader = ReadAloudText.DEVICE
                        scope.launch { VoiceOffer.refresh(token, force = true) }
                        continue
                    }
                    index++
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                onError(e)
            } finally {
                audio.abandonAudioFocusRequest(focus)
                watch.cancel()
                if (readingId == id) readingId = null
            }
        }
    }

    fun stop() {
        job?.cancel()
        job = null
        readingId = null
        tts?.stop()
        player?.release()
        player = null
    }

    private suspend fun engine(context: Context): TextToSpeech {
        tts?.let { return it }
        return suspendCancellableCoroutine { continuation ->
            var created: TextToSpeech? = null
            created = TextToSpeech(context) { status ->
                if (status == TextToSpeech.SUCCESS) { tts = created; continuation.resume(created!!) }
                else continuation.cancel(IllegalStateException("text to speech unavailable"))
            }
        }
    }

    /** The phone speaks only with a voice installed on it, never one that sends the text to a network service. */
    private fun localVoice(engine: TextToSpeech, named: String? = null): android.speech.tts.Voice? {
        val installed = engine.voices.orEmpty().filter { voice ->
            !voice.isNetworkConnectionRequired &&
                TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in voice.features.orEmpty() &&
                TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS !in voice.features.orEmpty()
        }
        val wanted = java.util.Locale.getDefault()
        return installed.firstOrNull { named != null && it.name == named }
            ?: installed.firstOrNull { it.locale == wanted }
            ?: installed.firstOrNull { it.locale.language == wanted.language }
            ?: installed.firstOrNull { it.name == engine.defaultVoice?.name }
            ?: installed.firstOrNull()
    }

    private suspend fun speak(context: Context, text: String, named: String? = null) {
        val engine = engine(context)
        val own = localVoice(engine, named) ?: throw IllegalStateException("this phone has no voice of its own installed")
        // If the engine cannot load it, it would speak with whatever voice it had, maybe a network one.
        if (engine.setVoice(own) != TextToSpeech.SUCCESS) throw IllegalStateException("the phone could not load its own voice")
        suspendCancellableCoroutine { continuation ->
            val utterance = java.util.UUID.randomUUID().toString()
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { if (utteranceId == utterance && continuation.isActive) continuation.resume(Unit) }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { fail(utteranceId) }
                override fun onError(utteranceId: String?, errorCode: Int) { fail(utteranceId) }
                private fun fail(utteranceId: String?) {
                    if (utteranceId == utterance && continuation.isActive) continuation.resumeWithException(IllegalStateException("text to speech failed"))
                }
                // Stopped from outside: the whole reading ends, only onDone moves to the next part.
                override fun onStop(utteranceId: String?, interrupted: Boolean) { if (utteranceId == utterance && continuation.isActive) continuation.cancel() }
            })
            continuation.invokeOnCancellation { engine.stop() }
            if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterance) == TextToSpeech.ERROR && continuation.isActive) {
                continuation.resumeWithException(IllegalStateException("text to speech refused the text"))
            }
        }
    }

    private suspend fun play(audio: ByteArray) {
        val media = MediaPlayer()
        player = media
        try {
            suspendCancellableCoroutine { continuation ->
                media.setAudioAttributes(SPEECH)
                media.setDataSource(MemoryAudio(audio))
                media.setOnCompletionListener { if (continuation.isActive) continuation.resume(Unit) }
                media.setOnErrorListener { _, _, _ ->
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException("audio playback failed"))
                    true
                }
                media.setOnPreparedListener { it.start() }
                continuation.invokeOnCancellation { media.release() }
                media.prepareAsync()
            }
        } finally {
            if (player === media) { media.release(); player = null }
        }
    }

    /** Audio held in memory for MediaPlayer; it is never written to disk. */
    internal class MemoryAudio(private val bytes: ByteArray) : MediaDataSource() {
        override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
            if (position >= bytes.size) return -1
            val count = minOf(size, bytes.size - position.toInt())
            System.arraycopy(bytes, position.toInt(), buffer, offset, count)
            return count
        }
        override fun getSize(): Long = bytes.size.toLong()
        override fun close() {}
    }
}

/**
 * "Listen" under a Bot's finished reply, shown only while the server offers voice. In the owner's own Bot chat
 * ([bot]) it follows the Bot's read-aloud area: hidden when it is off, and nothing plays while it is unknown.
 */
@Composable
fun ReadAloudButton(id: String, text: String, bot: BotVoiceTarget? = null) {
    val session = LocalAuthSession.current
    val token = session.token
    val context = LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    LaunchedEffect(token, bot?.teamId) { VoiceOffer.refresh(token, teamId = bot?.teamId ?: VoiceOffer.team) }
    val areas = VoiceOffer.capabilities?.botVoiceAreas
    val target = bot?.takeIf { areas != null && token != null }
    val reserve = VoiceOffer.capabilities?.reserve?.readAloud != null
    LaunchedEffect(token, target, reserve) { if (target != null) BotVoiceViews.loadRead(token!!, areas!!, target, reserve = reserve) }
    var failure by remember { mutableStateOf<Throwable?>(null) }
    var reserved by remember { mutableStateOf<String?>(null) }
    if (VoiceOffer.capabilities == null || ReadAloudText.speakable(text).isBlank()) return
    val state = target?.let { BotVoiceViews.read[it] }
    val reader = (state as? BotVoiceViews.State.Known)?.value?.let { BotReader.of(it, target) }
    if (state is BotVoiceViews.State.Known && reader == null) return
    val reading = ReadAloud.readingId == id
    IconButton(onClick = {
        failure = null
        reserved = null
        if (target != null && state !is BotVoiceViews.State.Known) {
            failure = BotVoiceUnknown
            if (state is BotVoiceViews.State.Failed) scope.launch { BotVoiceViews.loadRead(token!!, areas!!, target, force = true, reserve = reserve) }
        } else ReadAloud.toggle(context, id, text, session, target = target, onReserveUsed = { reserved = it }) {
            failure = it
            // The Bot's voice changed while reading: nothing is asked again, its area is read again for the next tap.
            if (target != null && (it as? VoiceApi.Refused)?.code == "bot_voice_conflict") {
                scope.launch { BotVoiceViews.loadRead(token!!, areas!!, target, force = true, reserve = reserve) }
            }
        }
    },
        modifier = Modifier.size(32.dp).testTag("mexerica-read-aloud")) {
        Icon(
            if (reading) Icons.Outlined.Stop else Icons.AutoMirrored.Outlined.VolumeUp,
            contentDescription = stringResource(if (reading) R.string.mexerica_voice_read_stop else R.string.mexerica_voice_read_aloud),
            modifier = Modifier.size(16.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    reserved?.let {
        Text(stringResource(R.string.mexerica_voice_reserve_used_read, VoiceKey.NAMES[it] ?: it), style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("mexerica-read-aloud-reserve-used"))
    }
    failure?.let {
        Text(
            stringResource(when ((it as? VoiceApi.Refused)?.code) {
                "voice_key_missing", "voice_key_invalid" -> R.string.mexerica_voice_read_key_missing
                "voice_provider_limited", "voice_speech_limited" -> R.string.mexerica_voice_read_busy
                "bot_voice_off", "voice_choice_invalid", "voice_model_unavailable" -> R.string.mexerica_bot_voice_read_unavailable
                "bot_voice_conflict" -> R.string.mexerica_bot_voice_read_changed
                else -> when {
                    it === BotVoiceUnknown -> R.string.mexerica_bot_voice_unknown
                    it === LiveCallTalking -> R.string.mexerica_look_end_to_hear
                    else -> R.string.mexerica_voice_read_failed
                }
            }),
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

/** A tap while the owner's Bot's read-aloud area is not read yet: nothing plays, it is read again. */
internal object BotVoiceUnknown : Exception("bot voice not read")

/** A live call has the speaker: nothing is read over it. */
internal object LiveCallTalking : Exception("live call under way")
