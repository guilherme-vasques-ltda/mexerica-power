package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.ui.chat.ApprovalAnswer
import ai.nuphos.android.ui.chat.ToolCallRow
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The card the Agent's Task shows for a waiting call, in the chat with it. */
@Composable
internal fun ChatApprovalCard(approval: ChatApproval, session: ChatSession, approvals: ChatApprovals, scope: CoroutineScope,
                              allowed: () -> Boolean, onOpen: () -> Unit) {
    val part = ChatPart.Tool(approval.toolCallId, approval.toolName, isDynamic = true, state = ChatPart.Tool.State.ApprovalRequested,
        input = approval.call["input"], title = approval.call["title"]?.stringValue,
        approval = ChatPart.Tool.Approval(approval.waitId, explainable = approval.explainable))
    Column(Modifier.testTag("chat-approval:${approval.waitId}"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        ToolCallRow(part, canDecide = true, session = session, onOpen = { onOpen() },
            answer = ApprovalAnswer(approval.planStatus, approval.waitId !in approvals.sending) { answer ->
                if (allowed()) scope.launch { approvals.decide(session.sessionId, approval, answer) }
            })
        approvals.failures[approval.waitId]?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        }
    }
}
