package ai.nuphos.android

import ai.nuphos.android.mexerica.clock.ClockFormat
import ai.nuphos.android.mexerica.clock.ClockPreference
import ai.nuphos.android.session.returnTime
import ai.nuphos.android.session.snoozeLabel
import ai.nuphos.android.session.snoozeTimes
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.Locale

@RunWith(AndroidJUnit4::class)
class ClockFormatDeviceTest {
    @Test fun midnightNoonAndZoneChangesOnlyAffectTheLabel() {
        val utc = ZoneId.of("UTC")
        val midnight = Instant.parse("2026-12-20T00:00:00Z")
        val noon = Instant.parse("2026-12-20T12:00:00Z")
        fun label(at: Instant, format: ClockFormat, zone: ZoneId = utc) =
            ClockPreference.label(at, zone, Locale.US, selected = format)

        assertTrue(label(midnight, ClockFormat.TwelveHour).matches(Regex("12:00[\\s\\p{Zs}]AM")))
        assertTrue(label(noon, ClockFormat.TwelveHour).matches(Regex("12:00[\\s\\p{Zs}]PM")))
        assertEquals("00:00", label(midnight, ClockFormat.TwentyFourHour))
        assertEquals("12:00", label(noon, ClockFormat.TwentyFourHour))
        assertEquals("21:00", label(midnight, ClockFormat.TwentyFourHour, ZoneId.of("America/Sao_Paulo")))
        assertEquals("2026-12-20T00:00:00Z", midnight.toString())
    }

    @Test fun changingThePreferenceDoesNotRescheduleSnooze() {
        val previous = ClockPreference.format
        val now = ZonedDateTime.now(ClockPreference.zone()).withHour(15).withMinute(0)
        val tomorrow = snoozeTimes(now)[1]
        try {
            ClockPreference.set(ClockFormat.TwelveHour)
            val twelve = returnTime(tomorrow.second, now, Locale.US)
            val labelTwelve = snoozeLabel(tomorrow.first, tomorrow.second)
            ClockPreference.set(ClockFormat.TwentyFourHour)
            assertEquals(tomorrow, snoozeTimes(now)[1])
            assertTrue(twelve.contains("AM"))
            assertTrue(returnTime(tomorrow.second, now, Locale.US).contains("09:00"))
            assertTrue(labelTwelve != snoozeLabel(tomorrow.first, tomorrow.second))
        } finally {
            ClockPreference.set(previous)
        }
    }
}
