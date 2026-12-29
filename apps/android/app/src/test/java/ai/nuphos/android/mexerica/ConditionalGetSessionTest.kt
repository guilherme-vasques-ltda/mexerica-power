package ai.nuphos.android.mexerica

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.phone.PhoneRuntimeBundle
import android.content.Context
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

/** The app itself, as it wires its session: which endings drop the JSON kept in memory. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = NuphosApplication::class,
    instrumentedPackages = ["ai.nuphos.android.phone"], shadows = [ConditionalGetSessionTest.NoBundledRuntime::class])
class ConditionalGetSessionTest {
    /** The JVM has no native library directory, where the phone's own runtime is looked for. */
    @Implements(PhoneRuntimeBundle::class)
    class NoBundledRuntime {
        @Suppress("FunctionName", "UNUSED_PARAMETER")
        @Implementation fun __constructor__(context: Context) = Unit
        @Implementation fun getAvailable(): Boolean = false
    }

    private val auth get() = (RuntimeEnvironment.getApplication() as NuphosApplication).authSession
    private val previous = Http.client
    @Volatile private var known = false

    @Before fun server() {
        Http.client = OkHttpClient.Builder().addInterceptor(Http.conditionalGets).addInterceptor { chain ->
            // The session's own calls (ending it on the server) are not the list.
            val tagged = chain.request().header("If-None-Match") != null
            if (chain.request().url.encodedPath == "/list") known = tagged
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).message("fixture")
                .code(if (tagged) 304 else 200).header("ETag", "\"1\"")
                .body((if (tagged) "" else "[1]").toResponseBody(Http.jsonMedia)).build()
        }.build()
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "ada", email = "ada@example.invalid", name = "Ada"))
    }

    @After fun reset() {
        Http.client = previous
        BackendOrigin.select(BackendOrigin.DEFAULT)
    }

    /** Whether the next read of the list is answered from memory. */
    private fun kept(): Boolean {
        val request = Request.Builder().url("https://fixture.invalid/list").header("Authorization", "Bearer $TOKEN").build()
        assertEquals("[1]", Http.client.newCall(request).execute().use { it.body.string() })
        return known
    }

    private fun drops(what: String, end: () -> Unit) {
        kept()
        assertTrue("kept before $what", kept())
        end()
        assertFalse("kept after $what", kept())
    }

    @Test fun signOutServerChangeAndAnotherAccountDropIt() {
        drops("adding another account") { auth.addAccount() }
        drops("changing the server") { auth.selectServer("https://second.example") }
        auth.adoptSynthetic(TOKEN, NuphosUser(id = "ada", email = "ada@example.invalid", name = "Ada"))
        drops("signing out") { auth.signOut() }
    }

    private companion object { const val TOKEN = "synthetic-conditional-get-token" }
}
