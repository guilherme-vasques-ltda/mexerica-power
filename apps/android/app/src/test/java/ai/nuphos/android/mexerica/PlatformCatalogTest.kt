package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** MEP-1586: the Connectors screen's Mexerica Plugins group, by the contract Desktop's `shared/mexerica/plugin-catalog.ts` and the server share. */
class PlatformCatalogTest {
    private fun json(text: String) = JsonValue.parse(text)!!

    private fun row(id: String = "acme.notes", name: String = "Notes", state: String = "available", origin: String = "installed", extra: String = "") =
        """{"id":"$id","name":"$name","description":"Keeps notes.","version":"1.0.0","origin":"$origin","kind":["tool"],"state":"$state"$extra}"""

    private fun catalog(vararg rows: String, version: Int = 1) = """{"version":$version,"plugins":[${rows.joinToString(",")}]}"""

    private val announced = """{"platform":{"version":1,"apiVersion":1}}"""

    private data class Call(val method: String, val path: String)

    private fun api(calls: MutableList<Call> = mutableListOf(), answer: suspend (String) -> String) =
        PlatformCatalogApi { method, path, _, _ -> calls.add(Call(method, path)); answer(path) }

    private fun plugins(vararg rows: String) = PlatformCatalogContract.decodeCatalog(json(catalog(*rows)))!!

    @Test fun onlyTheExactAnnouncedVersionsCount() {
        assertTrue(PlatformCatalogContract.announced(json(announced)))
        for (body in listOf("{}", "[]", """{"platform":{}}""", """{"platform":{"version":1}}""", """{"platform":{"version":2,"apiVersion":1}}""",
            """{"platform":{"version":1,"apiVersion":2}}""", """{"platform":{"version":"1","apiVersion":"1"}}""", """{"platform":null}""")) {
            assertFalse(body, PlatformCatalogContract.announced(json(body)))
        }
        assertFalse(PlatformCatalogContract.announced(null))
    }

    @Test fun aServerOneVersionBehindIsAskedOnlyForItsCapabilitiesAndStaysAsItWas() = runTest {
        for (body in listOf("{}", "[]", """{"composioCatalog":true}""", "")) {
            val calls = mutableListOf<Call>()
            assertEquals(body, PlatformResult.NotAvailable, api(calls) { body }.read("t1"))
            assertEquals(body, listOf(Call("GET", "mexerica-plugins/v1/t1/capabilities")), calls)
        }
    }

    @Test fun aRefusalOrAFailureIsNotAvailableWithoutAnError() = runTest {
        for (code in listOf("not_found", "route_not_found", "session_required", "forbidden")) {
            assertEquals(code, PlatformResult.NotAvailable, api { throw AgentChatApi.Conflict.Other(code, "", 404) }.read("t1"))
        }
        assertEquals(PlatformResult.NotAvailable, api { throw java.io.IOException("offline") }.read("t1"))
        assertEquals(PlatformResult.NotAvailable, api { if (it.endsWith("capabilities")) announced else throw java.io.IOException("offline") }.read("t1"))
    }

    @Test fun anAnnouncedServerIsReadCapabilitiesFirstThenTheCatalog() = runTest {
        val calls = mutableListOf<Call>()
        val result = api(calls) { if (it.endsWith("capabilities")) announced else catalog(row()) }.read("t1")
        assertEquals(listOf("mexerica-plugins/v1/t1/capabilities", "mexerica-plugins/v1/t1/catalog"), calls.map { it.path })
        assertTrue(calls.all { it.method == "GET" })
        assertEquals(listOf("acme.notes"), (result as PlatformResult.Available).plugins.map { it.id })
    }

    @Test fun aTeamIdThatCouldChangeThePathIsNeverSent() = runTest {
        val calls = mutableListOf<Call>()
        for (id in listOf("", "a/b", "../x")) assertEquals(id, PlatformResult.NotAvailable, api(calls) { announced }.read(id))
        assertTrue(calls.isEmpty())
    }

    @Test fun aMalformedAnswerIsAllOrNothing() = runTest {
        val bad = listOf(
            catalog(row(), row(id = "")),
            """{"version":1,"plugins":[{"id":"x","name":"X","description":"d","version":"1","origin":3,"kind":[],"state":"available"}]}""",
            catalog(row(), version = 2),
            """{"version":1}""",
            """{"version":1,"plugins":[{"id":"a"}]}""",
            catalog(row(extra = ""), """{"id":"x","name":"X","description":"d","version":"1","origin":"installed","kind":[1],"state":"available"}"""),
            "[]",
        )
        for (body in bad) {
            assertNull(body, PlatformCatalogContract.decodeCatalog(json(body)))
            assertEquals(body, PlatformResult.NotAvailable, api { if (it.endsWith("capabilities")) announced else body }.read("t1"))
        }
        assertNull(PlatformCatalogContract.decodeCatalog(json(catalog(*Array(201) { row(id = "p$it") }))))
        assertEquals(200, PlatformCatalogContract.decodeCatalog(json(catalog(*Array(200) { row(id = "p$it") })))!!.size)
    }

    @Test fun anItemWithAnOriginOrStateThisAppDoesNotKnowIsLeftOutAndTheCatalogStays() {
        val kept = plugins(row(id = "a", origin = "official"), row(id = "b", state = "broken"), row(id = "c"))
        assertEquals(listOf("c"), kept.map { it.id })
    }

    @Test fun theOriginsTheServerSendsAreBuiltinInstalledAndRemote() {
        val decoded = plugins(row(id = "a", origin = "builtin"), row(id = "b", origin = "installed"), row(id = "c", origin = "remote"))
        assertEquals(listOf(PluginOrigin.Builtin, PluginOrigin.Installed, PluginOrigin.Remote), decoded.map { it.origin })
    }

    @Test fun anUnknownFieldFromANewerServerIsIgnored() {
        assertEquals(1, plugins(row(extra = ""","futureField":{"a":1}""")).size)
    }

    @Test fun oneCardPerIdentityKeepingTheFirst() {
        val cards = PlatformCatalogContract.cards(plugins(row(name = "First"), row(name = "Second"), row(id = "acme.other", name = "Other")))
        assertEquals(listOf("acme.notes", "acme.other"), cards.map { it.key })
        assertEquals("First", cards[0].name)
    }

    @Test fun whoAlreadyHasATileIsNotRepeated() {
        val own = listOf("mexerica.whatsapp", "mexerica.capy", "mexerica.devin", "mexerica.cursor", "mexerica.paradev", "mexerica.t3", "mexerica.cloudroom")
        val cards = PlatformCatalogContract.cards(plugins(*own.map { row(id = it) }.toTypedArray(), row(id = "mexerica.gmail"), row(id = "mexerica.unknown")))
        assertEquals(listOf("mexerica.gmail", "mexerica.unknown"), cards.map { it.key })
    }

    @Test fun statesBecomeStatusesWithOneSimpleSentenceEach() {
        val cards = PlatformCatalogContract.cards(plugins(row(id = "a", state = "available"), row(id = "b", state = "unavailable"), row(id = "c", state = "error")))
        assertEquals(listOf(PlatformStatus.Active, PlatformStatus.Off, PlatformStatus.Unavailable), cards.map { it.status })
        assertEquals(R.string.mexerica_platform_off, cards[1].status.text)
        assertEquals(R.string.mexerica_platform_reason_unavailable, cards[2].status.reason)
    }

    @Test fun originsAreNamedForThePerson() {
        val cards = PlatformCatalogContract.cards(plugins(row(id = "a", origin = "builtin"), row(id = "b", origin = "installed"), row(id = "c", origin = "remote")))
        assertEquals(listOf(R.string.mexerica_platform_origin_builtin, R.string.mexerica_platform_origin_third_party, R.string.mexerica_platform_origin_third_party), cards.map { it.origin })
    }

    @Test fun noInternalPartNameReachesACard() {
        for (leak in listOf("mexerica.notes", "nuphos-core", "mcp__tool", "Mexerica Engine", "runtime x", "the harness")) {
            val card = PlatformCatalogContract.cards(plugins(
                """{"id":"acme.x","name":"$leak","description":"$leak","version":"1","origin":"installed","kind":[],"state":"available"}"""))[0]
            assertNull(leak, card.name)
            assertEquals(leak, "", card.description)
        }
    }

    @Test fun theVendorNameIsWrittenAsMexericaPlugins() {
        val card = PlatformCatalogContract.cards(plugins(
            """{"id":"acme.x","name":"Composio","description":"Connect through Composio","version":"1","origin":"installed","kind":[],"state":"available"}"""))[0]
        assertEquals("Mexerica Plugins", card.name)
        assertEquals("Connect through Mexerica Plugins", card.description)
    }

    @Test fun gmailUsesItsOwnTranslatedLine() {
        val card = PlatformCatalogContract.cards(plugins(row(id = "mexerica.gmail", name = "Gmail")))[0]
        assertEquals(R.string.mexerica_platform_gmail, card.descriptionRes)
    }

    @Test fun anEmptyCatalogIsAvailableAndEmpty() {
        assertEquals(emptyList<PlatformPlugin>(), plugins())
    }

    @Test fun everyRefusalCodeIsAPlainSentenceAndAnUnknownOneIsGeneric() {
        val codes = listOf("plugin_suspended", "team_not_approved", "holder_not_granted", "bot_not_granted", "channel_not_granted", "server_denied",
            "legacy_denied", "overlay_denied", "not_declared", "unavailable", "plugin_permission_denied")
        val sentences = codes.map(PlatformCatalogContract::refusalText)
        assertTrue(sentences.none { it == R.string.mexerica_platform_refusal_default })
        assertEquals(R.string.mexerica_platform_refusal_default, PlatformCatalogContract.refusalText("something_new"))
        assertEquals(R.string.mexerica_platform_refusal_default, PlatformCatalogContract.refusalText(null))
        assertNotEquals(PlatformCatalogContract.refusalText("plugin_suspended"), PlatformCatalogContract.refusalText("server_denied"))
    }
}
