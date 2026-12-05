package ai.nuphos.android.mexerica.voice

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.SystemClock
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * The call's sound: the microphone in 24 kHz 16-bit mono with the system's echo canceller, and the
 * voice played from memory as it arrives. Nothing is written to disk.
 */
class LiveCallAudio(context: Context, private val muted: () -> Boolean, private val onChunk: (ByteArray, Int) -> Unit) {
    companion object {
        const val RATE = 24_000
        /** 80 ms of audio per microphone chunk. */
        private const val CHUNK_BYTES = RATE / 1000 * 80 * 2
        /** At most 10 s of voice waits to be played; anything beyond is dropped. */
        const val MAX_QUEUED_BYTES = RATE * 2 * 10
        private val CALL = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
        private val HEADSETS = setOf(
            AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
        )
    }

    private val manager = context.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(CALL).build()
    private var previousMode = AudioManager.MODE_NORMAL
    private var record: AudioRecord? = null
    private var echo: AcousticEchoCanceler? = null
    private var noise: NoiseSuppressor? = null
    private var track: AudioTrack? = null
    /** The voice waiting to be played and its size, changed together under one lock. */
    private val queueLock = ReentrantLock()
    private val queued = queueLock.newCondition()
    private val queue = ArrayDeque<ByteArray>()
    private var queuedBytes = 0
    @Volatile private var running = false
    @Volatile private var playingUntil = 0L
    private var reader: Thread? = null
    private var writer: Thread? = null

    /** When the voice queued so far will have finished, on the [SystemClock.elapsedRealtime] clock. */
    val playsUntil: Long get() = playingUntil

    /** False when the microphone or the speaker could not be opened. */
    @SuppressLint("MissingPermission")
    fun start(): Boolean {
        manager.requestAudioFocus(focus)
        previousMode = manager.mode
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
        val devices = manager.availableCommunicationDevices
        (devices.firstOrNull { it.type in HEADSETS } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER })
            ?.let { runCatching { manager.setCommunicationDevice(it) } }
        val inSize = maxOf(AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), CHUNK_BYTES * 4)
        val mic = runCatching {
            AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, inSize)
        }.getOrNull()?.takeIf { it.state == AudioRecord.STATE_INITIALIZED }
        val outSize = maxOf(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), CHUNK_BYTES * 2)
        val speaker = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(CALL)
                .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(outSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.getOrNull()?.takeIf { it.state == AudioTrack.STATE_INITIALIZED }
        if (mic == null || speaker == null) { mic?.release(); speaker?.release(); stop(); return false }
        record = mic
        track = speaker
        if (AcousticEchoCanceler.isAvailable()) echo = runCatching { AcousticEchoCanceler.create(mic.audioSessionId)?.apply { enabled = true } }.getOrNull()
        if (NoiseSuppressor.isAvailable()) noise = runCatching { NoiseSuppressor.create(mic.audioSessionId)?.apply { enabled = true } }.getOrNull()
        running = true
        speaker.play()
        mic.startRecording()
        reader = Thread({
            val chunk = ByteArray(CHUNK_BYTES)
            while (running) {
                var filled = 0
                while (running && filled < chunk.size) {
                    val read = mic.read(chunk, filled, chunk.size - filled)
                    if (read <= 0) break
                    filled += read
                }
                if (!running || filled <= 0) { if (running) SystemClock.sleep(10); continue }
                // Read on every chunk, so a call muted before the microphone opened starts muted.
                if (!muted()) onChunk(chunk, filled)
            }
        }, "live-call-mic").apply { start() }
        writer = Thread({
            while (running) {
                val pcm = runCatching { take() }.getOrNull() ?: continue
                var offset = 0
                while (running && offset < pcm.size) {
                    val written = speaker.write(pcm, offset, pcm.size - offset)
                    if (written <= 0) break
                    offset += written
                }
            }
        }, "live-call-speaker").apply { start() }
        return true
    }

    fun play(pcm: ByteArray) {
        if (!running || pcm.isEmpty()) return
        queueLock.withLock {
            if (queuedBytes + pcm.size > MAX_QUEUED_BYTES) return
            queue.addLast(pcm)
            queuedBytes += pcm.size
            val now = SystemClock.elapsedRealtime()
            playingUntil = maxOf(now, playingUntil) + pcm.size / 2 * 1000L / RATE
            queued.signal()
        }
    }

    private fun take(): ByteArray? = queueLock.withLock {
        if (queue.isEmpty()) queued.await(200, TimeUnit.MILLISECONDS)
        queue.removeFirstOrNull()?.also { queuedBytes -= it.size }
    }

    private fun clearQueue() = queueLock.withLock {
        queue.clear()
        queuedBytes = 0
    }

    /** Stops the voice at once, as when the person starts talking over it. */
    fun silence() {
        clearQueue()
        playingUntil = SystemClock.elapsedRealtime()
        track?.let { runCatching { it.pause(); it.flush(); it.play() } }
    }

    fun stop() {
        running = false
        clearQueue()
        playingUntil = 0L
        record?.let { runCatching { it.stop() } }
        track?.let { runCatching { it.pause(); it.flush() } }
        writer?.interrupt()
        runCatching { reader?.join(500); writer?.join(500) }
        record?.release()
        track?.release()
        echo?.release(); noise?.release()
        record = null; track = null; echo = null; noise = null; reader = null; writer = null
        runCatching { manager.clearCommunicationDevice() }
        manager.mode = previousMode
        manager.abandonAudioFocusRequest(focus)
    }
}
