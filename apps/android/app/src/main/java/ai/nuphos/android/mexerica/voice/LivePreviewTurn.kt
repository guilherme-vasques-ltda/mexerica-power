package ai.nuphos.android.mexerica.voice

import kotlinx.coroutines.Job

/** Reading aloud and the live-call preview never talk at once: starting either one stops the other. */
internal object LivePreviewTurn {
    internal var stopReading: () -> Unit = { ReadAloud.stop() }
    private var playing: Job? = null

    /** Stops any reading, with the audio it still waits for, and any other preview; [preview] is now the one playing. */
    fun start(preview: Job) {
        stopReading()
        if (playing !== preview) playing?.cancel()
        playing = preview
    }

    /** Ends the preview with its request and its audio, as when a reading starts. */
    fun stopPlaying() {
        playing?.cancel()
        playing = null
    }

    fun ended(preview: Job) {
        if (playing === preview) playing = null
    }
}
