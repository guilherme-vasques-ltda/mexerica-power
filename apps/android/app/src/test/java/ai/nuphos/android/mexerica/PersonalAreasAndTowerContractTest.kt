package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.berga.BergaAction
import ai.nuphos.android.mexerica.berga.BergaApi
import ai.nuphos.android.mexerica.berga.BergaContract
import ai.nuphos.android.mexerica.berga.BergaRequest
import ai.nuphos.android.mexerica.berga.BergaSource
import ai.nuphos.android.mexerica.berga.BergaState
import ai.nuphos.android.mexerica.berga.BergaWaiting
import ai.nuphos.android.mexerica.notes.NotesApi
import ai.nuphos.android.mexerica.notes.NotesError
import ai.nuphos.android.mexerica.notes.NotesLimits
import ai.nuphos.android.mexerica.people.PeopleApi
import ai.nuphos.android.mexerica.people.PeopleCapabilities
import ai.nuphos.android.mexerica.people.PeopleError
import ai.nuphos.android.mexerica.people.PeopleLimits
import ai.nuphos.android.mexerica.people.HistoryDraft
import ai.nuphos.android.mexerica.people.PersonDate
import ai.nuphos.android.mexerica.people.PersonLogEntry
import ai.nuphos.android.mexerica.people.PersonRoutine
import ai.nuphos.android.mexerica.people.PersonalPerson
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PersonalAreasAndTowerContractTest {
    private val opIdPattern = Regex("^\\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")

    @Test
    fun lostRepliesPreserveTheHistoryCommandAndReconcileChangedWrites() = runTest {
        val bodies = mutableListOf<String>()
        val caps = PeopleCapabilities(null, true, true)
        val person = PersonalPerson("p1", 1, "Contato")
        val draft = HistoryDraft("Primeiro encontro")
        val api = PeopleApi("team", "user") { _, _, body, _ ->
            bodies += body.toString()
            if (bodies.size == 1) error("timeout")
            "{}"
        }
        assertTrue(runCatching { api.addHistory(person, draft, caps) }.exceptionOrNull() is PeopleError.Failed)
        api.addHistory(person, draft, caps)
        assertEquals(bodies.first(), bodies.last())
        val edited = NotesApi("team", "user") { _, _, _, _ ->
            throw AgentChatApi.Conflict.Other("personal_notes_duplicate", "Changed", 409)
        }
        assertTrue(runCatching { edited.create("n1", "op", "B", "", "", false, false) }.exceptionOrNull() is NotesError.Conflict)
        val removed = PeopleApi("team", "user") { _, _, _, _ ->
            throw AgentChatApi.Conflict.Other("not_found", "Removed", 404)
        }
        assertTrue(runCatching { removed.edit(person, "op", "B", "", "", "", caps) }.exceptionOrNull() is PeopleError.Conflict)
    }

    @Test
    fun notesLimitsRejectOversizedInputWithoutTruncating() {
        assertEquals(NotesLimits.Problem.Empty, NotesLimits.validate("   ", "  ", ""))
        assertEquals(NotesLimits.Problem.TitleTooLong(201), NotesLimits.validate("a".repeat(201), "ok", ""))
        assertEquals(NotesLimits.Problem.CategoryTooLong(41), NotesLimits.validate("ok", "ok", "c".repeat(41)))
        assertEquals(NotesLimits.Problem.BodyTooLong(100_001), NotesLimits.validate("ok", "b".repeat(100_001), ""))
        assertNull(NotesLimits.validate("a".repeat(200), "b".repeat(100_000), "c".repeat(40)))
    }

    @Test
    fun peopleLimitsRejectOversizedInputWithoutTruncating() {
        assertEquals(PeopleLimits.Problem.EmptyName, PeopleLimits.validatePerson("  ", "", "", ""))
        assertEquals(PeopleLimits.Problem.NameTooLong(121), PeopleLimits.validatePerson("a".repeat(121), "", "", ""))
        assertEquals(PeopleLimits.Problem.RelationTooLong(61), PeopleLimits.validatePerson("Ana", "r".repeat(61), "", ""))
        assertEquals(PeopleLimits.Problem.ContactTooLong(201), PeopleLimits.validatePerson("Ana", "", "c".repeat(201), ""))
        assertEquals(PeopleLimits.Problem.NotesTooLong(4001), PeopleLimits.validatePerson("Ana", "", "", "n".repeat(4001)))
        assertNull(PeopleLimits.validatePerson("a".repeat(120), "r".repeat(60), "c".repeat(200), "n".repeat(4000)))

        assertEquals(PeopleLimits.Problem.EmptyHistory, PeopleLimits.validateHistory("   "))
        assertEquals(PeopleLimits.Problem.HistoryTooLong(401), PeopleLimits.validateHistory("h".repeat(401)))
        assertNull(PeopleLimits.validateHistory("h".repeat(400)))
    }

    @Test
    fun peopleEditPayloadEmitsExplicitNullsAndHonorsOptionalKeys() {
        val api = PeopleApi("team-1", "user-1") { _, _, _, _ -> "{}" }
        val existing = PersonalPerson(
            id = "11111111-1111-4111-8111-111111111111",
            rev = 2,
            name = "Ana",
            relation = "Cliente",
            notes = "Observação",
            contact = "ana@example.com",
            dates = listOf(PersonDate("22222222-2222-4222-8222-222222222222", "Aniversário", 5, 14, year = null)),
            routines = listOf(PersonRoutine("33333333-3333-4333-8333-333333333333", "Ligar", "month", 1, "2026-01-01", lastDone = null, paused = false)),
            log = listOf(PersonLogEntry("44444444-4444-4444-8444-444444444444", "2026-12-20T10:00:00Z", "Falou hoje", sessionId = null)),
        )
        val opId = PeopleApi.newOpId()
        assertTrue(opIdPattern.matches(opId))

        val withExtras = api.encodeEdit(existing, opId, "Ana", "Cliente", "ana@example.com", "Observação", PeopleCapabilities(null, extras = true, history = true))
        val fields = withExtras["fields"] as JsonValue.Obj
        assertEquals(JsonValue.Null, fields["dates"]?.get(0)?.get("year"))
        assertEquals(JsonValue.Null, fields["routines"]?.get(0)?.get("lastDone"))
        assertFalse((fields["log"]?.get(0) as JsonValue.Obj).value.containsKey("sessionId"))
        assertEquals("ana@example.com", fields["contact"]?.stringValue)

        val withoutExtras = api.encodeEdit(existing, opId, "Ana", "Cliente", "ana@example.com", "Observação", PeopleCapabilities(null, extras = false, history = false))
        val bareFields = withoutExtras["fields"] as JsonValue.Obj
        assertFalse(bareFields.value.containsKey("contact"))
        assertFalse(bareFields.value.containsKey("log"))
    }

    @Test
    fun notesApiDistinguishesUnavailableFromServerFailureAndKeepsOpId() = runTest {
        val sentHeaders = mutableListOf<Map<String, String>>()
        val sentBodies = mutableListOf<JsonValue?>()
        val api404 = NotesApi("t1", "u1") { _, _, _, h ->
            sentHeaders += h
            throw AgentChatApi.Conflict.Other("not_found", "Not found", 404)
        }
        val err404 = runCatching { api404.capability() }.exceptionOrNull()
        assertTrue(err404 is NotesError.Unavailable)
        assertEquals("u1", sentHeaders.single()["X-Mexerica-Expected-User"])

        val api500 = NotesApi("t1", "u1") { _, _, _, _ ->
            throw AgentChatApi.Conflict.Other("internal", "Boom", 500)
        }
        val err500 = runCatching { api500.capability() }.exceptionOrNull()
        assertTrue(err500 is NotesError.Failed)

        val stableId = NotesApi.newId()
        val stableOpId = NotesApi.newOpId()
        assertTrue(opIdPattern.matches(stableOpId))
        val apiCreate = NotesApi("t1", "u1") { _, _, body, _ ->
            sentBodies += body
            "{}"
        }
        apiCreate.create(stableId, stableOpId, "Título", "Texto", "", false, extras = false)
        assertEquals(stableId, sentBodies.single()?.get("id")?.stringValue)
        assertEquals(stableOpId, sentBodies.single()?.get("opId")?.stringValue)

        val apiConflict = NotesApi("t1", "u1") { _, _, _, _ ->
            throw AgentChatApi.Conflict.Other("personal_notes_conflict", "Changed", 409)
        }
        assertTrue(runCatching { apiConflict.create(stableId, stableOpId, "T", "B", "", false, false) }.exceptionOrNull() is NotesError.Conflict)

        val apiGone = NotesApi("t1", "u1") { _, _, _, _ ->
            throw AgentChatApi.Conflict.Other("personal_notes_gone", "Gone", 409)
        }
        assertTrue(runCatching { apiGone.create(stableId, stableOpId, "T", "B", "", false, false) }.exceptionOrNull() is NotesError.Gone)
    }

    @Test
    fun peopleApiDistinguishesUnavailableFromServerFailureAndConflict() = runTest {
        val api404 = PeopleApi("t1", "u1") { _, _, _, _ -> throw AgentChatApi.Conflict.Other("not_found", "Not found", 404) }
        assertTrue(runCatching { api404.capability() }.exceptionOrNull() is PeopleError.Unavailable)

        val api503 = PeopleApi("t1", "u1") { _, _, _, _ -> throw AgentChatApi.Conflict.Other("unavailable", "Down", 503) }
        assertTrue(runCatching { api503.capability() }.exceptionOrNull() is PeopleError.Failed)

        val api409 = PeopleApi("t1", "u1") { _, _, _, _ -> throw AgentChatApi.Conflict.Other("personal_people_conflict", "Conflict", 409) }
        assertTrue(
            runCatching {
                api409.create(PeopleApi.newId(), PeopleApi.newOpId(), "Ana", "", "", "", PeopleCapabilities(null, false, false))
            }.exceptionOrNull() is PeopleError.Conflict,
        )
    }

    @Test
    fun towerRetriesCapabilityAndReachesLaterTasksWithoutDuplicatingRequests() = runTest {
        var offline = true
        val state = BergaState(BergaApi("team") { method, path, _, query ->
            assertEquals("GET", method)
            if (offline) error("offline")
            when {
                path.endsWith("/capabilities") -> """{"berga":1}"""
                query.isEmpty() -> """{"items":[],"nextCursor":"c+2"}"""
                else -> {
                    assertEquals(listOf("cursor" to "c+2"), query)
                    """{"items":[{"sessionId":"t2","status":"attention"}],"nextCursor":null}"""
                }
            }
        })
        state.refresh()
        assertTrue(state.lastReadFailed)
        offline = false
        state.refresh()
        assertTrue(state.waiting.hasMore)
        offline = true
        state.loadMore()
        assertTrue(state.lastReadFailed)
        assertTrue(state.waiting.hasMore)
        offline = false
        state.loadMore()
        assertEquals("t2", state.waiting.attention.single().sessionId)
        assertFalse(state.waiting.hasMore)
        assertFalse(state.lastReadFailed)
    }

    @Test
    fun towerParsesNextCursorAndTracksReadFailureInsteadOfAllClear() = runTest {
        val paged = BergaContract.parseTower(JsonValue.parse("""{"items":[],"proposals":[],"requests":[],"nextCursor":"c2"}"""))
        assertTrue(paged.hasMore)
        val single = BergaContract.parseTower(JsonValue.parse("""{"items":[],"proposals":[],"requests":[],"nextCursor":null}"""))
        assertFalse(single.hasMore)

        var failReads = true
        val state = BergaState(object : BergaSource {
            override suspend fun supported() = true
            override suspend fun waiting(cursor: String?): BergaWaiting {
                if (failReads) throw IllegalStateException("timeout")
                return BergaWaiting.None
            }
            override suspend fun change(request: BergaRequest, action: BergaAction) = true
            override suspend fun openChat(locale: String) = "s1"
            override suspend fun answer(proposalId: String, accept: Boolean) = null
        })
        state.refresh()
        assertTrue(state.enabled)
        assertTrue(state.lastReadFailed)
        assertFalse(state.waiting.hasContent)

        failReads = false
        state.refresh()
        assertFalse(state.lastReadFailed)
    }
}
