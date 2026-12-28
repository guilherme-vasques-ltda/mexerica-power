// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice

import ai.nuphos.android.R
import ai.nuphos.android.model.Words
import android.Manifest
import android.app.Application
import android.media.MediaRecorder
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

/** The phone's own recorder, told by Android that the longest take was reached or that it broke. */
@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalCoroutinesApi::class)
@Config(sdk = [36], application = Application::class, shadows = [MicrophoneTakeTest.Recorder::class])
class MicrophoneTakeTest {
    @Implements(MediaRecorder::class)
    class Recorder {
        @Implementation fun setOutputFile(path: String) { File(path).writeText("ten minutes") }
        @Implementation fun setOnInfoListener(listener: MediaRecorder.OnInfoListener?) { info = listener }
        @Implementation fun setOnErrorListener(listener: MediaRecorder.OnErrorListener?) { broken = listener }
        @Implementation fun prepare() = Unit
        @Implementation fun start() = Unit
        @Implementation fun stop() { stops++ }
        @Implementation fun release() = Unit
        @Implementation fun getMaxAmplitude() = 1000
        companion object {
            var info: MediaRecorder.OnInfoListener? = null
            var broken: MediaRecorder.OnErrorListener? = null
            var stops = 0
        }
    }

    private class Transport : WhisperTransport {
        val sent = mutableListOf<String>()
        val result = CompletableDeferred<Transcript>()
        override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
            sent += file.readText()
            return result.await()
        }
    }

    private val app = RuntimeEnvironment.getApplication()
    private fun recordings() = app.cacheDir.listFiles { file -> file.name.startsWith("dictation-") }.orEmpty().size

    private fun dictate(atLimit: Boolean = false, event: () -> Unit): Triple<Transport, String?, String> {
        shadowOf(app).grantPermissions(Manifest.permission.RECORD_AUDIO)
        Recorder.stops = 0
        val transport = Transport(); var draft = "Existing"; var error: String? = null
        runTest {
            val settings = object : VoiceSettings { override var prompt = "" }
            val input = VoiceInput(VoiceServices(settings, transport, { MicrophoneTake(app) }), backgroundScope,
                VoiceAccess("fixture-token", "A", { true })) { draft = appendDictation(draft, it); true }
            input.awaitingPermission(); input.permissionResult(true); runCurrent()
            assertEquals(VoiceInput.Phase.Recording, input.phase)
            event()
            advanceTimeBy(61); runCurrent()
            if (atLimit) {
                assertEquals("nothing is sent unasked", emptyList<String>(), transport.sent)
                assertEquals("the recording waits", 1, recordings())
                assertEquals(Words(R.string.fixed_recording_interrupted), input.error)
                input.retryAudio(); runCurrent()
            }
            transport.result.complete(Transcript("spoken words", "english")); runCurrent()
            error = input.error
            assertEquals(VoiceInput.Phase.Idle, input.phase)
        }
        return Triple(transport, error, draft)
    }

    @Test fun theLongestTakeIsTranscribedOnlyWhenAsked() {
        val (transport, error, draft) = dictate(atLimit = true) {
            Recorder.info!!.onInfo(null, MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED, 0)
        }
        assertNull(error)
        assertEquals(listOf("ten minutes"), transport.sent)
        assertEquals("Existing spoken words", draft)
        assertEquals(1, Recorder.stops); assertEquals(0, recordings())
    }

    @Test fun aRecorderThatBrokeStillSendsNothing() {
        val (transport, error, draft) = dictate { Recorder.broken!!.onError(null, MediaRecorder.MEDIA_RECORDER_ERROR_UNKNOWN, 0) }
        // Not the text about a limit: a take that reached it is kept.
        assertEquals(Words(R.string.fixed_recording_short), error)
        assertEquals(emptyList<String>(), transport.sent)
        assertEquals("Existing", draft); assertEquals(0, recordings())
    }
}
