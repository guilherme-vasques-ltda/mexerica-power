package ai.nuphos.android.session

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.home.BotActivity
import ai.nuphos.android.mexerica.home.BotRole
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.InputRequest
import ai.nuphos.android.ui.chats.PinStatus
import ai.nuphos.android.ui.chats.pinStatus
import org.junit.Assert.*
import org.junit.Test

class PinStatusTest {
    private val bot = AgentConversation("bot", avatar = "07-ada", agentRuntime = "codex", unread = JsonValue.Bool(true))
    @Test fun directTaskQuestionWinsOverRunningBotAndUnreadReply() {
        val running = bot.copy(runtimeState = JsonValue.parse("""{"state":"active","phase":"working"}"""))
        val task = AgentConversation("task", parentSessionId = "bot", inputRequests = listOf(InputRequest("question")))
        assertEquals(PinStatus.Waiting, pinStatus(running, listOf(running, task)))
        assertEquals(PinStatus.Running, pinStatus(running, listOf(running)))
        assertEquals(PinStatus.Unread, pinStatus(bot, listOf(bot)))
    }

    @Test fun onboardingPreferenceAndOtherBotsQuestionsDoNotAskForInputHere() {
        val onboarding = bot.copy(botOnboarding = "active", inputRequests = listOf(InputRequest("pref", category = "preference")))
        val other = AgentConversation("other", avatar = "05-rembrandt", parentSessionId = "bot", inputRequests = listOf(InputRequest("other")))
        assertEquals(PinStatus.Unread, pinStatus(onboarding, listOf(onboarding, other)))
        assertNull(pinStatus(bot.copy(unread = JsonValue.Bool(false)), listOf(other)))
    }

    @Test fun aDispatchedTaskWhoseOnlyQuestionIsSnoozedDoesNotAskForInputTillItsTime() {
        val read = bot.copy(unread = JsonValue.Bool(false))
        fun task(until: String) = AgentConversation("task", parentSessionId = "bot",
            inputRequests = listOf(InputRequest("question", snoozedUntil = until)))
        assertNull(pinStatus(read, listOf(read, task("2999-01-01T00:00:00Z"))))
        assertEquals(PinStatus.Waiting, pinStatus(read, listOf(read, task("2000-01-01T00:00:00Z"))))
    }

    @Test fun disconnectedNativeRuntimeDoesNotShowAnOldActiveRunAsRunning() {
        val disconnected = bot.copy(runtimeState = JsonValue.parse("""{"state":"active","phase":"resume_disconnected"}"""),
            activeRun = JsonValue.obj("streamId" to JsonValue.Str("old")))
        assertEquals(PinStatus.Unread, pinStatus(disconnected, listOf(disconnected)))
        val backend = disconnected.copy(agentRuntime = "nuphos")
        assertEquals(PinStatus.Running, pinStatus(backend, listOf(backend)))
    }

    @Test fun aRowSaysWorkingThenReadyAndNeverAQuestion() {
        val working = bot.copy(runtimeState = JsonValue.parse("""{"state":"active","phase":"working"}"""))
        assertEquals(BotActivity.Working, BotActivity.of(working, typing = false, bot = working))
        assertEquals(BotActivity.Working, BotActivity.of(bot, typing = true, bot = null))
        assertEquals(BotActivity.Ready, BotActivity.of(bot, typing = false, bot = bot))
        val asked = bot.copy(unread = JsonValue.Bool(false), inputRequests = listOf(InputRequest("question")))
        assertEquals(BotActivity.Quiet, BotActivity.of(asked, typing = false, bot = asked))
        val gone = asked.copy(runtimeState = JsonValue.parse("""{"state":"active","phase":"resume_disconnected"}"""))
        assertEquals(BotActivity.Quiet, BotActivity.of(gone, typing = false, bot = gone))
    }

    @Test fun aRoleComesFromTheFaceUnlessItWasPickedForItsLooks() {
        assertEquals(R.string.mexerica_role_berga, BotRole.title(bot.copy(avatar = "berga")))
        assertNull(BotRole.title(bot.copy(avatar = "berga", visualOnlyAvatar = true)))
        assertNull(BotRole.title(bot))
        assertNull(BotRole.title(null))
        assertTrue(ai.nuphos.android.mexerica.MexeriquinhaCatalog.names.keys.containsAll(BotRole.titles.keys))
    }

    @Test fun aWrittenRoleTakesTheFacesPlaceAndABadOneCostsNothing() {
        fun row(role: String) = ai.nuphos.android.data.Http.json.decodeFromString<ai.nuphos.android.model.AgentConversation>(
            """{"sessionId":"bot","avatar":"berga","role":$role}""")
        assertEquals("Contas e prazos", BotRole.label(row("""" Contas\ne prazos """")) { "face" })
        assertEquals("face", BotRole.label(row("7")) { "face" })
        assertEquals("face", BotRole.label(row("\"\"")) { "face" })
    }
}
