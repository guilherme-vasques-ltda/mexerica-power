// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.ui.chats

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.DecisionQuestion
import ai.nuphos.android.model.OnboardingConnectors
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.snoozeTimes
import ai.nuphos.android.ui.chat.AskedSecretCard
import ai.nuphos.android.ui.theme.NuphosRadius
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.SaveableStateHolder
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.time.Instant

/**
 * An open question, in a Bot's chat or the Inbox, like Desktop's decision card: which agent asked,
 * the question and what the agent wrote to decide it from, each option an answer, and "Other…" to
 * type the answer in the card (in the Inbox, [answersInPlace], the text box is always there). A card
 * with several questions or any number of picks is a form ([QuestionForm]), sent once as [onForm]. An answer
 * wakes the agent that asked; no message is sent. A connect question opens the asking conversation's
 * credential picker ([onConnect]); a secret one, its secure input. [showsFrom] is off for the Bot's own
 * questions in its own chat. Snooze and Dismiss end the row of options (a form's footer), the same pill: Dismiss closes it
 * unanswered, in the Inbox with a reason for the agent ([asksReason]); Snooze, only in the Inbox, sets it
 * aside until one of [snoozeTimes]. Outside the Inbox, [ChatQuestionHead] leads the card instead (#2879).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BotQuestionCard(
    question: BotQuestion,
    onOpen: () -> Unit,
    onAnswer: (String) -> Unit,
    showsFrom: Boolean = true,
    onLink: ((String) -> Unit)? = null,
    /** Why the last answer could not be sent; the question is still open. */
    failure: String? = null,
    /** Chooses the asking conversation's credentials here, for an integration question; absent where it cannot. */
    onConnect: () -> Unit,
    /** A single question's text box is always on the card, rather than behind "Other…", as the Inbox shows it. */
    answersInPlace: Boolean = false,
    /** A several-question or multi-select card's answer, as its form builds it. */
    onForm: (JsonValue) -> Unit = {},
    /** Closes the question unanswered, with the reason typed when [asksReason]; absent where it cannot. */
    onDismiss: ((String?) -> Unit)? = null,
    asksReason: Boolean = false,
    /** Sets the question aside until a time; only the Inbox offers it. */
    onSnooze: ((Instant) -> Unit)? = null,
    /** Each option is a row led by its letter, as a Bot's inbox panel lists them. */
    lettered: Boolean = false,
    /** Mexerica: the list the card came from, which asks for the question in other words (MEP-1740); absent, no button. */
    questions: ai.nuphos.android.session.OpenQuestions? = null,
    allowed: () -> Boolean = { true },
) {
    if (ai.nuphos.android.mexerica.mexericaChatConnectCard(question)) return
    // In a chat or a Task, #2879's head leads the card. The Inbox, which alone answers in place and snoozes, keeps its own.
    val chat = !answersInPlace && onSnooze == null
    val replies = cardReplies(question)
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("bot-question"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        // iOS `raisedCard`: the raised surface, a hairline ring and a soft shadow, radius 14 (BotQuestionCard.swift:95-97).
        val shape = NuphosRadius.card
        Surface(shape = shape, color = questionCardColor(), border = BorderStroke(1.dp, questionHairline()),
            modifier = Modifier.fillMaxWidth().shadow(2.dp, shape, ambientColor = Color.Black.copy(alpha = 0.06f), spotColor = Color.Black.copy(alpha = 0.06f))) {
            Column(Modifier.padding(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 10.dp)) {
                if (chat) ChatQuestionHead(question, showsFrom, onOpen, onLink)
                else {
                    // Who asked sits inside the card, as on iOS.
                    if (showsFrom) QuestionSourceRow(question, onOpen)
                    // Wrapped in full with no line limit, as on iOS (#6313).
                    Text(question.request.question, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.semantics { heading() }.testTag("bot-question-title"))
                    question.ownBody?.let { Spacer(Modifier.height(4.dp)); QuestionBody(question.id, it, onLink) }
                    QuestionFiles(question, Modifier.padding(top = 12.dp))
                }
                ai.nuphos.android.mexerica.questionexplain.QuestionExplain(question, questions, allowed, Modifier.padding(top = 4.dp), onLink)
                val desktop = question.request.desktop?.takeIf {
                    question.request.category == "computer" && it.display in 0..65535
                }
                if (desktop != null) {
                    val store = ai.nuphos.android.ui.LocalAgentStore.current
                    store.selectedTeam?.id?.let { teamId ->
                        Column(Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(desktop.title, style = MaterialTheme.typography.labelMedium)
                            ai.nuphos.android.desktop.QuestionDesktop(teamId, question.sessionId, desktop.display, desktop.deviceId, store)
                        }
                    }
                }
                // A long body's full-width "Show more" is its own 44dp of room above the answers, as on iOS (:92-93).
                val longBody = question.ownBody?.let(::isLongBody) == true
                Column(Modifier.padding(top = if (longBody) 0.dp else 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    val form = question.form
                    val secret = question.secretPart
                    // Asked for Dismiss's reason: the field under the row, and Dismiss is its send button.
                    var dismissing by rememberSaveable(question.id) { mutableStateOf(false) }
                    // Kept while the field is put away, so Dismiss again finds what was typed.
                    var reason by rememberSaveable(question.id) { mutableStateOf("") }
                    val asides: @Composable () -> Unit = {
                        SetAside(onDismiss, asksReason, onSnooze, dismissing) { dismissing = !dismissing }
                    }
                    if (form != null) AnswerPlace(question) { sent -> QuestionForm(question.id, form, { sent(); onForm(it) }, asides) }
                    else if (replies != null && secret == null) AnswerPlace(question) { sent ->
                        QuestionOptions(question.id, DecisionQuestion(question.request.question, replies.map { it.second }),
                            question.typed, answersInPlace, { sent(); onAnswer(it) }, asides, lettered)
                    }
                    else {
                        if (secret != null) AskedSecretCard(question, secret)
                        else {
                            val own = question.personalCredentials?.map(::ownCredentialName)
                                ?.foldIndexed("") { index, all, name -> if (index == 0) name else stringResource(R.string.chats_question_credentials_and, all, name) }
                            OutlinedButton(onClick = onConnect, modifier = Modifier.testTag("bot-question-connect")) {
                                Text(own?.let { stringResource(R.string.chats_question_use_own, it) } ?: stringResource(R.string.chats_question_choose_credentials))
                            }
                        }
                        if (onDismiss != null || onSnooze != null) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { asides() }
                    }
                    if (dismissing && onDismiss != null) DismissReason(reason, { reason = it }, onDismiss)
                }
            }
        }
        if (failure != null) Text(stringResource(R.string.chats_question_send_failed, failure), Modifier.testTag("bot-question-failure"),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
    }
}

/**
 * Where the answer to [question] is filled in, in a card a list or page brings back as it was. [content] calls `sent` as
 * the answer leaves: refused, it is there again only on an ordinary question the Bot has not changed since.
 */
@Composable
internal fun AnswerPlace(question: BotQuestion, content: @Composable (sent: () -> Unit) -> Unit) {
    val asked = question.request.copy(explain = null, snoozedUntil = null).hashCode()
    var form by rememberSaveable { mutableIntStateOf(0) }
    var sentTo by rememberSaveable { mutableStateOf<Int?>(null) }
    if (sentTo != null && sentTo != asked) {
        sentTo = null
        form++
    }
    // Another key is another form: what the last one held is not read again.
    key(form) { content { if (question.ordinary) sentTo = asked else form++ } }
}

/** [content], the card of [question], as it was filled in when it last left; any but an ordinary one's starts empty. */
@Composable
internal fun SaveableStateHolder.KeepAnswer(question: BotQuestion, content: @Composable () -> Unit) {
    val key = question.keptUnder
    if (key == null) content() else SaveableStateProvider(key, content)
}

/** A Bot's inbox panel shares its height with the Tasks and the keyboard: the card's body is the 14sp secondary text and its pills are 36 high. */
internal val LocalDenseQuestions = staticCompositionLocalOf { false }

/** Raised question card surface aligned with DESIGN.md (`surface.raised`). */
@Composable
internal fun questionCardColor(): Color =
    if (ai.nuphos.android.ui.theme.LocalDarkTheme.current) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.surface

/** iOS `Theme.hairline`: the heading colour at 8%. */
@Composable
internal fun questionHairline(): Color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f)

/** An own credential's name on its card, as the onboarding tour names it ("Google Drive"); an id the table lacks as sent. */
internal fun ownCredentialName(id: String): String = OnboardingConnectors.tool(id)?.title ?: id

/** More than about four lines of text, as #2879 cuts the body: shown collapsed until asked for. */
internal fun isLongBody(text: String): Boolean = text.trim().lines().size > 4 || text.length > 240

/** One (label, reply) per option, possibly none; null for a secret or a connection, answered in their own way. */
internal fun cardReplies(question: BotQuestion): List<Pair<String, String>>? {
    val request = question.request
    if (request.secretName != null || question.connectable) return null
    return request.options.orEmpty().filter { it.isNotBlank() }.map { it to it }
}
