package ai.nuphos.android.mexerica.keptchats

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.AgentConversation
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChannelAgent
import ai.nuphos.android.session.ChatSession
import ai.nuphos.android.session.LaunchChats
import ai.nuphos.android.widget.BotWidgetFiles
import ai.nuphos.android.widget.BotWidgetSnapshot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.*
import kotlinx.serialization.builtins.ListSerializer
import org.junit.*
import org.junit.Assert.*
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class KeptChatsTest {
    @get:Rule val folder = TemporaryFolder()
    private val chats by lazy { LaunchChats(folder.newFolder("launch-chats")) }

    @Before fun setup() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun cleanup() { Dispatchers.resetMain() }

    private val listed = Http.json.decodeFromString(ListSerializer(AgentConversation.serializer()), """
    [{"sessionId":"ada","title":"Ada","avatar":"a","lastMessage":{"text":"Open words"},"inputRequests":[{"id":"q","question":"rm -rf?"}]},
     {"sessionId":"solo","title":"Solo","avatar":"b","firstMessage":"Secret start","lastMessage":{"text":"Secret words"},"instructions":"Secret rule","reservedFromBots":true},
     {"sessionId":"chat-ada","title":"","kind":"channel","agentSessionIds":["ada"]},
     {"sessionId":"chat-solo","title":"","kind":"channel","agentSessionIds":["solo"],"lastMessage":{"text":"Secret words"}},
     {"sessionId":"task-ada","title":"Open task","parentSessionId":"ada"},
     {"sessionId":"task-solo","title":"Secret task","parentSessionId":"solo"},
     {"sessionId":"under-task","title":"Secret step","parentSessionId":"task-solo"},
     {"sessionId":"left","title":"Secret past","reservedMemberId":"solo"},
     {"sessionId":"stranger","title":"Of a Bot not listed","credentialSource":{"sessionId":"unknown"}}]
    """)

    private fun detail(json: String) = Http.json.decodeFromString(AgentConversationDetail.serializer(), json)
    private fun has(id: String) = chats.detail("alice", id) != null

    @Test fun keepsNothingOfAReservedBotNorOfWhatBelongsToIt() {
        val known = KeptChats.known(listed)
        assertEquals(setOf("ada", "chat-ada", "task-ada"), known.open)
        val kept = KeptChats.rows(listed, known.open)
        assertEquals(listOf("ada", "solo", "chat-ada", "chat-solo", "task-ada"), kept.map { it.sessionId })
        assertEquals("Solo", kept.first { it.sessionId == "solo" }.displayTitle)
        val written = Http.json.encodeToString(ListSerializer(AgentConversation.serializer()), kept)
        assertFalse(written, "Secret" in written || "rm -rf" in written)
        assertTrue("Open words" in written)
        assertEquals("the kept rows tell a launch the same", known.open, KeptChats.known(kept).open)
    }

    private val whole = """
    {"title":"Deploy","isOwner":true,"messagesFirstIndex":4,"transcriptUpdatedAt":"t1","promptSuggestion":"Secret",
     "timelineEvents":[{"at":"2026-12-01T00:00:00Z","text":"Secret"}],"waitingAnswers":[{"requestId":"q","note":"Secret"}],
     "messages":[
      {"id":"u","role":"user","createdAt":"2026-12-01T00:00:00Z","parts":[{"type":"text","text":"Ship it"},{"type":"file","mediaType":"image/png","url":"data:Secret"}]},
      {"id":"a","role":"assistant","metadata":{"version":1,"sender":{"type":"agent","id":"ada","displayName":"Ada"},"trace":"Secret"},
       "parts":[{"type":"step-start"},{"type":"reasoning","text":"Secret"},{"type":"dynamic-tool","toolCallId":"c","toolName":"Bash","state":"output-available","input":{"command":"Secret"},"output":"Secret"},{"type":"text","text":"Done","providerMetadata":{"x":"Secret"}}]},
      {"id":"only-steps","role":"assistant","parts":[{"type":"tool-bash","toolCallId":"d","state":"output-available","output":"Secret"}]}]}
    """

    @Test fun keepsOnlyTheWordsOfAChat() {
        assertTrue(chats.keep("alice", "mine", detail(whole)))
        val written = folder.root.walkTopDown().filter { it.isFile }.joinToString { it.readText() }
        assertFalse(written, "Secret" in written)
        val kept = chats.detail("alice", "mine")!!
        assertEquals("every message keeps its place", listOf("u", "a", "only-steps"), kept.messages.map { it.id })
        assertEquals(listOf("Ship it", "Done", ""), kept.messages.map { it.text })
        assertEquals(4, kept.messagesFirstIndex)
        assertTrue(kept.mexericaCut)
        assertFalse(KeptChats.words(detail("""{"messages":[{"id":"u","role":"user","parts":[{"type":"text","text":"Hi"}]}]}""")).mexericaCut)
    }

    @Test fun writesAChatOnlyWhenItMayStay() {
        val ofAda = detail("""{"isOwner":true,"agentSessionIds":["ada"]}""")
        assertTrue("a chat of one's own needs no list", chats.keep("alice", "mine", detail("""{"isOwner":true}""")))
        chats.keep("alice", "solo", detail("""{"isOwner":true,"reservedFromBots":true}"""))
        chats.keep("alice", "chat-ada", ofAda)
        chats.keep("alice", "chat-solo", detail("""{"isOwner":true,"agentSessionIds":["solo"]}"""))
        chats.keep("alice", "theirs", detail("""{"isOwner":false}"""))
        assertFalse("written before the list said whose it was", has("solo") || has("chat-ada") || has("chat-solo") || has("theirs"))
        chats.learn("alice", KeptChats.known(listed))
        assertTrue("the list says its Bot is open", has("chat-ada"))
        assertFalse(has("solo") || has("chat-solo") || has("theirs"))

        chats.keep("alice", "chat-ada", listOf(ChannelAgent("ada", "Ada")))
        chats.write("alice", "chat-ada.model", "{}")
        chats.learn("alice", KeptChats.known(listed.map { if (it.sessionId == "ada") it.copy(reservedFromBots = true) else it }))
        assertFalse("a Bot that turned reserved left its chat", has("chat-ada"))
        assertNull(chats.agents("alice", "chat-ada"))
        assertNotNull(chats.read("alice", "chat-ada.model"))
        chats.keep("alice", "chat-ada", ofAda)
        assertFalse("a read already on its way brought it back", has("chat-ada"))
    }

    @Test fun theFirstLaunchErasesWhatEarlierVersionsKept() {
        val old = folder.newFolder("old")
        listOf("k-a.json", "k-a.agents.json", "k-a.model.json", "k-teams.json").forEach { old.resolve(it).writeText("{}") }
        KeptChats.eraseWholeChats(old)
        assertEquals(setOf("k-a.model.json", "k-teams.json"), old.list()!!.toSet())
        val widget = folder.newFile("bots.json").also { it.delete() }
        BotWidgetFiles.write(widget, listOf(BotWidgetSnapshot.Bot("t", "c", "b", "Solo", lastActiveAt = 1, lastMessage = "Secret", state = BotWidgetSnapshot.State.Read)))
        BotWidgetFiles.forgetPosts(widget)
        assertNull(BotWidgetFiles.load(widget)!!.bots.single().lastMessage)
    }

    @Test fun aWidgetNeverHoldsTheWordsOfAReservedBot() {
        val bots = BotWidgetSnapshot.bots("t", emptyList(), listed.filter { it.isBot }, emptyList())
        assertEquals(mapOf("Ada" to "Open words", "Solo" to null), bots.associate { it.name to it.lastMessage })
        val file = folder.newFile("w.json").also { it.delete() }
        BotWidgetFiles.write(file, bots)
        BotWidgetFiles.received(file, "t", "solo", "Secret push")
        BotWidgetFiles.received(file, "t", "ada", "Open push")
        assertEquals(setOf("Open push", null), BotWidgetFiles.load(file)!!.bots.map { it.lastMessage }.toSet())
    }

    @Test fun everyWayOfNotReachingTheServerAsksForAConnection() {
        listOf(NuphosApi.Failure.Offline, NuphosApi.Failure.Unreachable, NuphosApi.Failure.TimedOut, java.io.IOException())
            .forEach { assertTrue("$it", KeptChats.needsConnection(it)) }
        assertFalse("the server answered", KeptChats.needsConnection(NuphosApi.Failure.Http(500, null)))
    }

    private var online = false
    private fun session(id: String) = ChatSession("alice", "team", id, "Untitled", readBypass = { _, _ -> false }, aiAllowed = { true },
        readDetail = { _, _, _ -> if (online) detail(whole) else throw java.net.UnknownHostException() }, kept = chats)

    @Test fun withoutInternetAKeptChatShowsItsWordsAndTheStepsComeWithTheConnection() = runTest {
        chats.keep("alice", "mine", detail(whole))
        val chat = session("mine")
        chat.load()
        assertNull(chat.loadError)
        assertEquals("Ship it", chat.messages.first().text)
        assertTrue(chat.showsOnlyWords)
        online = true
        chat.load()
        assertFalse(chat.showsOnlyWords)
        assertEquals("the server's messages replace the kept words whole", detail(whole).messages, chat.messages)
    }

    @Test fun withoutInternetAChatNotKeptSaysSoAndOpensWhenItReturns() = runTest {
        val chat = session("solo")
        chat.load()
        assertNotNull(chat.loadError)
        assertTrue(chat.messages.isEmpty())
        online = true
        val poll = backgroundScope.launch { chat.pollWhileIdle() }
        advanceTimeBy(3_100)
        // The read is written on a real disk thread before it shows.
        repeat(100) { runCurrent(); if (chat.loadError != null) Thread.sleep(20) }
        assertNull("it did not open by itself", chat.loadError)
        assertEquals(3, chat.messages.size)
        poll.cancel()
    }
}
