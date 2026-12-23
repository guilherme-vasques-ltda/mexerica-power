package ai.nuphos.android.mexerica.berga.notices

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import java.util.Locale
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-322: Berga's notices on the phone, by the route and the fields Desktop uses. */
class BergaNoticesTest {
    private val sent = mutableListOf<String?>()
    private var reply: () -> String = { FULL }
    private val model = BergaNoticesModel { method, body ->
        assertEquals(if (body == null) "GET" else "PUT", method)
        sent += body?.toString()
        reply()
    }

    private fun refused(status: Int, code: String? = null): () -> String = { throw AgentChatApi.Conflict.Other(code, "no", status) }
    private fun last() = sent.last()
    private fun body(vararg pairs: Pair<String, JsonValue>) = JsonValue.obj(*pairs).toString()
    private fun str(value: String) = JsonValue.Str(value)

    @Test fun everyRequestSaysTheLanguageAndTheClock() {
        assertEquals(listOf("lang" to "pt-BR", "clock" to "24h"), BergaNoticesModel.view(Locale.forLanguageTag("pt-BR"), true))
        assertEquals(listOf("lang" to "zh-Hant", "clock" to "12h"), BergaNoticesModel.view(Locale.forLanguageTag("zh-TW"), false))
    }

    @Test fun readsWhatItKnowsAndDropsTheRest() {
        val notices = BergaNotices.parse(JsonValue.parse(FULL))
        assertEquals(listOf("s.m.n1", "digest.d", "s.a.n1"), notices.items.map { it.id })
        assertTrue(notices.items.first().urgent)
        assertEquals(listOf(NoticeAnswer.Earlier, NoticeAnswer.Never), notices.items.last().answers)
        assertEquals(listOf("mail:1:a"), notices.learned?.map { it.id })
        assertEquals(listOf("s.k.n1"), notices.told("digest.d"))
        assertNull(notices.told("s.a.n1"))
    }

    @Test fun anOlderServerTakesNoAnswersAndIsNeverSentTheNewFields() = runTest {
        reply = { OLD }
        model.refresh()
        val notices = requireNotNull(model.notices)
        assertNull(notices.learned)
        assertTrue(notices.items.all { it.answers.isEmpty() })
        model.answer(notices.items[0], NoticeAnswer.Never)
        assertEquals(1, sent.size)
        model.dismiss(notices.items[0])
        assertEquals(body("dismissId" to str("digest.d")), last())
    }

    @Test fun aServerWithoutTheRouteHidesTheSection() = runTest {
        reply = refused(404)
        model.refresh()
        assertNull(model.notices)
        assertFalse(model.loadFailed)
        reply = { throw java.io.IOException("offline") }
        model.refresh()
        assertTrue(model.loadFailed)
    }

    @Test fun eachChangeIsOneWriteAndTheSummarySaysWhatItTold() = runTest {
        model.refresh()
        val (_, digest, mail) = requireNotNull(model.notices).items
        val told = "told" to JsonValue.arr(str("s.k.n1"))
        model.answer(mail, NoticeAnswer.Never)
        assertEquals(body("answer" to JsonValue.obj("id" to str("s.a.n1"), "answer" to str("never"))), last())
        model.dismiss(digest)
        assertEquals(body("dismissId" to str("digest.d"), told), last())
        model.opened(digest)
        assertEquals(body("openedId" to str("digest.d"), told), last())
        val before = sent.size
        model.opened(mail)
        assertEquals(before, sent.size)
    }

    @Test fun aNewRuleIsOfferedToUndo() = runTest {
        model.refresh()
        reply = { FULL.replace("\"learned\"", "\"ruleCreated\":\"mail:1:a\",\"learned\"") }
        model.answer(requireNotNull(model.notices).items.last(), NoticeAnswer.Never)
        val rule = requireNotNull(model.created)
        reply = { OLD }
        model.undo(rule)
        assertEquals(body("undoRule" to str("mail:1:a")), last())
        assertNull(model.created)
    }

    @Test fun aRefusalKeepsTheNoticeAndSaysWhy() = runTest {
        model.refresh()
        val mail = requireNotNull(model.notices).items.last()
        reply = refused(500)
        model.answer(mail, NoticeAnswer.Never)
        assertEquals(BergaNoticesModel.Failure.Save, model.failure)
        assertNotNull(model.notices?.items?.firstOrNull { it.id == mail.id })
        reply = refused(409, "berga_rules_full")
        model.answer(mail, NoticeAnswer.Never)
        assertEquals(BergaNoticesModel.Failure.RulesFull, model.failure)
        assertFalse(model.saving)
    }

    @Test fun aNoticeThatAlreadyLeftIsReadAgain() = runTest {
        model.refresh()
        val mail = requireNotNull(model.notices).items.last()
        var first = true
        reply = { if (first) { first = false; refused(404)() } else OLD }
        model.answer(mail, NoticeAnswer.Never)
        assertNull(last())
        assertNull(model.failure)
        assertEquals(listOf("digest.d"), model.notices?.items?.map { it.id })
    }

    @Test fun theSummaryCanStayDailyAndGoBack() = runTest {
        reply = { SLOWING }
        model.refresh()
        assertTrue(requireNotNull(model.notices).items.single().offersDaily)
        reply = { DAILY }
        model.keepDaily(true)
        assertEquals(body("preferences" to JsonValue.obj("keepDaily" to JsonValue.Bool(true))), last())
        assertEquals(SummaryPace(daily = true, everyDays = 1), model.notices?.pace)
        assertFalse(requireNotNull(model.notices).items.single().offersDaily)
        reply = { BETWEEN }
        model.keepDaily(false)
        assertEquals(body("preferences" to JsonValue.obj("keepDaily" to JsonValue.Bool(false))), last())
        assertEquals(SummaryPace(daily = false, everyDays = 4), model.notices?.pace)
    }

    @Test fun noDailyChoiceOnAnOlderServerOrWithTheSummaryOff() {
        assertNull(BergaNotices.parse(JsonValue.parse(FULL)).pace)
        assertNull(BergaNotices.parse(JsonValue.parse(BETWEEN.replace("\"digest\":true", "\"digest\":false"))).pace)
    }

    internal companion object {
        /** One more ignored and the summary slows down; then the same summary with the choice made. */
        const val SLOWING = """{"items":[{"id":"digest.d","title":"Resumo dos Trabalhos","detail":"Prontos: 1 · Se você não abrir este resumo, o próximo chega em 2 dias.","at":"2026-12-11T09:00:00.000Z","sessionId":"s9","keepDaily":true}],
          "learned":[],"preferences":{"digest":true,"keepDaily":false},"cadence":{"everyDays":1,"ignored":1}}"""
        const val DAILY = """{"items":[{"id":"digest.d","title":"Resumo dos Trabalhos","detail":"Prontos: 1","at":"2026-12-11T09:00:00.000Z","sessionId":"s9"}],
          "learned":[],"preferences":{"digest":true,"keepDaily":true},"cadence":{"everyDays":1,"ignored":0}}"""
        /** A day without a summary, at the slower pace. */
        const val BETWEEN = """{"items":[],"learned":[],"preferences":{"digest":true,"keepDaily":false},"cadence":{"everyDays":4,"ignored":3}}"""
        const val OLD = """{"items":[{"id":"digest.d","title":"Resumo do dia","detail":"2 tarefas","at":"2026-12-11T09:00:00.000Z"}]}"""
        const val FULL = """{"items":[
            {"id":"digest.d","title":"Resumo do dia","detail":"2 tarefas prontas e 1 aviso guardado.","at":"2026-12-11T09:00:00.000Z","sessionId":"s9"},
            {"id":"s.a.n1","title":"2 e-mails novos em “Boletins”","at":"2026-12-11T09:10:00.000Z","answers":["never","maybe","earlier"]},
            {"title":"sem id"},
            {"id":"s.m.n1","title":"Reunião “Equipe” começa em 4 minutos","at":"2026-12-11T09:20:00.000Z","urgent":true,"answers":["earlier","never"]}],
          "later":[{"id":"s.k.n1","title":"1 e-mail novo em “Notas fiscais”","at":"2026-12-11T08:00:00.000Z","answers":["earlier","later","never"]}],
          "learned":[
            {"id":"mail:1:a","kind":"mail","name":"Notas fiscais","answer":"later","silenced":1},
            {"id":"x","kind":"decisions","answer":"never"},{"id":"y","kind":"mail","answer":"maybe"}]}"""
    }
}
