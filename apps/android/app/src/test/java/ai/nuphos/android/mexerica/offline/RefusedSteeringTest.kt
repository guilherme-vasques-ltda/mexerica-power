package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import org.junit.Assert.*
import org.junit.Test

class RefusedSteeringTest {
    private val account = OfflineAccount("ana", "token")
    private val initial = Kept("ana", "team", OfflineSupport(sendOnce = true))
    private fun message(id: String) = KeptSend(id, "team", "chat", "same", JsonValue.Null, 100L)
    private val batch = listOf(message("a"), message("b"))

    @Test fun onlyAnExplicitRefusalMayEnterTheQueue() {
        val code = "runtime_steering_unavailable"
        assertTrue(refusedSteering(AgentChatApi.Conflict.Other(code, "", 409)))
        for (status in listOf(403, 408, 500)) assertFalse(refusedSteering(AgentChatApi.Conflict.Other(code, "", status)))
        assertFalse(refusedSteering(AgentChatApi.Conflict.Other("message_queued", "", 409)))
        assertFalse(refusedSteering(java.io.IOException()))
    }

    @Test fun equalTextsKeepDistinctIdsAndFollowEarlierSends() {
        val before = initial.copy(sends = listOf(message("first")))
        val after = before.appendRefused("token", account, batch)
        assertEquals(listOf("first", "a", "b"), after.sends.map { it.id })
        assertThrows(IllegalArgumentException::class.java) { after.appendRefused("token", account, batch) }
    }

    @Test fun changingIdentityOrTeamDoesNotKeepTheText() {
        for (active in listOf(null, OfflineAccount("other", "token"), OfflineAccount("ana", "new"))) {
            assertThrows(IllegalArgumentException::class.java) { initial.appendRefused("token", active, batch) }
        }
        for (changed in listOf(initial.copy(team = "other"), initial.copy(team = null), initial.copy(support = OfflineSupport()))) {
            assertThrows(IllegalArgumentException::class.java) { changed.appendRefused("token", account, batch) }
        }
    }

    @Test fun noPartialSaveWhenFullOrDestinationsDiffer() {
        val before = initial.copy(sends = (1..19).map { message(it.toString()) })
        assertThrows(IllegalArgumentException::class.java) { before.appendRefused("token", account, batch) }
        assertEquals(19, before.sends.size)
        assertEquals(20, before.appendRefused("token", account, batch.take(1)).sends.size)
        for (other in listOf(message("c").copy(sessionId = "other"), message("c").copy(teamId = "other"), message("a"))) {
            assertThrows(IllegalArgumentException::class.java) { initial.appendRefused("token", account, batch + other) }
        }
    }
}
