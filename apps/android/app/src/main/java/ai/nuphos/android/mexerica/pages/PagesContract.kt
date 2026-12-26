package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.SearchText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import java.io.IOException
import java.time.Instant

enum class PageVisibility(val id: String) { PRIVATE("private"), LINK("link") }

/** A page the person has online at mexerica.page. */
data class OnlinePage(
    val id: String,
    val slug: String,
    val url: String,
    val title: String,
    val visibility: PageVisibility,
    val version: Int,
    val updatedAt: Instant?,
    /** The Bot's page it came from still exists. */
    val inDrive: Boolean,
    /** The Drive has a newer version than the one online. */
    val outdated: Boolean,
)

/** What the person has online and how many of the month's new pages are used. */
data class Publications(val used: Int, val limit: Int, val renewsAt: Instant?, val pages: List<OnlinePage>) {
    companion object {
        fun parse(body: String): Publications {
            val root = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: throw IOException("pages: unreadable list")
            val used = root["used"].int()
            val limit = root["limit"].int()
            val pages = root["pages"] as? JsonArray
            if (used == null || limit == null || pages == null) throw IOException("pages: unreadable list")
            return Publications(used, limit, root["renewsAt"].instant(), pages.mapNotNull(::pageOf))
        }
    }
}

private val PAGE_URL = Regex("https://[a-z0-9][a-z0-9-]{0,62}\\.mexerica\\.page/")
private val OPENER = Regex("/mexerica-pages/open#[a-z0-9-]{1,63}\\.[A-Za-z0-9_-]{1,200}")

private fun pageOf(raw: JsonElement): OnlinePage? {
    val page = raw as? JsonObject ?: return null
    val url = page["url"].text()?.takeIf(PAGE_URL::matches) ?: return null
    val origin = page["origin"] as? JsonObject
    val latest = origin?.get("latest").int()
    val shows = page["shows"].int()
    return OnlinePage(
        id = page["id"].text() ?: return null,
        slug = page["slug"].text() ?: return null,
        url = url,
        title = page["title"].text() ?: return null,
        visibility = PageVisibility.entries.firstOrNull { it.id == page["visibility"].text() } ?: return null,
        version = page["version"].int() ?: return null,
        updatedAt = page["updatedAt"].instant(),
        inDrive = origin != null,
        outdated = latest != null && shows != null && latest > shows,
    )
}

/** The link that opens a private page once: only this [server]'s own opener is taken. */
fun openerLink(body: String, server: String): String? {
    val url = (runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject)?.get("url").text() ?: return null
    val base = server.removeSuffix("/")
    return url.takeIf { it.startsWith(base) && OPENER.matches(it.removePrefix(base)) }
}

/** The pages whose name or address has every word typed, accents aside. */
fun matchingPages(pages: List<OnlinePage>, query: String): List<OnlinePage> {
    val words = query.split(Regex("\\s+")).filter { it.isNotEmpty() }
    return pages.filter { page -> words.all { SearchText.matches(it, page.title, page.slug) } }
}

/** Why a page could not be changed, by the server's code; null for a code that is not about pages. */
fun pagesRefusal(code: String?): Int? = when (code) {
    "pages_conflict", "pages_idempotency_conflict" -> R.string.mexerica_pages_changed
    "pages_monthly_limit" -> R.string.mexerica_pages_monthly_limit
    "pages_size" -> R.string.mexerica_pages_size
    "pages_slow_down" -> R.string.mexerica_pages_slow_down
    "pages_storage_limit" -> R.string.mexerica_pages_storage_limit
    "pages_suspended" -> R.string.mexerica_pages_suspended
    "pages_unavailable" -> R.string.mexerica_pages_unavailable
    "pages_unreachable" -> R.string.mexerica_pages_unreachable
    else -> null
}

private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonElement?.int(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
private fun JsonElement?.instant(): Instant? = text()?.let { runCatching { Instant.parse(it) }.getOrNull() }
