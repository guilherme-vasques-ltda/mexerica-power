package ai.nuphos.android.mexerica.notifications

import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The per-phone "Notify when a reply is ready" contract (MEP-1350). */
class MexericaPushPreferencesTest {
    @Test fun `registration JSON carries the saved preference`() {
        for (enabled in listOf(true, false)) {
            val body = MexericaPushPreferences.registrationJson("project", "device", "token", enabled)
            assertEquals(enabled, body["notifyOnCompletion"]!!.jsonPrimitive.boolean)
            assertEquals("android", body["platform"]!!.jsonPrimitive.content)
            assertEquals("token", body["token"]!!.jsonPrimitive.content)
        }
    }

    @Test fun `missing preference means on`() {
        assertTrue(MexericaPushPreferences.NOTIFY_ON_COMPLETION_DEFAULT)
        assertTrue(MexericaPushPreferences.notifyOnCompletion(null))
        assertTrue(MexericaPushPreferences.notifyOnCompletion(true))
        assertFalse(MexericaPushPreferences.notifyOnCompletion(false))
    }

    @Test fun `supports is read only from an exact true in the PUT response`() {
        assertTrue(
            MexericaPushPreferences.parseSupportsNotifyOnCompletion(
                """{"ok":true,"supports":{"notifyOnCompletion":true}}""",
            ),
        )
        assertFalse(MexericaPushPreferences.parseSupportsNotifyOnCompletion("""{"ok":true}"""))
        assertFalse(
            MexericaPushPreferences.parseSupportsNotifyOnCompletion(
                """{"ok":true,"supports":{"notifyOnCompletion":false}}""",
            ),
        )
        assertFalse(
            MexericaPushPreferences.parseSupportsNotifyOnCompletion(
                """{"ok":true,"supports":{"notifyOnCompletion":"true"}}""",
            ),
        )
        assertFalse(MexericaPushPreferences.parseSupportsNotifyOnCompletion(null))
        assertFalse(MexericaPushPreferences.parseSupportsNotifyOnCompletion("not json"))
    }
}
