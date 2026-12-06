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
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/** A call's sound, apart from the socket, so the call can be tested without a phone. */
interface LiveCallSound {
    /** False when the microphone or the speaker could not be opened; never throws. */
    fun start(): Boolean
    /** Queues one numbered stretch of the voice. */
    fun play(seq: Int, pcm: ByteArray)
    /** Drops the voice not yet heard, as when the person talks over it. */
    fun flush()
    /** The last stretch heard to its end, or 0. */
    fun playedSeq(): Int
    /** Whether voice is still waiting to be heard. */
    fun playing(): Boolean
    fun stop()
}

/**
 * The phone's sound for a call: the microphone in 24 kHz 16-bit mono, in 40 ms frames, with the
 * system's echo canceller, and the voice played from memory as it arrives. Nothing goes to disk.
 */
class LiveCallAudio(context: Context, private val onFrame: (ByteArray) -> Unit) : LiveCallSound {
    companion object {
        const val RATE = 24_000
        /** At most 10 s of voice waits to be played; anything beyond is dropped. */
        const val MAX_QUEUED_BYTES = RATE * 2 * 10
        private val CALL = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
        private val HEADSETS = setOf(
            AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
        )
    }

    private class Stretch(val seq: Int, val pcm: ByteArray)

    private val manager = context.getSystemService(AudioManager::class.java)
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(CALL).build()
    private var previousMode = AudioManager.MODE_NORMAL
    private var record: AudioRecord? = null
    private var track: AudioTrack? = null
    private var echo: AcousticEchoCanceler? = null
    private var noise: NoiseSuppressor? = null
    /** The voice waiting, and where each written stretch ends in frames, changed together under one lock. */
    private val lock = ReentrantLock()
    private val queued = lock.newCondition()
    private val queue = ArrayDeque<Stretch>()
    private val written = ArrayDeque<Pair<Int, Long>>()
    private var queuedBytes = 0
    private var framesWritten = 0L
    private var heard = 0
    @Volatile private var running = false
    private var reader: Thread? = null
    private var writer: Thread? = null

    @SuppressLint("MissingPermission")
    override fun start(): Boolean = try {
        open()
    } catch (e: Exception) {
        stop()
        false
    }

    @SuppressLint("MissingPermission")
    private fun open(): Boolean {
        manager.requestAudioFocus(focus)
        previousMode = manager.mode
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
        val devices = manager.availableCommunicationDevices
        (devices.firstOrNull { it.type in HEADSETS } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER })
            ?.let { runCatching { manager.setCommunicationDevice(it) } }
        val frame = RelayControl.FRAME_BYTES
        val inSize = maxOf(AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), frame * 4)
        val mic = runCatching {
            AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, inSize)
        }.getOrNull()?.takeIf { it.state == AudioRecord.STATE_INITIALIZED }
        val outSize = maxOf(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), frame * 4)
        val speaker = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(CALL)
                .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(outSize)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.getOrNull()?.takeIf { it.state == AudioTrack.STATE_INITIALIZED }
        record = mic
        track = speaker
        if (mic == null || speaker == null) { stop(); return false }
        if (AcousticEchoCanceler.isAvailable()) echo = runCatching { AcousticEchoCanceler.create(mic.audioSessionId)?.apply { enabled = true } }.getOrNull()
        if (NoiseSuppressor.isAvailable()) noise = runCatching { NoiseSuppressor.create(mic.audioSessionId)?.apply { enabled = true } }.getOrNull()
        running = true
        speaker.play()
        mic.startRecording()
        if (mic.recordingState != AudioRecord.RECORDSTATE_RECORDING) { stop(); return false }
        reader = Thread({ listen(mic, frame) }, "live-call-mic").apply { start() }
        writer = Thread({ speak(speaker) }, "live-call-speaker").apply { start() }
        return true
    }

    private fun listen(mic: AudioRecord, size: Int) {
        while (running) {
            val chunk = ByteArray(size)
            var filled = 0
            while (running && filled < size) {
                val read = mic.read(chunk, filled, size - filled)
                if (read <= 0) break
                filled += read
            }
            if (!running) break
            if (filled < size) { Thread.sleep(10); continue }
            onFrame(chunk)
        }
    }

    private fun speak(speaker: AudioTrack) {
        while (running) {
            val stretch = lock.withLock {
                if (queue.isEmpty()) queued.await(200, TimeUnit.MILLISECONDS)
                queue.removeFirstOrNull()?.also { queuedBytes -= it.pcm.size }
            } ?: continue
            var offset = 0
            while (running && offset < stretch.pcm.size) {
                val n = speaker.write(stretch.pcm, offset, stretch.pcm.size - offset)
                if (n <= 0) break
                offset += n
            }
            lock.withLock {
                framesWritten += offset / 2
                written.addLast(stretch.seq to framesWritten)
            }
        }
    }

    override fun play(seq: Int, pcm: ByteArray) {
        if (!running || pcm.isEmpty()) return
        lock.withLock {
            if (queuedBytes + pcm.size > MAX_QUEUED_BYTES) return
            queue.addLast(Stretch(seq, pcm))
            queuedBytes += pcm.size
            queued.signal()
        }
    }

    override fun flush() {
        lock.withLock {
            queue.clear()
            queuedBytes = 0
            written.clear()
            track?.let { runCatching { it.pause(); it.flush(); it.play() } }
            framesWritten = head()
        }
    }

    override fun playedSeq(): Int = lock.withLock {
        val at = head()
        while (written.isNotEmpty() && written.first().second <= at) heard = written.removeFirst().first
        heard
    }

    override fun playing(): Boolean = lock.withLock { queue.isNotEmpty() || written.isNotEmpty() }

    private fun head(): Long = (track?.playbackHeadPosition ?: 0).toLong() and 0xFFFFFFFFL

    override fun stop() {
        running = false
        lock.withLock { queue.clear(); queuedBytes = 0; written.clear() }
        record?.let { runCatching { it.stop() } }
        track?.let { runCatching { it.pause(); it.flush() } }
        writer?.interrupt()
        runCatching { reader?.join(500); writer?.join(500) }
        record?.release(); track?.release()
        echo?.release(); noise?.release()
        record = null; track = null; echo = null; noise = null; reader = null; writer = null
        runCatching { manager.clearCommunicationDevice() }
        runCatching { manager.mode = previousMode }
        manager.abandonAudioFocusRequest(focus)
    }
}
