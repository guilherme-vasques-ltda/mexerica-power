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
}
