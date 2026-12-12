package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.AgentChatApi
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Test

/** Emoji reactions show only when the server announces them; an older server leaves the app as it was. */
class MexericaReactionsTest {
    private val calls = mutableListOf<String>()
    private var now = 0L

    private fun store(answer: (String, String) -> String) = MexericaReactionsStore(
        http = { method, path, _, query, body -> calls += "$method $path ${query.joinToString { "${it.first}=${it.second}" }} ${body?.compact.orEmpty()}".trim(); answer(method, path) },
        clock = { now })

    @Test fun missingOrStrangeCapabilitiesAreOff() {
        for (body in listOf(null, "", "not json", "[]", "null", "{}", """{"reactions":"yes"}""", """{"botReactionsSetting":1}""", """{"error":{"code":"not_found"}}""")) {
            assertEquals(body, MexericaReactionCapabilities.OFF, MexericaReactionCapabilities.decode(body))
        }
    }

    @Test fun announcedCapabilitiesAreRead() {
        assertEquals(MexericaReactionCapabilities(reactions = true), MexericaReactionCapabilities.decode("""{"reactions":true}"""))
        assertEquals(MexericaReactionCapabilities(true, true),
            MexericaReactionCapabilities.decode("""{"reactions":true,"botReactionsSetting":true,"new":true}"""))
    }

    @Test fun a404FromAnOlderServerIsOffAndKeptForFiveMinutes() = runTest {
        var status = 404
        val s = store { _, _ -> if (status == 404) throw AgentChatApi.conflict(404, """{"error":{"code":"not_found","message":"Not found"}}""") else """{"reactions":true,"botReactionsSetting":true}""" }
        s.refresh("token", "team")
        assertEquals(MexericaReactionCapabilities.OFF, s.capabilities("token"))
        status = 200
        s.refresh("token", "team")
        assertEquals(1, calls.size)
        assertEquals("GET agent/mexerica-reactions/capabilities teamId=team", calls[0])
        now += MexericaReactionsStore.TTL_MILLIS + 1
        s.refresh("token", "team")
        assertEquals(MexericaReactionCapabilities(true, true), s.capabilities("token"))
        assertEquals(MexericaReactionCapabilities.OFF, s.capabilities(null))
    }

    @Test fun aFailedReadIsOffAndAskedAgain() = runTest {
        var fail = true
        val s = store { _, _ -> if (fail) throw java.io.IOException("offline") else """{"reactions":true}""" }
        s.refresh("token", "team")
        assertFalse(s.capabilities("token").reactions)
        fail = false
        s.refresh("token", "team")
        assertTrue(s.capabilities("token").reactions)
    }


    @Test fun readsThePreference() {
        assertFalse(MexericaBotReactions.decode("""{"botReactions":false}"""))
        assertTrue(MexericaBotReactions.decode("""{"botReactions":true}"""))
        assertTrue(MexericaBotReactions.decode("{}"))
        assertTrue(MexericaBotReactions.decode("""{"botReactions":"false"}"""))
        assertTrue(MexericaBotReactions.decode("oops"))
        assertTrue(MexericaBotReactions.decode(null))
    }

    @Test fun aPreferenceTheServerDoesNotGiveIsNoSwitch() = runTest {
        for (failure in listOf(
            AgentChatApi.conflict(403, """{"error":{"code":"session_required","message":"Sign in"}}"""),
            AgentChatApi.conflict(404, """{"error":{"code":"not_found","message":"No"}}"""),
            java.io.IOException("offline"),
        )) assertNull(store { _, _ -> throw failure }.botReactionsOrNull("token"))
        assertEquals(false, store { _, _ -> """{"botReactions":false}""" }.botReactionsOrNull("token"))
        assertEquals(true, store { _, _ -> """{"botReactions":true}""" }.botReactionsOrNull("token"))
    }

    @Test fun savesThePreference() = runTest {
        val s = store { _, _ -> """{"botReactions":false}""" }
        assertFalse(s.setBotReactions("token", false))
        assertEquals("""PUT agent/mexerica-reactions/preference  {"botReactions":false}""", calls.single())
    }
}
