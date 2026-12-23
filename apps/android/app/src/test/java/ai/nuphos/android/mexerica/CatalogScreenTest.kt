package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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

    private val started = """{"state":"s1","authorizeUrl":"https://connect.composio.dev/link/x"}"""
    private val connectionRow = ChatConnectContract.parseConnection(json(connectionJson()))!!

    private fun api(calls: MutableList<Call> = mutableListOf(), answer: suspend (Call) -> String) =
        ChatConnectApi { method, path, query, body -> Call(method, path, query, body).also(calls::add).let { answer(it) } }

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

    @Test fun aLogoDisappearsOnlyOnTheThemeTheServerNames() {
        val at = "https://api.example.test/composio-catalog/logos/intercom"
        for (dark in listOf(true, false)) {
            assertEquals(dark, CatalogScreenContract.logoDisappears("$at?v=1&tone=dark", dark))
            assertEquals(!dark, CatalogScreenContract.logoDisappears("$at?v=1&tone=light", dark))
        }
        for (older in listOf(at, "$at?v=1", "$at?v=tone%3Ddark")) assertFalse(CatalogScreenContract.logoDisappears(older, true))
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
        val shown = CatalogScreenContract.listed(CatalogScreenContract.parsePage(json(page)).items, showSetup = true)
        assertEquals(listOf("gmail", "stripe", "acme"), shown.map { it.slug })
        assertEquals(listOf(true, false, false), shown.map(CatalogScreenContract::canConnect))
        assertTrue(CatalogScreenContract.needsPreparation(shown))
        assertFalse(CatalogScreenContract.needsPreparation(shown.take(1)))
    }

    @Test fun servicesWaitingOnServerSetupAreHiddenByDefault() {
        assertFalse(CatalogScreenContract.SHOW_SETUP_SERVICES)
        val items = CatalogScreenContract.parsePage(json(page)).items
        val shown = CatalogScreenContract.listed(items)
        assertEquals(listOf("gmail", "stripe"), shown.map { it.slug })
        assertTrue(shown.none { it.authState == CatalogScreenContract.NEEDS_SETUP })
        val grid = CatalogGridContract.cards(items, emptyList(), "", CatalogGridContract.order(ai.nuphos.android.model.ConnectorCatalog.categoryOrder, enabled = true))
        assertTrue(grid.none { it.slug == "acme" || ChatConnectContract.isQueryCard(it.slug) })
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
        assertEquals(Call("DELETE", "teams/t1/composio-connections/$id", emptyList(), null), calls.first())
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
        val sent = calls.last { it.method == "PATCH" }
        assertEquals(JsonValue.parse("""{"id":"$id","name":"Work","revision":7}"""), sent.body)
        assertEquals("personal-credentials/connection-names/composio-gmail", sent.path)
        model.rename(connection, "   ")
        assertEquals(JsonValue.parse("""{"id":"$id","name":null,"revision":7}"""), calls.last { it.method == "PATCH" }.body)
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

    // Review (MEP-79): one change at a time, so a second sign-in never replaces the first one's state.
    @Test fun aSecondStartWhileTheFirstRunsAsksForNothing() = runTest {
        val calls = mutableListOf<Call>()
        val gate = CompletableDeferred<String>()
        val model = CatalogModel(api(calls) { gate.await() }, "t1")
        var first: Pair<String, String>? = null
        launch { first = model.start("gmail") }
        runCurrent()
        assertTrue(model.busy)
        assertNull(model.start("gmail", id))
        assertFalse(model.remove(connectionRow))
        assertEquals(CatalogRename.Busy, model.rename(connectionRow, "x"))
        assertEquals(1, calls.size)
        gate.complete(started)
        runCurrent()
        assertEquals("s1", first?.first)
        assertFalse(model.busy)
    }

    @Test fun aStartWhileARemovalRunsIsRefused() = runTest {
        val calls = mutableListOf<Call>()
        val gate = CompletableDeferred<String>()
        val model = CatalogModel(api(calls) { gate.await() }, "t1")
        var removed: Boolean? = null
        launch { removed = model.remove(connectionRow) }
        runCurrent()
        assertTrue(model.busy)
        assertNull(model.start("gmail"))
        assertEquals(listOf("DELETE"), calls.map { it.method })
        gate.complete("")
        runCurrent()
        assertEquals(true, removed)
        assertFalse(model.busy)
    }

    @Test fun aFailedChangeFreesTheNextOne() = runTest {
        val model = CatalogModel(api { throw AgentChatApi.Conflict.Other("composio_connection_pending_limit", "x", 429) }, "t1")
        assertTrue(runCatching { model.start("gmail") }.isFailure)
        assertFalse(model.busy)
        assertTrue(runCatching { model.remove(connectionRow) }.isFailure)
        assertFalse(model.busy)
    }

    // Review (MEP-79): a refused rename is told by its code, never by the server's words.
    private suspend fun renameWith(code: String?): CatalogRename {
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                call.method == "GET" -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
                else -> throw AgentChatApi.Conflict.Other(code, "That name is taken", 409)
            }
        }, "t1")
        model.load()
        return model.rename(model.connections!!.single(), "Work")
    }

    @Test fun aRefusedRenameIsToldByItsCode() = runTest {
        assertEquals(CatalogRename.Unavailable, renameWith("connection_name_unavailable"))
        assertEquals(CatalogRename.Invalid, renameWith("invalid_connection_name"))
        for (code in listOf("connection_name_changed", "connection_identity_changed", "connection_names_changed")) {
            assertEquals(code, CatalogRename.Stale, renameWith(code))
        }
        assertEquals(CatalogRename.Failed, renameWith("other"))
        assertEquals(CatalogRename.Failed, renameWith(null))
    }

    @Test fun aRenameThatWorksIsDone() = runTest {
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                call.method == "GET" -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
                else -> ""
            }
        }, "t1")
        model.load()
        assertEquals(CatalogRename.Done, model.rename(model.connections!!.single(), "Work"))
        assertFalse(model.busy)
    }

    // Review (MEP-79): what the server stops announcing leaves no action on screen.
    private fun announcedThen(second: suspend (Call) -> String): CatalogModel {
        var round = 0
        return CatalogModel(api { call ->
            if (call.path == "composio-catalog/capabilities") round += 1
            if (round == 1) when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                else -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
            } else second(call)
        }, "t1")
    }

    @Test fun aFailedCapabilitiesReadAfterAGoodLoadClearsEverything() = runTest {
        val model = announcedThen { throw java.io.IOException("offline") }
        model.load()
        assertTrue(model.visible)
        assertNotNull(model.renamable(model.connections!!.single()))
        model.load()
        assertFalse(model.visible)
        assertNull(model.capabilities?.takeIf { CatalogScreenContract.available(it) })
        assertNull(model.connections)
        assertEquals(emptyMap<String, NamedConnection>(), model.names)
    }

    @Test fun anOlderServerAfterARollbackClearsEverything() = runTest {
        for (second in listOf<(Call) -> String>({ throw AgentChatApi.Conflict.Other("route_not_found", "", 404) }, { "{}" }, { "not json at all" })) {
            val model = announcedThen(second)
            model.load()
            assertTrue(model.visible)
            model.load()
            assertFalse(model.visible)
            assertNull(model.connections)
            assertEquals(emptyMap<String, NamedConnection>(), model.names)
        }
    }

    @Test fun aFailedConnectionsReadAfterAGoodLoadKeepsNoStaleRows() = runTest {
        val model = announcedThen { call ->
            if (call.path == "composio-catalog/capabilities") """{"composioCatalog":true,"composioConnections":true}"""
            else throw java.io.IOException("offline")
        }
        model.load()
        model.load()
        assertTrue(model.loadFailed)
        assertNull(model.connections)
        assertEquals(emptyMap<String, NamedConnection>(), model.names)
    }

    // Review (MEP-79): the rows of an earlier search are not actionable while the new one loads.
    @Test fun aNewSearchClearsTheRowsOfTheEarlierOneAtOnce() = runTest {
        val gate = CompletableDeferred<String>()
        val picker = CatalogPickerModel(api { call -> if (call.query.contains("q" to "slack")) gate.await() else page })
        picker.search("")
        assertEquals(4, picker.items.size)
        launch { picker.search("slack") }
        runCurrent()
        assertTrue(picker.loading)
        assertEquals(emptyList<CatalogEntry>(), picker.items)
        assertNull(picker.nextCursor)
        gate.complete("""{"items":[{"slug":"slack","name":"Slack","description":"","authState":"composio_managed"}],"nextCursor":null}""")
        runCurrent()
        assertEquals(listOf("slack"), picker.items.map { it.slug })
        assertFalse(picker.loading)
    }

    @Test fun aSlowOlderSearchNeverFillsTheNewerOne() = runTest {
        val gate = CompletableDeferred<String>()
        val picker = CatalogPickerModel(api { call -> if (call.query.contains("q" to "old")) gate.await() else page })
        launch { picker.search("old") }
        runCurrent()
        picker.search("")
        assertEquals(4, picker.items.size)
        gate.complete("""{"items":[{"slug":"slack","name":"Slack","description":"","authState":"composio_managed"}],"nextCursor":null}""")
        runCurrent()
        assertEquals(listOf("gmail", "stripe", "acme", "sentry"), picker.items.map { it.slug })
    }

    // Review (MEP-79), round 2: the rows of the earlier search are not actionable while the new text waits for its request.
    @Test fun typingClearsTheRowsBeforeTheSearchIsAsked() = runTest {
        val calls = mutableListOf<Call>()
        val picker = CatalogPickerModel(api(calls) { page })
        picker.search("")
        assertEquals(4, picker.items.size)
        assertEquals("c2", picker.nextCursor)
        picker.typing()
        assertEquals(emptyList<CatalogEntry>(), picker.items)
        assertNull(picker.nextCursor)
        assertTrue(picker.loading)
        picker.more()
        assertEquals(1, calls.size)
    }

    @Test fun anAnswerThatArrivesWhileTheNewTextWaitsIsDropped() = runTest {
        val gate = CompletableDeferred<String>()
        val picker = CatalogPickerModel(api { call -> if (call.query.contains("q" to "old")) gate.await() else page })
        launch { picker.search("old") }
        runCurrent()
        picker.typing()
        gate.complete(page)
        runCurrent()
        assertEquals(emptyList<CatalogEntry>(), picker.items)
        assertTrue(picker.loading)
    }

    // Review (MEP-79), round 2: the model stays busy until the list is read again, and the outcome is told first.
    private fun renameServer(
        events: MutableList<String>,
        patch: () -> String = { "" },
        capabilitiesFail: () -> Boolean = { false },
    ) = api { call ->
        when {
            call.path == "composio-catalog/capabilities" -> {
                if (capabilitiesFail()) throw java.io.IOException("offline")
                """{"composioCatalog":true,"composioConnections":true}"""
            }
            call.path == "teams/t1/composio-connections" -> {
                events += "list"
                """{"version":1,"connections":[${connectionJson()}]}"""
            }
            call.method == "PATCH" -> patch().also { events += "patch" }
            else -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
        }
    }

    @Test fun aRenameKeepsTheModelBusyUntilTheListIsReadAndTellsTheOutcomeFirst() = runTest {
        val slow = CompletableDeferred<String>()
        val calls = mutableListOf<Call>()
        var round = 0
        val busyModel = CatalogModel(api(calls) { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> {
                    round += 1
                    if (round > 1) slow.await()
                    """{"version":1,"connections":[${connectionJson()}]}"""
                }
                call.method == "PATCH" -> ""
                else -> """{"version":1,"connections":[{"id":"$id","displayName":"Gmail 1","name":null,"revision":7,"editable":true}]}"""
            }
        }, "t1")
        busyModel.load()
        val outcomes = mutableListOf<String>()
        launch { busyModel.rename(busyModel.connections!!.single(), "Work") { outcomes += "told:${it.name}:patches=${calls.count { c -> c.method == "PATCH" }}:reads=$round" } }
        runCurrent()
        assertTrue(busyModel.busy)
        assertEquals(listOf("told:Done:patches=1:reads=1"), outcomes)
        assertEquals(CatalogRename.Busy, busyModel.rename(busyModel.connections!!.single(), "Again"))
        assertEquals(1, calls.count { it.method == "PATCH" })
        slow.complete("")
        runCurrent()
        assertFalse(busyModel.busy)
        assertEquals(2, round)
    }

    @Test fun aRefusedRenameIsToldAndDoesNotReadTheCapabilitiesAgain() = runTest {
        val events = mutableListOf<String>()
        var offline = false
        val model = CatalogModel(renameServer(events, patch = { throw AgentChatApi.Conflict.Other("connection_name_unavailable", "taken", 409) },
            capabilitiesFail = { offline }), "t1")
        model.load()
        offline = true
        val told = mutableListOf<CatalogRename>()
        assertEquals(CatalogRename.Unavailable, model.rename(model.connections!!.single(), "Work") { told += it })
        assertEquals(listOf(CatalogRename.Unavailable), told)
        assertTrue(model.visible)
        assertNotNull(model.connections)
        assertFalse(model.busy)
    }

    @Test fun aStaleRenameIsToldBeforeTheListIsReadAgain() = runTest {
        val events = mutableListOf<String>()
        val model = CatalogModel(renameServer(events, patch = { throw AgentChatApi.Conflict.Other("connection_names_changed", "x", 409) }), "t1")
        model.load()
        events.clear()
        val told = mutableListOf<String>()
        model.rename(model.connections!!.single(), "Work") { told += "told after ${events.joinToString()}" }
        assertEquals(listOf("told after "), told)
        assertEquals(listOf("list"), events)
    }

    // Review (MEP-79), round 3: the warning is given before the read, so it is not lost when the read fails and the section goes.
    @Test fun aStaleRenameIsToldEvenWhenTheRereadFailsAndTheSectionGoes() = runTest {
        val events = mutableListOf<String>()
        var offline = false
        val model = CatalogModel(renameServer(events, patch = { offline = true; throw AgentChatApi.Conflict.Other("connection_names_changed", "x", 409) },
            capabilitiesFail = { offline }), "t1")
        model.load()
        val told = mutableListOf<CatalogRename>()
        val visibleWhenTold = mutableListOf<Boolean>()
        val result = model.rename(model.connections!!.single(), "Work") { told += it; visibleWhenTold += model.visible }
        assertEquals(CatalogRename.Stale, result)
        assertEquals(listOf(CatalogRename.Stale), told)
        assertEquals(listOf(true), visibleWhenTold)
        assertFalse(model.visible)
        assertFalse(model.busy)
    }

    @Test fun theSearchFieldAcceptsATextOnlyWhenItChanges() {
        val full = "a".repeat(120)
        assertNull(CatalogScreenContract.acceptedQuery(full, full + "b"))
        assertNull(CatalogScreenContract.acceptedQuery("mail", "mail"))
        assertEquals("mails", CatalogScreenContract.acceptedQuery("mail", "mails"))
        assertEquals(full, CatalogScreenContract.acceptedQuery("", full + "bcd"))
        assertEquals("", CatalogScreenContract.acceptedQuery("a", ""))
    }

    // Review (MEP-79), round 4: two edits in one frame (mail, mails, mail) end on the same text; the search must still restart.
    @Test fun twoEditsThatEndOnTheSameTextStillRestartTheSearch() = runTest {
        val picker = CatalogPickerModel(api { page })
        picker.search("mail")
        val before = picker.edits
        var query = "mail"
        CatalogScreenContract.acceptedQuery(query, "mails")?.let { query = it; picker.typing() }
        CatalogScreenContract.acceptedQuery(query, "mail")?.let { query = it; picker.typing() }
        assertEquals("mail", query)
        assertTrue(picker.loading)
        assertNotEquals(before, picker.edits)
        picker.search(query)
        assertFalse(picker.loading)
        assertEquals(listOf("gmail"), CatalogScreenContract.listed(picker.items).map { it.slug }.take(1))
    }

    @Test fun clearingAndPastingTheSearchTextAlsoRestartIt() = runTest {
        val picker = CatalogPickerModel(api { page })
        picker.search("mail")
        var edits = picker.edits
        var query = "mail"
        for (typed in listOf("", "x".repeat(300), "a".repeat(120) + "b", "")) {
            val accepted = CatalogScreenContract.acceptedQuery(query, typed)
            if (accepted != null) { query = accepted; picker.typing() }
            val changed = picker.edits != edits
            assertEquals(accepted != null, changed)
            assertEquals(accepted != null, picker.loading)
            edits = picker.edits
        }
        assertEquals("", query)
    }

    // Review (MEP-79), round 3: a click queued before the list changed connects nothing.
    @Test fun aClickOnAnEntryOfAnEarlierListConnectsNothing() = runTest {
        val picker = CatalogPickerModel(api { page })
        picker.search("")
        assertEquals("gmail", picker.connectable("gmail")?.slug)
        assertNull(picker.connectable("stripe"))
        assertNull(picker.connectable("acme"))
        assertNull(picker.connectable("sentry"))
        assertNull(picker.connectable("nowhere"))
        picker.typing()
        assertNull(picker.connectable("gmail"))
    }

    @Test fun aClickWhileANewSearchLoadsConnectsNothingAndTheNewListIsClickable() = runTest {
        val gate = CompletableDeferred<String>()
        val picker = CatalogPickerModel(api { call -> if (call.query.contains("q" to "slack")) gate.await() else page })
        picker.search("")
        launch { picker.search("slack") }
        runCurrent()
        assertNull(picker.connectable("gmail"))
        gate.complete("""{"items":[{"slug":"slack","name":"Slack","description":"","authState":"composio_managed"}],"nextCursor":null}""")
        runCurrent()
        assertNull(picker.connectable("gmail"))
        assertEquals("slack", picker.connectable("slack")?.slug)
    }

    // Review (MEP-79), round 3: two reads may overlap; the newest one is the one that stays.
    @Test fun anOlderSlowReadNeverReplacesANewerOne() = runTest {
        val gate = CompletableDeferred<String>()
        var round = 0
        val model = CatalogModel(api { call ->
            if (call.path == "composio-catalog/capabilities") {
                round += 1
                if (round == 1) gate.await()
                """{"composioCatalog":true,"composioConnections":true}"""
            } else if (call.path == "teams/t1/composio-connections") {
                if (gate.isCompleted) """{"version":1,"connections":[${connectionJson()}]}""" else """{"version":1,"connections":[]}"""
            } else """{"version":1,"connections":[]}"""
        }, "t1")
        launch { model.load() }
        runCurrent()
        model.load()
        assertEquals(emptyList<CatalogConnection>(), model.connections)
        gate.complete("")
        runCurrent()
        assertEquals(emptyList<CatalogConnection>(), model.connections)
    }

    @Test fun aRemovalKeepsTheModelBusyUntilTheListIsReadAgain() = runTest {
        val slow = CompletableDeferred<String>()
        var round = 0
        val model = CatalogModel(api { call ->
            when {
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.method == "DELETE" -> ""
                call.path == "teams/t1/composio-connections" -> {
                    round += 1
                    if (round > 1) slow.await()
                    """{"version":1,"connections":[${connectionJson()}]}"""
                }
                else -> """{"version":1,"connections":[]}"""
            }
        }, "t1")
        model.load()
        launch { model.remove(model.connections!!.single()) }
        runCurrent()
        assertTrue(model.busy)
        assertNull(model.start("gmail"))
        slow.complete("")
        runCurrent()
        assertFalse(model.busy)
    }

    // What the chat card relies on does not change.
    @Test fun theChatCardStillStartsWithOnlyTheToolkit() = runTest {
        val calls = mutableListOf<Call>()
        api(calls) { """{"state":"s","authorizeUrl":"https://connect.composio.dev/l"}""" }.start("t1", "github")
        assertEquals(JsonValue.parse("""{"toolkit":"github"}"""), calls.single().body)
    }

    // A server that keeps a row private, and shows the account in the service (MEP-291 on the server).
    @Test fun identityAndShareableAreReadWhenPresentAndIgnoredWhenAbsentOrInvalid() {
        val present = ChatConnectContract.parseConnection(json(connectionJson(""","shareable":false""")))!!
        assertEquals("a@b.c", present.identity)
        assertEquals(false, present.shareable)
        val absent = ChatConnectContract.parseConnection(json("""{"id":"$id","toolkit":"gmail","serviceName":"Gmail","status":"active","displayName":"Gmail 1","name":null,"number":1}"""))!!
        assertNull(absent.identity)
        assertNull(absent.shareable)
        val invalid = ChatConnectContract.parseConnection(json(connectionJson().replace("\"a@b.c\"", "7").dropLast(1) + ""","shareable":"no"}"""))!!
        assertNull(invalid.identity)
        assertNull(invalid.shareable)
        assertNull(ChatConnectContract.parseConnection(json(connectionJson().replace("\"a@b.c\"", "null")))!!.identity)
        assertNull(ChatConnectContract.parseConnection(json(connectionJson().replace("\"a@b.c\"", "\" \"")))!!.identity)
        assertEquals(true, ChatConnectContract.parseConnection(json(connectionJson(""","shareable":true""")))!!.shareable)
    }

    @Test fun aPrivateRowOffersNoShareAndNeitherDoesAScreenWithoutTeamShares() {
        val shares = TeamScreens(team = true, shares = true)
        assertTrue(CatalogScreenContract.canShare(connectionRow, shares))
        assertTrue(CatalogScreenContract.canShare(connectionRow.copy(shareable = true), shares))
        assertFalse(CatalogScreenContract.canShare(connectionRow.copy(shareable = false), shares))
        assertFalse(CatalogScreenContract.canShare(connectionRow.copy(status = "needs_reconnect"), shares))
        assertFalse(CatalogScreenContract.canShare(connectionRow, TeamContract.screens(null)))
        assertFalse(CatalogScreenContract.canShare(connectionRow, TeamScreens(team = false, shares = false)))
    }

    @Test fun theRowShowsTheAccountUnlessItIsTheLabelOrHidden() {
        assertEquals("a@b.c", CatalogScreenContract.account(connectionRow, "Gmail 1"))
        assertNull(CatalogScreenContract.account(connectionRow, "a@b.c"))
        assertNull(CatalogScreenContract.account(connectionRow.copy(identity = null), "Gmail 1"))
    }

    @Test fun askingToShareAConnectionThatIsGoneSaysItCouldNotBeShared() {
        assertEquals(R.string.mexerica_team_reason_share_gone, shareReason(TeamContract.error("connection_not_found")))
        assertEquals(R.string.mexerica_team_reason_gone, teamReason(TeamContract.error("connection_not_found")))
        assertEquals(R.string.mexerica_team_reason_limit, shareReason(TeamError.Limit))
    }

    @Test fun aRemovalRefusedBecauseTheConnectionChangedReloadsTheListAndSaysSo() = runTest {
        val calls = mutableListOf<Call>()
        val model = CatalogModel(api(calls) { call ->
            when {
                call.method == "DELETE" -> throw AgentChatApi.Conflict.Other("composio_connection_changed", "", 409)
                call.path == "composio-catalog/capabilities" -> """{"composioCatalog":true,"composioConnections":true}"""
                call.path == "teams/t1/composio-connections" -> """{"version":1,"connections":[${connectionJson()}]}"""
                else -> throw AgentChatApi.Conflict.Other("connection_names_disabled", "", 404)
            }
        }, "t1")
        val error = runCatching { model.remove(connectionRow) }.exceptionOrNull()
        assertEquals(R.string.mexerica_catalog_remove_changed, CatalogScreenContract.removeReason((error as? AgentChatApi.Conflict.Other)?.code))
        assertTrue(calls.any { it.method == "GET" && it.path == "teams/t1/composio-connections" })
        assertNull(CatalogScreenContract.removeReason("connection_not_found"))
    }
}
