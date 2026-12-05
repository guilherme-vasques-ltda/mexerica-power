package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-79: the Connectors screen's catalog, by the contract Desktop's `composio/contract.ts` and the server share. */
class CatalogScreenTest {
    private data class Call(val method: String, val path: String, val query: List<Pair<String, String>>, val body: JsonValue?)

    private fun json(text: String) = JsonValue.parse(text)!!
    private fun caps(text: String) = ChatConnectContract.parseCapabilities(json(text))
    private val announced = caps("""{"composioCatalog":true,"composioConnections":true,"chatConnect":3}""")
    private val id = "0123456789abcdef01234567"

    private fun connectionJson(extra: String = "", status: String = "active", toolkit: String = "gmail") =
        """{"id":"$id","toolkit":"$toolkit","serviceName":"Gmail","identity":"a@b.c","status":"$status","displayName":"Gmail 1","name":null,"number":1$extra}"""

    private fun api(calls: MutableList<Call> = mutableListOf(), answer: (Call) -> String) =
        ChatConnectApi { method, path, query, body -> Call(method, path, query, body).also(calls::add).let(answer) }

    // Server one version behind (no catalog, or catalog without connections): the screen asks for nothing more and shows nothing.
    @Test fun anOlderServerShowsNothingAndAsksForNothingElse() = runTest {
        val olds = listOf("{}", "[]", """{"composioCatalog":true}""", """{"composioConnections":true}""",
            """{"mcpQueryProfiles":["context7"]}""")
        for (body in olds) {
            val calls = mutableListOf<Call>()
            val model = CatalogModel(api(calls) { body }, "t1")
            model.load()
            assertFalse(body, CatalogScreenContract.available(model.capabilities))
            assertFalse(body, model.visible)
            assertEquals(body, listOf("composio-catalog/capabilities"), calls.map { it.path })
        }
    }

    @Test fun anOlderServerThatAnswers404ShowsNothingWithoutAnError() = runTest {
        for (code in listOf("route_not_found", "not_found", "composio_catalog_disabled", "session_required")) {
            val model = CatalogModel(api { throw AgentChatApi.Conflict.Other(code, "", 404) }, "t1")
            model.load()
            assertFalse(code, model.visible)
            assertFalse(code, model.loadFailed)
        }
    }

    @Test fun aFailedCapabilitiesReadKeepsTheScreenHidden() = runTest {
        val model = CatalogModel(api { throw java.io.IOException("offline") }, "t1")
        model.load()
        assertFalse(model.visible)
        assertFalse(model.loadFailed)
    }

    @Test fun aServerWithTheCatalogButNoConnectionsRouteShowsNothing() = runTest {
        val model = CatalogModel(api { call ->
            if (call.path == "composio-catalog/capabilities") """{"composioCatalog":true,"composioConnections":true}"""
            else throw AgentChatApi.Conflict.Other("composio_connections_disabled", "", 404)
        }, "t1")
        model.load()
        assertFalse(model.visible)
    }

    @Test fun capabilitiesNeedBothFlags() {
        assertTrue(CatalogScreenContract.available(announced))
        assertFalse(CatalogScreenContract.available(caps("""{"composioCatalog":true}""")))
        assertFalse(CatalogScreenContract.available(caps("""{"composioConnections":true}""")))
        assertFalse(CatalogScreenContract.available(null))
    }

    // A server that announces both: the list, the names and the screen.
    @Test fun loadsTheConnectionsAndTheirNames() = runTest {
        val calls = mutableListOf<Call>()
        val model = CatalogModel(api(calls) { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                call.path == "personal-credentials/connection-names/composio-gmail" ->
                    """{"version":1,"connections":[{"id":"$id","displayName":"Work Gmail","name":"Work Gmail","revision":4,"editable":true}]}"""
                else -> error(call.path)
            }
        }, "t1")
        model.load()
        assertTrue(model.visible)
        val connection = model.connections!!.single()
        assertEquals("Work Gmail", model.label(connection))
        assertEquals(4L, model.renamable(connection)?.revision)
        assertEquals(listOf("GET"), calls.map { it.method }.distinct())
    }

    @Test fun withoutTheNamesApiTheConnectionKeepsItsOwnNameAndCannotBeRenamed() = runTest {
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                else -> throw AgentChatApi.Conflict.Other("connection_names_disabled", "", 404)
            }
        }, "t1")
        model.load()
        val connection = model.connections!!.single()
        assertEquals("Gmail 1", model.label(connection))
        assertNull(model.renamable(connection))
    }

    @Test fun aListInAnotherVersionIsNoConnections() = runTest {
        val model = CatalogModel(api { call ->
            if (call.path == "composio-catalog/capabilities") """{"composioCatalog":true,"composioConnections":true}"""
            else """{"version":2,"connections":[]}"""
        }, "t1")
        model.load()
        assertFalse(model.visible)
    }

    @Test fun aFailedListReadOnAnnouncedServerOffersRetry() = runTest {
        var fail = true
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                fail -> throw java.io.IOException("offline")
                else -> """{"version":1,"connections":[]}"""
            }
        }, "t1")
        model.load()
        assertTrue(model.loadFailed)
        assertTrue(model.visible)
        fail = false
        model.load()
        assertFalse(model.loadFailed)
        assertEquals(emptyList<CatalogConnection>(), model.connections)
    }

    @Test fun theVendorNameNeverReachesTheScreen() = runTest {
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" ->
                    """{"version":1,"connections":[{"id":"$id","toolkit":"gmail","serviceName":"Composio Gmail","status":"active","displayName":"Composio Gmail","name":null}]}"""
                else -> """{"version":1,"connections":[{"id":"$id","displayName":"Composio Gmail 1","name":null,"revision":1,"editable":true}]}"""
            }
        }, "t1")
        model.load()
        val connection = model.connections!!.single()
        assertFalse(connection.serviceName.contains("Composio"))
        assertFalse(model.label(connection).contains("Composio"))
        assertTrue(model.label(connection).contains("Mexerica Plugins"))
    }

    // The list of connections.
    @Test fun readsTheProjectState() {
        assertEquals("pending", ChatConnectContract.parseConnection(json(connectionJson(""","project":"pending"""", toolkit = "sentry")))?.project)
        assertEquals("bound", ChatConnectContract.parseConnection(json(connectionJson(""","project":"bound"""")))?.project)
        assertNull(ChatConnectContract.parseConnection(json(connectionJson(""","project":"other"""")))?.project)
        assertNull(ChatConnectContract.parseConnection(json(connectionJson()))?.project)
    }

    @Test fun reconnectIsOfferedOnlyWhereThePlainSignInReconnects() {
        fun row(toolkit: String, status: String) = ChatConnectContract.parseConnection(json(connectionJson(status = status, toolkit = toolkit)))!!
        assertTrue(CatalogScreenContract.canReconnect(row("gmail", "needs_reconnect"), announced))
        assertFalse(CatalogScreenContract.canReconnect(row("gmail", "active"), announced))
        assertFalse(CatalogScreenContract.canReconnect(row("sentry", "needs_reconnect"), announced))
        assertFalse(CatalogScreenContract.canReconnect(row("context7", "needs_reconnect"), announced))
    }

    // The catalog list.
    private val page = """{"items":[
        {"slug":"gmail","name":"Gmail","description":"Mail","logoUrl":"https://logos.example/gmail.png","authState":"composio_managed"},
        {"slug":"stripe","name":"Stripe","description":"","logoUrl":null,"authState":"personal_key"},
        {"slug":"acme","name":"Acme","description":"x","authState":"needs_setup"},
        {"slug":"sentry","name":"Sentry","description":"x","authState":"composio_managed"},
        {"slug":"BAD SLUG","name":"Bad","description":"x","authState":"composio_managed"},
        {"slug":"nostate","name":"No state","description":"x","authState":"other"},
        {"slug":"nodesc","name":"No description","authState":"composio_managed"}
    ],"nextCursor":"c2"}"""

    @Test fun parsesAPageAndDropsWhatIsNotAService() {
        val parsed = CatalogScreenContract.parsePage(json(page))
        assertEquals(listOf("gmail", "stripe", "acme", "sentry"), parsed.items.map { it.slug })
        assertEquals("c2", parsed.nextCursor)
        assertEquals("https://logos.example/gmail.png", parsed.items[0].logoUrl)
        assertNull(parsed.items[1].logoUrl)
    }

    @Test fun anythingButAnObjectIsAnEmptyPage() {
        for (body in listOf(null, json("[]"), json("null"), json("""{"items":"x"}"""))) {
            assertEquals(CatalogPage(emptyList(), null), CatalogScreenContract.parsePage(body))
        }
    }

    @Test fun aLogoThatIsNotHttpsIsNotKept() {
        val parsed = CatalogScreenContract.parsePage(json("""{"items":[
            {"slug":"a","name":"A","description":"","logoUrl":"http://x.example/a.png","authState":"composio_managed"},
            {"slug":"b","name":"B","description":"","logoUrl":"javascript:alert(1)","authState":"composio_managed"}],"nextCursor":null}"""))
        assertEquals(listOf(null, null), parsed.items.map { it.logoUrl })
    }

    @Test fun theVendorNameIsReplacedInTheServiceText() {
        val parsed = CatalogScreenContract.parsePage(json("""{"items":[{"slug":"a","name":"Composio A","description":"Via Composio","authState":"composio_managed"}]}"""))
        assertEquals("Mexerica Plugins A", parsed.items[0].name)
        assertEquals("Via Mexerica Plugins", parsed.items[0].description)
    }

    @Test fun onlyManagedServicesConnectAndTheOthersExplainWhy() {
        val shown = CatalogScreenContract.listed(CatalogScreenContract.parsePage(json(page)).items)
        assertEquals(listOf("gmail", "stripe", "acme"), shown.map { it.slug })
        assertEquals(listOf(true, false, false), shown.map(CatalogScreenContract::canConnect))
        assertTrue(CatalogScreenContract.needsPreparation(shown))
        assertFalse(CatalogScreenContract.needsPreparation(shown.take(1)))
    }

    @Test fun showMoreAddsThePageWithoutRepeatingAService() {
        val first = CatalogScreenContract.parsePage(json(page)).items
        val next = CatalogPage(listOf(first[0], CatalogEntry("slack", "Slack", "", null, "composio_managed")), null)
        assertEquals(listOf("gmail", "stripe", "acme", "sentry", "slack"), CatalogScreenContract.append(first, next).map { it.slug })
    }

    @Test fun aSearchAsksForTheFirstPageAndShowMoreSendsTheCursor() = runTest {
        val calls = mutableListOf<Call>()
        val picker = CatalogPickerModel(api(calls) { call ->
            if (call.query.contains("cursor" to "c2")) """{"items":[{"slug":"slack","name":"Slack","description":"","authState":"composio_managed"}],"nextCursor":null}"""
            else page
        })
        picker.search("  mail ")
        assertEquals(listOf("q" to "mail"), calls.single().query)
        assertEquals("c2", picker.nextCursor)
        picker.more()
        assertEquals(listOf("q" to "mail", "cursor" to "c2"), calls.last().query)
        assertEquals(listOf("gmail", "stripe", "acme", "sentry", "slack"), picker.items.map { it.slug })
        assertNull(picker.nextCursor)
        picker.search("")
        assertEquals(emptyList<Pair<String, String>>(), calls.last().query)
        assertEquals(4, picker.items.size)
    }

    @Test fun aFailedPageKeepsWhatIsShownAndCanBeRetried() = runTest {
        var fail = false
        val picker = CatalogPickerModel(api { if (fail) throw java.io.IOException("offline") else page })
        picker.search("")
        fail = true
        picker.more()
        assertTrue(picker.failed)
        assertEquals(4, picker.items.size)
        assertEquals("c2", picker.nextCursor)
        fail = false
        picker.more()
        assertFalse(picker.failed)
    }

    @Test fun aClosedCatalogIsAnEmptyListNotAnError() = runTest {
        val picker = CatalogPickerModel(api { throw AgentChatApi.Conflict.Other("composio_catalog_disabled", "", 404) })
        picker.search("")
        assertFalse(picker.failed)
        assertEquals(emptyList<CatalogEntry>(), picker.items)
        assertNull(picker.nextCursor)
    }

    // The calls the screen makes, as the server takes them.
    @Test fun startAsksForTheServiceAndMayNameTheConnectionToReconnect() = runTest {
        val calls = mutableListOf<Call>()
        val api = api(calls) { """{"state":"s1","authorizeUrl":"https://connect.composio.dev/link/x"}""" }
        assertEquals("s1" to "https://connect.composio.dev/link/x", api.start("t1", "gmail"))
        assertEquals(JsonValue.parse("""{"toolkit":"gmail"}"""), calls.last().body)
        api.start("t1", "gmail", id)
        assertEquals("POST", calls.last().method)
        assertEquals("teams/t1/composio-connections/start", calls.last().path)
        assertEquals(JsonValue.parse("""{"toolkit":"gmail","reconnect":"$id"}"""), calls.last().body)
    }

    @Test fun aSignInLinkOutsideTheHostedPageIsRefused() = runTest {
        for (url in listOf("https://evil.example/x", "http://connect.composio.dev/x", "https://connect.composio.dev:8443/x", "https://u@connect.composio.dev/x")) {
            val api = api { """{"state":"s1","authorizeUrl":"$url"}""" }
            val failed = runCatching { api.start("t1", "gmail") }.isFailure
            assertTrue(url, failed)
        }
    }

    @Test fun removeDeletesTheConnectionOfTheTeam() = runTest {
        val calls = mutableListOf<Call>()
        val model = CatalogModel(api(calls) { "" }, "t1")
        model.remove(ChatConnectContract.parseConnection(json(connectionJson()))!!)
        assertEquals(Call("DELETE", "teams/t1/composio-connections/$id", emptyList(), null), calls.single())
    }

    @Test fun renameSendsTheRevisionAndAnEmptyNameRestoresTheAutomaticOne() = runTest {
        val calls = mutableListOf<Call>()
        val model = CatalogModel(api(calls) { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                call.method == "GET" -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
                else -> ""
            }
        }, "t1")
        model.load()
        val connection = model.connections!!.single()
        model.rename(connection, "  Work  ")
        assertEquals(JsonValue.parse("""{"id":"$id","name":"Work","revision":7}"""), calls.last().body)
        assertEquals("PATCH", calls.last().method)
        assertEquals("personal-credentials/connection-names/composio-gmail", calls.last().path)
        model.rename(connection, "   ")
        assertEquals(JsonValue.parse("""{"id":"$id","name":null,"revision":7}"""), calls.last().body)
    }

    @Test fun aConnectionTheNamesApiDoesNotLetRenameIsNotRenamed() = runTest {
        val calls = mutableListOf<Call>()
        val model = CatalogModel(api(calls) { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                else -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":false}]}"""
            }
        }, "t1")
        model.load()
        val before = calls.size
        model.rename(model.connections!!.single(), "x")
        assertEquals(before, calls.size)
        assertNotNull(model.connections)
    }

    // What the chat card relies on does not change.
    @Test fun theChatCardStillStartsWithOnlyTheToolkit() = runTest {
        val calls = mutableListOf<Call>()
        api(calls) { """{"state":"s","authorizeUrl":"https://connect.composio.dev/l"}""" }.start("t1", "github")
        assertEquals(JsonValue.parse("""{"toolkit":"github"}"""), calls.single().body)
    }
}
