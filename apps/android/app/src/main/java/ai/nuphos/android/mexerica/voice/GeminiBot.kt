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
 * Whether Gemini calls may reach the person's Bot: a choice of its own, with its own version, never
 * taken from the acceptance of Google's terms. The server checks it when it opens a call; this app
 * only asks once and sends the answer.
 */
object GeminiBot {
    /** The version whose text this app shows; another one is neither asked nor answered from here. */
    const val VERSION = 1

    enum class Step { Ask, Call }

    fun known(version: Int?) = version == VERSION

    /**
     * Ask first only while the person never answered the text this app shows. A choice already made,
     * one this app cannot show or one that could not be read places the call as it always was.
     */
    fun step(choice: GeminiBotChoice?): Step = if (choice != null && known(choice.version) && !choice.decided) Step.Ask else Step.Call

    /**
     * What a Gemini call does before it opens. A server that does not announce the choice is not even
     * asked, and no failure holds the call back or counts as a yes. The question comes after Google's
     * terms: while they are not accepted, the call goes on to ask for them.
     */
    suspend fun beforeCall(api: VoiceApi, relay: VoiceCapabilities.Relay): Step {
        if (!known(relay.geminiBot)) return Step.Call
        if (step(quiet { api.geminiBot() }) == Step.Call) return Step.Call
        val terms = quiet { api.geminiTerms() }
        return if (terms != null && GeminiTerms.known(terms.version) && terms.accepted) Step.Ask else Step.Call
    }

    private suspend fun <T> quiet(read: suspend () -> T): T? =
        try { read() } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
}

/** What allowing means and where to change it, the same words in the question and in Settings. */
@Composable
private fun GeminiBotText() = Text(stringResource(R.string.mexerica_live_bot_text), style = MaterialTheme.typography.bodySmall)

/**
 * Before a Gemini call, once: the person says whether it may reach their Bot. Either answer is kept
 * and the call starts; "Not now", or closing, keeps the call that only talks.
 */
@Composable
fun GeminiBotDialog(api: VoiceApi, onAnswered: () -> Unit) {
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val decline = {
        if (!busy) {
            busy = true
            scope.launch {
                try { api.chooseGeminiBot(GeminiBot.VERSION, false) } catch (e: CancellationException) { throw e } catch (_: Exception) {}
                onAnswered()
            }
        }
    }
    AlertDialog(
        onDismissRequest = { decline() },
        modifier = Modifier.testTag("mexerica-gemini-bot"),
        title = { Text(stringResource(R.string.mexerica_live_bot_title)) },
        text = {
            Column {
                GeminiBotText()
                Spacer(Modifier.height(8.dp))
                Text(stringResource(R.string.mexerica_live_bot_change), style = MaterialTheme.typography.bodySmall)
                if (failed) { Spacer(Modifier.height(8.dp)); Text(stringResource(R.string.mexerica_live_bot_save_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, modifier = Modifier.testTag("mexerica-gemini-bot-allow"), onClick = {
                busy = true
                failed = false
                scope.launch {
                    try {
                        api.chooseGeminiBot(GeminiBot.VERSION, true)
                        onAnswered()
                    } catch (e: CancellationException) { throw e } catch (_: Exception) {
                        failed = true
                        busy = false
                    }
                }
            }) { Text(stringResource(R.string.mexerica_live_bot_allow_call)) }
        },
        dismissButton = {
            TextButton(enabled = !busy, modifier = Modifier.testTag("mexerica-gemini-bot-not-now"), onClick = { decline() }) {
                Text(stringResource(R.string.mexerica_live_bot_not_now))
            }
        },
    )
}

/** Settings > Voice: whether Gemini calls may reach the Bot, and the button to change it. */
@Composable
internal fun GeminiBotCard(api: VoiceApi) {
    var choice by remember { mutableStateOf<GeminiBotChoice?>(null) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { choice = try { api.geminiBot() } catch (e: CancellationException) { throw e } catch (_: Exception) { null } }
    // A choice that could not be read, or one this app cannot show: nothing to offer.
    val shown = choice?.takeIf { GeminiBot.known(it.version) } ?: return
    Column(Modifier.testTag("mexerica-gemini-bot-card")) {
        Text(stringResource(R.string.mexerica_live_bot_card_title), style = MaterialTheme.typography.bodyMedium)
        GeminiBotText()
        Text(stringResource(if (shown.allowed) R.string.mexerica_live_bot_allowed else R.string.mexerica_live_bot_not_allowed), style = MaterialTheme.typography.bodySmall)
        if (failed) Text(stringResource(R.string.mexerica_live_bot_save_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        TextButton(enabled = !busy, modifier = Modifier.testTag("mexerica-gemini-bot-change"), onClick = {
            busy = true
            failed = false
            scope.launch {
                try {
                    choice = api.chooseGeminiBot(GeminiBot.VERSION, !shown.allowed)
                } catch (e: CancellationException) { throw e } catch (_: Exception) {
                    failed = true
                } finally { busy = false }
            }
        }) { Text(stringResource(if (shown.allowed) R.string.mexerica_live_bot_stop else R.string.mexerica_live_bot_allow)) }
    }
}
