package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.BuildConfig
import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.CatalogCard
import ai.nuphos.android.mexerica.CatalogGridContract
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** MEP-1032: the official MCP sign-ins as the server's `official-mcp` routes describe them. */
class OfficialMcpTest {
    private val scheme = BuildConfig.PUBLIC_SCHEME

    private class Call(val method: String, val path: String, val body: JsonValue?)

    private class Fake(val answer: (Call) -> String) {
        val calls = mutableListOf<Call>()
        val api = OfficialMcpApi { method, path, _, body -> Call(method, path, body).also(calls::add).let(answer) }
    }

    private fun list(vararg rows: String) = """{"version":1,"providers":[${rows.joinToString(",")}]}"""
    private fun row(id: String, available: Boolean = true, broadOnly: Boolean = false, status: String? = null) =
        """{"id":"$id","name":"$id","available":$available,"broadOnly":$broadOnly${status?.let { ",\"connection\":{\"provider\":\"$id\",\"status\":\"$it\",\"scopes\":[\"read\"],\"botIds\":[]}" } ?: ""}}"""

    private fun conflict(status: Int, code: String) = AgentChatApi.Conflict.Other(code, "", status)

    @After fun reset() = OfficialMcpReturns.clear()

    @Test fun theProvidersSitInTheirContractCategories() {
        assertEquals(listOf("titanos", "otto", "visor", "higgsfield", "helium10", "junglescout", "conty", "himetrica", "dinzo", "confluence", "rankagents", "bling", "monid", "clerk", "neon", "trello", "treg", "basecamp", "bitbucket", "mailchimp", "monday", "granola", "cal", "tally", "beehiiv", "googlesheets"), OfficialMcpContract.KNOWN.map { it.id })
        assertEquals(listOf("Titanos", "Otto Doti", "Visor Finance", "Higgsfield", "Helium 10", "Jungle Scout", "Conty", "Himetrica", "Dinzo", "Confluence", "Rank Agents", "Bling", "Monid", "Clerk", "Neon", "Trello", "Treg", "Basecamp", "Bitbucket Cloud", "Mailchimp", "monday.com", "Granola", "Cal.com", "Tally", "beehiiv", "Google Sheets"), OfficialMcpContract.KNOWN.map { it.name })
        val providers = OfficialMcpContract.KNOWN.map { OfficialMcpProvider(it.id, true, false, null) }
        assertEquals(setOf("trello", "confluence", "googlesheets", "mailchimp", "monday"), CatalogGridContract.replacedByOfficial(providers))
        assertEquals(
            listOf(CatalogGridContract.SALES, CatalogGridContract.SOCIAL, CatalogGridContract.FINANCE, CatalogGridContract.MEDIA,
                CatalogGridContract.SALES, CatalogGridContract.SALES, CatalogGridContract.SOCIAL, CatalogGridContract.RESEARCH, CatalogGridContract.FINANCE, "Document", CatalogGridContract.RESEARCH, CatalogGridContract.SALES, CatalogGridContract.RESEARCH,
                CatalogGridContract.serverCategoryOf("infrastructure"), CatalogGridContract.serverCategoryOf("infrastructure"), "Project management", CatalogGridContract.RESEARCH,
                "Project management", "Source control", CatalogGridContract.SALES, "Project management",
                CatalogGridContract.MEETINGS, CatalogGridContract.MEETINGS, "Document", CatalogGridContract.SALES, "Document"),
            OfficialMcpContract.cards(providers, "").map { it.category })
        assertEquals(listOf("official-mcp:helium10"), OfficialMcpContract.cards(providers, "helium").map { it.slug })
    }

    @Test fun eachLogoIsBundled() {
        val root = listOf(File("../mexerica/assets/official-mcp-logos"), File("apps/android/mexerica/assets/official-mcp-logos")).first { it.isDirectory }
        OfficialMcpContract.KNOWN.map { it.logo }.forEach { assertTrue(it, File(root, it).isFile) }
        assertTrue(File(root, "ORIGEM.md").isFile)
    }

    @Test fun everyLanguageHasEveryLine() {
        val res = listOf(File("../mexerica/res"), File("apps/android/mexerica/res")).first { it.isDirectory }
        val name = Regex("<string name=\"([^\"]+)\">")
        val lines = res.listFiles { dir -> dir.name.startsWith("values") }!!
            .map { File(it, "mexerica_official_mcp_strings.xml") }
            .filter { it.isFile }
            .associate { file -> file.parentFile!!.name to name.findAll(file.readText()).map { it.groupValues[1] }.toSet() }
        assertTrue(lines.keys.containsAll(listOf("values", "values-pt", "values-pt-rBR")))
        lines.forEach { (language, names) -> assertEquals(language, lines.getValue("values"), names) }
    }

    @Test fun aProviderTheServerHasNotTurnedOnComesAfterTheOnesThatWork() {
        val providers = listOf(OfficialMcpProvider("conty", false, false, null), OfficialMcpProvider("otto", true, false, null))
        val merged = CatalogGridContract.merge(listOf("Reddit"), { it }, OfficialMcpContract.cards(providers, ""))
        assertEquals(listOf("official-mcp:otto", "Reddit", "official-mcp:conty"), merged.map { (it as? CatalogCard)?.slug ?: it })
        assertFalse(OfficialMcpContract.waiting(OfficialMcpProvider("conty", false, false, OfficialMcpConnection("active", emptyList(), emptyList()))))
    }

    @Test fun theListKeepsKnownProvidersAndReadsTheirState() {
        val parsed = OfficialMcpContract.parseList(JsonValue.parse(list(row("titanos", status = "active"), row("unknown"), row("helium10", broadOnly = true),
            row("visor", available = false), row("otto", status = "reconnect"), row("higgsfield", status = "closing"))))!!
        assertEquals(listOf("titanos", "helium10", "visor", "otto", "higgsfield"), parsed.map { it.id })
        assertEquals(listOf(OfficialMcpAction.Manage, OfficialMcpAction.Connect, OfficialMcpAction.Unavailable, OfficialMcpAction.Reconnect, OfficialMcpAction.Closing),
            parsed.map(OfficialMcpContract::action))
        assertEquals(listOf("read"), parsed[0].connection?.scopes)
        assertNull(OfficialMcpContract.parseList(JsonValue.parse("""{"version":2,"providers":[]}""")))
    }

    @Test fun anOlderServerHidesTheCards() = runTest {
        val fake = Fake { throw conflict(404, "not_found") }
        val model = OfficialMcpModel(fake.api, "team1")
        model.load()
        assertNull(model.providers)
        assertEquals("GET", fake.calls.single().method)
        assertEquals("teams/team1/official-mcp", fake.calls.single().path)
    }

    @Test fun aBroadOnlyProviderNeedsTheExplicitAcceptance() = runTest {
        val broad = OfficialMcpProvider("helium10", true, true, null)
        assertFalse(OfficialMcpContract.canStart(broad, acceptedBroad = false))
        assertTrue(OfficialMcpContract.canStart(broad, acceptedBroad = true))
        assertFalse(OfficialMcpContract.canStart(OfficialMcpProvider("visor", false, false, null), acceptedBroad = true))
        val fake = Fake { """{"authorizeUrl":"https://members.helium10.com/oauth?x=1","expiresAt":"later"}""" }
        val model = OfficialMcpModel(fake.api, "team1")
        assertNull(model.start(broad, acceptBroad = false))
        assertTrue(fake.calls.isEmpty())
        assertEquals("https://members.helium10.com/oauth?x=1", model.start(broad, acceptBroad = true))
        val body = fake.calls.single().body!!
        assertEquals(true, body["acceptBroad"]?.boolValue)
        assertTrue(Regex("^[A-Za-z0-9_-]{32,128}$").matches(body["initiator"]?.stringValue!!))
        assertEquals(body["initiator"]?.stringValue, OfficialMcpReturns.waiting()?.initiator)
    }

    @Test fun anAccountThatConnectsOnTheComputerNeverStartsHere() = runTest {
        fun parse(status: String?) = OfficialMcpContract.parseList(JsonValue.parse(
            list(row("titanos", status = status).replace("\"broadOnly\"", "\"desktopOnly\":true,\"broadOnly\""))))!!.single()
        assertEquals(listOf(OfficialMcpAction.Computer, OfficialMcpAction.Computer, OfficialMcpAction.Manage),
            listOf(null, "reconnect", "active").map { OfficialMcpContract.action(parse(it)) })
        val fake = Fake { "{}" }
        assertNull(OfficialMcpModel(fake.api, "team1").start(parse(null), acceptBroad = true))
        assertTrue(fake.calls.isEmpty())
        assertEquals(R.string.mexerica_official_mcp_on_computer, OfficialMcpContract.errorText("official_mcp_desktop_only"))
    }

    @Test fun aNarrowProviderNeverSendsTheAcceptance() = runTest {
        val fake = Fake { """{"authorizeUrl":"https://www.titanos.com.br/oauth","expiresAt":"later"}""" }
        OfficialMcpModel(fake.api, "team1").start(OfficialMcpProvider("titanos", true, false, null), acceptBroad = true)
        assertNull(fake.calls.single().body!!["acceptBroad"])
    }

    @Test fun aSignInPageOffTheProvidersHostIsRefused() = runTest {
        val model = OfficialMcpModel(Fake { """{"authorizeUrl":"https://evil.example/oauth","expiresAt":"later"}""" }.api, "team1")
        assertNull(model.start(OfficialMcpProvider("titanos", true, false, null), acceptBroad = false))
        assertEquals(OfficialMcpNotice.Failed(R.string.mexerica_official_mcp_error_failed), model.notice)
        assertNull(OfficialMcpReturns.waiting())
        assertFalse(OfficialMcpContract.isAuthorizeLink("titanos", "http://www.titanos.com.br/oauth"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("titanos", "https://user@www.titanos.com.br/oauth"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("conty", "https://mcp.appconty.com/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("himetrica", "https://app.himetrica.com/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("dinzo", "https://api.dinzo.com.br/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("confluence", "https://auth.atlassian.com/authorize"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("confluence", "https://acme.atlassian.net/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("basecamp", "https://app.basecamp.com/oauth/authorizations/new"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("bitbucket", "https://auth.atlassian.com/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("mailchimp", "https://oauth.mailchimp.com/oauth2/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("monday", "https://auth.monday.com/oauth2/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("granola", "https://mcp-auth.granola.ai/oauth2/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("cal", "https://mcp.cal.com/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("tally", "https://api.tally.so/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("beehiiv", "https://mcp.beehiiv.com/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("rankagents", "https://rankagents.app/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("clerk", "https://clerk.clerk.com/oauth/authorize"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("clerk", "https://dashboard.clerk.com/oauth/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("neon", "https://mcp.neon.tech/api/authorize"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("neon", "https://neon.tech/api/authorize"))
        assertTrue(OfficialMcpContract.isAuthorizeLink("trello", "https://auth.atlassian.com/authorize"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("trello", "https://trello.com/authorize"))
        assertFalse(OfficialMcpContract.isAuthorizeLink("himetrica", "https://api.dinzo.com.br/oauth/authorize"))
    }

    @Test fun theServersRefusalShowsItsLine() = runTest {
        val model = OfficialMcpModel(Fake { throw conflict(400, "official_mcp_broad_consent") }.api, "team1")
        assertNull(model.start(OfficialMcpProvider("titanos", true, false, null), acceptBroad = false))
        assertEquals(OfficialMcpNotice.Failed(R.string.mexerica_official_mcp_error_broad), model.notice)
        assertEquals(R.string.mexerica_official_mcp_unavailable, OfficialMcpContract.errorText("official_mcp_unavailable"))
        assertEquals(R.string.mexerica_official_mcp_error_neon, OfficialMcpContract.errorText("official_mcp_one_project"))
        assertEquals(R.string.mexerica_official_mcp_error_changed, OfficialMcpContract.errorText("official_mcp_provider_changed"))
    }

    @Test fun theReturnCompletesWithThisInstancesProof() = runTest {
        val fake = Fake { call ->
            when {
                call.path.endsWith("/start") -> """{"authorizeUrl":"https://www.titanos.com.br/oauth","expiresAt":"later"}"""
                call.path.endsWith("/complete") -> """{"provider":"titanos","status":"active","scopes":[],"botIds":[]}"""
                else -> list(row("titanos", status = "active"))
            }
        }
        val model = OfficialMcpModel(fake.api, "team1")
        model.start(OfficialMcpProvider("titanos", true, false, null), acceptBroad = false)
        val initiator = OfficialMcpReturns.waiting()!!.initiator
        assertFalse(OfficialMcpReturns.route("$scheme://official-mcp-callback?state=s&code=c&provider=otto"))
        assertFalse(OfficialMcpReturns.route("$scheme://composio-connection?state=s&code=c&provider=titanos"))
        assertTrue(OfficialMcpReturns.route("$scheme://official-mcp-callback?state=s1&code=c1&provider=titanos"))
        model.complete(OfficialMcpReturns.arrived!!)
        val complete = fake.calls.first { it.path.endsWith("/complete") }
        assertEquals("teams/team1/official-mcp/titanos/complete", complete.path)
        assertEquals(mapOf("state" to "s1", "code" to "c1", "initiator" to initiator),
            listOf("state", "code", "initiator").associateWith { complete.body!![it]?.stringValue })
        assertEquals(OfficialMcpNotice.Connected("titanos"), model.notice)
        assertEquals(OfficialMcpAction.Manage, OfficialMcpContract.action(model.providers!!.single()))
        assertNull(OfficialMcpReturns.waiting())
        assertFalse(OfficialMcpReturns.route("$scheme://official-mcp-callback?state=s1&code=c1&provider=titanos"))
    }

    @Test fun aReturnWithNoSignInWaitingConcludesNothing() {
        assertFalse(OfficialMcpReturns.route("$scheme://official-mcp-callback?state=s&code=c&provider=titanos"))
        assertNull(OfficialMcpReturns.arrived)
    }

    @Test fun aLateOrRefusedReturnShowsItsLine() = runTest {
        var clock = 0L
        val fake = Fake { """{"authorizeUrl":"https://otto.doti.gg/oauth","expiresAt":"later"}""" }
        val model = OfficialMcpModel(fake.api, "team1") { clock }
        val otto = OfficialMcpProvider("otto", true, false, null)
        model.start(otto, acceptBroad = false)
        clock = 11 * 60 * 1000L
        assertTrue(OfficialMcpReturns.route("$scheme://official-mcp-callback?state=s&code=c&provider=otto", now = clock))
        model.complete(OfficialMcpReturns.arrived!!)
        assertEquals(OfficialMcpNotice.Failed(R.string.mexerica_official_mcp_error_expired), model.notice)
        assertTrue(fake.calls.none { it.path.endsWith("/complete") })

        model.start(otto, acceptBroad = false)
        assertTrue(OfficialMcpReturns.route("$scheme://official-mcp-callback?error=access_denied", now = clock))
        model.complete(OfficialMcpReturns.arrived!!)
        assertEquals(OfficialMcpNotice.Failed(R.string.mexerica_official_mcp_error_cancelled), model.notice)
    }

    @Test fun anotherAccountDropsTheSignInInProgress() = runTest {
        OfficialMcpReturns.account("a")
        OfficialMcpModel(Fake { """{"authorizeUrl":"https://otto.doti.gg/oauth","expiresAt":"later"}""" }.api, "team1")
            .start(OfficialMcpProvider("otto", true, false, null), acceptBroad = false)
        assertNotNull(OfficialMcpReturns.waiting())
        OfficialMcpReturns.account("b")
        assertNull(OfficialMcpReturns.waiting())
    }

    @Test fun disconnectingTellsWhenTheProviderKeptTheAccess() = runTest {
        var revoked = false
        val fake = Fake { call -> if (call.method == "DELETE") """{"revoked":$revoked}""" else list(row("visor")) }
        val model = OfficialMcpModel(fake.api, "team1")
        model.disconnect("visor")
        assertEquals("teams/team1/official-mcp/visor", fake.calls.first().path)
        assertEquals(OfficialMcpNotice.Disconnected("visor", revoked = false), model.notice)
        revoked = true
        model.disconnect("visor")
        assertEquals(OfficialMcpNotice.Disconnected("visor", revoked = true), model.notice)
        assertEquals(OfficialMcpAction.Connect, OfficialMcpContract.action(model.providers!!.single()))
    }
}
