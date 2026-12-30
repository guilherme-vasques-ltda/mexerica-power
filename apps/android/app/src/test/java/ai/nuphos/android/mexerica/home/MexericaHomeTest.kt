package ai.nuphos.android.mexerica.home

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversation
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

class MexericaHomeTest {
    private fun bot(id: String, title: String = id) = AgentConversation(sessionId = id, title = title, avatar = "a")
    private fun api(respond: (String, String) -> String) = MexericaHomeApi("team1") { method, path, _, _ -> respond(method, path) }

    // Capabilities

    @Test fun capabilitiesPresent() = runTest {
        val caps = api { _, _ -> """{"botSections":1,"automationCalendar":1}""" }.capabilities()
        assertTrue(caps.botSections)
        assertTrue(caps.automationCalendar)
    }

    @Test fun capabilitiesMissingKeyIsOff() = runTest {
        val caps = api { _, _ -> """{"botSections":1}""" }.capabilities()
        assertTrue(caps.botSections)
        assertFalse(caps.automationCalendar)
        assertEquals(MexericaHomeCapabilities.None, MexericaHomeContract.parseCapabilities(JsonValue.parse("{}")))
    }

    @Test fun capabilities404IsAnOldServer() = runTest {
        var asked: String? = null
        val caps = api { _, path -> asked = path; throw AgentChatApi.Conflict.Other("not_found", "Not found", 404) }.capabilities()
        assertEquals("teams/team1/mexerica-home/capabilities", asked)
        assertEquals(MexericaHomeCapabilities.None, caps)
    }

    // Sessions: the 409 merge

    private class FakeSource(var latest: BotSectionsState, val conflicts: Int) : MexericaHomeSource {
        var saves = 0
        val saved = mutableListOf<List<BotSection>>()
        override suspend fun capabilities() = MexericaHomeCapabilities(botSections = true, automationCalendar = false)
        override suspend fun sections() = latest
        override suspend fun saveSections(expectedRevision: Long, sections: List<BotSection>): BotSectionsState {
            saves++
            if (saves <= conflicts) throw SectionsChanged()
            if (expectedRevision != latest.revision) throw SectionsChanged()
            saved += sections
            latest = BotSectionsState(sections, latest.revision + 1)
            return latest
        }
    }

    @Test fun conflictReappliesTheSameChangeOverTheLatestCopy() = runTest {
        val mine = BotSectionsState(listOf(BotSection("loja", "Loja", false, emptyList())), 1)
        val source = FakeSource(mine, conflicts = 0)
        val store = BotSectionsStore(source, this)
        store.load()
        // Another device adds "Pessoal" before this one saves.
        source.latest = BotSectionsState(mine.sections + BotSection("pessoal", "Pessoal", false, listOf("b2")), 2)
        store.change(SectionOp.Move("b1", "loja"))
        advanceUntilIdle()
        assertEquals(listOf("loja", "pessoal"), store.sections.map { it.id })
        assertEquals(listOf("b1"), store.sections.first { it.id == "loja" }.sessionIds)
        assertEquals(listOf("b2"), store.sections.first { it.id == "pessoal" }.sessionIds)
        assertNull(store.feedback)
    }

    @Test fun secondConflictReloadsAndTells() = runTest {
        val source = FakeSource(BotSectionsState(listOf(BotSection("loja", "Loja", false, emptyList())), 1), conflicts = 2)
        val store = BotSectionsStore(source, this)
        store.load()
        store.change(SectionOp.Move("b1", "loja"))
        advanceUntilIdle()
        assertEquals(SectionsFeedback.Reloaded, store.feedback)
        assertEquals(emptyList<String>(), store.sections.first().sessionIds)
    }

    @Test fun conflictFromTheServerIsSectionsChanged() = runTest {
        val api = api { method, _ -> if (method == "PUT") throw AgentChatApi.Conflict.Other("bot_sections_changed", "changed", 409) else "{}" }
        val thrown = runCatching { api.saveSections(1, emptyList()) }.exceptionOrNull()
        assertTrue(thrown is SectionsChanged)
    }

    @Test fun failedSaveRollsBack() = runTest {
        val source = object : MexericaHomeSource {
            override suspend fun capabilities() = MexericaHomeCapabilities.None
            override suspend fun sections() = BotSectionsState(listOf(BotSection("loja", "Loja", false, emptyList())), 1)
            override suspend fun saveSections(expectedRevision: Long, sections: List<BotSection>): BotSectionsState = error("offline")
        }
        val store = BotSectionsStore(source, this)
        store.load()
        store.change(SectionOp.Rename("loja", "Lojas"))
        assertEquals("Lojas", store.sections.first().name)
        advanceUntilIdle()
        assertEquals("Loja", store.sections.first().name)
        assertEquals(SectionsFeedback.Failed, store.feedback)
    }

    @Test fun tooLargeSaveRollsBackWithTheSaveNotice() = runTest {
        val api = api { method, _ ->
            if (method == "PUT") throw AgentChatApi.Conflict.Other(null, "too large", 413)
            """{"sections":[{"id":"loja","name":"Loja","collapsed":false,"sessionIds":["b1"]},{"id":"office","name":"Office","collapsed":false,"sessionIds":[]}],"revision":2}"""
        }
        val store = BotSectionsStore(api, this)
        store.load()
        store.change(SectionOp.Move("b1", "office"))
        assertEquals(listOf("b1"), store.sections.first { it.id == "office" }.sessionIds)
        advanceUntilIdle()
        assertEquals(listOf("b1"), store.sections.first { it.id == "loja" }.sessionIds)
        assertEquals(SectionsFeedback.Failed, store.feedback)
        listOf("values" to "Couldn't save", "values-es" to "No se pudo guardar", "values-pt-rBR" to "Não deu para salvar").forEach { (folder, start) ->
            assertTrue(AppStrings.read(folder).getValue("mexerica_home_save_failed").startsWith(start))
        }
    }

    // Names

    @Test fun nameValidation() {
        val sections = listOf(BotSection("a", "Loja", false, emptyList()))
        assertEquals(SectionNameProblem.Empty, BotSections.validateName("   ", sections))
        assertEquals(SectionNameProblem.Taken, BotSections.validateName(" loja ", sections))
        assertNull(BotSections.validateName("Loja", sections, editingId = "a"))
        assertEquals(SectionNameProblem.TooLong, BotSections.validateName("x".repeat(41), sections))
        assertNull(BotSections.validateName("x".repeat(40), sections))
        val full = (1..50).map { BotSection("s$it", "S$it", false, emptyList()) }
        assertEquals(SectionNameProblem.TooMany, BotSections.validateName("Nova", full))
    }

    // Moving

    @Test fun moveBetweenSessionsKeepsOneSessionPerBot() {
        val sections = listOf(BotSection("loja", "Loja", false, listOf("b1", "b2")), BotSection("pessoal", "Pessoal", false, listOf("b3")))
        val moved = SectionOp.Move("b1", "pessoal", index = 0).apply(sections)
        assertEquals(listOf("b2"), moved[0].sessionIds)
        assertEquals(listOf("b1", "b3"), moved[1].sessionIds)
        val loose = SectionOp.Move("b3", null).apply(moved)
        assertEquals(listOf("b1"), loose[1].sessionIds)
        val rows = listOf(bot("b1"), bot("b2"), bot("b3"))
        assertEquals(null to null, BotSections.locate(rows[2], loose))
        assertEquals("pessoal" to 0, BotSections.locate(rows[0], loose))
        val groups = BotSections.group(rows, loose)
        assertEquals(listOf("b2"), groups[0].rows.map { it.sessionId })
        assertEquals(listOf("b1"), groups[1].rows.map { it.sessionId })
        assertEquals(listOf("b3"), groups[2].rows.map { it.sessionId })
    }

    @Test fun deleteAndRestoreForUndo() {
        val loja = BotSection("loja", "Loja", false, listOf("b1"))
        val sections = listOf(loja, BotSection("p", "P", false, emptyList()))
        val deleted = SectionOp.Delete("loja").apply(sections)
        assertEquals(listOf("p"), deleted.map { it.id })
        assertEquals(sections, SectionOp.Restore(loja, 0).apply(deleted))
    }

    // Safe rule: Session ids only filter the rows the app already has.

    @Test fun sessionIdsOnlyFilterTheReceivedList() {
        val sections = listOf(BotSection("loja", "Loja", false, listOf("unknown", "b1", "gone")))
        val groups = BotSections.group(listOf(bot("b1"), bot("b2")), sections)
        assertEquals(listOf("b1"), groups[0].rows.map { it.sessionId })
        assertEquals(listOf("b2"), groups[1].rows.map { it.sessionId })
        assertEquals(2, groups.sumOf { it.rows.size })
    }

    @Test fun overlongSessionIdsAreDropped() {
        val long = "x".repeat(65)
        val parsed = MexericaHomeContract.parseSections(JsonValue.parse(
            """{"sections":[{"id":"loja","name":" Loja ","collapsed":true,"sessionIds":["b1","$long","b1"]},{"id":"bad id!","name":"X","sessionIds":[]}],"revision":3,"updatedAt":null}"""))!!
        assertEquals(3L, parsed.revision)
        assertEquals(listOf(BotSection("loja", "Loja", true, listOf("b1"))), parsed.sections)
        val body = MexericaHomeContract.encodeSections(3, listOf(BotSection("loja", "Loja", false, listOf("b1", long))))
        assertEquals(1, body["sections"]?.arrayValue?.first()?.get("sessionIds")?.arrayValue?.size)
        assertEquals(3.0, body["expectedRevision"]?.numberValue)
    }

    // Search

    @Test fun searchIgnoresAccentsAndCase() {
        assertEquals(0..7, SearchText.match("Conteúdo", "CONTEUDO"))
        assertEquals(6..9, SearchText.match("Bling Pedidos", "pédi"))
        assertTrue(SearchText.matches("acao", null, "Ação rápida"))
        assertFalse(SearchText.matches("loja", "Pedidos", null))
        assertNull(SearchText.match("Pedidos", "  "))
    }

    @Test fun addingTheSearchQuestionKeepsTheDraftAndDoesNotDuplicateTheQuestion() {
        val question = "Find this for me: Aurora"
        assertEquals(question, SearchText.addingBergaQuestion("", question))
        assertEquals("My draft  \n$question", SearchText.addingBergaQuestion("My draft  ", question))
        assertEquals("My draft\n$question", SearchText.addingBergaQuestion("My draft\n", question))
        assertEquals("My draft\n$question\nAnother line", SearchText.addingBergaQuestion("My draft\n$question\nAnother line", question))
    }

    @Test fun recentSearchesStayUniqueAndShort() {
        var list = emptyList<String>()
        (1..10).forEach { list = RecentSearches.remember(list, "q$it") }
        list = RecentSearches.remember(list, "Pédido")
        list = RecentSearches.remember(list, "pedido")
        assertEquals(RecentSearches.LIMIT, list.size)
        assertEquals("pedido", list.first())
        assertEquals(1, list.count { SearchText.normalize(it) == "pedido" })
    }

    // Agenda

    @Test fun monthGridStartsOnTheLocaleFirstDay() {
        val weeks = AgendaCalendar.monthGrid(YearMonth.of(2026, 12), DayOfWeek.SUNDAY)
        assertEquals(5, weeks.size)
        assertEquals(LocalDate.of(2026, 11, 29), weeks.first().first())
        assertEquals(LocalDate.of(2027, 1, 2), weeks.last().last())
        assertTrue(weeks.all { it.size == 7 })
        val monday = AgendaCalendar.monthGrid(YearMonth.of(2026, 2), DayOfWeek.MONDAY)
        assertEquals(LocalDate.of(2026, 1, 26), monday.first().first())
        assertEquals(DayOfWeek.SUNDAY, monday.last().last().dayOfWeek)
    }

    @Test fun windowIsAtMost45DaysInTheDeviceZone() {
        val zone = ZoneId.of("America/Sao_Paulo")
        val (from, to) = AgendaCalendar.window(YearMonth.of(2026, 12), zone)
        assertEquals(Instant.parse("2026-11-24T03:00:00Z"), from)
        assertTrue(to.isAfter(from))
        assertTrue(java.time.Duration.between(from, to).toDays() <= AgendaCalendar.MAX_DAYS)
        val (f2, t2) = AgendaCalendar.window(YearMonth.of(2026, 2), zone)
        assertEquals(Instant.parse("2026-01-25T03:00:00Z"), f2)
        assertEquals(Instant.parse("2026-03-08T03:00:00Z"), t2)
    }

    @Test fun runsGroupByLocalDayAndNextThree() {
        val zone = ZoneId.of("America/Sao_Paulo")
        val runs = listOf(
            CalendarRun("a", Instant.parse("2026-12-12T02:30:00Z"), RunState.Past),
            CalendarRun("a", Instant.parse("2026-12-11T11:00:00Z"), RunState.Past),
            CalendarRun("a", Instant.parse("2026-12-12T11:00:00Z"), RunState.Upcoming),
            CalendarRun("a", Instant.parse("2026-12-13T11:00:00Z"), RunState.Upcoming),
            CalendarRun("a", Instant.parse("2026-12-14T11:00:00Z"), RunState.Upcoming),
            CalendarRun("a", Instant.parse("2026-12-15T11:00:00Z"), RunState.Upcoming),
            CalendarRun("b", Instant.parse("2026-12-12T12:00:00Z"), RunState.Upcoming),
        )
        val days = AgendaCalendar.runsByDay(runs, zone)
        assertEquals(2, days[LocalDate.of(2026, 12, 11)]?.size)
        assertEquals(Instant.parse("2026-12-11T11:00:00Z"), days[LocalDate.of(2026, 12, 11)]?.first()?.at)
        val now = Instant.parse("2026-12-12T03:00:00Z")
        assertEquals(listOf("2026-12-12T11:00:00Z", "2026-12-13T11:00:00Z", "2026-12-14T11:00:00Z").map(Instant::parse),
            AgendaCalendar.next(runs, "a", now))
        assertEquals(0.5f, AgendaCalendar.nowFraction(LocalDate.of(2026, 12, 11), Instant.parse("2026-12-11T15:00:00Z"), zone)!!, 0.001f)
        assertNull(AgendaCalendar.nowFraction(LocalDate.of(2026, 12, 12), Instant.parse("2026-12-11T15:00:00Z"), zone))
    }

    @Test fun runStatesParseAndUnknownRowsAreSkipped() {
        val parsed = MexericaHomeContract.parseRuns(JsonValue.parse("""{"truncated":true,
            "automations":[{"id":"a","name":"Resumo","enabled":true,"canManage":false,"targetSessionId":null}],
            "runs":[{"automationId":"a","at":"2026-12-11T11:00:00Z","state":"past"},{"automationId":"a","at":"2026-12-10T11:00:00Z","state":"missed"},
                    {"automationId":"a","at":"bad","state":"past"},{"automationId":"a","at":"2026-12-12T11:00:00Z","state":"weird"}]}"""))
        assertTrue(parsed.truncated)
        assertEquals(listOf(RunState.Missed, RunState.Past), parsed.runs.map { it.state })
        assertNull(parsed.automations.single().targetSessionId)
    }
}
