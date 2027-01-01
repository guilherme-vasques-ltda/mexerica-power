// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.session.DISMISS_REASON_LIMIT
import ai.nuphos.android.session.snoozeLabel
import ai.nuphos.android.session.snoozeTimes
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant

/**
 * Snooze and Dismiss, the same pill as the options. Snooze opens its preset times; Dismiss either closes
 * the question at once, or first asks for an optional reason for the agent ([onAskReason]).
 */
@Composable
internal fun SetAside(onDismiss: ((String?) -> Unit)?, asksReason: Boolean, onSnooze: ((Instant) -> Unit)?, dismissing: Boolean = false, onAskReason: () -> Unit) {
    if (onSnooze != null) Box {
        var menu by remember { mutableStateOf(false) }
        QuestionPill(stringResource(R.string.chats_question_snooze), checked = null, Modifier.testTag("bot-question-snooze")) { menu = true }
        DropdownMenu(menu, { menu = false }) {
            snoozeTimes().forEach { (preset, until) ->
                DropdownMenuItem(text = { Text(snoozeLabel(preset, until)) },
                    onClick = { menu = false; onSnooze(until) }, modifier = Modifier.testTag("bot-question-snooze-time"))
            }
        }
    }
    if (onDismiss != null) QuestionPill(stringResource(R.string.chats_question_dismiss), checked = null, Modifier.testTag("bot-question-dismiss"), on = dismissing) {
        if (asksReason) onAskReason() else onDismiss(null)
    }
}

/** Dismiss's optional reason for the agent, under the row; its arrow dismisses with it, and the Dismiss pill puts it away. */
@Composable
internal fun DismissReason(reason: String, onReason: (String) -> Unit, onDismiss: (String?) -> Unit, modifier: Modifier = Modifier) {
    val aboveKeyboard = rememberAboveKeyboard()
    // One line, and return dismisses with it, as iOS's (#5112). The field takes no more than the server keeps.
    AnswerField(reason, { onReason(it.take(DISMISS_REASON_LIMIT)) }, stringResource(R.string.chats_question_dismiss_reason),
        modifier.then(aboveKeyboard.field), optional = true, tag = "bot-question-dismiss-reason",
        sendLabel = stringResource(R.string.chats_question_dismiss), onSend = { onDismiss(reason) },
        sendModifier = aboveKeyboard.buttons.testTag("bot-question-dismiss-send"))
}

/**
 * iOS `AnswerField`: the words on a one-line capsule (radius 22, 44 high, 16 at the sides, a faint ring), and, when
 * it sends ([onSend]), a 44 circle of ink with an arrow up at its end. [optional] sends empty too; [onKey] is the
 * return key of a field with no arrow of its own.
 */
@Composable
internal fun AnswerField(
    words: String,
    onWords: (String) -> Unit,
    prompt: String,
    modifier: Modifier = Modifier,
    optional: Boolean = false,
    tag: String = "bot-question-answer",
    sendLabel: String = "",
    onSend: (() -> Unit)? = null,
    sendModifier: Modifier = Modifier,
    onKey: (() -> Unit)? = null,
) {
    val ink = MaterialTheme.colorScheme.onSurface
    val canvas = ai.nuphos.android.ui.theme.LocalChatCanvas.current
    val ready = optional || words.isNotBlank()
    val submit = { if (onSend != null && ready) onSend() else onKey?.invoke() }
    Row(modifier.fillMaxWidth().heightIn(min = 44.dp).background(canvas, RoundedCornerShape(22.dp))
        .border(1.dp, ai.nuphos.android.ui.theme.LocalMuted.current.copy(alpha = 0.3f), RoundedCornerShape(22.dp)),
        verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).padding(start = 16.dp, end = if (onSend == null) 16.dp else 8.dp, top = 11.dp, bottom = 11.dp)) {
            if (words.isEmpty()) Text(prompt, fontSize = 16.sp, color = ai.nuphos.android.ui.theme.LocalMuted.current, maxLines = 1)
            androidx.compose.foundation.text.BasicTextField(words, onWords, Modifier.fillMaxWidth().testTag(tag),
                textStyle = androidx.compose.ui.text.TextStyle(color = ink, fontSize = 16.sp),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(ink), singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { submit() }))
        }
        if (onSend != null) Surface(onClick = onSend, enabled = ready, shape = CircleShape, color = ink,
            modifier = sendModifier.size(44.dp).semantics { contentDescription = sendLabel }) {
            Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                Icon(androidx.compose.ui.res.painterResource(R.drawable.composer_lucide_arrow_up), null, Modifier.size(17.dp),
                    tint = canvas.copy(alpha = if (ready) 1f else 0.4f))
            }
        }
    }
}

/** iOS Send: 15 semibold. */
internal val sendStyle = IosText.subheadline.copy(fontWeight = FontWeight.SemiBold)

/** A text field's modifier, and its buttons' below it: they stay above the keyboard as it opens on a short screen. */
internal class AboveKeyboard(val field: Modifier, val buttons: Modifier)

@Composable
internal fun rememberAboveKeyboard(): AboveKeyboard {
    val requester = remember { BringIntoViewRequester() }
    var typing by remember { mutableStateOf(false) }
    val keyboard = WindowInsets.ime.getBottom(LocalDensity.current)
    LaunchedEffect(typing, keyboard) { if (typing && keyboard > 0) requester.bringIntoView() }
    return AboveKeyboard(Modifier.onFocusChanged { typing = it.isFocused }, Modifier.bringIntoViewRequester(requester))
}

/**
 * An option, the same pill for every one as Paper draws it: the raised surface with a hairline ring
 * and a soft shadow, radius 9, hugging its words. [checked], it is picked rather than sent: a check
 * once picked.
 */
@Composable
internal fun QuestionPill(title: String, checked: Boolean?, modifier: Modifier, on: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    // iOS QuestionPillLabel (:313-327): 15, 14/9 padding, 44 high, a 14 check, a hairline ring and a soft shadow.
    val shape = RoundedCornerShape(9.dp)
    // Its box is open (Other… while typing, Dismiss while asking for the reason): the sunken fill, as iOS `on`.
    Surface(onClick = onClick, enabled = enabled, shape = shape, color = if (on) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, questionHairline()),
        modifier = modifier.shadow(2.dp, shape, ambientColor = Color.Black.copy(alpha = 0.04f), spotColor = Color.Black.copy(alpha = 0.06f))
            .semantics { if (checked != null) selected = checked else if (on) selected = true }) {
        val dense = LocalDenseQuestions.current
        Row(Modifier.heightIn(min = if (dense) 36.dp else 44.dp).padding(horizontal = if (dense) 12.dp else 14.dp, vertical = if (dense) 6.dp else 9.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (checked == true) Icon(Icons.Filled.Check, null, Modifier.size(14.dp))
            Text(title, style = if (dense) IosText.footnote else IosText.subheadline)
        }
    }
}

/** The letter that leads an option's row: A to Z, then the row's number. */
internal fun optionLetter(index: Int): String = if (index < 26) ('A' + index).toString() else (index + 1).toString()
