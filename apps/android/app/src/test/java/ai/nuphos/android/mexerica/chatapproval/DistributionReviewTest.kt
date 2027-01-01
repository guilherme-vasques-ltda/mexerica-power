package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatPart
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DistributionReviewTest {
    private val english = "Review requests before sending. This only approves assigning the work."
    private val portuguese = "Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho."

    @Test fun theLastRequestStaysVisibleInLiveAndReopenedApprovals() {
        for (header in listOf(english, portuguese)) {
            val line = "$header\n\n1. Writer\n" + "draft ".repeat(600) + "\n\n2. Editor\nAfter 1\nReview the last paragraph"
            val part = ChatPart.Tool("nuphos-wait", "berga_delegate", true, ChatPart.Tool.State.ApprovalRequested,
                input = JsonValue.Obj(mapOf("command" to JsonValue.Str(line), "title" to JsonValue.Str(line))),
                approval = ChatPart.Tool.Approval("openab:nuphos-wait"))
            assertEquals(line, part.distributionReview)
            val reopened = part.copy(input = null, title = line, toolName = "vault_get", approval = ChatPart.Tool.Approval("nuphos-wait"))
            assertEquals(line, reopened.distributionReview)
            assertEquals(line, reopened.copy(toolName = line).distributionReview)
            assertNull(reopened.copy(state = ChatPart.Tool.State.OutputAvailable).distributionReview)
        }
    }

    @Test fun unrelatedCallsAndMismatchedCommandsKeepTheirNormalDisplay() {
        val part = ChatPart.Tool("nuphos-wait", "vault_get", true, ChatPart.Tool.State.ApprovalRequested,
            approval = ChatPart.Tool.Approval("nuphos-wait"), title = "$english\n\n1. Writer")
        assertNull(part.copy(toolName = "terminal").distributionReview)
        assertNull(part.copy(title = "Read a secure input").distributionReview)
        assertNull(part.copy(input = JsonValue.Obj(mapOf("command" to JsonValue.Str("pwd")))).distributionReview)
        assertNull(part.copy(approval = ChatPart.Tool.Approval("nuphos-other")).distributionReview)
    }
}
