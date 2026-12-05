package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.*
import org.junit.Test

class ChatConnectMcpTest {
    private val id = "64b5f1c2e4b0a1d2c3e4f5d1"
    private val versioned = "mcp:$id:${"c".repeat(64)}"
    private val marker = "mcp-secret-marker-7f3a"
    private val server = McpServer(id, "homelab")

    private fun json(text: String) = JsonValue.parse(text)!!

    @After fun clean() = ChatConnectReturns.clear()

    /** Records every request the card makes, whole: method, path, query and body. */
    private class Server(val effects: String = "[]", val row: Boolean = true, val failAdd: Boolean = false, val connection: String, var failReads: Int = 0) {
        val calls = mutableListOf<String>()
        val api = ChatConnectApi { method, path, query, body ->
            calls += "$method $path ${query.joinToString("&") { "${it.first}=${it.second}" }} ${body?.compact.orEmpty()}"
            when {
                method == "GET" && path == "teams/t1/mcp-servers" ->
                    """{"mcpServers":[{"id":"${connection.split(':')[1]}","name":"homelab","url":"https://mcp.example.test/mcp","headers":["Authorization"]},{"id":"bad","name":"x"}]}"""
                method == "POST" && path == "teams/t1/mcp-servers" ->
                    if (failAdd) throw AgentChatApi.Conflict.Other("validation_error", "Invalid header name", 400)
                    else """{"mcpServer":{"id":"${connection.split(':')[1]}","name":"homelab","url":"https://mcp.example.test/mcp","headers":["Authorization"]}}"""
                method == "GET" && path.startsWith("connection-policies/") && failReads > 0 ->
                    { failReads--; throw AgentChatApi.Conflict.Other("internal", "Internal error", 500) }
                method == "GET" && path.startsWith("connection-policies/") -> """{"version":1,"connections":[""" +
                    (if (row) """{"connection":"$connection","source":"mcp","applicableEffects":$effects,"policy":{"mode":"unset","effects":[],"revision":5}}""" else "") + "]}"
                method == "PUT" -> ""
                path.endsWith("/chat-answer") -> """{"connection":"$connection","bots":["b1"],"forThisBot":true}"""
                else -> error(path)
            }
        }
    }

    private fun draft(value: String = "Bearer $marker") = McpServerDraft().apply {
        name = "homelab"
        url = "https://mcp.example.test/mcp"
        headers += McpHeaderDraft().also { it.name = "Authorization"; it.value = value }
    }

    @Test fun theStepNeedsVersionThreeAndOnlyTheEmptyCard() {
        val v2 = ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioConnections":true,"chatConnect":2}"""))
        val v3 = ChatConnectContract.parseCapabilities(json("""{"composioCatalog":true,"composioConnections":true,"chatConnect":3}"""))
        assertFalse(ChatConnectContract.mcpReady(v2))
        assertTrue(ChatConnectContract.mcpReady(v3))
        val empty = json("""{"teamId":"t1","inputRequests":[{"id":"r1","category":"preference","mexericaConnect":{}}]}""")
        assertNull(ChatConnectContract.asked(v2, empty, "t1", "r1"))
        assertEquals(ChatConnectAsk(), ChatConnectContract.asked(v3, empty, "t1", "r1"))
        assertNull(ChatConnectContract.asked(v3, empty, "t2", "r1"))
        val github = json("""{"teamId":"t1","inputRequests":[{"id":"r1","category":"preference","mexericaConnect":{"service":"github"}}]}""")
        assertEquals(ChatConnectAsk("github"), ChatConnectContract.asked(v3, github, "t1", "r1"))
        assertEquals("github", ChatConnectContract.askedService(v2, github, "t1", "r1"))
    }

    @Test fun aServerIsNamedByItsIdOrItsQueryProfileVersion() {
        assertTrue(ChatConnectContract.isMcpConnectionOf(id, "mcp:$id"))
        assertTrue(ChatConnectContract.isMcpConnectionOf(id, versioned))
        assertFalse(ChatConnectContract.isMcpConnectionOf(id, "mcp:${id}0"))
        assertFalse(ChatConnectContract.isMcpConnectionOf(id, "composio:$id"))
        assertEquals(versioned, ChatConnectContract.parseAnswered(json("""{"connection":"$versioned","bots":[],"forThisBot":false}""")).connection)
        assertThrows(IllegalArgumentException::class.java) {
            ChatConnectContract.parseAnswered(json("""{"connection":"${versioned}0","bots":[],"forThisBot":false}"""))
        }
        assertEquals(listOf(McpServer(id, "homelab")), ChatConnectContract.parseMcpServers(json(
            """{"mcpServers":[{"id":"$id","name":"homelab","headers":["Authorization"]},{"id":"bad","name":"x"}]}""")))
    }

    @Test fun theDraftMatchesWhatTheServerTakes() {
        val one = listOf("Authorization" to "Bearer x")
        assertTrue(ChatConnectContract.mcpDraftReady("homelab", "https://mcp.example.test/mcp", one))
        assertTrue(ChatConnectContract.mcpDraftReady("home_lab-2", "https://mcp.example.test", emptyList()))
        assertFalse(ChatConnectContract.mcpDraftReady("homelab", "http://mcp.example.test/mcp", one))
        assertFalse(ChatConnectContract.mcpDraftReady("homelab", "https://", one))
        assertFalse(ChatConnectContract.mcpDraftReady("home lab", "https://mcp.example.test", one))
        assertFalse(ChatConnectContract.mcpDraftReady("homelab", "https://mcp.example.test", listOf("Authorization" to "")))
        assertFalse(ChatConnectContract.mcpDraftReady("homelab", "https://mcp.example.test", listOf(" " to "x")))
        assertFalse(ChatConnectContract.mcpDraftReady("homelab", "https://mcp.example.test", (1..11).map { "X-$it" to "v" }))
    }

    // Adjustment (b): the header value reaches only the add request's body; never another request, the card or the draft.
    @Test fun theHeaderValueReachesOnlyTheAddRequest() = runTest {
        val fake = Server(effects = """["read","create","edit","delete"]""", connection = versioned)
        val progress = ChatConnectReturns.progress("t1|s1:r1")
        val typed = draft()
        assertFalse(typed.toString().contains(marker))
        val created = ChatConnectMcp.add(fake.api, "t1", typed)
        progress.mcp = (ChatConnectMcp.choose(fake.api, "t1", created, "b1") as ChatConnectMcp.Choice.Chosen).chosen
        val result = ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", progress.mcp!!.key, listOf("b1"), progress.effects)
        progress.told(result)

        val carrying = fake.calls.filter { marker in it }
        assertEquals(1, carrying.size)
        assertTrue(carrying.single().startsWith("POST teams/t1/mcp-servers  "))
        assertTrue(carrying.single().endsWith("""{"name":"homelab","url":"https://mcp.example.test/mcp","headers":[{"name":"Authorization","value":"Bearer $marker"}]}"""))
        assertEquals(listOf("POST teams/t1/mcp-servers", "GET connection-policies/t1/bots/b1/connections",
            "GET connection-policies/t1/bots/b1/connections", "PUT connection-policies/t1/bots/b1/connections/$versioned",
            "POST connection-policies/t1/chat-answer"), fake.calls.map { it.substringBefore("  ").substringBefore(" {").trim() })
        assertEquals("", typed.headers.single().value)
        assertEquals("Authorization", typed.headers.single().name)
        val state = listOf(progress.mcp, progress.done, progress.problem, progress.connection, progress.name, progress.chosen, progress.otherAccount,
            progress.returned, progress.effects, typed, typed.headers.toList(), typed.name, typed.url).joinToString()
        assertFalse(state, marker in state)
        assertTrue(fake.calls.none { "mcpServerIds" in it || "mcp-server-ids" in it })
    }

    @Test fun aFailedAddStillClearsTheValue() = runTest {
        val fake = Server(failAdd = true, connection = "mcp:$id")
        val typed = draft()
        assertThrows(AgentChatApi.Conflict.Other::class.java) { kotlinx.coroutines.runBlocking { ChatConnectMcp.add(fake.api, "t1", typed) } }
        assertEquals("", typed.headers.single().value)
        assertEquals(1, fake.calls.size)
    }

    // The Bot's permission row names the server (here by its query profile version); that key is written and answered.
    @Test fun aClassifiedServerIsEnabledWithTheChosenEffects() = runTest {
        val fake = Server(effects = """["read","edit"]""", connection = versioned)
        val chosen = (ChatConnectMcp.choose(fake.api, "t1", server, "b1") as ChatConnectMcp.Choice.Chosen).chosen
        assertEquals(McpChosen(server, versioned, unclassified = false), chosen)
        val result = ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", chosen.key, listOf("b1"), listOf("read", "create", "edit"))
        assertTrue(result is ChatConnectFinish.Answered)
        assertTrue(fake.calls.any { it == """PUT connection-policies/t1/bots/b1/connections/$versioned  {"mode":"selected","effects":["read","edit"],"revision":5}""" })
        assertTrue(fake.calls.last().endsWith(""""connection":"$versioned","botIds":["b1"]}"""))
    }

    // Unclassified actions: nothing is written without the explicit consent; with it, mode "all".
    @Test fun anUnclassifiedServerNeedsConsentToAllActions() = runTest {
        val fake = Server(effects = "[]", connection = "mcp:$id")
        val chosen = (ChatConnectMcp.choose(fake.api, "t1", server, "b1") as ChatConnectMcp.Choice.Chosen).chosen
        assertTrue(chosen.unclassified)
        assertEquals(ChatConnectFinish.Refused, ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", chosen.key, listOf("b1"), listOf("read")))
        assertTrue(fake.calls.none { it.startsWith("PUT") || it.contains("chat-answer") })
        val result = ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", chosen.key, listOf("b1"), listOf("read"), allActions = true)
        assertTrue(result is ChatConnectFinish.Answered)
        assertTrue(fake.calls.contains("""PUT connection-policies/t1/bots/b1/connections/mcp:$id  {"mode":"all","confirmAllActions":true,"revision":5}"""))
    }

    @Test fun aServerNoPermissionNamesCannotBeEnabled() = runTest {
        val fake = Server(row = false, connection = "mcp:$id")
        assertEquals(ChatConnectMcp.Choice.Blocked, ChatConnectMcp.choose(fake.api, "t1", server, "b1"))
        assertTrue(fake.calls.none { it.startsWith("PUT") || it.startsWith("POST") })
    }

    // With no Bot to read the permissions from, the key is never made up: the server is blocked and nothing is asked or written.
    @Test fun withoutABotTheServerCannotBeEnabled() = runTest {
        val fake = Server(connection = "mcp:$id")
        assertEquals(ChatConnectMcp.Choice.Blocked, ChatConnectMcp.choose(fake.api, "t1", server, null))
        assertTrue(fake.calls.isEmpty())
        val typed = draft()
        assertEquals(ChatConnectMcp.Choice.Blocked, ChatConnectMcp.choose(fake.api, "t1", ChatConnectMcp.add(fake.api, "t1", typed), null))
        assertEquals(listOf("POST teams/t1/mcp-servers"), fake.calls.map { it.substringBefore("  ").trim() })
        assertEquals("", typed.headers.single().value)
    }

    // The add succeeds and the permission read after it fails: the server is kept and listed, and only the read is retried.
    @Test fun aFailedReadAfterTheAddRetriesOnlyTheRead() = runTest {
        val fake = Server(effects = """["read"]""", connection = "mcp:$id", failReads = 1)
        val typed = draft()
        val created = ChatConnectMcp.add(fake.api, "t1", typed)
        assertEquals(server, created)
        assertEquals(listOf("POST teams/t1/mcp-servers"), fake.calls.map { it.substringBefore("  ").trim() })
        assertEquals("", typed.headers.single().value)
        assertThrows(AgentChatApi.Conflict.Other::class.java) { kotlinx.coroutines.runBlocking { ChatConnectMcp.choose(fake.api, "t1", created, "b1") } }
        assertEquals(listOf(server), ChatConnectMcp.listed(emptyList(), listOf(created)))
        assertEquals(listOf(server), ChatConnectMcp.listed(listOf(server), listOf(created)))
        assertEquals(ChatConnectMcp.Choice.Chosen(McpChosen(server, "mcp:$id", false)), ChatConnectMcp.choose(fake.api, "t1", created, "b1"))
        assertEquals(1, fake.calls.count { it.startsWith("POST teams/t1/mcp-servers") })
        assertEquals(2, fake.calls.count { it.startsWith("GET connection-policies/t1/bots/b1/connections") })
    }

    @Test fun moreThanTwentyBotsWriteNothing() = runTest {
        val fake = Server(effects = """["read"]""", connection = "mcp:$id")
        val bots = (1..21).map { "b$it" }
        assertEquals(ChatConnectFinish.TooManyBots,
            ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", "mcp:$id", bots, listOf("read"), allActions = true))
        assertTrue(fake.calls.isEmpty())
        assertTrue(ChatConnectFinish.enableAndAnswer(fake.api, "t1", "s1", "r1", "mcp:$id", bots.take(20), listOf("read")) is ChatConnectFinish.Answered)
    }

    @Test fun onlyAnAdministratorReadsTheServers() = runTest {
        val fake = Server(connection = "mcp:$id")
        assertEquals(emptyList<McpServer>(), ChatConnectMcp.servers(fake.api, "t1", isAdmin = false))
        assertTrue(fake.calls.isEmpty())
        assertEquals(listOf(server), ChatConnectMcp.servers(fake.api, "t1", isAdmin = true))
    }
}
