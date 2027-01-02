package ai.nuphos.android.mexerica.taskquestions

import ai.nuphos.android.mexerica.MexericaChatSettingsHost
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.BotQuestions
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.chats.BotQuestionCard
import ai.nuphos.android.ui.chats.rememberQuestionConnect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay

/**
 * What this Task's agent waits to hear, read while its chat is on screen as the Task summary reads it, and at
 * once when a turn starts or ends or the summary, which answers the same questions, opens or closes.
 */
@Composable
internal fun rememberTaskQuestions(session: ChatSession, token: String?, allowed: Boolean, summaryOpen: Boolean): OpenQuestions? {
    val questions = remember(session, token) { token?.let { OpenQuestions(OpenQuestions.Api(it, session.teamId)) } }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val reads = allowed && !session.isNew && !session.isBot && session.isOwner
    LaunchedEffect(questions, lifecycle, reads, session.isStreaming, summaryOpen) {
        if (questions == null || !reads) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                questions.refresh { rows -> BotQuestions.open(rows.filter { it.sessionId == session.sessionId }) }
                delay(20_000)
            }
        }
    }
    return questions.takeIf { reads }
}

/** The question card of a Bot's chat, in the chat of the Task that asked. [scope] outlives the row, which leaves as an answer is sent. */
@Composable
internal fun TaskQuestionCard(question: BotQuestion, questions: OpenQuestions, teamId: String, scope: CoroutineScope, allowed: () -> Boolean, onLink: (String) -> Unit) {
    val connect = rememberQuestionConnect(questions, allowed)
    MexericaChatSettingsHost(teamId, allowed) {
        BotQuestionCard(
            question,
            onOpen = {},
            onAnswer = { if (allowed()) questions.answer(question, it, scope) },
            onForm = { if (allowed()) questions.answer(question, it, scope) },
            showsFrom = false,
            onLink = onLink,
            failure = questions.failures[question.id],
            onConnect = { connect(question) },
            onDismiss = { if (allowed()) questions.dismiss(question, null, scope) },
            questions = questions,
            allowed = allowed,
        )
    }
}
