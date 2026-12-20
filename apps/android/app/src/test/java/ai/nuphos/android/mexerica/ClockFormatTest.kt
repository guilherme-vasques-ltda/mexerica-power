package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.clock.ClockFormat
import ai.nuphos.android.session.snoozeTimes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class ClockFormatTest {
    @Test fun storedValuesRoundTripAndUnknownValuesFollowSystem() {
        ClockFormat.entries.forEach { assertEquals(it, ClockFormat.parse(it.stored)) }
        for (raw in listOf(null, "", "h24", "24", " 12h")) {
            assertEquals(ClockFormat.System, ClockFormat.parse(raw))
        }
    }

    @Test fun onlySystemUsesTheDeviceClockChoice() {
        assertTrue(ClockFormat.System.uses24Hours(true))
        assertFalse(ClockFormat.System.uses24Hours(false))
        assertTrue(ClockFormat.TwentyFourHour.uses24Hours(false))
        assertFalse(ClockFormat.TwelveHour.uses24Hours(true))
    }

    @Test fun aPresetKeepsItsLocalTimeAcrossAnOffsetChange() {
        val zone = ZoneId.of("America/New_York")
        val now = ZonedDateTime.of(2026, 3, 7, 23, 30, 0, 0, zone)
        val tomorrow = snoozeTimes(now)[1].second.atZone(zone)
        assertEquals(9, tomorrow.hour)
        assertEquals("-04:00", tomorrow.offset.id)
        assertEquals("2026-03-08T13:00:00Z", tomorrow.toInstant().toString())
    }
}
