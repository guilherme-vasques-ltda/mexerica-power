package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.model.ConnectorCatalog
import androidx.annotation.StringRes

/** A Mexerica Plugins service as a card of the Connectors list, with the member's accounts on it. */
data class CatalogCard(
    val slug: String,
    val name: String,
    val logoUrl: String?,
    val category: String,
    /** The native connector the service is, when it is one; its logo and name are the native card's. */
    val nativeKey: String?,
    val accounts: List<CatalogConnection>,
    /** An official MCP server the person signs in to on their own (MEP-1032), drawn as a native card. */
    val official: ai.nuphos.android.mexerica.officialmcp.OfficialMcpProvider? = null,
)

/** What a card says about its accounts, as Desktop's `catalogCardState`; [label] is the one account's name. */
data class CatalogCardState(val accounts: Int, val needing: Int, val label: String?) {
    enum class Action { Connect, Manage, Reconnect }

    val action: Action get() = when {
        accounts == 0 -> Action.Connect
        needing > 0 -> Action.Reconnect
        else -> Action.Manage
    }
}

/**
 * The rules Desktop's `catalog-categories.ts`, `catalog-dedupe.ts`, `catalog-text.ts` and `catalog-card.ts` apply to the
 * Connectors grid, for the Android list: each catalog service sits in its category next to the native connectors, a
 * service with a native card is listed once, and the catalog's own English text is never shown.
 */
object CatalogGridContract {
    const val MEETINGS = "Meetings"
    const val SALES = "Sales"
    const val RESEARCH = "Research"
    const val SOCIAL = "Social"
    const val MEDIA = "Media"
    const val MAPS = "Maps"
    const val FINANCE = "Finance"
    const val AI = "AI"
    const val MORE = "More services"

    /** Categories the native list has no place for, each shown right after a native one. */
    private val EXTRA_AFTER = mapOf(
        "Messaging" to listOf(SOCIAL), "Project management" to listOf(MEETINGS), "Document" to listOf(SALES, FINANCE),
        "Design" to listOf(RESEARCH, MEDIA, MAPS, AI),
    )

    /** Where the server files a service, by the id it sends; null for one this app has no place for. */
    private val SERVER_CATEGORY = mapOf(
        "messaging" to "Messaging", "project-management" to "Project management", "document" to "Document", "design" to "Design",
        "source-control" to "Source control", "infrastructure" to "Infrastructure", "observability" to "Observability",
        "databases" to "Databases", "meetings" to MEETINGS, "sales" to SALES, "research" to RESEARCH, "social" to SOCIAL,
        "media" to MEDIA, "maps" to MAPS, "finance" to FINANCE, "ai" to AI,
    )

    fun serverCategoryOf(id: String?): String? = SERVER_CATEGORY[id]

    private val CATEGORY_OF = mapOf(
        "outlook" to "Messaging", "microsoft_teams" to "Messaging", "whatsapp" to "Messaging", "telegram" to "Messaging",
        "intercom" to "Messaging", "zendesk" to "Messaging",
        "clickup" to "Project management", "monday" to "Project management", "todoist" to "Project management",
        "basecamp" to "Project management", "wrike" to "Project management",
        "googlesheets" to "Document", "googledocs" to "Document", "googleslides" to "Document", "dropbox" to "Document",
        "one_drive" to "Document", "box" to "Document", "airtable" to "Document", "confluence" to "Document",
        "evernote" to "Document", "coda" to "Document",
        "canva" to "Design", "miro" to "Design",
        "zoom" to MEETINGS, "calendly" to MEETINGS, "googlemeet" to MEETINGS, "cal" to MEETINGS,
        "hubspot" to SALES, "salesforce" to SALES, "pipedrive" to SALES, "stripe" to SALES, "shopify" to SALES, "mailchimp" to SALES,
        "brave_search" to RESEARCH, "context7" to RESEARCH, "firecrawl" to RESEARCH, "exa" to RESEARCH,
        "bitbucket" to "Source control",
        "datadog" to "Observability",
        // The Connectors list on Android has no direct Google card, so these are catalog cards here.
        "gmail" to "Messaging", "googlecalendar" to MEETINGS, "googledrive" to "Document",
    )

    /** Catalog services the native list already has a card for (Desktop's dedupe map, Google aside). */
    private val NATIVE = mapOf(
        "asana" to "asana", "cloudflare" to "cloudflare", "discord" to "discord", "discordbot" to "discord",
        "figma" to "figma", "github" to "github", "gitlab" to "gitlab", "jira" to "jira", "linear" to "linear",
        "notion" to "notion", "resend" to "resend", "slack" to "slack", "slackbot" to "slack", "supabase" to "supabase",
        "trello" to "trello", "vercel" to "vercel", "sentry" to "sentry", "posthog" to "posthog",
    )

    fun nativeKeyOf(slug: String): String? = NATIVE[slug]

    /** Services reached through Mexerica Plugins that an official connector of the same product replaces. */
    private val OVER_PLUGINS = setOf("trello", "confluence")

    /** Those of [OVER_PLUGINS] whose Plugins side is a catalog card: it goes with its accounts, which the official card leads to. */
    private val CARD_PAIRS = setOf("confluence")

    /** Those whose official connector the server offers now: only then does the older row or card leave the list. */
    fun replacedByOfficial(official: List<ai.nuphos.android.mexerica.officialmcp.OfficialMcpProvider>): Set<String> =
        official.filter { it.available && it.id in OVER_PLUGINS }.mapTo(HashSet()) { it.id }

    /** Where a service sits; null sends it to "More services". */
    fun categoryOf(slug: String): String? = CATEGORY_OF[slug] ?: NATIVE[slug]?.let { ConnectorCatalog.named(it)?.category }

    /** The list's categories in order, each of ours right after the native one it follows; unchanged when the catalog is off. */
    fun order(native: List<String>, enabled: Boolean): List<String> =
        if (!enabled) native else native.flatMap { listOf(it) + EXTRA_AFTER[it].orEmpty() }

    fun isOurs(category: String): Boolean = EXTRA_AFTER.values.any { category in it } || category == MORE

    /** Every word of the search appears in one of [fields]. */
    fun matches(query: String, vararg fields: String?): Boolean {
        val words = query.trim().lowercase().split(Regex("\\s+")).filter(String::isNotEmpty)
        val text = fields.filterNotNull().joinToString(" ").lowercase()
        return words.all(text::contains)
    }

    /**
     * The cards: the services the catalog lists that the native list has no card for and the sign-in connects, then any
     * service the member has accounts on (a native or project one included, so they stay manageable), each listed once.
     */
    fun cards(services: List<CatalogEntry>, connections: List<CatalogConnection>, query: String, categories: Collection<String>,
               known: Map<String, String?> = emptyMap(), replaced: Set<String> = emptySet()): List<CatalogCard> {
        val accounts = connections.groupBy { it.toolkit }
        val logos = known + services.filter { it.logoUrl != null }.associate { it.slug to it.logoUrl }
        val filed = services.mapNotNull { entry -> serverCategoryOf(entry.category)?.let { entry.slug to it } }.toMap()
        fun card(slug: String, name: String): CatalogCard {
            val native = nativeKeyOf(slug)
            val category = (filed[slug] ?: categoryOf(slug))?.takeIf { it in categories } ?: MORE
            return CatalogCard(slug, native?.let { ConnectorCatalog.named(it)?.title } ?: name, logos[slug], category, native, accounts[slug].orEmpty())
        }
        val listed = services
            .filter { !ChatConnectContract.isQueryCard(it.slug) && nativeKeyOf(it.slug) == null && it.slug !in replaced && CatalogScreenContract.canConnect(it) }
            .distinctBy { it.slug }
            .map { card(it.slug, it.name) }
        val shown = listed.mapTo(HashSet()) { it.slug }
        val connectedOnly = accounts.filterKeys { it !in shown && !(it in replaced && it in CARD_PAIRS) }.entries.groupBy { nativeKeyOf(it.key) ?: it.key }.map { (key, group) ->
            val main = group.firstOrNull { it.key == key } ?: group.first()
            card(main.key, main.value.first().serviceName).copy(accounts = group.flatMap { it.value })
        }
        return (listed + connectedOnly).filter { matches(query, it.name, it.slug) }.sortedBy { it.name.lowercase() }
    }

    /** The catalog cards that gave their place to an official connector, with the accounts its card now leads to. */
    fun older(connections: List<CatalogConnection>, replaced: Set<String>, categories: Collection<String>,
              known: Map<String, String?> = emptyMap()): List<CatalogCard> =
        cards(emptyList(), connections.filter { it.toolkit in replaced && it.toolkit in CARD_PAIRS }, "", categories, known)

    /** The official cards, each holding the accounts of the catalog card it stands for. */
    fun withOlder(official: List<CatalogCard>, older: List<CatalogCard>): List<CatalogCard> =
        official.map { card -> older.firstOrNull { it.slug == card.official?.id }?.let { card.copy(accounts = it.accounts) } ?: card }

    /** The services with accounts whose catalog entry the screen has not read yet. */
    fun unknown(cards: List<CatalogCard>, known: Set<String>): List<String> = cards.map { it.slug }.filter { it !in known }.distinct()

    fun state(accounts: List<Pair<String, Boolean>>): CatalogCardState =
        CatalogCardState(accounts.size, accounts.count { it.second }, accounts.singleOrNull()?.first)

    /** The line under a service's name: our words for it, else its category's, else nothing; never the catalog's English. */
    @StringRes
    fun textOf(slug: String, category: String): Int = describe(slug) ?: categoryLine(category)

    @StringRes
    private fun describe(slug: String): Int? = when (slug) {
        "gmail" -> R.string.mexerica_catalog_grid_text_gmail
        "googlecalendar" -> R.string.mexerica_catalog_grid_text_calendar
        "googledrive" -> R.string.mexerica_catalog_grid_text_drive
        "googlesheets" -> R.string.mexerica_catalog_grid_text_sheets
        "googledocs" -> R.string.mexerica_catalog_grid_text_docs
        "googleslides" -> R.string.mexerica_catalog_grid_text_slides
        "googlemeet", "zoom" -> R.string.mexerica_catalog_grid_text_video
        "outlook" -> R.string.mexerica_catalog_grid_text_outlook
        "microsoft_teams" -> R.string.mexerica_catalog_grid_text_teams
        "dropbox", "one_drive", "box" -> R.string.mexerica_catalog_grid_text_files_cloud
        "hubspot" -> R.string.mexerica_catalog_grid_text_hubspot
        "salesforce", "pipedrive" -> R.string.mexerica_catalog_grid_text_pipeline
        "airtable" -> R.string.mexerica_catalog_grid_text_tables
        "clickup", "monday", "todoist" -> R.string.mexerica_catalog_grid_line_tasks
        "calendly" -> R.string.mexerica_catalog_grid_text_scheduling
        "youtube" -> R.string.mexerica_catalog_grid_text_videos
        "shopify" -> R.string.mexerica_catalog_grid_text_store
        "stripe" -> R.string.mexerica_catalog_grid_text_payments
        "whatsapp", "telegram" -> R.string.mexerica_catalog_grid_text_customer_messages
        "notion" -> R.string.mexerica_catalog_grid_text_notes
        "canva" -> R.string.mexerica_catalog_grid_line_design
        else -> null
    }

    @StringRes
    private fun categoryLine(category: String): Int = when (category) {
        "Messaging", "Email" -> R.string.mexerica_catalog_grid_line_messaging
        "Project management" -> R.string.mexerica_catalog_grid_line_tasks
        "Document" -> R.string.mexerica_catalog_grid_line_document
        "Design" -> R.string.mexerica_catalog_grid_line_design
        MEETINGS -> R.string.mexerica_catalog_grid_line_meetings
        SALES -> R.string.mexerica_catalog_grid_line_sales
        RESEARCH -> R.string.mexerica_catalog_grid_line_research
        SOCIAL -> R.string.mexerica_catalog_grid_line_social
        MEDIA -> R.string.mexerica_catalog_grid_line_media
        MAPS -> R.string.mexerica_catalog_grid_line_maps
        FINANCE -> R.string.mexerica_catalog_grid_line_finance
        AI -> R.string.mexerica_catalog_grid_line_ai
        "Source control" -> R.string.mexerica_catalog_grid_line_code
        "Infrastructure" -> R.string.mexerica_catalog_grid_line_cloud
        "Observability" -> R.string.mexerica_catalog_grid_line_observability
        "Databases" -> R.string.mexerica_catalog_grid_line_data
        else -> R.string.mexerica_catalog_grid_line_other
    }

    @StringRes
    fun titleOf(category: String): Int? = when (category) {
        MEETINGS -> R.string.mexerica_catalog_grid_meetings
        SALES -> R.string.mexerica_catalog_grid_sales
        RESEARCH -> R.string.mexerica_catalog_grid_research
        SOCIAL -> R.string.mexerica_catalog_grid_social
        MEDIA -> R.string.mexerica_catalog_grid_media
        MAPS -> R.string.mexerica_catalog_grid_maps
        FINANCE -> R.string.mexerica_catalog_grid_finance
        AI -> R.string.mexerica_catalog_grid_ai
        MORE -> R.string.mexerica_catalog_grid_more
        else -> null
    }

    /** The Desktop's name for a native category, shown while the catalog is on; null keeps the native one. */
    @StringRes
    fun desktopTitleOf(category: String): Int? = when (category) {
        "Messaging" -> R.string.mexerica_catalog_grid_title_messaging
        "Project management" -> R.string.mexerica_catalog_grid_title_tasks
        "Document" -> R.string.mexerica_catalog_grid_title_document
        "Design" -> R.string.mexerica_catalog_grid_title_design
        "Source control" -> R.string.mexerica_catalog_grid_title_code
        "Infrastructure" -> R.string.mexerica_catalog_grid_title_cloud
        "Observability" -> R.string.mexerica_catalog_grid_title_observability
        "Databases" -> R.string.mexerica_catalog_grid_title_data
        "Networking" -> R.string.mexerica_catalog_grid_title_network
        "Compliance" -> R.string.mexerica_catalog_grid_title_compliance
        else -> null
    }

    /** Native connectors and catalog cards of one category as one block, by the name each shows first, the ones the server still has to turn on last. */
    fun <T> merge(native: List<T>, nativeName: (T) -> String, cards: List<CatalogCard>): List<Any> =
        (native.map { it as Any to nativeName(it) } + cards.map { it to it.name }).sortedBy { it.second.lowercase() }.map { it.first }
            .sortedBy { item -> (item as? CatalogCard)?.official?.let(ai.nuphos.android.mexerica.officialmcp.OfficialMcpContract::waiting) ?: false }

    /** A steady hue per service name, so services without a logo still tell apart at a glance. */
    fun initialHue(name: String): Int = name.fold(0) { hash, char -> (hash * 31 + char.code) % 360 }
}
