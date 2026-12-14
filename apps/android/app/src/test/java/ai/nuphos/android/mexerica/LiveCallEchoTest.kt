package ai.nuphos.android.mexerica

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A live call hears the room through the microphone while the Bot's voice plays, so the phone's echo
 * canceller stays on. The sound path needs a phone to run; this reads its source, so turning any of
 * the three parts off fails here.
 */
class LiveCallEchoTest {
    private val source = File(System.getProperty("nuphos.strings")!!)
        .resolve("../../java/ai/nuphos/android/mexerica/voice/LiveCallAudio.kt").readText()

    @Test fun theCallKeepsTheEchoCancellerOn() {
        assertTrue("communication mode", "manager.mode = AudioManager.MODE_IN_COMMUNICATION" in source)
        assertTrue("microphone source", "AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION," in source)
        assertTrue("echo canceller", "AcousticEchoCanceler.create(mic.audioSessionId)?.apply { enabled = true }" in source)
    }
}
