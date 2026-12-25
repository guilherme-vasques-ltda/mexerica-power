package ai.nuphos.android.mexerica.instructionversions

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the server's versions.mongo.test.ts pins, and one a version behind (MEP-1792). */
class InstructionVersionsTest {
    private val root = "agent/conversations/bot-1/instructions/versions"

    private class Server(val answer: (String, JsonValue?) -> String) {
        val calls = mutableListOf<String>()
        val model = InstructionVersionsModel(InstructionVersionsApi("t1", "bot-1") { method, path, query, body ->
            calls += "$method $path $query" + (body?.let { " $it" } ?: "")
            answer("$method $path", body)
        })
    }

    @Test fun onlyAServerAnnouncingVersionOneShowsThem() = runTest {
        for (body in listOf("{}", """{"instructionVersions":true}""", """{"instructionVersions":2}""", "<html>", null)) {
            val server = Server { _, _ -> body ?: throw AgentChatApi.Conflict.Other("not_found", "", 404) }
            server.model.askOffer()
            assertFalse("$body", server.model.offered)
        }
        val server = Server { _, _ -> """{"catastropheGuard":1,"instructionVersions":1}""" }
        server.model.askOffer()
        assertTrue(server.model.offered)
    }

    @Test fun listsNewestFirstWithWhatThisAppKnows() = runTest {
        val server = Server { _, _ -> """{"items":[{"revision":1,"source":"earlier"},{"revision":3,"source":"a newer way","createdAt":"2026-12-22T10:00:00.000Z"},{"revision":2,"source":"import","createdAt":"2026-12-21T10:00:00.000Z"},{"revision":"x"}]}""" }
        server.model.load()
        val versions = server.model.versions!!
        assertEquals(listOf(3, 2, 1), versions.map { it.revision })
        assertEquals(listOf(null, InstructionSource.Import, InstructionSource.Earlier), versions.map { it.source })
        assertNotNull(versions[0].createdAt)
        assertNull(versions[2].createdAt)
        assertEquals(listOf("GET $root [(teamId, t1)]"), server.calls)
    }

    @Test fun aStrangeAnswerIsAFailureNotAnEmptyList() = runTest {
        val server = Server { _, _ -> "{}" }
        server.model.load()
        assertNull(server.model.versions)
        assertEquals(R.string.mexerica_instruction_versions_load_failed, server.model.problem)
    }

    private fun two(restore: () -> String): Server {
        var reads = 0
        return Server { call, _ ->
            when (call) {
                "GET $root" -> """{"items":[${if (reads++ > 0) """{"revision":3,"source":"bot"},""" else ""}{"revision":2,"source":"person"},{"revision":1,"source":"earlier"}]}"""
                "GET $root/1" -> """{"item":{"revision":1,"source":"earlier","instructions":"Be kind."}}"""
                "GET $root/2" -> """{"item":{"revision":2,"source":"person","instructions":"Be quick."}}"""
                "POST $root/1/restore" -> restore()
                else -> error(call)
            }
        }
    }

    @Test fun restoresOverTheNewestOnScreen() = runTest {
        val server = two { """{"instructions":"Be kind.","revision":3}""" }
        server.model.load()
        assertNull(server.model.restore())
        server.model.open(server.model.versions!!.last())
        assertEquals("Be kind.", server.model.opened?.instructions)
        assertEquals(false, server.model.opened?.same)
        assertEquals("Be kind.", server.model.restore())
        assertEquals("POST $root/1/restore [(teamId, t1)] ${JsonValue.obj("expectedRevision" to JsonValue.Number(2.0))}", server.calls.last())
    }

    @Test fun aChangeMadeElsewhereIsSaidAndTheListReadAgain() = runTest {
        val server = two { throw AgentChatApi.Conflict.Other("conflict", "", 409) }
        server.model.load()
        server.model.open(server.model.versions!!.last())
        assertNull(server.model.restore())
        assertNull(server.model.opened)
        assertEquals(3, server.model.versions!!.first().revision)
        assertEquals(R.string.mexerica_instruction_versions_changed, server.model.problem)
    }

    @Test fun aFailedRestoreKeepsTheVersionOpen() = runTest {
        val server = two { throw AgentChatApi.Conflict.Other("server_error", "", 500) }
        server.model.load()
        server.model.open(server.model.versions!!.last())
        assertNull(server.model.restore())
        assertEquals(1, server.model.opened?.version?.revision)
        assertEquals(R.string.mexerica_instruction_versions_restore_failed, server.model.problem)
        assertFalse(server.model.busy)
    }

    @Test fun onlyAServerThatErasesVersionsOffersIt() = runTest {
        for ((body, deletes) in listOf("{}" to false, """{"instructionVersions":1}""" to false, """{"instructionVersions":1,"instructionVersionDelete":1}""" to true)) {
            val server = Server { _, _ -> body }
            server.model.askOffer()
            assertEquals(body, deletes, server.model.deletes)
        }
    }

    @Test fun anErasedVersionLeavesTheList() = runTest {
        var gone = false
        val server = Server { call, _ ->
            when (call) {
                "GET $root" -> """{"items":[{"revision":2,"source":"person"}${if (gone) "" else """,{"revision":1,"source":"earlier"}"""}]}"""
                "DELETE $root/1" -> """{"deleted":true}""".also { gone = true }
                else -> """{"item":{"revision":1,"source":"earlier","instructions":"Be kind."}}"""
            }
        }
        server.model.load()
        server.model.delete()
        assertFalse("nothing picked erases nothing", gone)
        server.model.open(server.model.versions!!.last())
        server.model.delete()
        assertEquals(listOf("DELETE $root/1 [(teamId, t1)]", "GET $root [(teamId, t1)]"), server.calls.takeLast(2))
        assertNull(server.model.opened)
        assertEquals(listOf(2), server.model.versions!!.map { it.revision })
        assertNull(server.model.problem)
    }

    @Test fun aFailedDeletionKeepsTheVersionOpen() = runTest {
        val server = Server { call, _ ->
            when (call) {
                "GET $root" -> """{"items":[{"revision":2,"source":"person"},{"revision":1,"source":"earlier"}]}"""
                "DELETE $root/1" -> throw AgentChatApi.Conflict.Other("server_error", "", 500)
                else -> """{"item":{"revision":1,"source":"earlier","instructions":"Be kind."}}"""
            }
        }
        server.model.load()
        server.model.open(server.model.versions!!.last())
        server.model.delete()
        assertEquals(1, server.model.opened?.version?.revision)
        assertEquals(R.string.mexerica_instruction_versions_delete_failed, server.model.problem)
        assertFalse(server.model.busy)
    }
}
