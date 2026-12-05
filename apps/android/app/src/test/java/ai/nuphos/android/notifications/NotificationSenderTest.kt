// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import ai.nuphos.android.model.BotAvatars
import org.junit.Test

class NotificationSenderTest {
    @Test fun botPushNamesItsBundledFace() {
        assertEquals(NotificationSender("Ada", "mexeriquinha-berga.webp"), NotificationSender.from(mapOf("botAvatar" to "berga", "title" to " Ada ")))
    }

    @Test fun unknownMissingOrNamelessFacesStayPlain() {
        assertNull(NotificationSender.from(mapOf("title" to "Ada")))
        assertNull(NotificationSender.from(mapOf("botAvatar" to "99-nobody", "title" to "Ada")))
        assertNull(NotificationSender.from(mapOf("botAvatar" to "../berga", "title" to "Ada")))
        assertNull(NotificationSender.from(mapOf("botAvatar" to "berga")))
        assertNull(NotificationSender.from(mapOf("botAvatar" to "berga", "title" to "  ")))
    }

    @Test fun botPushCarriesItsBackgroundAndRuntime() {
        assertEquals(NotificationSender("Ada", "mexeriquinha-berga.webp", "codex", "mint"), NotificationSender.from(
            mapOf("botAvatar" to "berga", "title" to "Ada", "botBackground" to "mint", "botProvider" to "codex")))
    }

    // An unknown tint is kept and painted white; an unknown runtime has no mark to show.
    @Test fun unknownRuntimeLogoIsDropped() {
        assertEquals(NotificationSender("Ada", "mexeriquinha-berga.webp", background = "neon"), NotificationSender.from(
            mapOf("botAvatar" to "berga", "title" to "Ada", "botBackground" to "neon", "botProvider" to "nuphos")))
    }

    @Test fun taskPushWearsItsRuntimeMark() {
        assertEquals(NotificationSender("Fix login", null, "claude-code"), NotificationSender.from(
            mapOf("title" to "Fix login", "taskProvider" to "claude-code")))
    }

    @Test fun taskWithoutKnownRuntimeOrUnknownBotFaceStaysPlain() {
        assertNull(NotificationSender.from(mapOf("title" to "Fix login", "taskProvider" to "nuphos")))
        assertNull(NotificationSender.from(mapOf("title" to "  ", "taskProvider" to "codex")))
        // A Bot whose face this build lacks never falls back to the Task mark.
        assertNull(NotificationSender.from(mapOf("botAvatar" to "99-nobody", "title" to "Ada", "taskProvider" to "codex")))
    }

    @Test fun theMexeriquinhaAServerSendsWinsOverTheUpstreamName() {
        assertEquals(NotificationSender("Ada", "mexeriquinha-developer.webp"),
            NotificationSender.from(mapOf("botAvatar" to "07-ada", "botMexeriquinha" to "codaba", "title" to "Ada")))
        val previousServer = NotificationSender.from(mapOf("botAvatar" to "07-ada", "title" to "Ada", "botBackground" to "mint", "botProvider" to "codex", "sessionId" to "chat"))
        assertEquals(NotificationSender("Ada", BotAvatars.named(BotAvatars.legacyMexeriquinha("07-ada")!!), "codex", "mint"), previousServer)
        assertEquals(BotAvatars.choices[6], BotAvatars.legacyMexeriquinha("07-ada"))
        assertTrue(BotAvatars.legacyFaces.all { BotAvatars.named(BotAvatars.legacyMexeriquinha(it)!!) != null })
        assertNull(NotificationSender.from(mapOf("botAvatar" to "99-custom", "title" to "Ada")))
        assertEquals(NotificationSender("Ada", "mexeriquinha-berga.webp"),
            NotificationSender.from(mapOf("botAvatar" to "berga", "botMexeriquinha" to "99-future", "title" to "Ada")))
    }
}
