package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.toElement
import ai.nuphos.android.mexerica.notes.NotesApi
import ai.nuphos.android.mexerica.notes.NotesError
import ai.nuphos.android.mexerica.notes.PersonalNote
import ai.nuphos.android.mexerica.people.PeopleApi
import ai.nuphos.android.mexerica.people.PeopleCapabilities
import ai.nuphos.android.mexerica.people.PeopleError
import ai.nuphos.android.mexerica.people.PersonLogEntry
import ai.nuphos.android.mexerica.people.PersonalPerson
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A save whose answer is lost, against a server as strict as the real one: a revision per write, and a request id that answers for one text only. */
class PersonalSaveTest {
    private class Server(private val area: String) {
        var row: MutableMap<String, JsonValue>? = null
        var lost = false
        var down = false
        val writes = mutableListOf<String>()
        private val requests = mutableMapOf<String, JsonValue>()
        private val rev get() = row!!["rev"]!!.numberValue!!.toInt()

        fun put(id: String, rev: Int, fields: JsonValue) {
            row = (fields as JsonValue.Obj).value.toMutableMap().also { it["id"] = JsonValue.Str(id); it["rev"] = JsonValue.Number(rev.toDouble()) }
        }

        fun answer(path: String, body: JsonValue?): String {
            if (down) error("offline")
            if (path.endsWith("/snapshot")) return """{"revision":9,"people":[${row?.let { JsonValue.Obj(it).toElement() } ?: ""}]}"""
            if (!path.endsWith("/apply")) return row?.let { JsonValue.Obj(it).toElement().toString() } ?: refuse("gone")
            val opId = body!!["opId"]!!.stringValue!!
            requests[opId]?.let { return if (it == body) "{}" else refuse("duplicate") }
            val base = body["baseRev"]?.numberValue?.toInt()
            if (if (base == null) row != null else base != rev) refuse("conflict")
            requests[opId] = body
            put(body["id"]!!.stringValue!!, (base ?: 0) + 1, body["fields"]!!)
            writes += (body["fields"]!!["body"] ?: body["fields"]!!["notes"])!!.stringValue!!
            if (lost) error("timeout")
            return "{}"
        }

        private fun refuse(why: String): Nothing = throw AgentChatApi.Conflict.Other("personal_${area}_$why", why, 409)
    }

    private val notes = Server("notes")
    private val notesApi = NotesApi("t", "u") { _, path, body, _ -> notes.answer(path, body) }
    private val opened = PersonalNote("n", 1, "Plan", "", "")

    private suspend fun save(body: String, current: PersonalNote? = opened) = notesApi.save(current, "n", "Plan", body, "", false, true)
    private suspend fun loses(body: String, current: PersonalNote? = opened) {
        notes.lost = true
        assertTrue(runCatching { save(body, current) }.exceptionOrNull() is NotesError.Failed)
        notes.lost = false
    }
    private fun fields(body: String) = (notesApi.encodeEdit(opened, "x", "Plan", body, "", false, true))["fields"]!!

    @Test fun newerTextFollowsASaveWhoseAnswerWasLost() = runTest {
        notes.put("n", 1, fields(""))
        loses("A")
        assertNull(save("AB"))
        assertEquals(listOf("A", "AB"), notes.writes)
    }

    @Test fun theSameTextIsNotWrittenTwice() = runTest {
        notes.put("n", 1, fields(""))
        loses("A")
        assertNull(save("A"))
        assertEquals(listOf("A"), notes.writes)
    }

    @Test fun aNewNoteIsMadeOnce() = runTest {
        loses("A", null)
        assertNull(save("AB", null))
        assertEquals(listOf("A", "AB"), notes.writes)
    }

    @Test fun aSaveThatNeverArrivedIsNotSentBeforeTheNewerText() = runTest {
        notes.put("n", 1, fields(""))
        notes.down = true
        assertTrue(runCatching { save("A") }.isFailure)
        notes.down = false
        assertNull(save("AB"))
        assertEquals(listOf("AB"), notes.writes)
    }

    @Test fun aRealChangeElsewhereIsStillAConflictAndNothingIsWritten() = runTest {
        notes.put("n", 1, fields(""))
        loses("A")
        notes.put("n", 3, fields("from the computer"))
        assertEquals("from the computer", save("AB")?.body)
        assertEquals(listOf("A"), notes.writes)
    }

    @Test fun theTextAfterTwoLostAnswersFollowsThem() = runTest {
        notes.put("n", 1, fields(""))
        loses("A")
        loses("AB")
        assertNull(save("ABC"))
        assertEquals(listOf("A", "AB", "ABC"), notes.writes)
    }

    /** The computer went on from the lost text, this phone opened that version, and the computer put the older text back. */
    @Test fun aTextPutBackElsewhereAfterANewerOneWasReadIsAConflict() = runTest {
        notes.put("n", 1, fields(""))
        loses("A")
        notes.put("n", 4, fields("A"))
        assertEquals(4, save("AB", opened.copy(rev = 3, body = "from the computer"))?.rev)
        assertEquals(listOf("A"), notes.writes)
    }

    @Test fun aContactFollowsTheSameRule() = runTest {
        val people = Server("people")
        val caps = PeopleCapabilities(null, extras = true, history = true)
        val api = PeopleApi("t", "u") { _, path, body, _ -> people.answer(path, body) }
        val ana = PersonalPerson("p", 1, "Ana")
        suspend fun save(notes: String) = api.save(ana, "p", "Ana", "", "", notes, caps)
        fun fields(notes: String) = api.encodeEdit(ana, "x", "Ana", "", "", notes, caps)["fields"]!!
        people.put("p", 1, fields(""))
        people.lost = true
        assertTrue(runCatching { save("A") }.exceptionOrNull() is PeopleError.Failed)
        people.lost = false
        save("AB")
        assertEquals(listOf("A", "AB"), people.writes)
        people.put("p", 7, fields("from the computer"))
        assertTrue(runCatching { save("ABC") }.exceptionOrNull() is PeopleError.Conflict)
        assertEquals(listOf("A", "AB"), people.writes)
        // Only the relation changed there: what this phone would send over it is not what it sent before.
        people.put("p", 1, fields(""))
        people.lost = true
        assertTrue(runCatching { save("ABC") }.isFailure)
        people.lost = false
        people.put("p", 3, api.encodeEdit(ana, "x", "Ana", "Client", "", "ABC", caps)["fields"]!!)
        assertTrue(runCatching { save("ABCD") }.exceptionOrNull() is PeopleError.Conflict)
        assertEquals(listOf("A", "AB", "ABC"), people.writes)
    }

    private val people = Server("people")
    private val peopleCaps = PeopleCapabilities(null, extras = true, history = true)
    private val peopleApi = PeopleApi("t", "u") { _, path, body, _ -> people.answer(path, body) }
    private fun contact(vararg lines: String, relation: String = "") = peopleApi.encodeEdit(
        PersonalPerson("p", 1, "Ana", log = lines.map { PersonLogEntry("l$it", "2026-12-01T10:00:00Z", it, null) }), "x", "Ana", relation, "", "", peopleCaps)["fields"]!!
    private val texts get() = people.row!!["log"]!!.arrayValue!!.map { it["text"]!!.stringValue!! }
    /** The contact as this phone last read it. */
    private lateinit var read: PersonalPerson
    private suspend fun open(vararg lines: String) { people.put("p", 1, contact(*lines)); reload() }
    private suspend fun reload() { read = peopleApi.snapshot().single() }
    private suspend fun add(text: String) { peopleApi.addHistory(read, text, peopleCaps); reload() }
    private suspend fun losesLine(text: String) {
        people.lost = true
        assertTrue(runCatching { add(text) }.exceptionOrNull() is PeopleError.Failed)
        people.lost = false
    }

    @Test fun aLineAfterALostAnswerIsThereOnce() = runTest {
        open()
        losesLine("A")
        add(" A ")
        assertEquals(listOf("A"), texts)
        open()
        losesLine("A")
        add("AB")
        assertEquals("newer text takes the line's place", listOf("AB"), texts)
        open()
        losesLine("A")
        losesLine("AB")
        add("AB")
        assertEquals("so does the text after two lost answers", listOf("AB"), texts)
        open()
        people.down = true
        assertTrue(runCatching { add("A") }.isFailure)
        people.down = false
        add("AB")
        assertEquals("one that never arrived is not sent first", listOf("AB"), texts)
    }

    @Test fun aLineAlreadyOnThePageStays() = runTest {
        open()
        losesLine("A")
        reload()
        add("A")
        assertEquals(listOf("A"), texts)
        open()
        losesLine("A")
        reload()
        add("C")
        assertEquals(listOf("A", "C"), texts)
        // The second text never arrived, and the first is on the page: a third is a line of its own.
        open()
        losesLine("A")
        people.down = true
        assertTrue(runCatching { add("AB") }.isFailure)
        people.down = false
        reload()
        add("C")
        assertEquals(listOf("A", "C"), texts)
    }

    @Test fun aLineKeepsWhatChangedElsewhere() = runTest {
        open("1")
        people.put("p", 2, contact("1", "2", relation = "Client"))
        add("new")
        assertEquals(listOf("1", "2", "new"), texts)
        assertEquals("Client", people.row!!["relation"]!!.stringValue)
        val sent = people.writes.size
        people.row = null
        assertTrue("a contact removed elsewhere is not brought back", runCatching { add("newer") }.exceptionOrNull() is PeopleError.Conflict)
        assertEquals(sent, people.writes.size)
    }
}
