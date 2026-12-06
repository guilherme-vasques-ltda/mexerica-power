package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Google's terms for Gemini calls, in plain words, accepted once per version before the server
 * carries a Gemini call. Accepting sends only the version read here; a newer one is read again.
 */
object GeminiTerms {
    /** The version whose text this app shows; another one asks for an app update. */
    const val VERSION = 1

    fun known(version: Int?) = version == VERSION

    /**
     * Accepts [version] when it is the one this app shows; another is never sent. When the server
     * has a newer one, answers it so the person reads again.
     */
    suspend fun accept(api: VoiceApi, version: Int): GeminiTermsState {
        if (!known(version)) return GeminiTermsState(version, false)
        return try {
            api.acceptGeminiTerms(version)
        } catch (refused: VoiceApi.Refused) {
            if (refused.code != "voice_gemini_terms_changed") throw refused
            api.geminiTerms()
        }
    }
}

@Composable
fun GeminiTermsDialog(api: VoiceApi, onAccepted: () -> Unit, onDismiss: () -> Unit) {
    var terms by remember { mutableStateOf<GeminiTermsState?>(null) }
    var problem by remember { mutableStateOf<LiveCallProblem?>(null) }
    var changed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        runCatching { api.geminiTerms() }
            .onSuccess { if (it.accepted) onAccepted() else terms = it }
            .onFailure { if (it is CancellationException) throw it; problem = LiveCallProblem.of(it) }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        modifier = Modifier.testTag("mexerica-gemini-terms"),
        title = { Text(stringResource(R.string.mexerica_live_gemini_title)) },
        text = {
            Column {
                val unknown = terms?.let { !GeminiTerms.known(it.version) } == true
                Text(stringResource(if (unknown) R.string.mexerica_live_error_update else R.string.mexerica_live_gemini_terms))
                if (changed) { Spacer(Modifier.height(8.dp)); Text(stringResource(R.string.mexerica_live_gemini_changed), style = MaterialTheme.typography.bodySmall) }
                problem?.let { Spacer(Modifier.height(8.dp)); Text(stringResource(problemText(it)), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            val shown = terms
            TextButton(enabled = shown != null && GeminiTerms.known(shown.version) && !busy, modifier = Modifier.testTag("mexerica-gemini-accept"), onClick = {
                shown ?: return@TextButton
                busy = true
                problem = null
                scope.launch {
                    try {
                        val now = GeminiTerms.accept(api, shown.version)
                        if (now.accepted) onAccepted() else { terms = now; changed = true }
                    } catch (e: CancellationException) { throw e } catch (e: Exception) {
                        problem = LiveCallProblem.of(e)
                    } finally { busy = false }
                }
            }) { Text(stringResource(R.string.mexerica_live_gemini_accept)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.mexerica_live_gemini_not_now)) } },
    )
}
