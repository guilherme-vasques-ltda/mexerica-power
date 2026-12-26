// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.voice

import androidx.compose.runtime.Composable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel

/**
 * Holds a recording that waits for its notice while Android draws the screen again, as on a new language.
 * Memory only: closing the chat clears it and deletes the recording, and so does any other owner.
 */
class RedrawnDictation : ViewModel() {
    private var owner: Any? = null
    private var waiting: VoiceInput.Kept? = null

    fun keep(owner: Any, voice: VoiceInput) {
        val recording = voice.handOver() ?: return
        drop()
        this.owner = owner
        waiting = recording
    }

    fun returnTo(owner: Any, voice: VoiceInput) {
        val recording = waiting ?: return
        if (this.owner == owner && voice.adopt(recording)) waiting = null else drop()
    }

    private fun drop() { waiting?.take?.cancel(); waiting = null }

    override fun onCleared() = drop()
}

/** One per composer: a phone keeps the new task's composer behind an open chat. */
@Composable
fun rememberRedrawnDictation(destination: Any?): RedrawnDictation? =
    LocalViewModelStoreOwner.current?.let { viewModel(it, key = "dictation:$destination") { RedrawnDictation() } }
