package ai.nuphos.android.mexerica.messagesearch

import ai.nuphos.android.R
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** An open conversation on its way to a message a search found. */
@Stable
class MessageReveal {
    internal var asked by mutableStateOf<MessageTarget?>(null)
    /** Loaded and waiting for the transcript to scroll to it. */
    var found by mutableStateOf<MessageTarget?>(null)
        internal set
    /** Marked for a moment once on screen. */
    var marked by mutableStateOf<MessageTarget?>(null)
        internal set
    internal var searching by mutableStateOf(false)
    internal var problem by mutableStateOf<Reached?>(null)

    /** The transcript shows [target] now. */
    fun shown(target: MessageTarget) {
        if (found == target) found = null
        marked = target
    }
}

/** [ready] once the conversation was read in this launch; [reach] loads back to the message. */
@Composable
fun rememberMessageReveal(sessionId: String, ready: Boolean, reach: suspend (MessageTarget) -> Reached): MessageReveal {
    val reveal = remember(sessionId) { MessageReveal() }
    val pending = MessageTarget.pending[sessionId]
    LaunchedEffect(reveal, pending) {
        if (pending == null) return@LaunchedEffect
        reveal.found = null
        reveal.problem = null
        reveal.asked = pending
        MessageTarget.pending.remove(sessionId)
    }
    val asked = reveal.asked
    LaunchedEffect(reveal, asked, ready) {
        if (asked == null) return@LaunchedEffect
        // A quick find says nothing.
        val saying = launch { delay(400); reveal.searching = true }
        try {
            if (!ready) {
                // Offline, the read never lands.
                delay(20_000)
                reveal.problem = Reached.Failed
            } else when (val reached = reach(asked)) {
                Reached.Found -> reveal.found = asked
                else -> reveal.problem = reached
            }
            reveal.asked = null
        } finally {
            saying.cancel()
            reveal.searching = false
        }
    }
    LaunchedEffect(reveal, reveal.marked) { if (reveal.marked != null) { delay(1_600); reveal.marked = null } }
    LaunchedEffect(reveal, reveal.problem) { if (reveal.problem != null) { delay(6_000); reveal.problem = null } }
    return reveal
}

/** The mark of the message a search opened: in front, so the person's own bubble takes the colour too. */
internal fun Modifier.messageRevealMark(color: Color): Modifier = drawWithContent {
    drawContent()
    val side = 8.dp.toPx()
    val edge = 4.dp.toPx()
    drawRoundRect(color.copy(alpha = 0.3f), Offset(-side, -edge), Size(size.width + 2 * side, size.height + 2 * edge), CornerRadius(12.dp.toPx()))
}

/** What a conversation says over its top while it looks for the message, or when it cannot show it. */
@Composable
fun MessageRevealNotice(reveal: MessageReveal, modifier: Modifier = Modifier) {
    val text = when {
        reveal.searching -> R.string.mexerica_search_opening
        reveal.problem == Reached.Gone -> R.string.mexerica_search_gone
        reveal.problem == Reached.Failed -> R.string.mexerica_search_open_failed
        else -> return
    }
    Surface(modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("message-reveal"),
        shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), shadowElevation = 2.dp) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (reveal.searching) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(stringResource(text), style = IosText.subheadline, color = MaterialTheme.colorScheme.onSurface)
        }
    }
}
