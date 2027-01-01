package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.voice.appendDictation
import org.junit.Assert.*
import org.junit.Test

class AnswerTargetTest {
    @Test fun onlyOrdinaryQuestionsTakeAudio() {
        val request = InputRequest(id = "q", category = "preference")
        assertTrue(canDictateAnswer(request))
        assertTrue(canDictateAnswer(InputRequest(id = "legacy")))
        for (category in listOf("credential", "risk", "approval", "integration", "unknown"))
            assertFalse(canDictateAnswer(request.copy(category = category, options = listOf("Other"))))
        assertFalse(canDictateAnswer(request.copy(planId = "plan")))
        assertFalse(canDictateAnswer(request.copy(secretName = "secret")))
        assertFalse(canDictateAnswer(request.copy(fields = emptyList())))
        assertFalse(canDictateAnswer(request.copy(providers = emptyList())))
        assertFalse(canDictateAnswer(request.copy(credentials = emptyList())))
    }

    @Test fun onlyOneResultCanChangeTheSelectedDraft() {
        val target = AnswerTarget()
        val fields = mutableListOf("A", "B")
        target.select(1) { fields[1] = appendDictation(fields[1], it) }
        assertEquals(1, target.index)
        assertFalse(target.write(" "))
        assertTrue(target.write(" words "))
        assertFalse(target.write("late"))
        assertNull(target.index)
        assertEquals(listOf("A", "B words"), fields)
    }

    @Test fun leavingTheFieldDropsLateResults() {
        val target = AnswerTarget()
        target.select(0) { fail("The field is gone") }
        target.clear()
        assertFalse(target.write("late"))
    }
}
