// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.data

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class InvitationsApiTest {
    private val calls = mutableListOf<String>()
    private fun api(reply: String) = InvitationsApi("token") { method, path, _, _, body ->
        calls += "$method $path ${body?.compact.orEmpty()}".trim()
        reply
    }

    @Test fun pendingKeepsOnlyUnansweredInvitationsWithTheirTeam() = runTest {
        val pending = api("""
            {"invitations":[
              {"id":"a","teamId":"t1","team":{"id":"t1","name":"Pied Piper"},"inviteeEmail":"me@x.dev","role":"VIEWER","invitedAt":"2026-12-01T00:00:00.000Z"},
              {"id":"b","teamId":"t2","inviteeEmail":"me@x.dev","acceptedAt":"2026-12-02T00:00:00.000Z"},
              {"id":"c","teamId":"t3","inviteeEmail":"me@x.dev","rejectedAt":"2026-12-02T00:00:00.000Z"}
            ]}
        """.trimIndent()).pending()
        assertEquals(listOf("GET invitations"), calls)
        assertEquals(listOf("a"), pending.map { it.id })
        assertEquals("Pied Piper", pending.single().teamName)
        assertEquals("VIEWER", pending.single().role)
    }

    @Test fun followsPendingCursorsAndDeduplicatesPageBoundaries() = runTest {
        val pending = InvitationsApi("token") { _, _, _, query, _ ->
            assertTrue("pending" to "true" in query)
            if (query.none { it.first == "cursor" }) """{"invitations":[{"id":"a"}],"nextCursor":"next"}"""
            else {
                assertTrue("cursor" to "next" in query)
                """{"invitations":[{"id":"a"},{"id":"b"}]}"""
            }
        }.pending()
        assertEquals(listOf("a", "b"), pending.map { it.id })
    }

    @Test fun repeatingCursorDoesNotHangOrReturnAnIncompleteList() = runTest {
        try {
            api("""{"invitations":[{"id":"a"}],"nextCursor":"duplicate"}""").pending()
            fail("A repeated cursor must stop pagination")
        } catch (_: NuphosApi.Failure.InvalidResponse) {
            assertEquals(2, calls.size)
        }
    }

    @Test fun anInvitationWithoutARoleReadsAsNoRole() = runTest {
        assertNull(api("""{"invitations":[{"id":"a","teamId":"t1"}]}""").pending().single().role)
    }

    @Test fun anUnreadableReplyIsInvalid() = runTest {
        try {
            api("not json").pending()
            fail("expected InvalidResponse")
        } catch (e: NuphosApi.Failure) {
            assertTrue(e === NuphosApi.Failure.InvalidResponse)
        }
    }

    @Test fun receiptCanConfirmExistingMembership() = runTest {
        assertTrue(api("""{"invitation":{"alreadyMember":true,"role":"VIEWER"}}""").accept("already"))
    }

    @Test fun acceptAndRejectPostToTheInvitation() = runTest {
        val api = api("{}")
        api.accept("507f1f77bcf86cd799439011")
        api.reject("507f1f77bcf86cd799439012")
        assertEquals(listOf("POST invitations/507f1f77bcf86cd799439011/accept", "POST invitations/507f1f77bcf86cd799439012/reject"), calls)
    }

    @Test fun serverCodeReadsTheErrorCode() {
        assertEquals("invitation_not_found", AgentChatApi.conflict(404, """{"error":{"code":"invitation_not_found","message":"x"}}""").serverCode())
        assertNull(IllegalStateException().serverCode())
    }
}
