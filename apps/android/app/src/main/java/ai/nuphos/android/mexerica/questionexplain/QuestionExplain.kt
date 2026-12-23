package ai.nuphos.android.mexerica.questionexplain

import ai.nuphos.android.R
import ai.nuphos.android.session.BotQuestion
import ai.nuphos.android.session.OpenQuestions
import ai.nuphos.android.ui.components.MarkdownText
import ai.nuphos.android.ui.theme.IosText
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

private const val WAIT_MS = 4_000L

/**
 * "I don't understand" under what the Bot wrote, apart from the answers so it is never tapped for one,
 * then what it brings (MEP-1740). Draws nothing when the server cannot explain the question.
 */
@Composable
internal fun QuestionExplain(question: BotQuestion, questions: OpenQuestions?, allowed: () -> Boolean, modifier: Modifier = Modifier,
                             onLink: ((String) -> Unit)? = null) {
    val explain = question.request.explain ?: return
    if (questions == null) return
    val scope = rememberCoroutineScope()
    // Not every card is under a list that reads itself again: while one is on its way, this one does.
    if (explain.pending) LaunchedEffect(question.id) { while (true) { delay(WAIT_MS); questions.refresh() } }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        explain.text?.let { text ->
            Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(9.dp))
                .padding(horizontal = 12.dp, vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("question-explanation"),
                verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.mexerica_question_explain_title), style = IosText.footnote, fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                MarkdownText(text, onLink = onLink, compact = true, bodyStyle = IosText.subheadline.copy(color = MaterialTheme.colorScheme.onSurface))
            }
        }
        val note = when {
            explain.pending -> R.string.mexerica_question_explain_pending
            explain.failed -> R.string.mexerica_question_explain_failed
            else -> null
        }
        if (note != null) Text(stringResource(note), Modifier.padding(vertical = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }
            .testTag("question-explain-note"), style = IosText.footnote, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (explain.askable) Row(
            Modifier.heightIn(min = 48.dp).clickable(role = Role.Button) { if (allowed()) questions.explain(question, scope) }
                .testTag("question-explain"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(painterResource(R.drawable.mexerica_lucide_circle_help), null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(stringResource(R.string.mexerica_question_explain_ask), style = IosText.subheadline, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        // The button's place is kept while it is away, so what stands below never moves up under a finger.
        else Spacer(Modifier.height(48.dp))
    }
}
