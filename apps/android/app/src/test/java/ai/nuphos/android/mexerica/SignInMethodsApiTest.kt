package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** MEP-398: Account → Authentication on Android, by the contract Desktop's `google-link.ts` reads (MEP-52 both ways). */
class SignInMethodsApiTest {
    private data class Call(val method: String, val path: String, val body: JsonValue?)

    private val listWithUnlink = """{"providers":[{"provider":"google","name":"Google","linked":true},
        {"provider":"apple","name":"Apple","linked":false},{"provider":"oidc","name":"Acme SSO","linked":true}],"unlink":true}"""
    private val listWithoutUnlink = """{"providers":[{"provider":"google","name":"Google","linked":true},
        {"provider":"apple","name":"Apple","linked":false}]}"""

    private fun api(calls: MutableList<Call>, capable: Boolean = true, answer: (Call) -> String) =
        SignInMethodsApi({ capable }) { method, path, body -> Call(method, path, body).also(calls::add).let(answer) }

    @Test fun listsProvidersWithTheirNamesAndState() = runTest {
        val calls = mutableListOf<Call>()
        val listed = api(calls) { listWithUnlink }.list()!!
        assertEquals(listOf(Call("GET", "auth/social/account-links", null)), calls)
        assertEquals(listOf(
            SignInMethod("google", "Google", true),
            SignInMethod("apple", "Apple", false),
            SignInMethod("oidc", "Acme SSO", true),
        ), listed.methods)
        assertTrue(listed.unlink)
        assertTrue(listed.removable(listed.methods[0]))
        assertFalse(listed.removable(listed.methods[1]))
    }

    @Test fun serverWithoutTheCapabilityShowsNothingNewAndIsNotAsked() = runTest {
        val calls = mutableListOf<Call>()
        assertNull(api(calls, capable = false) { fail("not called"); "" }.list())
        assertTrue(calls.isEmpty())
        assertTrue(SignInMethodsContract.capable("1"))
        assertFalse(SignInMethodsContract.capable(null))
        assertFalse(SignInMethodsContract.capable("0"))
    }

    @Test fun listWithoutUnlinkOffersNoRemove() = runTest {
        val calls = mutableListOf<Call>()
        val listed = api(calls) { listWithoutUnlink }.list()!!
        assertFalse(listed.unlink)
        assertTrue(listed.methods.none(listed::removable))
    }

    @Test fun removeDeletesAConnectedMethodWhenTheServerCanUnlink() = runTest {
        val calls = mutableListOf<Call>()
        api(calls) { if (it.method == "GET") listWithUnlink else """{"linked":false}""" }.remove("oidc")
        assertEquals(listOf("GET auth/social/account-links", "DELETE auth/social/account-links/oidc"), calls.map { "${it.method} ${it.path}" })
    }

    @Test fun removeIsRefusedWithoutUnlinkOrForAMethodNotConnected() = runTest {
        for ((list, provider) in listOf(listWithoutUnlink to "google", listWithUnlink to "apple", listWithUnlink to "github")) {
            val calls = mutableListOf<Call>()
            try {
                api(calls) { list }.remove(provider)
                fail("removed $provider")
            } catch (_: IllegalStateException) {}
            assertTrue(calls.none { it.method == "DELETE" })
        }
    }

    @Test fun connectStartsAndCompletesWithTheNativeHandle() = runTest {
        val calls = mutableListOf<Call>()
        val handle = "h".repeat(43)
        val api = api(calls) { if (it.path.endsWith("/start")) """{"url":"https://accounts.example/start"}""" else """{"linked":true}""" }
        assertEquals("https://accounts.example/start", api.start("google", handle))
        api.complete("google", handle, "verifier", "code")
        assertEquals(Call("POST", "auth/social/account-links/google/start", JsonValue.obj("handle" to JsonValue.Str(handle))), calls[0])
        assertEquals(Call("POST", "auth/social/account-links/google/complete", JsonValue.obj(
            "handle" to JsonValue.Str(handle), "codeVerifier" to JsonValue.Str("verifier"), "code" to JsonValue.Str("code"))), calls[1])
    }

    @Test fun refusalsAreReadByCode() {
        assertTrue(SignInMethodsContract.needsFreshSignIn(AgentChatApi.Conflict.Other("reauth_required", "x", 403)))
        assertTrue(SignInMethodsContract.needsFreshSignIn(AgentChatApi.Conflict.Other("session_required", "x", 403)))
        assertFalse(SignInMethodsContract.needsFreshSignIn(AgentChatApi.Conflict.Other("social_not_linked", "x", 404)))
        assertTrue(SignInMethodsContract.isLastMethod(AgentChatApi.Conflict.Other("last_sign_in_method", "x", 409)))
    }

    @Test fun malformedEntriesAreDropped() {
        val listed = SignInMethodsContract.parse(JsonValue.parse(
            """{"providers":[{"provider":"../x","name":"X","linked":true},{"provider":"apple","name":"","linked":false},{"provider":"google","name":"Google"}]}"""))!!
        assertEquals(listOf(SignInMethod("google", "Google", false)), listed.methods)
        assertNull(SignInMethodsContract.parse(JsonValue.parse("""{"linked":true}""")))
    }
}
