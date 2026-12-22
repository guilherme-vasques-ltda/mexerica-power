package ai.nuphos.android.mexerica.notifications

import ai.nuphos.android.data.AgentChatApi
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NoticeSilenceTest {
    private val now = Instant.parse("2026-12-22T15:00:00Z")
    private fun answer(until: String) = """{"version":1,"silencedUntil":$until}"""

    @Test fun readsWhatTheServerKeepsAndTreatsTheRestAsOff() {
        assertEquals(NoticeSilence.Until(Instant.parse("2026-12-22T16:00:00Z")),
            NoticeSilence.parse(answer("\"2026-12-22T16:00:00.000Z\"")))
        assertEquals(NoticeSilence.ByHand, NoticeSilence.parse(answer("\"manual\"")))
        for (other in listOf(answer("null"), answer("\"soon\""), answer("5"), "{}", "", "<html>"))
            assertEquals(other, NoticeSilence.Off, NoticeSilence.parse(other))
    }

    @Test fun anEndThatPassedOrIsTooFarIsOff() {
        val hour = NoticeSilence.Until(now.plusSeconds(3_600))
        assertEquals(hour, hour.active(now))
        assertEquals(NoticeSilence.Off, hour.active(now.plusSeconds(3_600)))
        assertEquals(NoticeSilence.Off, NoticeSilence.Until(now.plusSeconds(26 * 3_600)).active(now))
        assertEquals(NoticeSilence.ByHand, NoticeSilence.ByHand.active(now.plusSeconds(90L * 86_400)))
    }

    @Test fun theMorningIsTheNextEightOClock() {
        val zone = ZoneId.of("America/New_York")
        fun from(day: Int, hour: Int) = NoticeSilence.morning(ZonedDateTime.of(2026, 3, day, hour, 0, 0, 0, zone)).toString()
        assertEquals("2026-03-06T13:00:00Z", from(6, 7))
        assertEquals("2026-03-07T13:00:00Z", from(6, 8))
        // The clocks go forward that night.
        assertEquals("2026-03-08T12:00:00Z", from(7, 23))
    }

    @Test fun anOlderServerHidesItAndBeingOfflineOffersToTryAgain() = runBlocking {
        val older = NoticeSilenceModel { _, _ -> throw AgentChatApi.Conflict.Other(null, "Not found", 404) }
        older.load(now)
        assertFalse(older.offered)
        var online = false
        val offline = NoticeSilenceModel { _, _ -> if (online) answer("null") else throw IOException("offline") }
        offline.load(now)
        assertTrue(offline.offered && offline.loadFailed)
        online = true
        offline.load(now)
        assertEquals(NoticeSilence.Off, offline.silence)
        assertFalse(offline.loadFailed)
    }

    @Test fun aChoiceSendsTheTimeZoneAndAFailedOneKeepsWhatWasInForce() = runBlocking {
        var online = true
        val sent = mutableListOf<String>()
        val model = NoticeSilenceModel { method, body ->
            if (!online) throw IOException("offline")
            sent += "$method ${body?.get("choice")?.stringValue} ${body?.get("timeZone")?.stringValue}"
            answer("\"2026-12-22T16:00:00.000Z\"")
        }
        assertNull(model.silence)
        model.choose(NoticeSilence.Choice.OneHour, "America/Sao_Paulo", now)
        assertEquals(listOf("PUT one_hour America/Sao_Paulo"), sent)
        val hour = NoticeSilence.Until(Instant.parse("2026-12-22T16:00:00Z"))
        assertEquals(hour, model.silence)
        online = false
        model.choose(NoticeSilence.Choice.Off, "America/Sao_Paulo", now)
        assertEquals(hour, model.silence)
        assertTrue(model.saveFailed && !model.saving)
        model.refresh(now.plusSeconds(3_601))
        assertEquals(NoticeSilence.Off, model.silence)
    }
}
