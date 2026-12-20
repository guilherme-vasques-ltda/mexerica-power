package ai.nuphos.android.mexerica.tasks

import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TaskCompletionApiTest {
    @Test fun legacyAccountLeavesAllTaskRequestsDisabled() = runTest {
        var reads = 0
        val send: TaskCompletionSend = { method, path, _, query, _ ->
            assertEquals("GET", method)
            assertEquals("auth/me", path)
            assertEquals(listOf("taskCompletion" to "true"), query)
            reads++
            """{"name":"Member"}"""
        }
        assertFalse(TaskCompletionApi.setEnabled("fixture", true, send).supported)
        assertNull(TaskCompletionApi.lifecycle("fixture", "team", "task", TaskCompletionAction.Never, send))
        assertNull(TaskCompletionApi.conversations("fixture", "team", "mine", TaskCompletionApi.Filter.ACTIVE, send = send))
        assertEquals(3, reads)
    }

    @Test fun disabledPreferenceStillAllowsARecognizedTaskAction() = runTest {
        val methods = mutableListOf<String>()
        val send: TaskCompletionSend = { method, path, _, query, body ->
            methods.add(method)
            if (path == "auth/me") {
                """{"automaticTaskCompletion":false}"""
            } else {
                assertEquals("agent/conversations/task/lifecycle", path)
                assertEquals(listOf("teamId" to "team", "taskCompletion" to "true"), query)
                assertEquals(JsonValue.obj("automaticCompletion" to JsonValue.Str("never")), body)
                """{"lifecycle":{"automaticCompletion":{"completedAt":null,"never":true}}}"""
            }
        }
        val lifecycle = TaskCompletionApi.lifecycle("fixture", "team", "task", TaskCompletionAction.Never, send)
        assertTrue(lifecycle?.automaticCompletion?.never == true)
        assertEquals(listOf("GET", "PUT"), methods)
    }
}
