package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.ui.LocalAuthSession
import android.content.Context
import android.media.AudioAttributes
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
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * What this server offers for voice and the person's working keys, fetched once per sign-in and
 * shared by every listen button instead of one request per reply.
 */
object VoiceOffer {
    var capabilities by mutableStateOf<VoiceCapabilities?>(null)
        private set
    var keys by mutableStateOf<List<VoiceKey>>(emptyList())
        private set
    private var loadedFor: String? = null
    private var loadedAt = 0L

    suspend fun refresh(token: String?, force: Boolean = false) {
        if (token == null) { capabilities = null; keys = emptyList(); loadedFor = null; return }
        if (!force && loadedFor == token && System.currentTimeMillis() - loadedAt < 300_000) return
        loadedFor = token
        loadedAt = System.currentTimeMillis()
        val api = VoiceApi(token)
        capabilities = runCatching { api.capabilities() }.getOrNull()
        keys = if (capabilities?.keys.isNullOrEmpty()) emptyList() else runCatching { api.keys() }.getOrDefault(emptyList())
    }
}

/** Reads one reply at a time aloud. Provider audio is played from memory and never written to disk. */
object ReadAloud {
    private const val PREFS = "mexerica_voice"
    private const val CHOSEN = "readAloud"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var job: Job? = null
    private var tts: TextToSpeech? = null
    private var player: MediaPlayer? = null
    var readingId by mutableStateOf<String?>(null)
        private set

    fun chosen(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(CHOSEN, null) ?: ReadAloudText.DEVICE

    fun choose(context: Context, voice: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CHOSEN, voice).apply()
    }

    fun toggle(context: Context, id: String, text: String, token: String?, onError: (Throwable) -> Unit) {
        if (readingId == id) { stop(); return }
        stop()
        val voice = ReadAloudText.voice(chosen(context), VoiceOffer.capabilities, VoiceOffer.keys)
        val parts = ReadAloudText.chunks(ReadAloudText.speakable(text))
        if (parts.isEmpty()) return
        val app = context.applicationContext
        readingId = id
        job = scope.launch {
            try {
                for (part in parts) {
                    ensureActive()
                    if (voice == ReadAloudText.DEVICE) speak(app, part)
                    else play(VoiceApi(token ?: return@launch).speech(voice, part))
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                onError(e)
            } finally {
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

    private suspend fun speak(context: Context, text: String) {
        val engine = engine(context)
        suspendCancellableCoroutine { continuation ->
            val utterance = java.util.UUID.randomUUID().toString()
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { if (utteranceId == utterance && continuation.isActive) continuation.resume(Unit) }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { if (utteranceId == utterance && continuation.isActive) continuation.resume(Unit) }
                override fun onStop(utteranceId: String?, interrupted: Boolean) { if (utteranceId == utterance && continuation.isActive) continuation.resume(Unit) }
            })
            continuation.invokeOnCancellation { engine.stop() }
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterance)
        }
    }

    private suspend fun play(audio: ByteArray) {
        val media = MediaPlayer()
        player = media
        suspendCancellableCoroutine { continuation ->
            media.setAudioAttributes(AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            media.setDataSource(MemoryAudio(audio))
            media.setOnCompletionListener { if (continuation.isActive) continuation.resume(Unit) }
            media.setOnErrorListener { _, _, _ -> if (continuation.isActive) continuation.resume(Unit); true }
            media.setOnPreparedListener { it.start() }
            continuation.invokeOnCancellation { media.release() }
            media.prepareAsync()
        }
        if (player === media) { media.release(); player = null }
    }

    private class MemoryAudio(private val bytes: ByteArray) : MediaDataSource() {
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

/** "Listen" under a Bot's finished reply, shown only while the server offers voice. */
@Composable
fun ReadAloudButton(id: String, text: String) {
    val token = LocalAuthSession.current.token
    val context = LocalContext.current
    LaunchedEffect(token) { VoiceOffer.refresh(token) }
    var failure by remember { mutableStateOf<Throwable?>(null) }
    if (VoiceOffer.capabilities == null || text.isBlank()) return
    val reading = ReadAloud.readingId == id
    IconButton(onClick = { failure = null; ReadAloud.toggle(context, id, text, token) { failure = it } },
        modifier = Modifier.size(32.dp).testTag("mexerica-read-aloud")) {
        Icon(
            if (reading) Icons.Outlined.Stop else Icons.AutoMirrored.Outlined.VolumeUp,
            contentDescription = stringResource(if (reading) R.string.mexerica_voice_read_stop else R.string.mexerica_voice_read_aloud),
            modifier = Modifier.size(16.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    failure?.let {
        Text(
            stringResource(when ((it as? VoiceApi.Refused)?.code) {
                "voice_key_missing", "voice_key_invalid" -> R.string.mexerica_voice_read_key_missing
                "voice_provider_limited", "voice_speech_limited" -> R.string.mexerica_voice_read_busy
                else -> R.string.mexerica_voice_read_failed
            }),
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}
