package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.model.ChatMessage
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ResendReceiptTest {
    private val sent = ChatMessage.user("again")
    private val other = ChatMessage.user("again")
    private val reply = ChatMessage.user("done").copy(role = ChatMessage.Role.Assistant)

    @Test fun onlyTheSameAttemptCanConfirmTheResend() {
        assertTrue(ResendReceipt.matches("run", "run", sent.id, sent.id))
        assertFalse(ResendReceipt.matches("run", "other", sent.id, sent.id))
        assertFalse(ResendReceipt.matches("run", "run", other.id, sent.id))
        assertFalse(ResendReceipt.matches(null, "run", null, null))
    }

    @Test fun aStoredAnswerConfirmsItsOwnMessage() {
        assertTrue(ResendReceipt.hasReply(listOf(sent, ChatMessage(), reply, other), sent.id))
    }

    @Test fun emptyOrEarlierAnswersDoNotConfirm() {
        assertFalse(ResendReceipt.hasReply(listOf(reply, sent, ChatMessage()), sent.id))
    }

    @Test fun repeatedWordsAreSeparateMessages() {
        assertFalse(ResendReceipt.hasReply(listOf(sent, other, reply), sent.id))
        assertFalse(ResendReceipt.hasReply(listOf(other, reply), sent.id))
    }
}
