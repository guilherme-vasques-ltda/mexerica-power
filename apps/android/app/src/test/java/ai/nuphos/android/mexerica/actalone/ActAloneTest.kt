package ai.nuphos.android.mexerica.actalone

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-1707: what was done without asking and its undo, by the routes and shapes Desktop uses. */
class ActAloneTest {
    private data class Call(val method: String, val path: String, val body: JsonValue?, val query: List<Pair<String, String>>)

    private val id = "0b7c1b9e-6f0a-4c1e-9d55-0f6f2f9f1a11"
    private fun json(text: String) = JsonValue.parse(text)!!
    private val acted = """"acted":{"id":"$id","teamId":"t1"}"""
    private val renamed = """{"ok":true,"acted":{"id":"$id","teamId":"t1","kind":"rename","title":"Viagem","changes":[{"field":"name","from":"Nova conversa","to":"Viagem"}]}}"""

    private fun tool(name: String, output: JsonValue?, state: ChatPart.Tool.State = ChatPart.Tool.State.OutputAvailable, callId: String = "c1") =
        ChatPart.Tool(callId, name, isDynamic = true, state = state, output = output)

    private fun api(calls: MutableList<Call> = mutableListOf(), answer: (Call) -> String) =
        ActAloneApi("t/1") { method, path, body, query -> Call(method, path, body, query).also(calls::add).let(answer) }

    private fun refused(status: Int) = AgentChatApi.Conflict.Other("code", "", status)

    @Test fun aSavedContactIsReadFromEveryShapeTheResultArrivesIn() {
        val saved = """{"updated":{"area":"people","title":" Ana Souza ","changes":[{"field":"contact","from":"1111","to":"2222"}],$acted}}"""
        val shapes = listOf(
            json(saved),
            JsonValue.Str(saved),
            JsonValue.obj("structuredContent" to json(saved)),
            JsonValue.obj("content" to JsonValue.Arr(listOf(JsonValue.obj("type" to JsonValue.Str("text"), "text" to JsonValue.Str(saved))))),
        )
        for (shape in shapes) {
            val item = ActAloneContract.acted(tool("mcp__nuphos__personal_person_update", shape))!!
            assertEquals(AloneKind.Person, item.kind)
            assertEquals("Ana Souza", item.title)
            assertEquals(listOf(AloneChange("contact", "1111", "2222")), item.changes)
            assertEquals(id to "t1", item.id to item.teamId)
            assertFalse(item.created)
        }
    }

    @Test fun aNewNameAndANewFaceAreOneLineEach() {
        assertEquals(AloneKind.Rename, ActAloneContract.acted(tool("rename_conversation", json(renamed)))?.kind)
        val face = renamed.replace("\"rename\"", "\"bot_face\"")
        assertEquals(AloneKind.BotFace, ActAloneContract.acted(tool("mexerica_settings_propose", json(face)))?.kind)
    }

    @Test fun anEditedTaskCarriesItsUndo() {
        val edited = """{"edited":{"area":"tasks","title":"Aluguel","changes":[{"field":"priority","from":"none","to":"high"}],$acted}}"""
        val item = ActAloneContract.acted(tool("mcp__nuphos__personal_task_update", json(edited)))!!
        assertEquals(AloneKind.Task, item.kind)
        assertEquals("Aluguel", item.title)
        assertEquals(listOf(AloneChange("priority", "none", "high")), item.changes)
        assertFalse(item.created)
        assertNull(ActAloneContract.acted(tool("personal_task_update", json("""{"edited":{"title":"Aluguel"}}"""))))
        assertNull(ActAloneContract.acted(tool("personal_task_create", json(edited))))
    }

    @Test fun myTasksHasItsSwitchOnlyWhereTheServerKnowsIt() {
        assertFalse(AloneKind.Task in ActAloneContract.settings(json("""{"off":false,"ask":[]}""")).kinds)
        val kinds = ActAloneContract.settings(json("""{"off":false,"ask":["task"],"kinds":["note","task","later_kind"]}"""))
        assertEquals(listOf(AloneKind.Note, AloneKind.Task), kinds.kinds)
        assertEquals(setOf(AloneKind.Task), kinds.ask)
    }

    @Test fun aTaskDateIsSaidAsADateAndKeepsItsHour() {
        assertTrue(dueText("2026-12-28 09:00").let { it.endsWith(", 09:00") && it.contains("28") && !it.contains("2026-12-28") })
        assertEquals("", dueText(""))
        assertEquals("later", dueText("later"))
    }

    @Test fun whatAskedFailedOrIsNotOnRecordStaysAPlainStep() {
        assertNull(ActAloneContract.acted(tool("rename_conversation", json(renamed), ChatPart.Tool.State.OutputError)))
        assertNull(ActAloneContract.acted(tool("rename_conversation", json(renamed), ChatPart.Tool.State.ApprovalRequested)))
        assertNull(ActAloneContract.acted(tool("other_rename_conversation_x", json(renamed))))
        assertNull(ActAloneContract.acted(tool("rename_conversation", json("""{"ok":true}"""))))
        assertNull(ActAloneContract.acted(tool("rename_conversation", json(renamed.replace(id, "../../x")))))
        assertNull(ActAloneContract.acted(tool("rename_conversation", json(renamed.replace("\"rename\"", "\"delete\"")))))
        assertNull(ActAloneContract.acted(tool("personal_note_update", json("""{"updated":{"title":"Compras"}}"""))))
        assertNull(ActAloneContract.acted(tool("personal_note_update", json("""{"proposed":{"title":"Compras",$acted}}"""))))
    }

    @Test fun theLineStaysOutOfTheRunAndOfTheFoldedWork() {
        val read = { call: String -> tool("Read", json("{}"), callId = call) }
        val message = ChatMessage(id = "a1", role = ChatMessage.Role.Assistant, parts = listOf(
            read("r1"), read("r2"), tool("rename_conversation", json(renamed), callId = "done"), read("r3"), ChatPart.Text(text = "Pronto.")))
        val rows = ChatRow.rows(listOf(message))
        assertTrue(rows.any { it is ChatRow.Work })
        assertTrue(rows.any { it is ChatRow.Tool && it.part.toolCallId == "done" })
    }

    @Test fun onlyAServerThatAnnouncesItShowsTheChoices() = runTest {
        assertTrue(ActAloneContract.offered(json("""{"berga":1,"actAlone":1}""")))
        for (old in listOf("""{"berga":1,"history":1}""", """{"actAlone":true}""", "{}")) {
            val calls = mutableListOf<Call>()
            val model = AloneSettingsModel(api(calls) { old })
            model.load()
            assertFalse(model.offered)
            assertEquals(1, calls.size)
        }
    }

    @Test fun aChoiceChangesOnlyOnceTheServerConfirms() = runTest {
        val calls = mutableListOf<Call>()
        var fails = false
        val model = AloneSettingsModel(api(calls) { call ->
            when {
                call.path.endsWith("capabilities") -> """{"actAlone":1}"""
                call.method == "GET" -> """{"off":false,"ask":["note","later_kind"]}"""
                fails -> throw IOException("offline")
                call.body?.get("off") != null -> """{"off":true,"ask":["note"]}"""
                else -> """{"off":false,"ask":["note","rename"]}"""
            }
        })
        model.load()
        assertEquals(AloneSettings(false, setOf(AloneKind.Note)), model.settings)
        model.askFirst(AloneKind.Rename, true)
        assertEquals(json("""{"kind":"rename","ask":true}"""), calls.last().body)
        assertEquals(setOf(AloneKind.Note, AloneKind.Rename), model.settings?.ask)
        fails = true
        model.turnOff(true)
        assertTrue(model.saveFailed)
        assertFalse(model.settings!!.off)
        fails = false
        model.turnOff(true)
        assertEquals("PUT" to "teams/t%2F1/berga/alone", calls.last().let { it.method to it.path })
        assertTrue(model.settings!!.off)
        assertFalse(model.saveFailed || model.saving)
    }

    @Test fun undoingAsksTheServerAndThenOffersToAskFirst() = runTest {
        val calls = mutableListOf<Call>()
        val undo = UndoModel(id, AloneKind.Note, api(calls) { call ->
            when (call.method) { "GET" -> """{"state":"done"}"""; "POST" -> """{"state":"undone"}"""; else -> """{"off":false,"ask":["note"]}""" }
        })
        assertFalse(undo.undo())
        undo.load()
        assertEquals(UndoModel.Phase.Done, undo.phase)
        assertNull(undo.asking)
        assertTrue(undo.undo())
        assertEquals("POST" to "teams/t%2F1/berga/actions/$id/undo", calls.last().let { it.method to it.path })
        assertEquals(JsonValue.obj(), calls.last().body)
        assertEquals(UndoModel.Phase.Undone, undo.phase)
        undo.askFirst()
        assertEquals(UndoModel.Asking.Saved, undo.asking)
        assertFalse(undo.undo())
    }

    @Test fun eachWayAnUndoEndsIsToldApart() = runTest {
        suspend fun after(error: Exception?): UndoModel {
            val undo = UndoModel(id, AloneKind.Note, api { if (error != null) throw error else "{}" }).apply { offer() }
            assertEquals(error == null, undo.undo())
            return undo
        }
        assertEquals(UndoModel.Phase.Changed, after(refused(409)).phase)
        assertEquals(UndoModel.Phase.Gone, after(refused(404)).phase)
        assertEquals(UndoModel.Phase.Failed, after(refused(503)).phase)
        assertEquals(UndoModel.Phase.Failed, after(IOException("offline")).phase)
        assertEquals(UndoModel.Phase.Undone, after(null).phase)
    }

    @Test fun reopeningTheAppReadsTheUndoBackAndATeammateSeesNoButton() = runTest {
        val undone = UndoModel(id, AloneKind.Note, api { """{"state":"undone"}""" })
        undone.load()
        assertEquals(UndoModel.Phase.Undone, undone.phase)
        assertNull(undone.asking)
        val someoneElse = UndoModel(id, AloneKind.Note, api { throw refused(404) })
        someoneElse.load()
        assertEquals(UndoModel.Phase.Gone, someoneElse.phase)
        val offline = UndoModel(id, AloneKind.Note, api { throw IOException() })
        offline.load()
        assertEquals(UndoModel.Phase.Loading, offline.phase)
    }

    @Test fun theListPagesThroughThirtyDaysAndKeepsWhatItHasWhenAPageFails() = runTest {
        val calls = mutableListOf<Call>()
        fun row(n: Int, more: String) = """{"id":"change:$n","at":"2026-12-22T15:0$n:00.000Z","kind":"change","outcome":"done","title":"Item $n","subject":"note"$more}"""
        var fails = false
        val model = AloneChangesModel(api(calls) { call ->
            if (fails) throw IOException("offline")
            if (call.query.none { it.first == "cursor" })
                """{"entries":[${row(1, ""","undoId":"$id","botId":"berga"""")},{"id":"x","kind":"reply","at":"2026-12-22T15:00:00Z"}],"nextCursor":"next","unavailable":[]}"""
            else """{"entries":[${row(1, "")},${row(2, "")}],"nextCursor":null,"unavailable":[]}"""
        }) { Instant.parse("2026-12-22T18:00:00.123456Z") }
        model.load()
        assertEquals(listOf("since" to "2026-11-22T18:00:00.123Z", "kind" to "change"), calls.single().query)
        assertEquals(listOf("change:1"), model.entries?.map { it.id })
        assertEquals(id, model.entries?.single()?.undoId)
        assertTrue(model.hasMore)
        fails = true
        model.load()
        assertTrue(model.failed)
        assertEquals(1, model.entries?.size)
        fails = false
        model.load()
        assertEquals(listOf("change:1", "change:2"), model.entries?.map { it.id })
        assertFalse(model.hasMore || model.failed)
    }

    @Test fun anUnreadableRecordIsAFailureAndNeverAnEmptyList() = runTest {
        for (answer in listOf("""{"entries":[],"unavailable":["change"]}""", "{}", "")) {
            val model = AloneChangesModel(api { answer })
            model.load()
            assertTrue(model.failed)
            assertNull(model.entries)
        }
    }
}
