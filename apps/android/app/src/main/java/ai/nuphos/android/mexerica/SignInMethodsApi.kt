package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.CacheControl
import okhttp3.Request

/** One way to sign in that the server offers, connected to this account or not. */
data class SignInMethod(val provider: String, val name: String, val linked: Boolean)

/** `unlink` is false on a server from before removal: connected methods then show no Remove. */
data class SignInMethods(val methods: List<SignInMethod>, val unlink: Boolean) {
    fun removable(method: SignInMethod) = method.linked && unlink
}

/** MEP-398: the account-links contract Desktop's `google-link.ts` uses, read the same way on Android. */
object SignInMethodsContract {
    /** Sent on `GET /auth/social/login` by a server that has account links; without it nothing new is shown. */
    const val CAPABILITY = "X-Mexerica-Social-Link-Code"
    private val PROVIDER = Regex("[a-z][a-z0-9-]*")
    private val FRESH_SIGN_IN = setOf("reauth_required", "session_required")

    fun capable(header: String?) = header == "1"

    fun parse(json: JsonValue?): SignInMethods? {
        val listed = json?.get("providers") as? JsonValue.Arr ?: return null
        val unlink = json.get("unlink")?.boolValue == true
        val methods = listed.value.mapNotNull { item ->
            val provider = item["provider"]?.stringValue?.takeIf { it.matches(PROVIDER) } ?: return@mapNotNull null
            val name = item["name"]?.stringValue?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            SignInMethod(provider, name, item["linked"]?.boolValue == true)
        }
        return SignInMethods(methods, unlink)
    }

    fun code(error: Throwable): String? = (error as? AgentChatApi.Conflict.Other)?.code

    /** Changing sign-in methods needs a sign-in from the last 10 minutes. */
    fun needsFreshSignIn(error: Throwable) =
        (error as? AgentChatApi.Conflict.Other)?.let { it.status == 403 && it.code in FRESH_SIGN_IN } == true

    fun isLastMethod(error: Throwable) = code(error) == "last_sign_in_method"

    fun segment(provider: String): String {
        require(provider.matches(PROVIDER))
        return provider
    }
}

class SignInMethodsApi(
    private val capable: suspend () -> Boolean,
    private val http: suspend (method: String, path: String, body: JsonValue?) -> String,
) {
    constructor(token: String) : this(
        capable = { linkCapability(token) },
        http = { method, path, body -> AgentChatApi.send(method, path, token, body = body) },
    )

    private val base = "auth/social/account-links"

    private suspend fun json(method: String, path: String, body: JsonValue? = null) =
        http(method, path, body).let { if (it.isBlank()) JsonValue.Null else JsonValue.parse(it) }

    /** Null on a server without account links, which keeps the page as it was. */
    suspend fun list(): SignInMethods? {
        if (!capable()) return null
        return SignInMethodsContract.parse(json("GET", base)) ?: throw NuphosApi.Failure.InvalidResponse
    }

    /** The provider page to open in the browser for this registered native session. */
    suspend fun start(provider: String, handle: String): String {
        val url = json("POST", "$base/${SignInMethodsContract.segment(provider)}/start",
            JsonValue.obj("handle" to JsonValue.Str(handle)))?.get("url")?.stringValue
        return url?.takeIf { it.startsWith("https://") || it.startsWith("http://") } ?: throw NuphosApi.Failure.InvalidResponse
    }

    suspend fun complete(provider: String, handle: String, codeVerifier: String, code: String) {
        json("POST", "$base/${SignInMethodsContract.segment(provider)}/complete", JsonValue.obj(
            "handle" to JsonValue.Str(handle),
            "codeVerifier" to JsonValue.Str(codeVerifier),
            "code" to JsonValue.Str(code),
        ))
    }

    /** Only where the list says the server can remove, and only a method it shows as connected. */
    suspend fun remove(provider: String) {
        val offered = list()
        if (offered?.methods?.any { it.provider == provider && offered.removable(it) } != true)
            throw IllegalStateException("This server cannot remove this sign-in method")
        json("DELETE", "$base/${SignInMethodsContract.segment(provider)}")
    }

    private companion object {
        suspend fun linkCapability(token: String): Boolean = withContext(Dispatchers.IO) {
            val request = Request.Builder().url("${NuphosApi.baseUrl(token)}/auth/social/login")
                .cacheControl(CacheControl.FORCE_NETWORK).header("x-atlas-client", Http.clientHeader()).get().build()
            Http.client.newBuilder().followRedirects(false).callTimeout(10, TimeUnit.SECONDS).build()
                .newCall(request).execute().use { SignInMethodsContract.capable(it.header(SignInMethodsContract.CAPABILITY)) }
        }
    }
}
