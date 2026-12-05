package ai.nuphos.android.mexerica

import ai.nuphos.android.BuildConfig
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import androidx.compose.runtime.snapshots.Snapshot
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.*
import org.junit.Test

class ChatConnectTest {
    private val key = "composio:0123456789abcdef01234567"
    private val connection = CatalogConnection("0123456789abcdef01234567", "github", "GitHub", "active", "GitHub 1", null)
    private val v2 = ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioConnections":true,"chatConnect":2}"""))

    private fun json(text: String) = JsonValue.parse(text)!!
    private fun ret(query: String) = "${BuildConfig.PUBLIC_SCHEME}://composio-connection?$query"

    @After fun clean() = ChatConnectReturns.clear()

    // Contract: the card's shape, exactly as the server writes it.
    @Test fun parsesTheCard() {
        assertEquals(ChatConnectAsk(), ChatConnectContract.parseCard("preference", json("{}")))
        assertEquals(ChatConnectAsk("github"), ChatConnectContract.parseCard("preference", json("""{"service":"github"}""")))
        assertEquals(ChatConnectAsk("google_drive-2"), ChatConnectContract.parseCard("preference", json("""{"service":"google_drive-2"}""")))
    }

    @Test fun refusesAnyOtherShape() {
        val refused = listOf(
            "integration" to """{"service":"github"}""",
            null to """{"service":"github"}""",
            "preference" to """{"service":"GitHub"}""",
            "preference" to """{"service":""}""",
            "preference" to """{"service":"${"a".repeat(101)}"}""",
            "preference" to """{"service":"git hub"}""",
            "preference" to """{"service":1}""",
            "preference" to """{"service":null}""",
            "preference" to """{"service":"github","extra":true}""",
            "preference" to """{"toolkit":"github"}""",
            "preference" to "[]",
            "preference" to "\"github\"",
            "preference" to "null",
        )
        for ((category, card) in refused) assertNull("$category $card", ChatConnectContract.parseCard(category, json(card)))
        assertNull(ChatConnectContract.parseCard("preference", null))
    }

    // Contract (MEP-52): an older server, or one without the card, keeps the plain question.
    @Test fun olderCapabilitiesKeepThePlainQuestion() {
        val conversation = json("""{"teamId":"t1","inputRequests":[{"id":"r1","status":"open","category":"preference","mexericaConnect":{"service":"github"}}]}""")
        val old = listOf(null, "{}", "[]", """{"error":{"code":"route_not_found"}}""", """{"composioCatalog":true}""",
            """{"composioCatalog":true,"composioConnections":true}""",
            """{"composioCatalog":true,"composioConnections":true,"chatConnect":1}""",
            """{"composioCatalog":true,"composioConnections":true,"chatConnect":"2"}""",
            """{"composioCatalog":true,"composioConnections":true,"chatConnect":2.5}""",
            """{"composioCatalog":true,"chatConnect":2}""")
        for (body in old) {
            val capabilities = ChatConnectContract.parseCapabilities(body?.let(::json))
            assertFalse(body, ChatConnectContract.ready(capabilities))
            assertNull(body, ChatConnectContract.askedService(capabilities, conversation, "t1", "r1"))
        }
        assertTrue(ChatConnectContract.ready(v2))
        assertTrue(ChatConnectContract.ready(ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioConnections":true,"chatConnect":3}"""))))
        assertEquals("github", ChatConnectContract.askedService(v2, conversation, "t1", "r1"))
    }

    @Test fun drawsOnlyForTheOpenRequestOfThisTeamAndAPlainSignIn() {
        fun conversation(request: String, team: String = "t1") = json("""{"teamId":"$team","inputRequests":[$request]}""")
        val card = """{"id":"r1","status":"open","category":"preference","mexericaConnect":{"service":"github"}}"""
        assertNull(ChatConnectContract.askedService(v2, conversation(card), "t1", "r2"))
        assertNull(ChatConnectContract.askedService(v2, conversation(card, "t2"), "t1", "r1"))
        assertNull(ChatConnectContract.askedService(v2, json("""{"teamId":"t1"}"""), "t1", "r1"))
        assertNull(ChatConnectContract.askedService(v2, conversation(card.replace("\"open\"", "\"answered\"")), "t1", "r1"))
        assertNull(ChatConnectContract.askedService(v2, conversation("""{"id":"r1","category":"preference","mexericaConnect":{}}"""), "t1", "r1"))
        for (own in listOf("sentry", "posthog", "brave_search", "context7", "firecrawl_mcp")) {
            assertNull(own, ChatConnectContract.askedService(v2, conversation(card.replace("github", own)), "t1", "r1"))
        }
    }

    // The Bots: only the person's own, the Bot of this chat first and the only one chosen.
    @Test fun offersOnlyThePersonsBotsWithThisOneFirst() {
        val rows = listOf(
            ChatConnectBotRow("a", "Alpha", avatar = "fox"),
            ChatConnectBotRow("someone", "Shared", avatar = "owl", isOwner = false),
            ChatConnectBotRow("task", "Task", avatar = "cat", parentSessionId = "a"),
            ChatConnectBotRow("heir", "Heir", avatar = "cat", credentialSource = "a"),
            ChatConnectBotRow("run", "Run", avatar = "cat", triggerRun = true),
            ChatConnectBotRow("chat", "Chat", avatar = "cat", kind = "channel"),
            ChatConnectBotRow("plain", "No face"),
            ChatConnectBotRow("here", "Here", avatar = "bee", isOwner = true),
        )
        val (bots, thisBot) = ChatConnectContract.bots(rows, "here")
        assertEquals(listOf("here", "a"), bots.map { it.id })
        assertEquals("here", thisBot)
        val (others, none) = ChatConnectContract.bots(rows, "someone")
        assertEquals(listOf("a", "here"), others.map { it.id })
        assertNull(none)
    }

    @Test fun thisBotIsTheTasksBot() {
        assertEquals("bot", ChatConnectContract.thisBotOf(json("""{"credentialSource":{"sessionId":"bot"}}"""), "task"))
        assertEquals("task", ChatConnectContract.thisBotOf(json("{}"), "task"))
        val row = ChatConnectContract.botRow(json("""{"sessionId":"s","title":"T","avatar":"a","triggerRun":{"id":"x"},"credentialSource":{"sessionId":"b"}}"""))!!
        assertTrue(row.triggerRun)
        assertEquals("b", row.credentialSource)
    }

    // A lookup that fails on the way (offline) shows the plain question on this screen only; reopening online asks again.
    @Test fun aFailedLookupIsNotKeptSoReopeningOnlineAsksAgain() = runTest {
        ChatConnectGates.clear()
        var online = false
        var asked = 0
        val api = ChatConnectApi { _, path, _, _ ->
            assertEquals("composio-catalog/capabilities", path)
            asked++
            if (!online) throw java.io.IOException("offline")
            """{"composioCatalog":true,"composioConnections":true,"chatConnect":2}"""
        }
        val gate = ChatConnectGate("t1", CatalogService("github", "GitHub", "ready"), "b1")
        val load: suspend () -> ChatConnectGate? = { if (ChatConnectContract.ready(api.capabilities())) gate else null }
        assertNull(ChatConnectGates.decide("t1|q1", load).gate)
        assertNull(ChatConnectGates["t1|q1"])
        online = true
        assertEquals(gate, ChatConnectGates.decide("t1|q1", load).gate)
        assertEquals(gate, ChatConnectGates["t1|q1"]?.gate)
        assertEquals(2, asked)
        ChatConnectGates.clear()
    }

    // An older server without the catalog is a lasting answer: the plain question stays and is kept.
    @Test fun aServerWithoutTheCatalogIsKeptAsPlain() = runTest {
        ChatConnectGates.clear()
        val api = ChatConnectApi { _, _, _, _ -> throw AgentChatApi.Conflict.Other("route_not_found", "", 404) }
        assertEquals(CatalogCapabilities(), api.capabilities())
        val gate = ChatConnectGate("t1", CatalogService("github", "GitHub", "ready"), "b1")
        assertNull(ChatConnectGates.decide("t1|q1") { if (ChatConnectContract.ready(api.capabilities())) gate else null }.gate)
        assertNotNull(ChatConnectGates["t1|q1"])
        assertNull(ChatConnectGates["t1|q1"]!!.gate)
        ChatConnectGates.clear()
    }

    private class Server(val policies: Map<String, String>, val failWriteAfter: Int = Int.MAX_VALUE, val names: String? = null) {
        val calls = mutableListOf<String>()
        var writes = 0
        val api = ChatConnectApi { method, path, _, body ->
            calls += "$method $path" + (body?.let { " " + it.compact } ?: "")
            when {
                method == "GET" && path.startsWith("connection-policies/") -> policies.getValue(path.split('/')[3])
                method == "PUT" -> if (++writes > failWriteAfter) throw AgentChatApi.Conflict.Other("internal", "failed", 500) else ""
                method == "GET" && path.startsWith("personal-credentials/connection-names/") -> names ?: throw AgentChatApi.Conflict.Other("route_not_found", "", 404)
                method == "PATCH" -> ""
                path.endsWith("/chat-answer") -> """{"connection":"composio:0123456789abcdef01234567","bots":["b1","b2"],"forThisBot":true}"""
                else -> error(path)
            }
        }
    }

    private fun policy(effects: String, revision: Int = 3) =
        """{"version":1,"connections":[{"connection":"composio:0123456789abcdef01234567","source":"composio","service":"github","name":"GitHub","account":null,"reach":"dispatch","applicableEffects":$effects,"policy":{"mode":"unset","effects":[],"revision":$revision}}]}"""

    // finish: every Bot is checked first; one that cannot use it refuses the whole card and writes nothing.
    @Test fun finishRefusesWhenOneBotCannot() = runTest {
        for (blocked in listOf("""{"version":1,"connections":[]}""", policy("[\"delete\"]"))) {
            val server = Server(mapOf("b1" to policy("[\"read\",\"edit\"]"), "b2" to blocked))
            val result = ChatConnectFinish.run(server.api, "t1", "s1", "r1", connection, "Work", listOf("b1", "b2"), listOf("read", "create"))
            assertEquals(ChatConnectFinish.Refused, result)
            assertTrue(server.calls.none { it.startsWith("PUT") || it.startsWith("POST") || it.startsWith("PATCH") })
        }
    }

    @Test fun finishWritesOnlyApplicableEffectsThenAnswers() = runTest {
        val names = """{"version":1,"connections":[{"id":"0123456789abcdef01234567","displayName":"GitHub 1","name":null,"number":1,"revision":4,"editable":true}]}"""
        val server = Server(mapOf("b1" to policy("[\"read\",\"edit\",\"delete\"]", 7), "b2" to policy("[\"read\"]")), names = names)
        val result = ChatConnectFinish.run(server.api, "t1", "s1", "r1", connection, " Work ", listOf("b1", "b2"), listOf("read", "create", "edit"))
        assertEquals(ChatConnectFinish.Answered(ChatConnectAnswered(key, listOf("b1", "b2"), true)), result)
        assertTrue(server.calls.contains("""PATCH personal-credentials/connection-names/composio-github {"id":"0123456789abcdef01234567","name":"Work","revision":4}"""))
        assertTrue(server.calls.contains("""PUT connection-policies/t1/bots/b1/connections/$key {"mode":"selected","effects":["read","edit"],"revision":7}"""))
        assertTrue(server.calls.contains("""PUT connection-policies/t1/bots/b2/connections/$key {"mode":"selected","effects":["read"],"revision":3}"""))
        assertEquals("""POST connection-policies/t1/chat-answer {"sessionId":"s1","requestId":"r1","connection":"$key","botIds":["b1","b2"]}""", server.calls.last())
    }

    @Test fun finishRenamesOnlyAnEditableChangedName() = runTest {
        val locked = """{"version":1,"connections":[{"id":"0123456789abcdef01234567","displayName":"GitHub 1","name":null,"number":1,"revision":4,"editable":false}]}"""
        for ((name, names) in listOf("Work" to locked, "GitHub 1" to null, "  " to null, "Work" to null)) {
            val server = Server(mapOf("b1" to policy("[\"read\"]")), names = names)
            ChatConnectFinish.run(server.api, "t1", "s1", "r1", connection, name, listOf("b1"), listOf("read"))
            assertTrue(name, server.calls.none { it.startsWith("PATCH") })
        }
    }

    @Test fun finishCountsBotsSavedBeforeAFailure() = runTest {
        val server = Server(mapOf("b1" to policy("[\"read\"]"), "b2" to policy("[\"read\"]")), failWriteAfter = 1)
        assertEquals(ChatConnectFinish.Saved(1), ChatConnectFinish.run(server.api, "t1", "s1", "r1", connection, "", listOf("b1", "b2"), listOf("read")))
        val first = Server(mapOf("b1" to policy("[\"read\"]")), failWriteAfter = 0)
        val thrown = runCatching { ChatConnectFinish.run(first.api, "t1", "s1", "r1", connection, "", listOf("b1"), listOf("read")) }
        assertTrue(thrown.exceptionOrNull() is AgentChatApi.Conflict.Other)
        assertTrue(first.calls.none { it.endsWith("chat-answer") || it.contains("/chat-answer ") })
    }

    @Test fun answeredIsReadStrictly() {
        assertEquals(ChatConnectAnswered(key, listOf("b"), false),
            ChatConnectContract.parseAnswered(json("""{"connection":"$key","bots":["b"],"forThisBot":false}""")))
        for (bad in listOf("{}", """{"connection":"composio:xyz","bots":[],"forThisBot":true}""",
            """{"connection":"$key","bots":[1],"forThisBot":true}""", """{"connection":"$key","bots":[],"forThisBot":"yes"}""")) {
            assertThrows(bad, IllegalArgumentException::class.java) { ChatConnectContract.parseAnswered(json(bad)) }
        }
    }

    // The return: only the card whose sign-in started that state gets it, once.
    @Test fun routesTheReturnByState() {
        val mine = ChatConnectReturns.progress("t1|s1:r1")
        val other = ChatConnectReturns.progress("t1|s2:r2")
        ChatConnectReturns.begin(mine, "state-mine", now = 0)
        ChatConnectReturns.begin(other, "state-other", now = 0)

        assertFalse(ChatConnectReturns.route(ret("state=unknown&code=c"), now = 1))
        assertFalse(ChatConnectReturns.route("${BuildConfig.PUBLIC_SCHEME}://personal-credential?state=state-mine&code=c", now = 1))
        assertFalse(ChatConnectReturns.route("https://example.invalid/composio-connection?state=state-mine&code=c", now = 1))
        assertFalse(ChatConnectReturns.route(ret("state=state-mine&state=state-mine&code=c"), now = 1))
        assertNull(mine.returned)

        assertTrue(ChatConnectReturns.route(ret("state=state-other&code=c2"), now = 1))
        assertNull(mine.returned)
        assertEquals(ChatConnectReturn("state-other", "c2", null), other.returned)

        assertTrue(ChatConnectReturns.route(ret("state=state-mine&code=c%2B1"), now = 1))
        assertEquals(ChatConnectReturn("state-mine", "c+1", null), mine.returned)
        mine.returned = null
        assertFalse(ChatConnectReturns.route(ret("state=state-mine&code=again"), now = 2))
        assertNull(mine.returned)
    }

    @Test fun aNewSignInOrAnExpiredOneIgnoresTheOldReturn() {
        val card = ChatConnectReturns.progress("t1|s1:r1")
        ChatConnectReturns.begin(card, "first", now = 0)
        ChatConnectReturns.begin(card, "second", now = 0)
        assertFalse(ChatConnectReturns.route(ret("state=first&code=c"), now = 1))
        assertTrue(ChatConnectReturns.route(ret("state=second&error=access_denied"), now = 1))
        assertEquals(ChatConnectReturn("second", null, "access_denied"), card.returned)
        assertEquals(CatalogConnectError.Cancelled, ChatConnectContract.connectError(card.returned?.error))

        ChatConnectReturns.begin(card, "late", now = 0)
        assertFalse(ChatConnectReturns.route(ret("state=late&code=c"), now = 11 * 60 * 1000L))
    }

    @Test fun opensOnlyThePluginsPage() {
        assertTrue(ChatConnectContract.isConnectLink("https://connect.composio.dev/link/abc"))
        for (bad in listOf("http://connect.composio.dev/x", "https://connect.composio.dev:8443/x", "https://user@connect.composio.dev/x",
            "https://evil.example/connect.composio.dev", "intent://connect.composio.dev")) assertFalse(bad, ChatConnectContract.isConnectLink(bad))
    }

    @Test fun connectionsShowThePluginsName() {
        val rows = ChatConnectContract.parseConnections(json("""{"version":1,"connections":[
            {"id":"x","toolkit":"github","serviceName":"Composio GitHub","status":"active","displayName":"Composio GitHub","name":null,"number":2},
            {"id":"y","toolkit":"BAD","serviceName":"s","status":"active","displayName":"d"}]}"""))!!
        assertEquals(1, rows.size)
        assertEquals("Mexerica Plugins GitHub", rows[0].displayName)
        assertNull(ChatConnectContract.parseConnections(json("""{"version":2,"connections":[]}""")))
    }

    // Taking the return must not cancel its own /complete, however slow the server is.
    @Test fun aSlowCompleteIsNotCancelledByTakingTheReturn() = runTest {
        val card = ChatConnectReturns.progress("t1|s1:r1", now = 0)
        val completed = mutableListOf<String>()
        val job = launch {
            ChatConnectReturns.deliver(card) { returned ->
                delay(5_000)
                completed += returned.code!!
                card.connection = connection
            }
        }
        runCurrent()
        ChatConnectReturns.begin(card, "st", now = 0)
        assertTrue(ChatConnectReturns.route(ret("state=st&code=c1"), now = 1))
        Snapshot.sendApplyNotifications()
        runCurrent()
        assertEquals(ChatConnectProgress.Busy.Connect, card.busy)
        assertNull(card.returned)
        // The next frame sees the return taken while /complete is still waiting on the server.
        Snapshot.sendApplyNotifications()
        runCurrent()
        advanceTimeBy(6_000)
        runCurrent()
        assertEquals(listOf("c1"), completed)
        assertEquals(connection, card.connection)
        assertNull(card.busy)
        job.cancel()
    }

    // A return after ten minutes concludes nothing, but stops the card waiting so Connect can be tried again.
    @Test fun anExpiredReturnLetsTheCardRetry() = runTest {
        val card = ChatConnectReturns.progress("t1|s1:r1", now = 0)
        val job = launch { ChatConnectReturns.deliver(card) { returned -> assertEquals(ChatConnectReturns.EXPIRED, returned.error) } }
        runCurrent()
        ChatConnectReturns.begin(card, "late", now = 0)
        card.busy = ChatConnectProgress.Busy.Connect
        assertFalse(ChatConnectReturns.route(ret("state=late&code=c"), now = 11 * 60 * 1000L))
        assertEquals(ChatConnectReturn("late", null, ChatConnectReturns.EXPIRED), card.returned)
        assertEquals(CatalogConnectError.Failed, ChatConnectContract.connectError(card.returned?.error))
        Snapshot.sendApplyNotifications()
        runCurrent()
        assertNull(card.busy)
        assertNull(card.returned)
        job.cancel()
    }

    // The cards' data lives for one signed-in account, idle cards are dropped, and an answered card keeps only its result.
    @Test fun cardsLiveForTheAccountAndAreDropped() {
        assertTrue(ChatConnectReturns.account("u1"))
        val first = ChatConnectReturns.progress("t1|s1:r1", now = 0)
        first.connection = connection
        first.otherAccount = ChatConnectReturn("st", "code", null)
        assertSame(first, ChatConnectReturns.progress("t1|s1:r1", now = 1))
        assertFalse(ChatConnectReturns.account("u1"))
        assertTrue(ChatConnectReturns.account("u2"))
        assertNotSame(first, ChatConnectReturns.progress("t1|s1:r1", now = 2))
        assertTrue(ChatConnectReturns.account(null))

        val idle = ChatConnectReturns.progress("t1|s1:r1", now = 0)
        val pending = ChatConnectReturns.progress("t1|s2:r2", now = 0)
        ChatConnectReturns.begin(pending, "st", now = 25 * 60 * 1000L)
        ChatConnectReturns.progress("t1|s3:r3", now = 31 * 60 * 1000L)
        assertNotSame(idle, ChatConnectReturns.progress("t1|s1:r1", now = 31 * 60 * 1000L))
        assertSame(pending, ChatConnectReturns.progress("t1|s2:r2", now = 31 * 60 * 1000L))

        val answered = ChatConnectAnswered("composio:0123456789abcdef01234567", listOf("b1"), true)
        pending.connection = connection
        pending.name = "Work"
        pending.chosen = listOf("b1")
        pending.otherAccount = ChatConnectReturn("st", "code", null)
        ChatConnectReturns.finish(pending, answered)
        assertEquals(answered, pending.done)
        assertNull(pending.connection)
        assertEquals("", pending.name)
        assertNull(pending.chosen)
        assertNull(pending.otherAccount)
        assertNull(pending.flow)
        assertFalse(ChatConnectReturns.route(ret("state=st&code=c"), now = 31 * 60 * 1000L))
    }

    // The server's answer takes at most 20 Bots: more is refused before any permission is written.
    @Test fun finishRefusesMoreBotsThanTheAnswerTakes() = runTest {
        val server = Server(emptyMap())
        val bots = (1..21).map { "b$it" }
        assertEquals(ChatConnectFinish.TooManyBots, ChatConnectFinish.run(server.api, "t1", "s1", "r1", connection, "", bots, listOf("read")))
        assertTrue(server.calls.isEmpty())
    }

    // A card still shown after the idle sweep dropped it keeps getting its own sign-in's return.
    @Test fun aShownCardDroppedWhileIdleStillGetsItsReturn() {
        val shown = ChatConnectReturns.progress("t1|s1:r1", now = 0)
        ChatConnectReturns.progress("t1|s2:r2", now = 31 * 60 * 1000L)
        ChatConnectReturns.begin(shown, "st", now = 31 * 60 * 1000L)
        assertTrue(ChatConnectReturns.route(ret("state=st&code=c"), now = 31 * 60 * 1000L + 1))
        assertEquals(ChatConnectReturn("st", "c", null), shown.returned)
        assertSame(shown, ChatConnectReturns.progress("t1|s1:r1", now = 31 * 60 * 1000L + 2))
    }

    // A question that asks for a card (a service's, or the MCP server step) shows loading, never its plain answers, until that is decided.
    @Test fun aCardQuestionLoadsInsteadOfShowingPlainAnswers() {
        val service = json("""{"service":"github"}""")
        assertEquals(ChatConnectDisplay.Loading, ChatConnectContract.display("preference", service, null))
        assertEquals(ChatConnectDisplay.Card, ChatConnectContract.display("preference", service, true))
        assertEquals(ChatConnectDisplay.Plain, ChatConnectContract.display("preference", service, false))
        assertEquals(ChatConnectDisplay.Plain, ChatConnectContract.display("preference", null, null))
        assertEquals(ChatConnectDisplay.Loading, ChatConnectContract.display("preference", json("{}"), null))
        assertEquals(ChatConnectDisplay.Plain, ChatConnectContract.display("approval", service, null))
        assertEquals(ChatConnectDisplay.Plain, ChatConnectContract.display("preference", json("""{"service":"BAD SLUG"}"""), null))
    }

    // The question's own record carries the card it asks for, so it is known before anything loads.
    @Test fun theQuestionCarriesItsCard() {
        val request = ai.nuphos.android.data.Http.json.decodeFromString(ai.nuphos.android.model.InputRequest.serializer(),
            """{"id":"r1","category":"preference","question":"Connect?","options":["Yes"],"mexericaConnect":{"service":"github"}}""")
        assertEquals(ChatConnectDisplay.Loading, ChatConnectContract.display(request.category, request.mexericaConnect, null))
    }
}
