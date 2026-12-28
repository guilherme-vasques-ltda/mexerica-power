// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice
import ai.nuphos.android.model.Words
import ai.nuphos.android.R

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One take at a time; cancellation invalidates permission and late network results. */
class VoiceInput(private val services: VoiceServices, private val scope: CoroutineScope, private val access: VoiceAccess, private val onText: (String) -> Boolean) {
    enum class Phase { Idle, Permission, Recording, Transcribing }
    var phase by mutableStateOf(Phase.Idle); private set
    var levels by mutableStateOf<List<Float>>(emptyList()); private set
    var seconds by mutableStateOf(0); private set
    var error by mutableStateOf<String?>(null)
    var pendingText by mutableStateOf<String?>(null); private set
    /** A take whose words did not arrive, or that reached the limit ([unsent]), kept on this phone only while its notice is open. */
    class Kept(internal val take: VoiceTake, internal val file: File, internal val notice: String?, internal val unsent: Boolean = false)
    private var kept by mutableStateOf<Kept?>(null)
    val canRetryAudio get() = kept != null
    /** The kept recording was never sent: it reached the limit, and only a tap sends it. */
    val reachedLimit get() = kept?.unsent == true
    private var take: VoiceTake? = null
    private var job: Job? = null
    private var generation = 0
    val available get() = access.current()
    val active get() = phase != Phase.Idle
    fun awaitingPermission() {
        if (pendingText != null) { error = Words(R.string.fixed_transcript_kept); return }
        if (!active && access.current()) { dismissError(); phase = Phase.Permission }
    }
    fun retryText() {
        val words = pendingText ?: return
        if (!active && access.current() && runCatching { onText(words) }.getOrDefault(false)) {
            pendingText = null; error = null
        }
    }
    fun discardText() { pendingText = null; error = null }
    /** Closes the notice, and with it lets the recording go. */
    fun dismissError() { dropKept(); error = null }
    private fun dropKept() { kept?.take?.cancel(); kept = null }
    /** Takes the kept recording off this input, for the one that shows its notice next. */
    fun handOver(): Kept? = kept?.also { kept = null; error = null }
    /** Shows the notice of a recording another input kept; false leaves it with the caller. */
    fun adopt(waiting: Kept): Boolean {
        if (active || pendingText != null || kept != null || !access.current()) return false
        kept = waiting; error = waiting.notice
        return true
    }
    /** Sends the kept recording. The words only join the draft: nothing is sent by itself. */
    fun retryAudio() {
        val waiting = kept ?: return
        if (active) return
        if (!access.current()) { cancel(); return }
        kept = null; error = null
        take = waiting.take
        transcribe(waiting.take, null) { waiting.file }
    }
    fun permissionResult(granted: Boolean) {
        if (phase != Phase.Permission) return
        if (!access.current()) { cancel(); return }
        if (!granted) { cancel(); error = Words(R.string.fixed_mic_permission); return }
        try {
            val recording = services.newTake()
            take = recording
            recording.start()
            phase = Phase.Recording
            seconds = 0
            levels = emptyList()
            job = scope.launch {
                val startedAt = System.nanoTime()
                try {
                    while (true) {
                        if (recording.full) { holdAtLimit(recording); return@launch }
                        levels = (levels + recording.level()).takeLast(100)
                        delay(60)
                        seconds = ((System.nanoTime() - startedAt) / 1_000_000_000).toInt()
                    }
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) { cancel(); error = Words(R.string.fixed_recording_short) }
            }
        } catch (_: Exception) { cancel(); error = Words(R.string.fixed_recording_start_failed) }
    }
    /** A microphone left on must not be charged for: the longest take waits here for the person to choose. */
    private fun holdAtLimit(recording: VoiceTake) {
        if (!access.current()) { cancel(); return }
        val file = recording.stop()
        take = null
        phase = Phase.Idle
        error = Words(R.string.fixed_recording_interrupted)
        kept = Kept(recording, file, error, unsent = true)
    }
    fun finish(thenSend: (() -> Unit)? = null) {
        if (phase != Phase.Recording) return
        if (!access.current()) { cancel(); return }
        val recording = take ?: return
        transcribe(recording, thenSend, recording::stop)
    }
    private fun transcribe(recording: VoiceTake, thenSend: (() -> Unit)?, audio: () -> File) {
        phase = Phase.Transcribing // Set synchronously so a double tap cannot upload twice.
        job?.cancel()
        val current = generation
        job = scope.launch {
            var file: File? = null
            try {
                file = audio()
                val prompt = services.settings.prompt
                val reply = services.transport.transcribe(file, access.token, access.teamId, prompt)
                val words = if (reply.language == "chinese") withContext(Dispatchers.Default) {
                    services.traditional(reply.text)
                } else reply.text
                ensureActive()
                if (words.isBlank()) {
                    if (current == generation && access.current()) error = Words(R.string.fixed_no_speech)
                    return@launch
                }
                if (current == generation && access.current()) {
                    pendingText = words
                    if (!onText(words)) {
                        error = Words(R.string.fixed_transcript_not_added)
                        return@launch
                    }
                    pendingText = null
                    if (current == generation && access.current()) {
                        take = null
                        phase = Phase.Idle
                        thenSend?.invoke()
                    }
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                if (current == generation && access.current()) {
                    error = if (e is VoiceFailure || e is ai.nuphos.android.mexerica.voice.VoiceToTextFailure) e.message else Words(R.string.fixed_voice_failed_connection)
                    if (e is VoiceFailure && e.status == 401) access.unauthorized()
                    val again = (e as? VoiceFailure)?.canRetry ?: (e as? ai.nuphos.android.mexerica.voice.VoiceToTextFailure)?.canRetry
                    if (again == true && file != null) kept = Kept(recording, file, error)
                }

            } finally {
                if (kept?.take !== recording) { file?.delete(); recording.cancel() }
                if (current == generation && take === recording) { take = null; phase = Phase.Idle }
            }
        }
    }
    fun cancel() {
        generation++
        job?.cancel(); job = null
        take?.cancel(); take = null
        dropKept()
        phase = Phase.Idle
        levels = emptyList()
    }
}
