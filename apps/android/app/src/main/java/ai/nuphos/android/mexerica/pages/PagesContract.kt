package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.home.SearchText
import ai.nuphos.android.model.PublicationReview
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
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
    /** The version of the Bot's Drive that is online; null when the server does not know. */
    val shows: Int? = null,
    val expiresAt: Long? = null,
    val deleting: Boolean = false,
    val reviewsPublicChanges: Boolean = false,
    val review: PublicationReview? = null,
) {
    val expired get() = expiresAt?.let { it <= Instant.now().epochSecond } ?: false
    val offline get() = deleting || expired
}

/** What the person has online and how many of the month's new pages are used. */
data class Publications(val used: Int, val limit: Int, val renewsAt: Instant?, val pages: List<OnlinePage>, val erasesDrive: Boolean = false) {
    companion object {
        fun parse(body: String): Publications {
            val root = objectOf(body) ?: throw IOException("pages: unreadable list")
            val used = root["used"].int()
            val limit = root["limit"].int()
            val pages = root["pages"] as? JsonArray
            if (used == null || limit == null || pages == null) throw IOException("pages: unreadable list")
            return Publications(used, limit, root["renewsAt"].instant(), pages.mapNotNull(::pageOf),
                (root["erasesDrive"] as? JsonPrimitive)?.booleanOrNull == true)
        }
    }
}

/** The live page made from one page of a Bot, null while there is none, and the month's usage. */
data class Publication(val used: Int, val limit: Int, val page: OnlinePage?) {
    companion object {
        fun parse(body: String): Publication {
            val root = objectOf(body)
            val used = root?.get("used").int()
            val limit = root?.get("limit").int()
            if (used == null || limit == null) throw IOException("pages: unreadable publication")
            val raw = root?.get("page")?.takeIf { it !is JsonNull }
            return Publication(used, limit, raw?.let { pageOf(it) ?: throw IOException("pages: unreadable page") })
        }
    }
}

/** What the server found before the person confirms: what may not work online, and whether it fits. */
data class PageCheck(val missing: List<String>, val tooLarge: Boolean) {
    companion object {
        fun parse(body: String): PageCheck {
            val root = objectOf(body)
            val missing = root?.get("missing") as? JsonArray
            val tooLarge = (root?.get("tooLarge") as? JsonPrimitive)?.booleanOrNull
            if (missing == null || tooLarge == null) throw IOException("pages: unreadable check")
            return PageCheck(missing.mapNotNull { it.text() }, tooLarge)
        }
    }
}

/** The Drive's version with exactly this content: the chat numbers its calls another way. */
fun driveVersion(body: String, sha256: String): Int? = (objectOf(body)?.get("versions") as? JsonArray).orEmpty()
    .mapNotNull { it as? JsonObject }.lastOrNull { it["sha256"].text() == sha256 }?.get("version").int()

private val PAGE_URL = Regex("https://[a-z0-9][a-z0-9-]{0,62}\\.mexerica\\.page/")
private val OPENER = Regex("/mexerica-pages/open#[a-z0-9-]{1,63}\\.[A-Za-z0-9_-]{1,200}")

private fun pageOf(raw: JsonElement): OnlinePage? {
    val page = raw as? JsonObject ?: return null
    val url = page["url"].text()?.takeIf(PAGE_URL::matches) ?: return null
    val origin = page["origin"] as? JsonObject
    val latest = origin?.get("latest").int()
    val shows = page["shows"].int()
    val review = (page["review"] as? JsonObject)?.let {
        PublicationReview(it["status"].text(), it["reason"].text())
    }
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
        shows = shows,
        expiresAt = (page["expiresAt"] as? JsonPrimitive)?.longOrNull,
        deleting = (page["deleting"] as? JsonPrimitive)?.booleanOrNull == true,
        reviewsPublicChanges = (page["reviewsPublicChanges"] as? JsonPrimitive)?.booleanOrNull == true,
        review = review,
    )
}

/** The link that opens a private page once: only this [server]'s own opener is taken. */
fun openerLink(body: String, server: String): String? {
    val url = objectOf(body)?.get("url").text() ?: return null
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

private fun objectOf(body: String): JsonObject? = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonElement?.int(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
private fun JsonElement?.instant(): Instant? = text()?.let { runCatching { Instant.parse(it) }.getOrNull() }
