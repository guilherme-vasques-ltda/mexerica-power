package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.voice.Transcript
import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecordingConfiguration
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.util.Locale

/** Why this phone could not turn a recording into text, by the recognizer's error number. */
class OnDeviceFailure(val error: Int) : IOException("on-device speech: $error") {
    /** The phone has no offline model for the language asked for. */
    val language get() = error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
}

/**
 * Dictation turned into text by this phone alone: Android's on-device recognizer reads the
 * recording, so the audio never reaches the network, the server or a provider.
 */
object OnDeviceSpeech {
    /**
     * Off on Android for now: a recognizer that cannot read the file may open the microphone, so
     * this phone is neither listed nor used, and a saved pick of it reads as never picked.
     */
    const val OFFERED = false

    fun available(context: Context): Boolean = OFFERED && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    suspend fun transcribe(context: Context, file: File, language: Locale = Locale.getDefault()): Transcript {
        if (!available(context)) throw OnDeviceFailure(SpeechRecognizer.ERROR_CLIENT)
        val pcm = File.createTempFile("dictation-", ".pcm", context.cacheDir)
        try {
            val format = withContext(Dispatchers.IO) { decode(file, pcm) { isActive } }
            val text = withContext(Dispatchers.Main) { recognize(context, pcm, format, language) }
            return Transcript(text, spoken(language))
        } finally {
            pcm.delete()
        }
    }

    /**
     * The language a take reports, named as the server's dictation names it: "chinese" for Chinese,
     * so the app turns it into Traditional characters; null for every other language, as before.
     */
    fun spoken(language: Locale): String? = "chinese".takeIf { language.language in setOf("zh", "cmn", "yue") }

    /** Joins what each segment heard, skipping the empty ones. */
    fun joined(segments: List<String>): String = segments.map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" ")

    /**
     * A recording session that was not running when recognition began. A recognizer that cannot
     * read the file falls back to the microphone, so any new capture means it is hearing the room.
     */
    fun openedMicrophone(before: Set<Int>, now: List<Int>): Boolean = now.any { it !in before }

    private class PcmFormat(val sampleRate: Int, val channels: Int)

    /** The recording as 16-bit PCM, the only encoding the recognizer reads from a file. */
    private fun decode(source: File, target: File, active: () -> Boolean): PcmFormat {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(source.absolutePath)
            val track = (0 until extractor.trackCount).firstOrNull {
                extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
            } ?: throw OnDeviceFailure(SpeechRecognizer.ERROR_AUDIO)
            extractor.selectTrack(track)
            val input = extractor.getTrackFormat(track)
            var format = PcmFormat(input.getInteger(MediaFormat.KEY_SAMPLE_RATE), input.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
            val codec = MediaCodec.createDecoderByType(input.getString(MediaFormat.KEY_MIME)!!)
            try {
                codec.configure(input, null, null, 0)
                codec.start()
                target.outputStream().buffered().use { out ->
                    val info = MediaCodec.BufferInfo()
                    var fed = false
                    while (true) {
                        if (!active()) throw CancellationException("dictation discarded")
                        if (!fed) {
                            val slot = codec.dequeueInputBuffer(10_000)
                            if (slot >= 0) {
                                val size = extractor.readSampleData(codec.getInputBuffer(slot)!!, 0)
                                if (size < 0) {
                                    codec.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                    fed = true
                                } else {
                                    codec.queueInputBuffer(slot, 0, size, extractor.sampleTime, 0)
                                    extractor.advance()
                                }
                            }
                        }
                        val slot = codec.dequeueOutputBuffer(info, 10_000)
                        if (slot == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            val output = codec.outputFormat
                            format = PcmFormat(output.getInteger(MediaFormat.KEY_SAMPLE_RATE), output.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
                        } else if (slot >= 0) {
                            val buffer = codec.getOutputBuffer(slot)!!
                            val bytes = ByteArray(info.size)
                            buffer.position(info.offset)
                            buffer.get(bytes)
                            out.write(bytes)
                            codec.releaseOutputBuffer(slot, false)
                            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                        }
                    }
                }
            } finally {
                codec.release()
            }
            return format
        } finally {
            extractor.release()
        }
    }

    private suspend fun recognize(context: Context, pcm: File, format: PcmFormat, language: Locale): String =
        suspendCancellableCoroutine { reading ->
            var recognizer: SpeechRecognizer? = null
            var audio: ParcelFileDescriptor? = null
            val heard = mutableListOf<String>()
            var done = false
            val audioManager = context.getSystemService(AudioManager::class.java)
            fun sessions(configs: List<AudioRecordingConfiguration>) = configs.map { it.clientAudioSessionId }
            var guard: AudioManager.AudioRecordingCallback? = null
            fun finish(result: Result<String>) {
                if (done) return
                done = true
                guard?.let(audioManager::unregisterAudioRecordingCallback)
                recognizer?.destroy()
                audio?.close()
                if (reading.isActive) reading.resumeWith(result)
            }
            fun keep(results: Bundle?) {
                results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let(heard::add)
            }
            // Whatever fails while setting up still answers the take and releases what was opened.
            try {
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                audio = ParcelFileDescriptor.open(pcm, ParcelFileDescriptor.MODE_READ_ONLY)
                val before = sessions(audioManager.activeRecordingConfigurations).toSet()
                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onSegmentResults(segmentResults: Bundle) = keep(segmentResults)
                    override fun onEndOfSegmentedSession() = finish(Result.success(joined(heard)))
                    override fun onResults(results: Bundle?) { keep(results); finish(Result.success(joined(heard))) }
                    override fun onError(error: Int) {
                        // Silence or nothing understood is an empty take, as with the server's dictation.
                        if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) finish(Result.success(joined(heard)))
                        else finish(Result.failure(OnDeviceFailure(error)))
                    }
                    override fun onReadyForSpeech(params: Bundle?) = Unit
                    override fun onBeginningOfSpeech() = Unit
                    override fun onRmsChanged(rmsdB: Float) = Unit
                    override fun onBufferReceived(buffer: ByteArray?) = Unit
                    override fun onEndOfSpeech() = Unit
                    override fun onPartialResults(partialResults: Bundle?) = Unit
                    override fun onEvent(eventType: Int, params: Bundle?) = Unit
                })
                guard = object : AudioManager.AudioRecordingCallback() {
                    override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
                        if (done || !openedMicrophone(before, sessions(configs))) return
                        recognizer?.cancel()
                        finish(Result.failure(OnDeviceFailure(SpeechRecognizer.ERROR_AUDIO)))
                    }
                }
                audioManager.registerAudioRecordingCallback(guard, android.os.Handler(android.os.Looper.getMainLooper()))
                reading.invokeOnCancellation {
                    android.os.Handler(android.os.Looper.getMainLooper()).post { if (!done) { recognizer?.cancel(); finish(Result.success("")) } }
                }
                recognizer.startListening(
                    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language.toLanguageTag())
                        .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, audio)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, format.channels)
                        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, format.sampleRate)
                        // The whole recording, however long: the session ends when the file does.
                        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE),
                )
            } catch (_: Exception) {
                finish(Result.failure(OnDeviceFailure(SpeechRecognizer.ERROR_CLIENT)))
            }
        }
}
