package ai.nuphos.android.mexerica.moderation

import ai.nuphos.android.data.Http
import ai.nuphos.android.mexerica.files.BotStorageApi
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ModerationApiTest {
    private fun api(handler: (Request) -> Pair<Int, String>): ModerationApi {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val (status, body) = handler(request)
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("fixture")
                .body(body.toResponseBody(Http.jsonMedia)).build()
        }.build()
        return ModerationApi("fixture", client, "https://example.test")
    }

    private fun Request.json() = Json.parseToJsonElement(Buffer().also { body!!.writeTo(it) }.readUtf8())

    @Test fun oldAndDisabledServersHideControls() = runTest {
        assertEquals(ModerationFeatures(), api { 404 to "{}" }.features())
        assertEquals(ModerationFeatures(), api { 200 to "{}" }.features())
        assertEquals(ModerationFeatures(blocks = true), api { 200 to """{"blocks":true}""" }.features())
    }

    @Test fun reportSendsOnlyTargetReferenceAndReason() = runTest {
        val api = api { request ->
            assertEquals("POST", request.method)
            assertEquals("/agent/mexerica-moderation/reports", request.url.encodedPath)
            assertEquals("team", request.url.queryParameter("teamId"))
            assertEquals(
                Json.parseToJsonElement("""{"target":{"kind":"message","conversationId":"chat","messageId":"post"},"reason":"Review this"}"""),
                request.json(),
            )
            201 to """{"received":true}"""
        }
        api.report("team", ReportTarget.Message("chat", "post"), "Review this")
    }

    @Test fun blockAndUnblockUseOnlyTheCurrentDirectConversation() = runTest {
        val received = mutableListOf<String>()
        val api = api { request ->
            assertEquals("PUT", request.method)
            assertEquals("/agent/mexerica-moderation/direct/chat", request.url.encodedPath)
            assertEquals("team", request.url.queryParameter("teamId"))
            received += request.json().toString()
            200 to """{"memberId":"peer","blocked":${received.size == 1}}"""
        }
        assertEquals(DirectBlock("peer", true), api.direct("team", "chat", true))
        assertEquals(DirectBlock("peer", false), api.direct("team", "chat", false))
        assertEquals(listOf("""{"blocked":true}""", """{"blocked":false}"""), received)
    }

    @Test fun reportRefusalIsNotTreatedAsConfirmation() = runTest {
        val api = api { 429 to """{"error":{"code":"moderation_rate_limit"}}""" }
        val error = runCatching { api.report("team", ReportTarget.Member("peer"), "Review this") }.exceptionOrNull()
        assertEquals(429, (error as? BotStorageApi.Failed)?.status)
    }

    @Test fun acceptsOnlyPublicPageLinksWithoutPrivateParameters() {
        assertTrue(publicPageLink("  https://test-page.mexerica.page/  "))
        assertFalse(publicPageLink("https://test-page.mexerica.page/?key=fixture"))
        assertFalse(publicPageLink("https://test-page.mexerica.page.example.test/"))
    }
}
