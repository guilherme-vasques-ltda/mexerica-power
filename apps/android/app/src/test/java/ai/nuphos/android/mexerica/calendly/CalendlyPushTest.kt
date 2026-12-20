package ai.nuphos.android.mexerica.calendly

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CalendlyPushTest {
    @Test
    fun readsOnlyItsOwnKindWithATitle() {
        val sent = mapOf("kind" to CalendlyPush.KIND, "title" to "Nova reunião no Calendly", "body" to "Ana · Conversa de 30 min")
        assertEquals("Nova reunião no Calendly" to "Ana · Conversa de 30 min", CalendlyPush.parse(sent))
        assertNull(CalendlyPush.parse(sent + ("kind" to "chat")))
        assertNull(CalendlyPush.parse(sent + ("title" to "")))
        assertNull(CalendlyPush.parse(sent - "body"))
        assertNull(CalendlyPush.parse(sent + ("body" to "x".repeat(501))))
    }

    @Test fun localClockUsesBothInstantsInTheBookingZoneAndFallsBackForOlderServers() {
        val legacy = mapOf("kind" to CalendlyPush.KIND, "title" to "Booking", "body" to "Example · 20 dez. 21:00 → 20 dez. 09:00")
        val raw = """{"start":"2026-12-20T12:00:00.000Z","before":"2026-12-20T00:00:00.000Z","zone":"America/Sao_Paulo","language":"pt-BR","time":"20 dez. 21:00 → 20 dez. 09:00"}"""
        val format: (java.time.Instant, java.time.ZoneId, java.util.Locale) -> String = { at, zone, locale ->
            assertEquals("pt-BR", locale.toLanguageTag())
            at.atZone(zone).toLocalTime().toString()
        }

        assertEquals("Booking" to "Example · 21:00 → 09:00", CalendlyPush.parse(legacy + ("mexericaClock" to raw), format))
        assertEquals("Booking" to legacy.getValue("body"), CalendlyPush.parse(legacy, format))
        assertEquals("Booking" to legacy.getValue("body"), CalendlyPush.parse(legacy + ("mexericaClock" to "bad"), format))
        assertEquals("Booking" to legacy.getValue("body"), CalendlyPush.parse(legacy + ("mexericaClock" to raw.replace("2026-12-20", "invalid")), format))
        assertEquals("Booking" to "Other", CalendlyPush.parse(legacy + ("body" to "Other") + ("mexericaClock" to raw), format))
    }
}
