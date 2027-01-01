// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.desktop

import ai.nuphos.android.mexerica.desktop.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Test

// #2947: a desktop the backend refuses says why, instead of blaming the account.
class DesktopRefusalTest {
    private fun refused(code: Int, body: String)=Response.Builder()
        .request(Request.Builder().url("https://api.nuphos.test/teams/t/runtime-desktop/s").build())
        .protocol(Protocol.HTTP_1_1).code(code).message("refused")
        .body(body.toResponseBody("application/json".toMediaType())).build()

    @Test fun onlyKnownReasonsAreSharedByOpenAndUpgrade() {
        for (code in listOf(SCREEN_STOPPED, SCREEN_RECORDING, PILOT_RECORDING, SCREEN_ACCESSIBILITY)) {
            val body = """{"error":{"code":"agent_instance_failed","message":"private path [$code]"}}"""
            val response = refused(409, body).newBuilder().header("X-Mexerica-Desktop-Refusal", code).build()
            assertEquals(code, desktopRefusal(response))
            assertEquals(code, socketRefusal(response))
        }
    }

    @Test fun rawUnknownAndMalformedReasonsStayPrivate() {
        for (body in listOf("<html>", "", """{"error":{"message":"private"}}""",
            """{"error":{"message":"private [$SCREEN_RECORDING] suffix"}}""")) {
            val response = refused(409, body)
            assertEquals(SCREEN_UNAVAILABLE, desktopRefusal(response))
            assertEquals(SCREEN_UNAVAILABLE, socketRefusal(response))
            assertEquals(SCREEN_UNAVAILABLE, socketRefusal(response.newBuilder()
                .header("x-mexerica-desktop-refusal", "private").build()))
        }
    }

    @Test fun otherStatusesIgnoreTheHeaderAndKeepTheRetryPolicy() {
        assertEquals(null, socketRefusal(null))
        for (status in listOf(401, 403, 404, 502, 504)) {
            val response = refused(status, "").newBuilder().header("x-mexerica-desktop-refusal", SCREEN_STOPPED).build()
            assertEquals(null, socketRefusal(response))
            assertEquals(SCREEN_UNAVAILABLE, desktopRefusal(response))
        }
    }
}
