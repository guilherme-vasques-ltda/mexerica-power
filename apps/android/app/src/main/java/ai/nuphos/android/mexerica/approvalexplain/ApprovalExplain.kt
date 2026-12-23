package ai.nuphos.android.mexerica.approvalexplain

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A waiting action in plain words, and whether it can be asked for again. It never decides the action. */
data class ApprovalExplanation(val text: String, val more: Boolean)

/** No connected AI can write it, so asking again does not help. */
class NoExplainModel : Exception()

object ApprovalExplainApi {
    /** An AI writes it: the server gives it a minute. */
    private const val TIMEOUT_SECONDS = 75L

    /** `POST …/tool-approvals/:waitId/explain`: the action in plain words. It approves and denies nothing. */
    suspend fun ask(token: String, teamId: String, sessionId: String, approvalId: String, locale: String): ApprovalExplanation {
        val reply = try {
            AgentChatApi.send("POST",
                "agent/conversations/${android.net.Uri.encode(sessionId)}/tool-approvals/${android.net.Uri.encode(approvalId.removePrefix("openab:"))}/explain",
                token, query = listOf("teamId" to teamId, "locale" to locale), body = JsonValue.Obj(emptyMap()), timeoutSeconds = TIMEOUT_SECONDS)
        } catch (e: AgentChatApi.Conflict.Other) {
            throw if (e.code == "approval_explain_no_model") NoExplainModel() else e
        }
        val json = JsonValue.parse(reply)
        return ApprovalExplanation(json?.get("text")?.stringValue ?: error("No explanation"), json["more"]?.boolValue == true)
    }
}

/**
 * "I don't understand" above Deny and Approve, apart from them so it is never tapped for one, then what
 * it brings (MEP-1830). The card keeps both choices, whatever comes back.
 */
@Composable
internal fun ApprovalExplain(approvalId: String, onAsk: suspend (locale: String) -> ApprovalExplanation) {
    var shown by remember(approvalId) { mutableStateOf<ApprovalExplanation?>(null) }
    var pending by remember(approvalId) { mutableStateOf(false) }
    var problem by remember(approvalId) { mutableStateOf<Int?>(null) }
    val scope = rememberCoroutineScope()
    val locale = LocalConfiguration.current.locales[0].toLanguageTag()
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    fun ask() {
        if (pending) return
        pending = true
        problem = null
        scope.launch {
            try {
                shown = onAsk(locale)
            } catch (e: CancellationException) {
                throw e
            } catch (_: NoExplainModel) {
                problem = R.string.mexerica_approval_explain_no_model
            } catch (_: Exception) {
                problem = R.string.mexerica_question_explain_failed
            } finally {
                pending = false
            }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        shown?.let {
            Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(9.dp))
                .padding(horizontal = 12.dp, vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite }.testTag("approval-explanation"),
                verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.mexerica_question_explain_title), style = IosText.footnote, fontWeight = FontWeight.Medium, color = muted)
                Text(it.text, style = IosText.subheadline, color = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(R.string.mexerica_approval_explain_note), style = IosText.footnote, color = muted)
            }
        }
        val note = if (pending) R.string.mexerica_approval_explain_pending else problem
        if (note != null) Text(stringResource(note), Modifier.padding(vertical = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }
            .testTag("approval-explain-note"), style = IosText.footnote, color = muted)
        if (!pending && shown?.more != false && problem != R.string.mexerica_approval_explain_no_model) Row(
            Modifier.heightIn(min = 48.dp).clickable(role = Role.Button) { ask() }.testTag("approval-explain"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(painterResource(R.drawable.mexerica_lucide_circle_help), null, Modifier.size(16.dp), tint = muted)
            Text(stringResource(R.string.mexerica_question_explain_ask), style = IosText.subheadline, color = muted)
        }
        // The button's place is kept while it is away, so what stands below never moves up under a finger.
        else Spacer(Modifier.height(48.dp))
    }
}
