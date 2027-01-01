// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.AnswerWithMic
import ai.nuphos.android.mexerica.voice.InboxVoice
import ai.nuphos.android.voice.appendDictation
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.DecisionQuestion
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.FormEntry
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * One single-choice question's options, as Desktop's `DecisionOptions`: each option answers it, and
 * "Other…", for the answer in words, ends one wrapping row of the same pill (in the Inbox,
 * [answersInPlace], the text box is already there), then "Send answer" for those words.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuestionOptions(
    id: String,
    question: DecisionQuestion,
    typed: Boolean,
    answersInPlace: Boolean,
    onAnswer: (String) -> Unit,
    /** Ends the row: Snooze and Dismiss. */
    trailing: @Composable () -> Unit,
    lettered: Boolean = false,
    voice: InboxVoice? = null,
) {
    // What is typed, and whether the box is open, outlive a rotation or the process, as the composer's draft does.
    var words by rememberSaveable(id, question) { mutableStateOf("") }
    // As iOS: "Other…" opens the box; with no option to pick, the box is all there is.
    var open by rememberSaveable(id, question) { mutableStateOf(typed && question.options.isNullOrEmpty()) }
    val answer = words.trim()
    // Send, from its button or the keyboard's return key.
    val send = { if (voice?.busy != true && answer.isNotEmpty()) onAnswer(answer) }
    val aboveKeyboard = rememberAboveKeyboard()
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (lettered) Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            question.options.orEmpty().forEachIndexed { index, option -> LetteredOption(index, option) { onAnswer(option) } }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!lettered) question.options.orEmpty().forEach { option ->
                QuestionPill(option, checked = null, Modifier.testTag("bot-question-option"), enabled = voice?.busy != true) { onAnswer(option) }
            }
            if (typed && !question.options.isNullOrEmpty() && (answersInPlace || !open)) QuestionPill(
                stringResource(R.string.chats_question_other),
                checked = null, Modifier.testTag("bot-question-other"), on = open, enabled = voice?.busy != true,
            ) { open = !open }
            trailing()
        }
        // One line, so the return key sends, as iOS's: a multi-line box takes it as a new line (#5112).
        if (open) AnswerWithMic(voice, 0, { words = appendDictation(words, it) }) {
            AnswerField(words, { words = it }, stringResource(R.string.chats_question_your_answer),
                Modifier.then(aboveKeyboard.field), sendLabel = stringResource(R.string.chats_question_send_answer),
                onSend = send, sendModifier = aboveKeyboard.buttons.testTag("bot-question-send"))
        }
    }
}

/** A form's entries, kept across a rotation; keyed on the questions too: an agent can correct an open card, keeping its id. */
@Composable
internal fun rememberFormEntries(id: String, questions: List<DecisionQuestion>): SnapshotStateList<FormEntry> =
    rememberSaveable(id, questions, saver = formSaver) { questions.map { FormEntry.start(it) }.toMutableStateList() }

@Composable
internal fun QuestionForm(
    id: String,
    questions: List<DecisionQuestion>,
    onForm: (JsonValue) -> Unit,
    /** Leads the footer: Snooze and Dismiss. */
    asides: @Composable () -> Unit,
) {
    val entries = rememberFormEntries(id, questions)
    // 16 above the footer, as iOS (:173).
    Column {
        QuestionFormBody(questions, entries, onForm)
        QuestionFormFooter(entries, onForm, asides, Modifier.padding(top = 16.dp))
    }
}

/**
 * A multi-select question, or several, as one form (#5257): each question picks its options or
 * "Other" with its words under them, numbered when there are several.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuestionFormBody(questions: List<DecisionQuestion>, entries: SnapshotStateList<FormEntry>, onForm: (JsonValue) -> Unit, voice: InboxVoice? = null) {
    // Send, from a field's return key, once every question is answered.
    val send = { if (voice?.busy != true && BotQuestion.unanswered(entries) == 0) onForm(BotQuestion.formAnswer(entries.toList())) }
    val aboveKeyboard = rememberAboveKeyboard()
    // 24dp between questions, 12 under a question's head, 10 above its words, as iOS (:170-183, :208).
    Column {
        questions.forEachIndexed { index, item ->
            val entry = entries[index]
            Column(Modifier.padding(top = if (index > 0) 24.dp else 0.dp)) {
                if (questions.size > 1) {
                    FormQuestionHead(index, item, entry.answered)
                    Spacer(Modifier.height(12.dp))
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item.options.orEmpty().forEach { option ->
                        QuestionPill(option, checked = option in entry.picked, Modifier.testTag("bot-question-option"), enabled = voice?.busy != true) {
                            entries[index] = entries[index].toggle(option, item.multiSelect == true)
                        }
                    }
                    // With nothing to pick, the question is its field alone.
                    if (!item.options.isNullOrEmpty()) {
                        QuestionPill(stringResource(if (entry.other) R.string.chats_question_other_picked else R.string.chats_question_other),
                            checked = entry.other, Modifier.testTag("bot-question-other"), enabled = voice?.busy != true) { entries[index] = entries[index].toggleOther() }
                    }
                }
                if (entry.other) {
                    Spacer(Modifier.height(10.dp))
                    // No send arrow of its own: return sends the card, once it is complete.
                    AnswerWithMic(voice, index, { text ->
                        val current = entries[index]
                        entries[index] = current.copy(words = appendDictation(current.words, text))
                    }) {
                        AnswerField(entry.words, { entries[index] = entries[index].copy(words = it) },
                            stringResource(R.string.chats_question_your_answer), Modifier.then(aboveKeyboard.field), onKey = { send() })
                    }
                }
            }
        }
    }
}

/** A form's footer: Snooze and Dismiss, then "Answer N more" until every question is answered, and Send. */
@Composable
internal fun QuestionFormFooter(entries: SnapshotStateList<FormEntry>, onForm: (JsonValue) -> Unit, asides: @Composable () -> Unit, modifier: Modifier = Modifier, voice: InboxVoice? = null) {
    val left = BotQuestion.unanswered(entries)
    val send = { if (left == 0 && voice?.busy != true) onForm(BotQuestion.formAnswer(entries.toList())) }
    val aboveKeyboard = rememberAboveKeyboard()
    Row(modifier.fillMaxWidth().then(aboveKeyboard.buttons), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        asides()
        Spacer(Modifier.weight(1f))
        // Disabled, it counts what is left on the sunken fill; a tap on it does nothing.
        Button(
            onClick = send,
            enabled = left == 0 && voice?.busy != true,
            modifier = Modifier.heightIn(min = 44.dp).testTag("bot-question-send"),
            shape = RoundedCornerShape(9.dp),
            colors = formSendColors(),
            border = if (left == 0) null else BorderStroke(1.dp, questionHairline()),
            // iOS QuestionFooter (:226-234): 15 semibold, 18 at the sides once it sends, 16 while it counts.
            contentPadding = PaddingValues(horizontal = if (left == 0) 18.dp else 16.dp),
        ) {
            Text(if (left == 0) stringResource(R.string.send)
                else pluralStringResource(R.plurals.chats_question_answer_more, left, left), style = sendStyle, maxLines = 1)
        }
    }
}

/**
 * A form question's head when there are several: a numbered ring, a filled check once answered, the
 * question, and "Choose any" for a multi-select.
 */
@Composable
private fun FormQuestionHead(index: Int, question: DecisionQuestion, answered: Boolean) {
    val heading = MaterialTheme.colorScheme.onSurface
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Row(verticalAlignment = Alignment.CenterVertically) {
        val marker = Modifier.size(20.dp).testTag("bot-question-marker").semantics { selected = answered }
        if (answered) Box(marker.background(heading, CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.Check, null, Modifier.size(12.dp), tint = MaterialTheme.colorScheme.surface)
        } else Box(marker.border(1.5.dp, heading.copy(alpha = 0.28f), CircleShape), contentAlignment = Alignment.Center) {
            Text("${index + 1}", color = muted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, lineHeight = 11.sp)
        }
        Spacer(Modifier.width(10.dp))
        Text(question.question, Modifier.weight(1f), color = heading, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        if (question.multiSelect == true) Text(stringResource(R.string.chats_question_choose_any), Modifier.padding(start = 8.dp),
            color = muted, fontSize = 13.sp)
    }
}

/** The form's ink Send; disabled, iOS's sunken fill (secondaryContainer is its colour) and muted words. */
@Composable
private fun formSendColors() = ButtonDefaults.buttonColors(
    containerColor = MaterialTheme.colorScheme.onSurface, contentColor = MaterialTheme.colorScheme.surface,
    disabledContainerColor = MaterialTheme.colorScheme.secondaryContainer, disabledContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
)

/** A form's entries kept by [rememberSaveable]: three values each, which a Bundle holds. */
@Suppress("UNCHECKED_CAST")
private val formSaver = listSaver<SnapshotStateList<FormEntry>, Any>(
    save = { entries -> entries.flatMap { listOf(ArrayList(it.picked), it.other, it.words) } },
    restore = { values ->
        values.chunked(3).map { (picked, other, words) ->
            FormEntry(picked as List<String>, other as Boolean, words as String)
        }.toMutableStateList()
    },
)

/** An option as a full-width row led by its letter; a tap answers, as a pill does. */
@Composable
private fun LetteredOption(index: Int, title: String, onClick: () -> Unit) {
    Surface(onClick = onClick, shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, questionHairline()),
        modifier = Modifier.fillMaxWidth().testTag("bot-question-option")) {
        Row(Modifier.heightIn(min = 44.dp).padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            // At least 20 square: the letter's own line is 13sp, so a large font grows the badge and never cuts the letter.
            Box(Modifier.defaultMinSize(20.dp, 20.dp).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f), RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                Text(optionLetter(index), fontSize = 11.sp, lineHeight = 13.sp, fontWeight = FontWeight.Medium)
            }
            Text(title, style = IosText.subheadline)
        }
    }
}
