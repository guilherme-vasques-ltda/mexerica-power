package ai.nuphos.android.mexerica.turnpause

import ai.nuphos.android.R
import ai.nuphos.android.session.ChannelSession
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.theme.IosText
import ai.nuphos.android.ui.theme.LocalMuted
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val CONVERSATION_REREAD_MS = 60_000L
private const val CHAT_REREAD_MS = 12_000L
private const val NOTICE_MS = 6_000L

/** Above a conversation's composer: read as it opens, when a turn starts or ends, on the live frame, and each minute. */
@Composable
fun ConversationTurnPause(session: ChatSession, modifier: Modifier = Modifier) {
    TurnPauseReads(session.turnPauses, session.loaded && !session.isNew, CONVERSATION_REREAD_MS,
        session.isStreaming to session.runtimeTurnActive, session.turnPauses.signals)
    TurnPauseCards(session.turnPauses, named = false, modifier)
}

/** Above the composer of a chat with Bots: read as it opens, on a pushed change, when a Bot stops working, and every 12 s. */
@Composable
fun ChannelTurnPauses(session: ChannelSession, token: String?, working: List<String>) {
    val pauses = remember(session, token) { token?.let { TurnPauses(it, session.teamId, session.channelId, chat = true) } } ?: return
    ChannelTurnPauses(session, pauses, working)
}

@Composable
internal fun ChannelTurnPauses(session: ChannelSession, pauses: TurnPauses, working: List<String>) {
    TurnPauseReads(pauses, session.loaded, CHAT_REREAD_MS, session.pushes, working)
    TurnPauseCards(pauses, named = session.botId == null)
}

/** Reads the pauses while the screen is in front: at once when it returns or [changed] or [signal] moves, then every [everyMs]. */
@Composable
private fun TurnPauseReads(pauses: TurnPauses, ready: Boolean, everyMs: Long, changed: Any, signal: Any) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(pauses, lifecycle, ready, changed, signal) {
        if (ready) lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                pauses.refresh()
                delay(everyMs)
            }
        }
    }
}

@Composable
private fun TurnPauseCards(pauses: TurnPauses, named: Boolean, modifier: Modifier = Modifier) {
    val scope = rememberCoroutineScope()
    val gone = pauses.notice?.takeIf { notice -> pauses.list.none { it.id == notice.pauseId } }
    if (gone != null) LaunchedEffect(gone) { delay(NOTICE_MS); pauses.dismiss(gone) }
    if (pauses.list.isEmpty() && gone == null) return
    // Several stopped Bots scroll in place, so the composer and the messages keep their room.
    Column(modifier.fillMaxWidth().heightIn(max = 320.dp).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        pauses.list.forEach { pause ->
            key(pause.id) {
                if (pause.away) AwayLine(pause) else TurnPauseCard(pause, pauses.capabilities.reassign, named, pauses.working[pause.id],
                    pauses.notice?.takeIf { it.pauseId == pause.id }) { action, target ->
                    scope.launch { pauses.answer(pause, action, target) }
                }
            }
        }
        gone?.let { NoticeLine(it, Modifier.padding(horizontal = 4.dp, vertical = 8.dp)) }
    }
}

/** A Bot that waits on a pause of another chat: its name and that it is paused, without a reason or a choice. */
@Composable
private fun AwayLine(pause: TurnPause) {
    val text = stringResource(pause.headline)
    Text(pause.botName?.let { "$it · $text" } ?: text,
        Modifier.padding(horizontal = 4.dp, vertical = 4.dp).testTag("turn-pause-away").semantics { liveRegion = LiveRegionMode.Polite },
        style = IosText.footnote, color = LocalMuted.current)
}

@Composable
private fun NoticeLine(notice: PauseNotice, modifier: Modifier = Modifier) {
    Text(if (notice.name == null) stringResource(notice.text) else stringResource(notice.text, notice.name),
        modifier.testTag("turn-pause-notice").semantics { liveRegion = LiveRegionMode.Polite },
        style = IosText.footnote, color = if (notice.failed) MaterialTheme.colorScheme.error else LocalMuted.current)
}

/**
 * The card of a turn that stopped by itself (MEP-1787): what happened in plain words, and Continue,
 * Reassign or Cancel for whoever may decide.
 */
@Composable
private fun TurnPauseCard(
    pause: TurnPause,
    reassigns: Boolean,
    named: Boolean,
    working: PauseAction?,
    notice: PauseNotice?,
    answer: (PauseAction, PauseCandidate?) -> Unit,
) {
    var choosing by remember { mutableStateOf(false) }
    val label = stringResource(R.string.mexerica_turn_pause_label)
    val colors = MaterialTheme.colorScheme
    val idle = working == null
    Surface(Modifier.fillMaxWidth().testTag("turn-pause:${pause.id}").semantics { if (pause.canDecide) contentDescription = label },
        shape = RoundedCornerShape(12.dp), color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (named && pause.botName != null) Text(pause.botName, style = IosText.footnote, color = LocalMuted.current)
                Text(stringResource(pause.headline, pause.count.toString()), style = IosText.subheadline, fontWeight = FontWeight.Medium, color = colors.onSurface)
                Text(stringResource(if (pause.canDecide) R.string.mexerica_turn_pause_nothing_lost else R.string.mexerica_turn_pause_others_decide),
                    style = IosText.footnote, color = LocalMuted.current)
            }
            if (pause.canDecide && choosing) {
                Text(stringResource(R.string.mexerica_turn_pause_pick), style = IosText.footnote, fontWeight = FontWeight.Medium, color = colors.onSurface)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    pause.candidates.forEach { candidate ->
                        OutlinedButton(onClick = { answer(PauseAction.Reassign, candidate) }, enabled = idle, shape = NuphosRadius.button) { Text(candidate.title) }
                    }
                    TextButton(onClick = { choosing = false }, enabled = idle, shape = NuphosRadius.button) {
                        Text(stringResource(R.string.mexerica_turn_pause_back))
                    }
                }
                if (working == PauseAction.Reassign) Text(stringResource(R.string.mexerica_turn_pause_reassigning),
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = IosText.footnote, color = LocalMuted.current)
            } else if (pause.canDecide) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { answer(PauseAction.Continue, null) }, enabled = idle, shape = NuphosRadius.button) {
                    Text(stringResource(if (working == PauseAction.Continue) R.string.mexerica_turn_pause_continuing else R.string.mexerica_turn_pause_continue))
                }
                if (reassigns && pause.candidates.isNotEmpty()) OutlinedButton(onClick = { choosing = true }, enabled = idle, shape = NuphosRadius.button) {
                    Text(stringResource(R.string.mexerica_turn_pause_reassign))
                }
                TextButton(onClick = { answer(PauseAction.Cancel, null) }, enabled = idle, shape = NuphosRadius.button) {
                    Text(stringResource(if (working == PauseAction.Cancel) R.string.mexerica_turn_pause_cancelling else R.string.mexerica_turn_pause_cancel))
                }
            }
            notice?.let { NoticeLine(it) }
        }
    }
}
