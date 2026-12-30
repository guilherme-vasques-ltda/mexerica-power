// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.session

import ai.nuphos.android.data.BotActions
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.SessionSharingApi
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.TeamMember
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class NewGroupChatTest {
    private class Fake(var members: List<TeamMember> = emptyList(), var refuse: String? = null) : NewGroupChat.Transport {
        var noticed = emptySet<String>()
        var roster: Set<String>? = null
        val retried = mutableListOf<Triple<String, List<String>, List<String>>>()
        override suspend fun present(chat: String) = roster ?: made.flatMap { it.second + it.third }.toSet()
        override suspend fun add(chat: String, people: List<String>, bots: List<String>, confirmed: Set<String>) {
            noticed = confirmed
            retried += Triple(chat, people, bots)
            roster = roster.orEmpty() + people + bots
        }
        val made = mutableListOf<Triple<String, List<String>, List<String>>>()
        override suspend fun members() = members
        override suspend fun create(title: String, people: List<String>, bots: List<String>, confirmed: Set<String>): String? {
            refuse?.let { throw IllegalStateException(it) }
            noticed = confirmed
            made += Triple(title, people, bots); return "chat-${made.size}"
        }
    }
    private val bots = listOf(AgentConversation("bot-b", title = "Orbit"), AgentConversation("bot-a", title = "Atlas"))
    private val members = listOf(TeamMember("me", "Me"), TeamMember("u2", "Lena Park", "lena@example.com"),
        TeamMember("u1", "Omar Diaz", "omar@example.com"), TeamMember("gone", "Gone", removedAt = "2026-01-01T00:00:00Z"))

    @Test fun onlySelectedPublicGuestsCarryTheNoticeThroughRetry() = runBlocking {
        val fake = Fake().apply { roster = setOf("bot-a") }
        val state = NewGroupChat(fake, "me", bots)
        val team = ai.nuphos.android.model.TeamDirectoryMember("other", "Riley", bots = listOf(
            ai.nuphos.android.model.TeamDirectoryBot("guest", "Atlas", public = true),
            ai.nuphos.android.model.TeamDirectoryBot("private"),
            ai.nuphos.android.model.TeamDirectoryBot("solo", public = true, reserved = true)))
        state.loadGuests { listOf(team, team.copy(id = "me")) }
        assertEquals(listOf("guest", "solo"), state.guests("riley").map { it.sessionId })
        state.toggle("bot-a")
        state.toggle("solo")
        assertTrue(state.incompatible)
        state.toggle("solo")
        state.toggle("guest")
        assertNull(state.create())
        assertEquals(setOf("guest"), fake.noticed)
        assertTrue(fake.made.single().second.isEmpty())
        fake.noticed = emptySet()
        assertEquals("chat-1", state.create())
        assertEquals(setOf("guest"), fake.noticed)
        assertEquals(listOf("guest"), fake.retried.single().third)
        BotActions.addBot("test", "team", "chat", "guest", noticed = true) { _, _, _, _, body ->
            assertEquals(JsonValue.obj("sessionId" to JsonValue.Str("guest"), "ownerReadsNoticed" to JsonValue.Bool(true)), body)
            "{}"
        }
        Unit
    }

    @Test fun aNameIsCutAt200WithoutSplittingACharacter() {
        assertEquals("a".repeat(200), NewGroupChat.cut("a".repeat(250)))
        val emoji = "a".repeat(199) + "😀" + "b"
        assertEquals("a".repeat(199), NewGroupChat.cut(emoji))
        assertEquals("short", NewGroupChat.cut("short"))
    }

    @Test fun createSendsTheTrimmedNameWithPeopleAndBotsApart() = runBlocking {
        val fake = Fake(members)
        val state = NewGroupChat(fake, "me", bots).apply { load() }
        assertEquals(listOf("u2", "u1"), state.others.map { it.id })
        state.rename("  Launch room  ")
        listOf("u2", "bot-b", "u1", "bot-a").forEach(state::toggle)
        state.toggle("u2"); state.toggle("u2")
        assertEquals("chat-1", state.create())
        assertEquals(Triple("Launch room", listOf("u1", "u2"), listOf("bot-a", "bot-b")), fake.made.single())
    }

    @Test fun onlyMissingMembersAreRetriedInTheSameChat() = runBlocking {
        val fake = Fake(members).apply { roster = setOf("u2") }
        val state = NewGroupChat(fake, "me", bots).apply { load() }
        listOf("u2", "u1", "bot-a").forEach(state::toggle)
        assertNull(state.create())
        assertEquals(setOf("Omar Diaz", "Atlas"), state.missingNames.toSet())
        fake.roster = setOf("u1", "u2")
        assertEquals("chat-1", state.create())
        assertEquals(1, fake.made.size)
        assertEquals(Triple("chat-1", emptyList<String>(), listOf("bot-a")), fake.retried.single())
    }

    @Test fun aReservedBotBlocksASecondBotBeforeCreating() = runBlocking {
        val fake = Fake()
        val state = NewGroupChat(fake, "me", listOf(bots.first().copy(reservedFromBots = true), bots.last()))
        bots.forEach { state.toggle(it.sessionId) }
        assertTrue(state.incompatible)
        assertNull(state.create())
        assertTrue(fake.made.isEmpty())
    }

    @Test fun nobodyPickedStillMakesAChat() = runBlocking {
        val fake = Fake(members)
        assertEquals("chat-1", NewGroupChat(fake, "me", bots).create())
        assertEquals(Triple("", emptyList<String>(), emptyList<String>()), fake.made.single())
    }

    @Test fun aFailedCreateKeepsTheNameAndPicksAndSaysWhy() = runBlocking {
        val fake = Fake(members, refuse = "Chat limit reached")
        val state = NewGroupChat(fake, "me", bots)
        state.rename("Launch room"); state.toggle("u1")
        assertNull(state.create())
        assertEquals("Chat limit reached", state.failure)
        assertEquals("Launch room", state.name); assertEquals(setOf("u1"), state.picked); assertFalse(state.creating)
        state.dismissFailure(); fake.refuse = null
        assertEquals("chat-1", state.create())
        assertNull(state.failure)
    }

    @Test fun aloneOnlyWhenNoBotAndNobodyElse() = runBlocking {
        val state = NewGroupChat(Fake(listOf(TeamMember("me", "Me"))), "me", emptyList())
        assertFalse("Unknown until members load", state.alone)
        state.load(); assertTrue(state.alone)
        assertFalse(NewGroupChat(Fake(listOf(TeamMember("me"))), "me", bots).apply { load() }.alone)
    }

    @Test fun searchMatchesBotNamesAndPeopleByNameOrEmail() = runBlocking {
        val state = NewGroupChat(Fake(members), "me", bots).apply { load() }
        assertEquals(listOf("bot-a"), state.bots("atl").map { it.sessionId })
        assertEquals(listOf("u1"), state.people("OMAR@").map { it.id })
        assertEquals(listOf("u2"), state.people("lena").map { it.id })
        assertEquals(2, state.people(" ").size)
    }

    @Test fun anUnreadableTeamStillOffersTheBots() = runBlocking {
        var offline = true
        val state = NewGroupChat(object : NewGroupChat.Transport by Fake() {
            override suspend fun members(): List<TeamMember> = if (offline) error("offline") else listOf(TeamMember("u1", "Omar"))
        }, "me", bots).apply { load() }
        assertNull(state.members)
        assertTrue(state.loadFailed)
        assertEquals(2, state.bots("").size); assertFalse(state.alone)
        state.toggle("bot-a")
        offline = false
        state.load()
        assertFalse(state.loadFailed)
        assertEquals("u1", state.others.single().id)
        assertEquals(setOf("bot-a"), state.picked)
    }

    @Test fun aGroupChatIsMadeAsAGroupWithItsName() = runBlocking {
        val bodies = mutableListOf<JsonValue?>()
        BotActions.createChannel("synthetic", "team", group = true, title = "Launch room") { _, path, _, _, body ->
            assertEquals("agent/channels", path); bodies += body; """{"sessionId":"c"}"""
        }
        BotActions.createChannel("synthetic", "team", group = true) { _, _, _, _, body -> bodies += body; """{"sessionId":"c"}""" }
        assertEquals(JsonValue.obj("group" to JsonValue.Bool(true), "title" to JsonValue.Str("Launch room")), bodies[0])
        assertEquals(JsonValue.obj("group" to JsonValue.Bool(true)), bodies[1])
    }

    @Test fun everyonePickedIsInvitedInOneRequest() = runBlocking {
        var sent: JsonValue? = null
        SessionSharingApi("synthetic", "team", "c") { method, path, _, _, body ->
            assertEquals("POST", method); assertEquals("agent/conversations/c/participants", path); sent = body
            """{"generalAccess":"none","participants":[]}"""
        }.invite(listOf("u1", "u2"), grantComputerUse = false)
        assertEquals(JsonValue.obj("userIds" to JsonValue.Arr(listOf(JsonValue.Str("u1"), JsonValue.Str("u2"))),
            "grantComputerUse" to JsonValue.Bool(false)), sent)
    }
}
