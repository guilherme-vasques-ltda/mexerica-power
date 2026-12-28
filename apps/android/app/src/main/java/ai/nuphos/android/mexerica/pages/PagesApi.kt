package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.moderation.ModerationApi
import ai.nuphos.android.mexerica.files.BotStoragePaths
import ai.nuphos.android.mexerica.files.BotStoragePaths.safeId
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.OkHttpClient
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** The pages the signed-in person published; every change names the version it was made on. */
class PagesApi(token: String, client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token)) {
    private val storage = BotStorageApi(token, null, "", client, origin)
    internal val moderation = ModerationApi(token, client, origin)

    /** The server fetches what the page loads before it answers these. */
    private val slow by lazy { BotStorageApi(token, null, "", client.newBuilder().readTimeout(90, TimeUnit.SECONDS).build(), origin) }

    suspend fun list() = Publications.parse(storage.send("GET", PATH))

    suspend fun rename(page: OnlinePage, title: String) = change(page) { put("title", title) }

    suspend fun share(page: OnlinePage, visibility: PageVisibility) = change(page) { put("visibility", visibility.id) }

    suspend fun renew(page: OnlinePage) {
        val expiresAt = page.expiresAt ?: return
        change(page) { put("renew", expiresAt) }
    }

    suspend fun delete(page: OnlinePage, purge: Boolean = false) {
        val confirm = if (purge) "&purge=1" else ""
        storage.send("DELETE", "$PATH/${safeId(page.id)}?version=${page.version}$confirm")
    }

    /** Where the browser shows [page]; a private one, through a link that works once. */
    suspend fun link(page: OnlinePage): String {
        if (page.visibility == PageVisibility.LINK) return page.url
        val answer = storage.send("POST", "$PATH/${safeId(page.id)}/open", buildJsonObject { put("slug", page.slug) }.toString())
        return openerLink(answer, origin) ?: throw IOException("pages: refused page link")
    }

    /** The version of the Bot's Drive that holds this page; null when it is not there. */
    suspend fun driveVersion(page: BotPage): Int? {
        val sha256 = MessageDigest.getInstance("SHA-256").digest(page.content.toByteArray()).joinToString("") { "%02x".format(it) }
        return driveVersion(storage.send("GET", BotStoragePaths.at(page.botId, page.teamId, "prototypes/${safeId(page.artifactId)}")), sha256)
    }

    suspend fun publication(page: BotPage) = Publication.parse(storage.send("GET", at(page)))

    suspend fun check(page: BotPage, version: Int) = PageCheck.parse(slow.send("GET", at(page, "/versions/$version/check")))

    suspend fun publish(page: BotPage, ready: ReadyPage) {
        slow.send("POST", at(page), buildJsonObject {
            put("version", ready.version)
            putJsonArray("missing") { ready.missing.forEach { add(it) } }
            put("requestId", ready.requestId)
            ready.replaces?.let { online -> putJsonObject("replaces") { put("id", online.id); put("version", online.version) } }
        }.toString())
    }

    private fun at(page: BotPage, rest: String = "") =
        "$PATH/bots/${safeId(page.botId)}/prototypes/${safeId(page.artifactId)}$rest?teamId=${safeId(page.teamId)}"

    private suspend fun change(page: OnlinePage, field: JsonObjectBuilder.() -> Unit) {
        storage.send("PATCH", "$PATH/${safeId(page.id)}", buildJsonObject { put("version", page.version); field() }.toString())
    }

    private companion object {
        const val PATH = "/agent/mexerica-pages"
    }
}
