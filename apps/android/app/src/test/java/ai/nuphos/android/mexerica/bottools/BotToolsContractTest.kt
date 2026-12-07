package ai.nuphos.android.mexerica.bottools

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contract (MEP-52, MEP-191): the bot's tools with a server that announces them, and with one a version behind. */
class BotToolsContractTest {
    private val caps = "agent/mexerica-transcription/capabilities"
    private val tools = "agent/mexerica-transcription/bots/b1/tools"
    private val offer = """{"transcription":{"version":1,"media":["audio","video"],"botTools":1},"translation":{"version":1,"maxChars":1000}}"""

    private class Server(val routes: Map<String, (JsonValue?) -> String>) {
        val calls = mutableListOf<String>()
        val api = BotToolsApi { method, path, _, body ->
            calls += "$method $path" + (body?.let { " $it" } ?: "")
            (routes["$method $path"] ?: throw AgentChatApi.Conflict.Other("not_found", "", 404))(body)
        }
    }

    @Test fun olderServerHidesTheCard() = runTest {
        for (answer in listOf("{}", """{"transcription":{"version":1,"media":["audio"]}}""", """{"transcription":{"botTools":2}}""")) {
            val server = Server(mapOf("GET $caps" to { _ -> answer }))
            val model = BotToolsModel(server.api, "b1")
            model.load()
            assertNull(answer, model.tools)
            assertEquals(listOf("GET $caps"), server.calls)
        }
        val gone = BotToolsModel(Server(emptyMap()).api, "b1")
        gone.load()
        assertNull(gone.offer)
    }

    @Test fun notTheOwnerOrTranscriptionOffHidesTheCard() = runTest {
        val model = BotToolsModel(Server(mapOf("GET $caps" to { _ -> offer })).api, "b1")
        model.load()
        assertNull(model.offer)
        assertNull(model.tools)
    }

    @Test fun newServerShowsBothOffAndSavesBothValues() = runTest {
        val server = Server(mapOf(
            "GET $caps" to { _ -> offer },
            "GET $tools" to { _ -> """{"tools":{"transcription":false,"translation":false}}""" },
            "PUT $tools" to { _ -> """{"tools":{"transcription":true,"translation":false}}""" },
        ))
        val model = BotToolsModel(server.api, "b1")
        model.load()
        assertTrue(model.offer!!.translation)
        assertEquals(BotTools(transcription = false, translation = false), model.tools)
        model.save(model.tools!!.copy(transcription = true))
        assertEquals(BotTools(transcription = true, translation = false), model.tools)
        assertEquals("PUT $tools ${JsonValue.obj("transcription" to JsonValue.Bool(true), "translation" to JsonValue.Bool(false))}",
            server.calls.last())
    }

    @Test fun refusedSavePutsTheSwitchBack() = runTest {
        val server = Server(mapOf(
            "GET $caps" to { _ -> """{"transcription":{"version":1,"botTools":1}}""" },
            "GET $tools" to { _ -> """{"tools":{"transcription":true,"translation":false}}""" },
            "PUT $tools" to { _ -> throw AgentChatApi.Conflict.Other("server_error", "", 500) },
        ))
        val model = BotToolsModel(server.api, "b1")
        model.load()
        assertFalse(model.offer!!.translation)
        model.save(BotTools(transcription = false, translation = false))
        assertEquals(BotTools(transcription = true, translation = false), model.tools)
        assertTrue(model.failed)
    }

    @Test fun anIdThatCouldChangeTheRouteIsRefused() = runTest {
        val api = BotToolsApi { _, _, _, _ -> "{}" }
        for (id in listOf("a/b", "..", "a?x=1", "a%2Fb", "a#b", "")) {
            var refused = false
            try { api.tools(id) } catch (e: IllegalArgumentException) { refused = true }
            assertTrue(id, refused)
        }
    }
}
