package ai.nuphos.android.mexerica.botinitiative

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contract (MEP-52, MEP-1769): whether a Bot may write first, with a server that has it and one a version behind. */
class BotInitiativeContractTest {
    private val route = "mexerica-initiative/bots/b1"

    private class Server(val routes: MutableMap<String, (JsonValue?) -> String>) {
        val calls = mutableListOf<String>()
        val model = BotInitiativeModel(BotInitiativeApi { method, path, body ->
            calls += "$method $path" + (body?.let { " $it" } ?: "")
            (routes["$method $path"] ?: throw AgentChatApi.Conflict.Other("not_found", "", 404))(body)
        }, "b1") { "America/Sao_Paulo" }
    }

    /** The body of the server's `presentInitiative` (apps/backend/src/mexerica/bot-initiative/routes.ts). */
    private fun sent(available: Boolean = true, enabled: Boolean = false, turnedOffAt: String = "null") =
        """{"version":1,"available":$available,"enabled":$enabled,"quietStart":1320,"quietEnd":480,"timeZone":null,
            "turnedOffAt":$turnedOffAt,"limits":{"perBot":4,"perPerson":6,"asksPerBot":4,"ignored":3},"decisions":[],"future":1}"""

    @Test fun olderServerOrSomeoneElsesBotHidesTheCard() = runTest {
        val model = Server(mutableMapOf()).model
        model.load()
        assertNull(model.choice)
        assertFalse(model.unread)
    }

    @Test fun turningItOnSendsTheZoneOfThePhone() = runTest {
        val server = Server(mutableMapOf("GET $route" to { _ -> sent() }, "PUT $route" to { _ -> sent(enabled = true) }))
        server.model.load()
        assertEquals(BotInitiative(available = true, enabled = false, quietStart = 1320, quietEnd = 480, gaveUp = false,
            perBot = 4, perPerson = 6, ignored = 3), server.model.choice)
        server.model.set(true)
        assertTrue(server.model.choice!!.enabled)
        assertEquals("PUT $route ${JsonValue.obj("enabled" to JsonValue.Bool(true), "timeZone" to JsonValue.Str("America/Sao_Paulo"))}",
            server.calls.last())
    }

    @Test fun aFailureIsSaidAndNeverReadsAsOff() = runTest {
        for (answer in listOf("{}", """{"available":true,"enabled":"no"}""")) {
            val server = Server(mutableMapOf("GET $route" to { _ -> answer }))
            server.model.load()
            assertNull(answer, server.model.choice)
            assertTrue(answer, server.model.unread)
            server.routes["GET $route"] = { _ -> sent(enabled = true) }
            server.model.load()
            assertTrue(server.model.choice!!.enabled)
            assertFalse(server.model.unread)
        }
    }

    @Test fun aRefusedSavePutsTheSwitchBack() = runTest {
        val server = Server(mutableMapOf(
            "GET $route" to { _ -> sent(enabled = true) },
            "PUT $route" to { _ -> throw AgentChatApi.Conflict.Other("server_error", "", 500) },
        ))
        server.model.load()
        server.model.set(false)
        assertTrue(server.model.choice!!.enabled)
        assertTrue(server.model.failed)
        assertFalse(server.model.busy)
    }

    @Test fun aBotThatGaveUpSaysSo() {
        assertTrue(BotInitiative.parse(JsonValue.parse(sent(turnedOffAt = "\"2026-12-23T10:00:00.000Z\"")))!!.gaveUp)
    }

    @Test fun anAccountBeingDeletedIsReadAndAServerThatDoesNotSayIsReadAsBefore() {
        val said = sent(available = false).replace("\"version\":1", "\"version\":1,\"deletionPending\":true")
        assertTrue(BotInitiative.parse(JsonValue.parse(said))!!.deletionPending)
        assertFalse(BotInitiative.parse(JsonValue.parse(sent(available = false)))!!.deletionPending)
    }

    @Test fun anIdThatCouldChangeTheRouteIsRefused() = runTest {
        val api = BotInitiativeApi { _, _, _ -> sent() }
        for (id in listOf("a/b", "..", "a?x=1", "a%2Fb", "a#b", "")) {
            var refused = false
            try { api.read(id) } catch (e: IllegalArgumentException) { refused = true }
            assertTrue(id, refused)
        }
    }
}
