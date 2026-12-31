package ai.nuphos.android.mexerica.mail

import android.content.Context
import android.os.Looper
import android.webkit.WebResourceRequest
import android.net.Uri
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger

/** MEP-1722: the requests E-mail makes, and the page a message from anyone is opened in. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class MailApiTest {
    private val server = MailFakeServer()
    private val api = server.api
    private fun codeOf(job: suspend () -> Unit) = runBlocking { try { job(); "ok" } catch (e: MailFailure) { e.code } }

    @Test fun aServerWithoutEmailIsNotAnError() = runBlocking {
        assertTrue(api.state()!!.active)
        server.offered = false
        assertNull(api.state())
        assertEquals("not_found", codeOf { api.accounts() })
    }

    @Test fun imagesAreAskedForOnlyWhenThePersonDid() = runBlocking {
        assertNull(api.message("a1", "m1", images = false).html!!.let { Regex("https:").find(it) })
        assertNull(server.calls.last().query)
        assertTrue("https:" in api.message("a1", "m1", images = true).html!!)
        assertEquals("images=1", server.calls.last().query)
    }

    @Test fun anIdNeverLeavesItsPlaceInTheAddress() {
        listOf("../../teams", "a/b", "a\\b", ".", "..", "").forEach { id -> assertEquals(id, "mail_not_found", codeOf { api.message("a1", id, false) }) }
        assertEquals(0, server.calls.size)
        assertEquals("ok", codeOf { api.message("a1", "WyJJTkJPWCIsIjciLDYyXQ?x=1", false) })
        assertEquals("/accounts/a1/messages/WyJJTkJPWCIsIjciLDYyXQ%3Fx=1", server.calls.last().path)
    }

    @Test fun manyMessagesGoInTheSizesTheServerTakes() = runBlocking {
        api.act("a1", List(201) { "m$it" }, MailAction.Archive)
        assertEquals(2, server.sent("POST", "/actions").size)
    }

    @Test fun aRefusalKeepsOnlyItsCode() {
        server.refuse = "GET /accounts" to "mail_inactive"
        assertEquals("mail_inactive", codeOf { api.accounts() })
        assertEquals(ai.nuphos.android.R.string.mexerica_mail_error_other, mailErrorText("something_new"))
    }

    @Test fun sendKeepsTheFirstAnswerAndDoesNotRepeat() {
        val posts = AtomicInteger()
        val service = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/mexerica-mail/v1/team/drafts/d1/send") { exchange ->
                exchange.requestBody.use { it.readBytes() }
                val first = posts.incrementAndGet() == 1
                val answer = (if (first) """{"code":"mail_busy"}""" else """{"code":"mail_draft_changed"}""").toByteArray()
                exchange.responseHeaders.add("Retry-After", "0")
                exchange.sendResponseHeaders(if (first) 503 else 409, answer.size.toLong())
                exchange.responseBody.use { it.write(answer) }
            }
            start()
        }
        try {
            val sender = MailApi("fixture", "team", "http://127.0.0.1:${service.address.port}".toHttpUrl(), OkHttpClient())
            val failure = assertThrows(MailFailure::class.java) { runBlocking { sender.send("d1", 1, "digest") } }
            assertEquals(503, failure.status)
            assertEquals("mail_busy", failure.code)
            assertEquals(1, posts.get())
        } finally {
            service.stop(0)
        }
    }

    @Test fun thePageForbidsEverythingButWhatIsInsideTheMessage() {
        val closed = MailFrame.document("<link rel=\"preconnect\" href=\"https://t.example.com\"><p>Hi</p>", images = false)
        assertTrue("default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" in closed)
        assertFalse("https:" in closed)
        assertTrue("img-src data: https:" in MailFrame.document("", images = true))
        assertFalse(MailFrame.allows("https", "images.example.com", images = false))
        assertTrue(MailFrame.allows("https", "images.example.com", images = true))
        listOf("http", "file", "content", "javascript", "intent", null).forEach { assertFalse("$it", MailFrame.allows(it, "images.example.com", images = true)) }
        listOf("", "nuphos.ai", "img.nuphos.ai.").forEach { assertFalse(it, MailFrame.allows("https", it, images = true)) }
        assertNull(MailFrame.link("https://example.com", tapped = false))
        assertEquals("https://example.com", MailFrame.link("https://example.com", tapped = true))
        listOf("javascript:alert(1)", "file:///data", "intent://x#Intent;end").forEach { assertNull(it, MailFrame.link(it, tapped = true)) }
    }

    @Test fun aMessageTooHeavyForThePhoneIsNotDrawn() {
        assertTrue(MailFrame.fits("a".repeat(MailFrame.MAX_LENGTH)))
        assertFalse(MailFrame.fits("a".repeat(MailFrame.MAX_LENGTH + 1)))
    }

    @Test fun theWebViewRunsNoCodeAndLoadsNothingOnItsOwn() {
        val opened = mutableListOf<String>()
        val view = mailWebView(RuntimeEnvironment.getApplication() as Context, "<p>Hi</p>", images = false, open = opened::add, gone = {})
        shadowOf(Looper.getMainLooper()).idle()
        with(view.settings) {
            assertFalse(javaScriptEnabled); assertFalse(domStorageEnabled); assertFalse(allowFileAccess); assertFalse(allowContentAccess)
            assertTrue(blockNetworkLoads)
            assertEquals(android.webkit.WebSettings.LOAD_NO_CACHE, cacheMode)
        }
        assertNull("no address of ours behind the page", shadowOf(view).lastLoadDataWithBaseURL.baseUrl)
        val client = shadowOf(view).webViewClient
        assertEquals(403, client.shouldInterceptRequest(view, Asked("https://t.example.com/a.png"))!!.statusCode)
        assertNull(client.shouldInterceptRequest(view, Asked("data:image/png;base64,AA==")))
        assertTrue(client.shouldOverrideUrlLoading(view, Asked("https://example.com/")))
        assertEquals(emptyList<String>(), opened)
        assertTrue(client.shouldOverrideUrlLoading(view, Asked("https://example.com/", tapped = true)))
        assertEquals(listOf("https://example.com/"), opened)
        assertNotNull(view)
    }

    @Test fun externalImagesUseTheDedicatedTransportAndKeepNoResponseCache() {
        val requested = mutableListOf<String>()
        val transport = MailImages { chain ->
            val request = chain.request()
            requested += request.url.encodedPath
            assertTrue(request.cacheControl.noStore)
            assertNull(request.header("Cookie"))
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).message("fixture").apply {
                when (request.url.encodedPath) {
                    "/moved.png" -> code(302).header("Location", "/photo.png").body(ByteArray(0).toResponseBody())
                    "/different-site.png" -> code(302).header("Location", "https://other.example.com/photo.png")
                        .body(ByteArray(0).toResponseBody())
                    else -> code(200).header("Cache-Control", "public, max-age=3600")
                        .body(byteArrayOf(42).toResponseBody("image/png".toMediaType()))
                }
            }.build()
        }
        val view = mailWebView(RuntimeEnvironment.getApplication() as Context, "<p>Hi</p>", images = true,
            open = {}, gone = {}, fetchImage = transport::fetch)
        try {
            val client = shadowOf(view).webViewClient
            assertEquals(403, client.shouldInterceptRequest(view, Asked("https://example.com/different-site.png"))!!.statusCode)
            for (path in listOf("/moved.png", "/photo.png")) {
                val image = client.shouldInterceptRequest(view, Asked("https://example.com$path"))!!
                assertEquals("image/png", image.mimeType)
                assertEquals("no-store", image.responseHeaders?.get("Cache-Control"))
                image.data.use { assertEquals(42, it.read()) }
            }
            assertEquals(listOf("/different-site.png", "/moved.png", "/photo.png", "/photo.png"), requested)
        } finally {
            view.destroy()
        }
    }

    private class Asked(val address: String, val tapped: Boolean = false) : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(address)
        override fun isForMainFrame() = false
        override fun isRedirect() = false
        override fun hasGesture() = tapped
        override fun getMethod() = "GET"
        override fun getRequestHeaders(): Map<String, String> = emptyMap()
    }
}
