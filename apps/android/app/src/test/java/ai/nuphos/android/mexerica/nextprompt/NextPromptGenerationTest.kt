package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class NextPromptGenerationTest {
    private val owner = NextPromptCapability(1, generationEnabled = true, canManageGeneration = true, shared = true, suggestionId = "3")

    @Test fun ownerTurnsGenerationOffOnlyThroughTheConfirmedRoute() = runBlocking {
        var seen: List<Any?>? = null
        val done = updateNextPromptGeneration("synthetic", "team", "task-1", owner, false) { method, path, token, query, body ->
            seen = listOf(method, path, token, query, body)
            """{"version":1,"generationEnabled":false}"""
        }
        assertTrue(done)
        assertEquals(
            listOf("PUT", "agent/conversations/task-1/next-prompt", "synthetic", listOf("teamId" to "team"),
                JsonValue.Obj(mapOf("generationEnabled" to JsonValue.Bool(false)))),
            seen,
        )
    }

    @Test fun guestOlderServerAndUnknownVersionNeverReachTheServer() = runBlocking {
        for (capability in listOf(null, owner.copy(canManageGeneration = false), owner.copy(version = 0), owner.copy(version = 2))) {
            assertFalse(updateNextPromptGeneration("synthetic", "team", "task-1", capability, false) { _, _, _, _, _ -> fail("Sent"); "" })
        }
    }

    @Test fun aRejectedOrStaleReplyIsAFailureAndNeverAConfirmation() {
        for (reply in listOf("{}", "nope", """{"version":1,"generationEnabled":true}""", """{"version":2,"generationEnabled":false}""")) {
            assertThrows(reply, NuphosApi.Failure.InvalidResponse::class.java) {
                runBlocking { updateNextPromptGeneration("synthetic", "team", "task-1", owner, false) { _, _, _, _, _ -> reply } }
            }
        }
        assertThrows(IllegalStateException::class.java) {
            runBlocking { updateNextPromptGeneration("synthetic", "team", "task-1", owner, false) { _, _, _, _, _ -> throw IllegalStateException("403") } }
        }
    }
}
