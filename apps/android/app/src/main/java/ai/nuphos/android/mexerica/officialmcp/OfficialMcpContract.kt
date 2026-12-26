package ai.nuphos.android.mexerica.officialmcp

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.mexerica.CatalogCard
import ai.nuphos.android.mexerica.CatalogGridContract
import ai.nuphos.android.mexerica.ChatConnectContract
import androidx.annotation.StringRes
import java.net.URI
import java.security.SecureRandom
import java.util.Base64

/** A person's own sign-in to one official MCP server, as `GET /teams/:id/official-mcp` lists it (MEP-1032). */
data class OfficialMcpProvider(
    val id: String,
    val available: Boolean,
    val broadOnly: Boolean,
    val connection: OfficialMcpConnection?,
    /** The provider returns only to the person's computer: the account is connected in the Desktop app. */
    val desktopOnly: Boolean = false,
) {
    val known: OfficialMcpContract.Known get() = OfficialMcpContract.known(id)!!
}

data class OfficialMcpConnection(val status: String, val scopes: List<String>, val botIds: List<String>)

/** What a provider's card offers now. */
enum class OfficialMcpAction { Unavailable, Connect, Reconnect, Computer, Manage, Closing }

/** A sign-in's return to `<scheme>://official-mcp-callback`: our one-time code, never the provider's, or an error code. */
data class OfficialMcpReturn(val state: String?, val code: String?, val provider: String?, val error: String?)

/**
 * The app side of the official MCP sign-ins (MEP-1032), with no drawing in it: the providers in the catalog's
 * order, where each sits in the Connectors list, what the server's list means, the page a sign-in may open and the
 * return it brings. Desktop's and iOS's rules are the same.
 */
object OfficialMcpContract {
    const val RETURN_HOST = "official-mcp-callback"
    const val SLUG_PREFIX = "official-mcp:"

    /** A provider this app draws: its name, its category's server id, its own line, its logo (and the one for a dark background, when it has two), the host its sign-in opens and what to choose there, when it matters. */
    data class Known(val id: String, val name: String, val category: String, @StringRes val text: Int, val logo: String, val authorizeHost: String, val logoDark: String = logo, @StringRes val step: Int? = null)

    val KNOWN = listOf(
        Known("titanos", "Titanos", "sales", R.string.mexerica_official_mcp_text_titanos, "titanos.png", "www.titanos.com.br"),
        Known("otto", "Otto Doti", "social", R.string.mexerica_official_mcp_text_otto, "otto.png", "otto.doti.gg"),
        Known("visor", "Visor Finance", "finance", R.string.mexerica_official_mcp_text_visor, "visor.png", "dashboard.visorfinance.app"),
        Known("higgsfield", "Higgsfield", "media", R.string.mexerica_official_mcp_text_higgsfield, "higgsfield.png", "higgsfield.ai"),
        Known("helium10", "Helium 10", "sales", R.string.mexerica_official_mcp_text_helium10, "helium10.png", "members.helium10.com"),
        Known("junglescout", "Jungle Scout", "sales", R.string.mexerica_official_mcp_text_junglescout, "junglescout.svg", "ai.junglescout.com"),
        Known("conty", "Conty", "social", R.string.mexerica_official_mcp_text_conty, "conty.png", "mcp.appconty.com"),
        Known("himetrica", "Himetrica", "research", R.string.mexerica_official_mcp_text_himetrica, "himetrica.png", "app.himetrica.com"),
        Known("dinzo", "Dinzo", "finance", R.string.mexerica_official_mcp_text_dinzo, "dinzo.png", "api.dinzo.com.br"),
        Known("confluence", "Confluence", "document", R.string.mexerica_official_mcp_text_confluence, "confluence.svg", "auth.atlassian.com"),
        Known("rankagents", "Rank Agents", "research", R.string.mexerica_official_mcp_text_rankagents, "rankagents.png", "rankagents.app"),
        Known("bling", "Bling", "sales", R.string.mexerica_official_mcp_text_bling, "bling.png", "mcp.bling.com.br"),
        Known("monid", "Monid", "research", R.string.mexerica_official_mcp_text_monid, "monid.png", "clerk.app.monid.ai"),
        Known("clerk", "Clerk", "infrastructure", R.string.mexerica_official_mcp_text_clerk, "clerk.png", "clerk.clerk.com"),
        Known("neon", "Neon", "infrastructure", R.string.mexerica_official_mcp_text_neon, "neon-light.svg", "mcp.neon.tech", logoDark = "neon-dark.svg", step = R.string.mexerica_official_mcp_step_neon),
        Known("trello", "Trello", "project-management", R.string.mexerica_official_mcp_text_trello, "trello.svg", "auth.atlassian.com"),
        Known("treg", "Treg", "research", R.string.mexerica_official_mcp_text_treg, "treg.png", "treg.to"),
        Known("basecamp", "Basecamp", "project-management", R.string.mexerica_official_mcp_text_basecamp, "basecamp.svg", "app.basecamp.com"),
        Known("bitbucket", "Bitbucket Cloud", "source-control", R.string.mexerica_official_mcp_text_bitbucket, "bitbucket.svg", "auth.atlassian.com"),
        Known("mailchimp", "Mailchimp", "sales", R.string.mexerica_official_mcp_text_mailchimp, "mailchimp.svg", "oauth.mailchimp.com"),
        Known("monday", "monday.com", "project-management", R.string.mexerica_official_mcp_text_monday, "monday.svg", "auth.monday.com"),
        Known("granola", "Granola", "meetings", R.string.mexerica_official_mcp_text_granola, "granola.svg", "mcp-auth.granola.ai"),
        Known("cal", "Cal.com", "meetings", R.string.mexerica_official_mcp_text_cal, "cal.svg", "mcp.cal.com"),
        Known("tally", "Tally", "document", R.string.mexerica_official_mcp_text_tally, "tally.svg", "api.tally.so"),
        Known("beehiiv", "beehiiv", "sales", R.string.mexerica_official_mcp_text_beehiiv, "beehiiv.svg", "mcp.beehiiv.com"),
        Known("googlesheets", "Google Sheets", "document", R.string.mexerica_official_mcp_text_googlesheets, "googlesheets.svg", "accounts.google.com"),
    )

    fun known(id: String): Known? = KNOWN.firstOrNull { it.id == id }

    /**
     * The server's list, the known providers only and in its order; null for an answer outside the contract, which
     * hides the cards as an older server does.
     */
    fun parseList(json: JsonValue?): List<OfficialMcpProvider>? {
        if (json?.get("version")?.numberValue != 1.0) return null
        val rows = json["providers"]?.arrayValue ?: return null
        return rows.mapNotNull { row ->
            val id = row["id"]?.stringValue?.takeIf { known(it) != null } ?: return@mapNotNull null
            OfficialMcpProvider(id, row["available"]?.boolValue == true, row["broadOnly"]?.boolValue == true, parseConnection(row["connection"]),
                desktopOnly = row["desktopOnly"]?.boolValue == true)
        }.distinctBy { it.id }
    }

    fun parseConnection(json: JsonValue?): OfficialMcpConnection? {
        val status = json?.get("status")?.stringValue ?: return null
        fun strings(key: String) = json[key]?.arrayValue.orEmpty().mapNotNull { it.stringValue }
        return OfficialMcpConnection(status, strings("scopes"), strings("botIds"))
    }

    fun action(provider: OfficialMcpProvider): OfficialMcpAction = when (provider.connection?.status) {
        "active" -> OfficialMcpAction.Manage
        "reconnect" -> if (provider.desktopOnly) OfficialMcpAction.Computer else OfficialMcpAction.Reconnect
        "closing" -> OfficialMcpAction.Closing
        else -> when {
            !provider.available -> OfficialMcpAction.Unavailable
            provider.desktopOnly -> OfficialMcpAction.Computer
            else -> OfficialMcpAction.Connect
        }
    }

    /** The server still has to turn it on, and the person has no account to manage. */
    fun waiting(provider: OfficialMcpProvider): Boolean = action(provider) == OfficialMcpAction.Unavailable

    /** A sign-in may start: the server offers it, and a broad-only provider's acceptance was given. */
    fun canStart(provider: OfficialMcpProvider, acceptedBroad: Boolean): Boolean =
        provider.available && !provider.desktopOnly && provider.connection?.status != "closing" && (!provider.broadOnly || acceptedBroad)

    /** The cards of the Connectors list, each in its contract category; [query] filters as the catalog's search does. */
    fun cards(providers: List<OfficialMcpProvider>, query: String): List<CatalogCard> = providers.map { provider ->
        val known = provider.known
        CatalogCard(SLUG_PREFIX + known.id, known.name, null, CatalogGridContract.serverCategoryOf(known.category) ?: CatalogGridContract.MORE,
            null, emptyList(), official = provider)
    }.filter { CatalogGridContract.matches(query, it.name, it.official?.id) }

    /** A fresh proof for one sign-in: 32 random bytes, base64url, held in memory only until the return completes it. */
    fun newInitiator(random: SecureRandom = SecureRandom()): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(random::nextBytes))

    /** The page a sign-in opens: https on the provider's own host only. */
    fun isAuthorizeLink(id: String, url: String): Boolean = runCatching {
        val uri = URI(url)
        uri.scheme == "https" && uri.host == known(id)?.authorizeHost && uri.userInfo == null && uri.port == -1
    }.getOrDefault(false)

    /** The `<scheme>://official-mcp-callback` return, or null when [uri] is not one. */
    fun parseReturn(uri: String): OfficialMcpReturn? {
        val query = ChatConnectContract.returnQuery(uri, RETURN_HOST) ?: return null
        fun value(key: String) = query[key]?.takeIf { it.isNotEmpty() }
        return OfficialMcpReturn(value("state"), value("code"), value("provider"), value("error"))
    }

    /** The line a failure shows, by the server's code; never the server's own words. */
    @StringRes
    fun errorText(code: String?): Int = when (code) {
        "official_mcp_broad_consent" -> R.string.mexerica_official_mcp_error_broad
        "official_mcp_one_project" -> R.string.mexerica_official_mcp_error_neon
        "official_mcp_unavailable" -> R.string.mexerica_official_mcp_unavailable
        "official_mcp_desktop_only" -> R.string.mexerica_official_mcp_on_computer
        "official_mcp_provider_changed" -> R.string.mexerica_official_mcp_error_changed
        "official_mcp_not_ready", "expired" -> R.string.mexerica_official_mcp_error_expired
        "access_denied", "cancelled" -> R.string.mexerica_official_mcp_error_cancelled
        else -> R.string.mexerica_official_mcp_error_failed
    }
}
