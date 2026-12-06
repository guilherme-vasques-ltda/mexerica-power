package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.LivePreviewTurn
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.yield
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LivePreviewTurnTest {
    private var readingsStopped = 0

    @After fun reset() { LivePreviewTurn.stopPlaying() }

    /** A preview waiting for its audio, as while the request to the provider is still open. */
    private fun runBlockingPreview(block: suspend (Job, () -> Boolean) -> Unit) = runBlocking {
        var requestCancelled = false
        val preview = launch(Dispatchers.Unconfined) {
            suspendCancellableCoroutine<Unit> { it.invokeOnCancellation { requestCancelled = true } }
        }
        block(preview) { requestCancelled }
        preview.cancel()
    }

    @Test fun aPreviewThatStartsStopsTheReading() = runBlockingPreview { preview, _ ->
        LivePreviewTurn.stopReading = { readingsStopped++ }
        LivePreviewTurn.start(preview)
        assertEquals(1, readingsStopped)
        assertTrue(preview.isActive)
    }

    @Test fun aReadingThatStartsCancelsThePreviewAndItsPendingRequest() = runBlockingPreview { preview, requestCancelled ->
        LivePreviewTurn.stopReading = {}
        LivePreviewTurn.start(preview)
        LivePreviewTurn.stopPlaying()
        yield()
        assertTrue(preview.isCancelled)
        assertTrue(requestCancelled())
    }

    @Test fun aPreviewThatEndedIsNotStoppedAgainByTheNextReading() = runBlockingPreview { preview, _ ->
        LivePreviewTurn.stopReading = {}
        LivePreviewTurn.start(preview)
        LivePreviewTurn.ended(preview)
        LivePreviewTurn.stopPlaying()
        assertFalse(preview.isCancelled)
    }
}
