package ai.nuphos.android.mexerica.taskquestions

import ai.nuphos.android.model.ChatRow
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.model.TaskQuestionRow
import ai.nuphos.android.model.withTaskQuestions
import ai.nuphos.android.session.BotQuestion
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class TaskQuestionRowsTest {
    private val rows = listOf(ChatRow.Hint("hint", "The build is green.", false), ChatRow.Bottom)
    private fun question(id: String, category: String = "preference") =
        BotQuestion("task", "Release", InputRequest(id, category, "Ship?", listOf("Yes", "No"), "2026-11-03T09:40:00Z"))

    @Test fun anOpenQuestionComesAfterTheMessagesAndBeforeTheEnd() {
        val ask = question("q")
        assertEquals(listOf(rows[0], TaskQuestionRow(ask), ChatRow.Bottom), rows.withTaskQuestions(listOf(ask)))
        assertSame(rows, rows.withTaskQuestions(emptyList()))
    }

    @Test fun whatHasItsOwnCardAtTheCallIsNotAskedTwice() {
        val secret = question("secret", "credential").let { it.copy(request = it.request.copy(secretName = "TOKEN")) }
        val plan = question("plan", "approval").let { it.copy(request = it.request.copy(planId = "7")) }
        assertSame(rows, rows.withTaskQuestions(listOf(secret, plan, question("connect", "integration"))))
    }
}
