package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import java.net.URI

/** One service of the catalog list, as Desktop's `CatalogService` reads it. */
data class CatalogEntry(
    val slug: String,
    val name: String,
    val description: String,
    val logoUrl: String?,
    val authState: String,
    /** Where the server files the service; null on a server that sends none. */
    val category: String? = null,
)

/** A page of the catalog: its services and the cursor of the next page, null on the last one. */
data class CatalogPage(val items: List<CatalogEntry>, val nextCursor: String?)

/** How a rename ended, as Desktop's `connectionRenameError` names it; [Busy] is another change still running. */
enum class CatalogRename { Done, Unavailable, Invalid, Stale, Failed, Busy }

/** The rules Desktop's `composio/contract.ts` and `CatalogPicker.tsx` apply to the catalog list, for the Connectors screen. */
object CatalogScreenContract {
    const val MANAGED = "composio_managed"
    const val NEEDS_SETUP = "needs_setup"

    /** Services that wait on a one-time setup on the server are hidden; true shows them again, each with why it cannot connect. */
    const val SHOW_SETUP_SERVICES = false
    private val SLUG = Regex("^[a-z0-9_-]{1,100}$")
    private val AUTH_STATES = setOf(MANAGED, "personal_key", NEEDS_SETUP)

    /** The screen shows only when the server announces the catalog and the connections; an older server shows nothing. */
    fun available(capabilities: CatalogCapabilities?): Boolean = capabilities != null && capabilities.catalog && capabilities.connections

    /** Rows that are not a service (a missing slug, name or description, an unknown auth state) are dropped. */
    fun parsePage(body: JsonValue?): CatalogPage {
        val json = body as? JsonValue.Obj ?: return CatalogPage(emptyList(), null)
        val items = json["items"]?.arrayValue.orEmpty().mapNotNull { row ->
            val slug = row["slug"]?.stringValue?.takeIf(SLUG::matches) ?: return@mapNotNull null
            val name = row["name"]?.stringValue ?: return@mapNotNull null
            val description = row["description"]?.stringValue ?: return@mapNotNull null
            val auth = row["authState"]?.stringValue?.takeIf { it in AUTH_STATES } ?: return@mapNotNull null
            CatalogEntry(slug, PluginsCopy.errorMessage(name), PluginsCopy.errorMessage(description), httpsLogo(row["logoUrl"]?.stringValue), auth, row["category"]?.stringValue)
        }
        return CatalogPage(items, json["nextCursor"]?.stringValue)
    }

    /** Whether the server says a logo disappears on this theme; an older server's address never does. */
    fun logoDisappears(logoUrl: String, dark: Boolean): Boolean =
        (if (dark) "tone=dark" else "tone=light") in runCatching { URI(logoUrl).query }.getOrNull().orEmpty().split('&')

    private fun httpsLogo(value: String?): String? = value?.let { runCatching { URI(it) }.getOrNull() }?.takeIf { it.scheme == "https" }?.toString()

    /** Services with their own steps (a project, a key, a query-only server) are not offered as plain catalog entries. */
    fun listed(items: List<CatalogEntry>, showSetup: Boolean = SHOW_SETUP_SERVICES): List<CatalogEntry> =
        items.filterNot { ChatConnectContract.isQueryCard(it.slug) || (!showSetup && it.authState == NEEDS_SETUP) }

    /** Only a service the hosted account manages connects with a sign-in; the others show why they cannot. */
    fun canConnect(entry: CatalogEntry): Boolean = entry.authState == MANAGED

    /** True when some listed service needs the member's own key or the server's setup, so the notice is shown. */
    fun needsPreparation(items: List<CatalogEntry>): Boolean = items.any { !canConnect(it) }

    /** The next page after the ones shown: a service already shown is not repeated. */
    fun append(shown: List<CatalogEntry>, page: CatalogPage): List<CatalogEntry> {
        val seen = shown.mapTo(HashSet()) { it.slug }
        return shown + page.items.filter { seen.add(it.slug) }
    }

    const val QUERY_LIMIT = 120

    /** The search text the field accepts after [typed], or null when it is the text already accepted (a 121st character changes nothing). */
    fun acceptedQuery(current: String, typed: String): String? = typed.take(QUERY_LIMIT).takeIf { it != current }

    /** The code a refused rename carries, as the names API writes it. */
    fun renameResult(code: String?): CatalogRename = when (code) {
        "connection_name_unavailable" -> CatalogRename.Unavailable
        "invalid_connection_name" -> CatalogRename.Invalid
        "connection_name_changed", "connection_identity_changed", "connection_names_changed" -> CatalogRename.Stale
        else -> CatalogRename.Failed
    }

    /** "Share with the team" is offered on an active row the server does not keep private, only with share requests in a team. */
    fun canShare(connection: CatalogConnection, screens: TeamScreens): Boolean =
        screens.shares && connection.status == "active" && connection.shareable != false

    /** The account in the service, shown on the row unless it is already its label. */
    fun account(connection: CatalogConnection, label: String): String? = connection.identity?.takeIf { it != label }

    /** The reason a refused removal shows: a connection changed meanwhile asks to try again on the reloaded list. */
    fun removeReason(code: String?): Int? = if (code == "composio_connection_changed") R.string.mexerica_catalog_remove_changed else null

    /** Reconnect is drawn only on a connection that needs it, and only for a service the plain sign-in reconnects. */
    fun canReconnect(connection: CatalogConnection, capabilities: CatalogCapabilities?): Boolean =
        connection.status == "needs_reconnect" && ChatConnectContract.startRoute(connection.toolkit, capabilities) == "start"
}
