package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.BotStoragePaths.safeId
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import java.io.IOException

/** The pages the signed-in person published; every change names the version it was made on. */
class PagesApi(token: String, client: OkHttpClient = Http.client, private val origin: String = BackendOrigin.forToken(token)) {
    private val storage = BotStorageApi(token, null, "", client, origin)

    suspend fun list() = Publications.parse(storage.send("GET", PATH))

    suspend fun rename(page: OnlinePage, title: String) = change(page) { put("title", title) }

    suspend fun share(page: OnlinePage, visibility: PageVisibility) = change(page) { put("visibility", visibility.id) }

    suspend fun delete(page: OnlinePage) {
        storage.send("DELETE", "$PATH/${safeId(page.id)}?version=${page.version}")
    }

    /** Where the browser shows [page]; a private one, through a link that works once. */
    suspend fun link(page: OnlinePage): String {
        if (page.visibility == PageVisibility.LINK) return page.url
        val answer = storage.send("POST", "$PATH/${safeId(page.id)}/open", buildJsonObject { put("slug", page.slug) }.toString())
        return openerLink(answer, origin) ?: throw IOException("pages: refused page link")
    }

    private suspend fun change(page: OnlinePage, field: JsonObjectBuilder.() -> Unit) {
        storage.send("PATCH", "$PATH/${safeId(page.id)}", buildJsonObject { put("version", page.version); field() }.toString())
    }

    private companion object {
        const val PATH = "/agent/mexerica-pages"
    }
}
