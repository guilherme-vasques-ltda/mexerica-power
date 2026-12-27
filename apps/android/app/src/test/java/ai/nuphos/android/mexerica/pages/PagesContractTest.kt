package ai.nuphos.android.mexerica.pages

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.StorageCapabilities
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.InetSocketAddress
import java.time.Instant
import java.util.Collections

/** The published pages against the server's contract, new and old. */
class PagesContractTest {
    private val asked = Collections.synchronizedList(mutableListOf<String>())
    @Volatile private var answer = 200 to "{}"

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            asked += "${exchange.requestMethod} ${exchange.requestURI} ${exchange.requestBody.readBytes().decodeToString()}".trim()
            val bytes = answer.second.toByteArray()
            exchange.sendResponseHeaders(answer.first, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }
    private val origin = "http://127.0.0.1:${server.address.port}"
    private val api = PagesApi("token", OkHttpClient(), origin)

    @After fun stop() = server.stop(0)

    private fun page(
        id: String = "p1", slug: String = "loja", url: String = "https://loja.mexerica.page/", title: String = "Loja",
        visibility: String = "private", shows: String = "2", origin: String = """{"teamId":"t","botId":"b","artifactId":"a","latest":3,"fileId":"f"}""",
    ) = """{"id":"$id","slug":"$slug","url":"$url","title":"$title","visibility":"$visibility","version":4,"shows":$shows,"updatedAt":"2026-12-20T10:00:00.000Z","origin":$origin}"""

    private fun list(vararg pages: String) = """{"used":3,"limit":10,"renewsAt":"2027-01-01T03:00:00.000Z","pages":[${pages.joinToString(",")}]}"""

    private val private = Publications.parse(list(page())).pages.single()

    @Test fun theEntryShowsOnlyWhenTheServerPublishesPages() {
        assertTrue(StorageCapabilities.parse("""{"botStorage":true,"botPages":true}""").pages)
        listOf("""{"botStorage":true}""", """{"botStorage":true,"botPages":"true"}""", """{"botStorage":true,"botPages":1}""",
            """{"botPages":true}""", "{}", "", null).forEach { assertFalse(it, StorageCapabilities.parse(it).pages) }
    }

    @Test fun publishingIsOfferedOnlyWhereTheServerBuildsTheFile() {
        assertTrue(StorageCapabilities.parse("""{"botStorage":true,"botPages":true,"botPagesAssemble":true}""").pagesPublish)
        listOf("""{"botStorage":true,"botPages":true}""", """{"botStorage":true,"botPagesAssemble":true}""",
            """{"botStorage":true,"botPages":true,"botPagesAssemble":"true"}""", "{}").forEach { assertFalse(it, StorageCapabilities.parse(it).pagesPublish) }
    }

    @Test fun theListIsRead() {
        val read = Publications.parse(list(page()))
        assertEquals(3, read.used)
        assertEquals(10, read.limit)
        assertEquals(Instant.parse("2027-01-01T03:00:00Z"), read.renewsAt)
        assertEquals(OnlinePage("p1", "loja", "https://loja.mexerica.page/", "Loja", PageVisibility.PRIVATE, 4,
            Instant.parse("2026-12-20T10:00:00Z"), inDrive = true, outdated = true, shows = 2), read.pages.single())
        assertFalse(Publications.parse(list(page(shows = "3"))).pages.single().outdated)
        assertFalse(Publications.parse(list(page(shows = "null"))).pages.single().outdated)
        assertFalse(Publications.parse(list(page(origin = "null"))).pages.single().inDrive)
    }

    @Test fun renewalUsesTheDeadlineAndDeletionSendsExplicitConfirmation() = runBlocking {
        val expired = page().dropLast(1) + ""","expiresAt":1}"""
        val current = Publications.parse(list(expired).replaceFirst("{", """{"erasesDrive":true,"""))
        val item = current.pages.single()
        assertTrue(current.erasesDrive)
        assertTrue(item.expired)
        api.renew(item)
        api.delete(item, purge = true)
        assertTrue(asked[0].startsWith("PATCH /agent/mexerica-pages/p1 "))
        assertTrue(asked[0].contains(""""renew":1"""))
        assertEquals("DELETE /agent/mexerica-pages/p1?version=4&purge=1", asked[1])
    }

    @Test fun anUnreadableAnswerFailsAndAnotherAddressIsLeftOut() {
        listOf("", "[]", "{}", """{"used":1,"limit":10}""", """{"used":"1","limit":10,"pages":[]}""")
            .forEach { assertThrows(it, IOException::class.java) { Publications.parse(it) } }
        listOf("http://loja.mexerica.page/", "https://loja.mexerica.page", "https://loja.mexerica.page/x", "https://mexerica.page/",
            "https://-loja.mexerica.page/", "https://loja.mexerica.page.evil.test/", "https://evil.test/#.mexerica.page/",
            "https://a.b.mexerica.page/", "https://loja.mexerica.page/\\n", "javascript:alert(1)",
        ).forEach { assertTrue(it, Publications.parse(list(page(url = it))).pages.isEmpty()) }
    }

    @Test fun onlyThisServersOwnOpenerIsTaken() {
        fun link(url: String, server: String = "https://example.test/api") = openerLink("""{"url":"$url"}""", server)
        val good = "https://example.test/api/mexerica-pages/open#loja.Ab_9-z"
        assertEquals(good, link(good))
        assertEquals(good, link(good, "https://example.test/api/"))
        listOf("https://evil.test/api/mexerica-pages/open#loja.t", "http://example.test/api/mexerica-pages/open#loja.t",
            "https://example.test/api.evil.test/mexerica-pages/open#loja.t", "https://example.test/mexerica-pages/open#loja.t",
            "https://example.test/api/mexerica-pages/open?x=1#loja.t", "https://example.test/api/mexerica-pages/open#loja",
            "https://example.test/api/mexerica-pages/open#loja.", "https://example.test/api/mexerica-pages/open#Loja.t",
            "https://example.test/api/mexerica-pages/open#loja.t/x", "https://example.test/api/mexerica-pages/open#loja.é",
            "https://example.test/api/mexerica-pages/open#loja.t\\n", "https://example.test/api/mexerica-pages/open#loja.${"t".repeat(201)}",
        ).forEach { assertNull(it, link(it)) }
        listOf("", "{}", "[]", """{"url":1}""").forEach { assertNull(it, openerLink(it, "https://example.test/api")) }
    }

    @Test fun everyChangeNamesTheVersion() = runBlocking {
        api.rename(private, "Nova \"loja\"")
        api.share(private, PageVisibility.LINK)
        api.delete(private)
        assertEquals(listOf(
            """PATCH /agent/mexerica-pages/p1 {"version":4,"title":"Nova \"loja\""}""",
            """PATCH /agent/mexerica-pages/p1 {"version":4,"visibility":"link"}""",
            "DELETE /agent/mexerica-pages/p1?version=4",
        ), asked.toList())
    }

    @Test fun aPrivatePageAsksForALinkAndASharedOneDoesNot() = runBlocking {
        val opener = "$origin/mexerica-pages/open#loja.ticket"
        answer = 200 to """{"url":"$opener"}"""
        assertEquals(opener, api.link(private))
        assertEquals(listOf("""POST /agent/mexerica-pages/p1/open {"slug":"loja"}"""), asked.toList())
        assertEquals(private.url, api.link(private.copy(visibility = PageVisibility.LINK)))
        assertEquals(1, asked.size)
        answer = 200 to """{"url":"https://evil.test/mexerica-pages/open#loja.ticket"}"""
        assertThrows(IOException::class.java) { runBlocking { api.link(private) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.delete(private.copy(id = "../x")) } }
        Unit
    }

    @Test fun eachRefusalHasItsWords() {
        mapOf(
            "pages_conflict" to R.string.mexerica_pages_changed, "pages_idempotency_conflict" to R.string.mexerica_pages_changed,
            "pages_monthly_limit" to R.string.mexerica_pages_monthly_limit, "pages_size" to R.string.mexerica_pages_size,
            "pages_slow_down" to R.string.mexerica_pages_slow_down, "pages_storage_limit" to R.string.mexerica_pages_storage_limit,
            "pages_suspended" to R.string.mexerica_pages_suspended, "pages_unavailable" to R.string.mexerica_pages_unavailable,
            "pages_unreachable" to R.string.mexerica_pages_unreachable, "invalid_request" to null, null to null,
        ).forEach { (code, words) -> assertEquals(code, words, pagesRefusal(code)) }
        answer = 409 to """{"error":{"code":"pages_conflict","message":"Conflict"}}"""
        val failure = assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api.rename(private, "Outra") } }
        assertEquals("pages_conflict", failure.code)
    }

    @Test fun theSearchFindsEveryWordInTheNameOrAddress() {
        val pages = Publications.parse(list(page(title = "Orçamento de março"), page(id = "p2", slug = "festa-ana", title = "Convite"))).pages
        fun found(query: String) = matchingPages(pages, query).map { it.id }
        assertEquals(listOf("p1", "p2"), found("  "))
        assertEquals(listOf("p1"), found("MARCO orcamento"))
        assertEquals(listOf("p2"), found("convite festa"))
        assertEquals(emptyList<String>(), found("convite março"))
    }
}
