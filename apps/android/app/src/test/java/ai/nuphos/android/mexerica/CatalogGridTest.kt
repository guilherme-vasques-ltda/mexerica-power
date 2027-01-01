package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ConnectorCatalog
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** MEP-279: the catalog inside the Connectors list, by the rules of Desktop's `catalog-*.ts`. */
class CatalogGridTest {
    private val categories = CatalogGridContract.order(ConnectorCatalog.categoryOrder, enabled = true)

    private fun entry(slug: String, name: String = slug.replaceFirstChar(Char::uppercase), auth: String = CatalogScreenContract.MANAGED) =
        CatalogEntry(slug, name, "An English description from the catalog.", "https://logos.example/$slug.svg", auth)

    private fun account(id: String, toolkit: String, status: String = "active", service: String = toolkit) =
        CatalogConnection(id, toolkit, service, status, "$service $id", null)

    @Test fun servicesSitInTheirCategoryAndTheRestInMoreServices() {
        assertEquals("Messaging", CatalogGridContract.categoryOf("outlook"))
        assertEquals("Project management", CatalogGridContract.categoryOf("clickup"))
        assertEquals("Document", CatalogGridContract.categoryOf("dropbox"))
        assertEquals("Design", CatalogGridContract.categoryOf("canva"))
        assertEquals(CatalogGridContract.MEETINGS, CatalogGridContract.categoryOf("zoom"))
        assertEquals(CatalogGridContract.SALES, CatalogGridContract.categoryOf("hubspot"))
        assertEquals(CatalogGridContract.RESEARCH, CatalogGridContract.categoryOf("exa"))
        assertEquals("Source control", CatalogGridContract.categoryOf("bitbucket"))
        assertEquals("Observability", CatalogGridContract.categoryOf("datadog"))
        assertEquals("Messaging", CatalogGridContract.categoryOf("gmail"))
        assertEquals("Observability", CatalogGridContract.categoryOf("sentry"))
        assertNull(CatalogGridContract.categoryOf("some_new_service"))
        val cards = CatalogGridContract.cards(listOf(entry("zoom"), entry("some_new_service")), emptyList(), "", categories)
        assertEquals(mapOf("zoom" to CatalogGridContract.MEETINGS, "some_new_service" to CatalogGridContract.MORE), cards.associate { it.slug to it.category })
    }

    @Test fun theServersFilingWinsAndTheTableIsForAServerThatSendsNone() {
        val filed = CatalogGridContract.cards(
            listOf(entry("linkedin").copy(category = "social"), entry("hubspot").copy(category = "finance"), entry("zoom"), entry("quantum").copy(category = "nonsense")),
            emptyList(), "", categories,
        )
        assertEquals(
            mapOf("linkedin" to CatalogGridContract.SOCIAL, "hubspot" to CatalogGridContract.FINANCE, "zoom" to CatalogGridContract.MEETINGS, "quantum" to CatalogGridContract.MORE),
            filed.associate { it.slug to it.category },
        )
        val page = CatalogScreenContract.parsePage(JsonValue.parse("""{"items":[{"slug":"reddit","name":"Reddit","description":"d","authState":"composio_managed","category":"social"}]}"""))
        assertEquals("social", page.items.single().category)
    }

    @Test fun everyServerCategoryHasAPlaceAndWords() {
        val order = CatalogGridContract.order(ConnectorCatalog.categoryOrder, enabled = true)
        for (id in listOf("messaging", "project-management", "document", "design", "source-control", "infrastructure", "observability", "databases",
            "meetings", "sales", "research", "social", "media", "maps", "finance", "ai")) {
            val category = CatalogGridContract.serverCategoryOf(id)
            assertTrue("$id has a place", category in order)
            if (CatalogGridContract.isOurs(category!!)) {
                assertNotNull("$id has a title", CatalogGridContract.titleOf(category))
                assertNotNull("$id has a line", CatalogGridContract.textOf("x", category))
            }
        }
        assertNull(CatalogGridContract.serverCategoryOf("nonsense"))
        assertNull(CatalogGridContract.serverCategoryOf(null))
    }

    @Test fun ourCategoriesFollowTheNativeOnesInOrder() {
        val native = ConnectorCatalog.categoryOrder
        assertEquals(native, CatalogGridContract.order(native, enabled = false))
        val order = CatalogGridContract.order(native, enabled = true)
        assertEquals(native, order.filterNot(CatalogGridContract::isOurs))
        assertEquals(order.indexOf("Project management") + 1, order.indexOf(CatalogGridContract.MEETINGS))
        assertEquals(order.indexOf("Document") + 1, order.indexOf(CatalogGridContract.SALES))
        assertEquals(order.indexOf("Design") + 1, order.indexOf(CatalogGridContract.RESEARCH))
        assertFalse(CatalogGridContract.MORE in order)
        assertEquals(R.string.mexerica_catalog_grid_more, CatalogGridContract.titleOf(CatalogGridContract.MORE))
        assertNull(CatalogGridContract.titleOf("Messaging"))
    }

    @Test fun nativeConnectorsAndCardsShareOneBlockByName() {
        val cards = CatalogGridContract.cards(listOf(entry("airtable"), entry("dropbox")), emptyList(), "", categories)
        val merged = CatalogGridContract.merge(listOf("Notion"), { it }, cards)
        assertEquals(listOf("airtable", "dropbox", "Notion"), merged.map { (it as? CatalogCard)?.slug ?: it })
        assertEquals(listOf("Notion"), CatalogGridContract.merge(listOf("Notion"), { it }, emptyList()))
    }

    @Test fun nativeCategoriesTakeTheDesktopsNames() {
        assertEquals(R.string.mexerica_catalog_grid_title_document, CatalogGridContract.desktopTitleOf("Document"))
        assertEquals(R.string.mexerica_catalog_grid_title_messaging, CatalogGridContract.desktopTitleOf("Messaging"))
        assertEquals(R.string.mexerica_catalog_grid_title_observability, CatalogGridContract.desktopTitleOf("Observability"))
        assertNull(CatalogGridContract.desktopTitleOf("Email"))
        assertNull(CatalogGridContract.desktopTitleOf(CatalogGridContract.MEETINGS))
    }

    @Test fun aServiceWithANativeCardIsListedOnce() {
        val services = listOf("github", "slack", "slackbot", "discordbot", "notion", "sentry", "posthog", "brave_search", "context7_mcp", "hubspot", "gmail")
            .map { entry(it) } + entry("airtable", auth = "needs_setup") + entry("hubspot")
        val cards = CatalogGridContract.cards(services, emptyList(), "", categories)
        assertEquals(listOf("gmail", "hubspot"), cards.map { it.slug })
    }

    @Test fun sentryAndPosthogAccountsShareOneCardEach() {
        val accounts = listOf(account("a", "sentry"), account("b", "sentry"), account("c", "posthog"), account("d", "github"), account("e", "gmail"))
        val cards = CatalogGridContract.cards(listOf(entry("sentry"), entry("gmail")), accounts, "", categories)
        assertEquals(listOf("gmail", "github", "posthog", "sentry").sorted(), cards.map { it.slug }.sorted())
        val sentry = cards.single { it.slug == "sentry" }
        assertEquals("Sentry", sentry.name)
        assertEquals("sentry", sentry.nativeKey)
        assertEquals("Observability", sentry.category)
        assertEquals(2, sentry.accounts.size)
        assertEquals("GitHub", cards.single { it.slug == "github" }.name)
        assertEquals("Source control", cards.single { it.slug == "github" }.category)
        assertEquals(1, cards.single { it.slug == "gmail" }.accounts.size)
    }

    @Test fun accountsOnOneNativeConnectorShareOneCard() {
        val accounts = listOf(account("a", "slackbot"), account("b", "slack"), account("c", "discordbot"))
        val cards = CatalogGridContract.cards(emptyList(), accounts, "", categories)
        assertEquals(listOf("discordbot", "slack"), cards.map { it.slug }.sorted())
        assertEquals(listOf("a", "b"), cards.single { it.slug == "slack" }.accounts.map { it.id }.sorted())
    }

    @Test fun aSavedAccountShowsTheCardsLogoAskedOncePerService() = runTest {
        val asked = mutableListOf<String>()
        val entries = CatalogEntries { slug -> asked += slug; if (slug == "broken") error("offline") else entry(slug) }
        entries.seen(listOf(entry("zoom")))
        val accounts = listOf(account("a", "zoom"), account("b", "airtable"), account("c", "airtable"), account("d", "slackbot"), account("e", "broken"))
        val before = CatalogGridContract.cards(emptyList(), accounts, "", categories, entries.logos)
        assertEquals("https://logos.example/zoom.svg", before.single { it.slug == "zoom" }.logoUrl)
        val unknown = CatalogGridContract.unknown(before, entries.known.keys)
        assertEquals(listOf("airtable", "broken", "slackbot"), unknown.sorted())
        entries.resolve(unknown)
        entries.resolve(listOf("airtable", "broken", "zoom"))
        assertEquals(listOf("airtable", "broken", "broken", "slackbot"), asked.sorted())
        val after = CatalogGridContract.cards(emptyList(), accounts, "airt", categories, entries.logos)
        assertEquals("https://logos.example/airtable.svg", after.single().logoUrl)
        assertTrue(CatalogScreenContract.canConnect(entries.known.getValue("slackbot")!!))
        assertNull(CatalogGridContract.cards(emptyList(), accounts, "", categories, entries.logos).single { it.slug == "broken" }.logoUrl)
    }

    @Test fun aCardKeepsTheCatalogsHttpsLogo() {
        val card = CatalogGridContract.cards(listOf(entry("zoom")), listOf(account("a", "zoom")), "", categories).single()
        assertEquals("https://logos.example/zoom.svg", card.logoUrl)
        val parsed = CatalogScreenContract.parsePage(ai.nuphos.android.data.JsonValue.parse(
            """{"items":[{"slug":"zoom","name":"Zoom","description":"x","authState":"composio_managed","logoUrl":"http://insecure.example/z.png"}]}"""))
        assertNull(parsed.items.single().logoUrl)
    }

    @Test fun theTextIsOursOrTheCategorysNeverTheCatalogs() {
        assertEquals(R.string.mexerica_catalog_grid_text_gmail, CatalogGridContract.textOf("gmail", "Messaging"))
        assertEquals(R.string.mexerica_catalog_grid_line_sales, CatalogGridContract.textOf("mailchimp", CatalogGridContract.SALES))
        assertEquals(R.string.mexerica_catalog_grid_line_research, CatalogGridContract.textOf("exa", CatalogGridContract.RESEARCH))
        assertEquals(R.string.mexerica_catalog_grid_line_other, CatalogGridContract.textOf("some_new_service", CatalogGridContract.MORE))
    }

    @Test fun everyLineIsTranslatedIntoEveryLanguage() {
        val res = File("../mexerica/res")
        fun strings(dir: String) = Regex("""<string name="([a-z_]+)"[^>]*>([^<]*)</string>""")
            .findAll(File(res, "$dir/mexerica_catalog_grid_strings.xml").readText()).associate { it.groupValues[1] to it.groupValues[2] }
        val english = strings("values")
        val locales = res.listFiles()!!.map { it.name }.filter { it.startsWith("values-") && File(res, "$it/mexerica_catalog_strings.xml").exists() }
        assertEquals(21, locales.size)
        for (locale in locales) {
            val translated = strings(locale)
            assertEquals(locale, english.keys - "mexerica_catalog_grid_plugins", translated.keys)
            for ((key, text) in translated) {
                assertFalse("$locale $key is English", text == english[key] && key.removePrefix("mexerica_catalog_grid_") !in setOf("sales", "title_design", "title_cloud", "title_code", "title_messaging"))
                assertFalse("$locale $key names the vendor", text.contains("Composio", ignoreCase = true))
            }
        }
        assertEquals("Mexerica Plugins", english["mexerica_catalog_grid_plugins"])
    }

    @Test fun theCardSaysWhoAndHowMany() {
        assertEquals(CatalogCardState.Action.Connect, CatalogGridContract.state(emptyList()).action)
        val one = CatalogGridContract.state(listOf("Trabalho" to false))
        assertEquals(CatalogCardState(1, 0, "Trabalho"), one)
        assertEquals(CatalogCardState.Action.Manage, one.action)
        assertEquals(CatalogCardState.Action.Reconnect, CatalogGridContract.state(listOf("Trabalho" to true)).action)
        val two = CatalogGridContract.state(listOf("A" to false, "B" to false))
        assertEquals(CatalogCardState(2, 0, null), two)
        assertEquals(CatalogCardState.Action.Manage, two.action)
        val needing = CatalogGridContract.state(listOf("A" to true, "B" to false))
        assertEquals(1, needing.needing)
        assertEquals(CatalogCardState.Action.Reconnect, needing.action)
    }

    @Test fun oneSearchFiltersNativeAndCatalogTogether() {
        val services = listOf(entry("zoom"), entry("hubspot", "HubSpot"), entry("googlemeet", "Google Meet"))
        assertEquals(listOf("googlemeet"), CatalogGridContract.cards(services, emptyList(), "google meet", categories).map { it.slug })
        assertEquals(listOf("hubspot"), CatalogGridContract.cards(services, emptyList(), " HUB ", categories).map { it.slug })
        assertTrue(CatalogGridContract.matches("lin", "Fixture", null, "Linear", "linear"))
        assertFalse(CatalogGridContract.matches("zoom", "Fixture", null, "Linear", "linear"))
        assertTrue(CatalogGridContract.matches("", "anything"))
    }

    @Test fun cardsAreSortedByNameWithinTheList() {
        val cards = CatalogGridContract.cards(listOf(entry("zoom"), entry("calendly"), entry("cal", "Cal.com")), emptyList(), "", categories)
        assertEquals(listOf("Cal.com", "Calendly", "Zoom"), cards.map { it.name })
    }

    // Server one version behind: no catalog announced, so the list keeps its native categories and nothing else.
    @Test fun anOlderServerLeavesTheListAsToday() = runTest {
        for (body in listOf("{}", """{"composioCatalog":true}""")) {
            val calls = mutableListOf<String>()
            val model = CatalogModel(ChatConnectApi { _, path, _, _ -> calls.add(path); body }, "t1")
            model.load()
            assertFalse(model.visible)
            assertEquals(ConnectorCatalog.categoryOrder, CatalogGridContract.order(ConnectorCatalog.categoryOrder, enabled = model.visible))
            assertEquals(listOf("composio-catalog/capabilities"), calls)
        }
        assertFalse(CatalogGridState.Off.enabled)
        assertFalse(CatalogGridState.Off.has("Messaging"))
        assertEquals(ConnectorCatalog.categoryOrder, CatalogGridState.Off.order(ConnectorCatalog.categoryOrder))
    }

    @Test fun anOfferedOfficialTrelloTakesTheMexericaPluginsRowOutOfTheList() {
        fun official(id: String, available: Boolean) = CatalogGridContract.replacedByOfficial(
            listOf(ai.nuphos.android.mexerica.officialmcp.OfficialMcpProvider(id, available, broadOnly = false, connection = null)))

        assertEquals(setOf("trello"), official("trello", true))
        assertEquals(emptySet<String>(), official("trello", false))
        assertEquals(emptySet<String>(), official("higgsfield", true))
        assertEquals(emptySet<String>(), CatalogGridContract.replacedByOfficial(emptyList()))
        assertTrue(CatalogGridState.Off.lists("trello"))
    }

    @Test fun anOfferedOfficialPairLeavesOneCardAndKeepsTheAccounts() {
        for (service in listOf("trello", "confluence", "googlesheets", "mailchimp", "monday")) {
            val accounts = listOf(account("a", service))
            fun slugs(replaced: Set<String>) = CatalogGridContract.cards(
                listOf(entry(service)), accounts, "", categories, replaced = replaced).map { it.slug }

            assertEquals(listOf(service), slugs(emptySet()))
            assertEquals(emptyList<String>(), slugs(setOf(service)))
            assertEquals(listOf("a"), CatalogGridContract.older(accounts, setOf(service), categories).single().accounts.map { it.id })
            assertEquals(emptyList<CatalogCard>(), CatalogGridContract.older(accounts, emptySet(), categories))
            assertEquals(emptyList<CatalogCard>(), CatalogGridContract.older(emptyList(), setOf(service), categories))
        }
    }
}
