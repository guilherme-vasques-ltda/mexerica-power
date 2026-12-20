package ai.nuphos.android.mexerica.nextprompt

import ai.nuphos.android.data.Http
import ai.nuphos.android.model.AgentConversationDetail
import org.junit.Assert.*
import org.junit.Test

class NextPromptTest {
    @Test fun olderServerCanSuggestButCannotAdvertiseGenerationControl() {
        val detail = Http.json.decodeFromString<AgentConversationDetail>("""{"promptSuggestion":"Review tests"}""")
        assertNull(detail.nextPrompt)
        assertEquals("Review tests", NextPrompt.offer("task", "reply-1", detail.promptSuggestion, detail.nextPrompt)?.text)
    }

    @Test fun ownerAndGuestDecodeDistinctSharedControl() {
        val owner = Http.json.decodeFromString<NextPromptCapability>(
            """{"version":1,"generationEnabled":true,"canManageGeneration":true,"shared":true,"suggestionId":"3"}""",
        )
        val guest = owner.copy(canManageGeneration = false)
        assertTrue(owner.mayChangeGeneration)
        assertFalse(guest.mayChangeGeneration)
        assertFalse(owner.copy(version = 2).mayChangeGeneration)
        assertNull(NextPrompt.offer("task", null, "Check", owner.copy(generationEnabled = false)))
    }

    @Test fun dismissalIsScopedToTheOneReplyAndConversation() {
        val old = NextPrompt.offer("task", "reply-1", "Review tests", null)
        assertNull(NextPrompt.offer("task", "reply-1", "Review tests", null, old))
        assertNotNull(NextPrompt.offer("task", "reply-2", "Review tests", null, old))
        assertNotNull(NextPrompt.offer("other", "reply-1", "Review tests", null, old))
        assertNull(NextPrompt.offer("task", "reply-1", "Review tests", null, shown = false))
    }

    @Test fun nearbyDraftStateAndTextBoundAreRespected() {
        assertTrue(NextPrompt.canInsert("", 0, blocked = false, composing = false))
        assertFalse(NextPrompt.canInsert(" ", 0, blocked = false, composing = false))
        assertFalse(NextPrompt.canInsert("", 1, blocked = false, composing = false))
        assertFalse(NextPrompt.canInsert("", 0, blocked = true, composing = false))
        assertFalse(NextPrompt.canInsert("", 0, blocked = false, composing = true))
        assertNotNull(NextPrompt.offer("task", null, "😀".repeat(1000), null))
        assertNull(NextPrompt.offer("task", null, "😀".repeat(1001), null))
        assertNull(NextPrompt.offer("task", null, " \n ", null))
    }
}
