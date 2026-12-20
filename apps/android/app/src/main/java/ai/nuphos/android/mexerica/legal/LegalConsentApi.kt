// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.mexerica.legal

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.OnboardingLanguage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.Locale

enum class LegalDocId(val wire: String, val fallbackUrl: String) {
    Terms("terms", "https://www.mexerica.app/terms"),
    Privacy("privacy", "https://www.mexerica.app/privacy"),
}

@Serializable
data class LegalDocStatus(
    val requiredVersion: String,
    val version: String? = null,
    val accepted: Boolean = false,
    val acceptedAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class LegalConsentStatus(
    val version: String,
    val terms: LegalDocStatus,
    val privacy: LegalDocStatus,
    val allAccepted: Boolean = false,
)

@Serializable
data class LegalDocumentSection(
    val heading: String? = null,
    val paragraphs: List<String> = emptyList(),
)

@Serializable
data class LegalDocumentPayload(
    val doc: String,
    val version: String,
    val url: String,
    val title: String,
    val updatedLabel: String? = null,
    val sections: List<LegalDocumentSection> = emptyList(),
    val unavailable: Boolean = false,
)

class LegalConsentApi(
    private val token: String,
    private val origin: String = NuphosApi.baseUrl(token),
) {
    companion object {
        const val LEGAL_CONSENT_VERSION = "2026-12-19"
    }

    /** Returns null when an older self-hosted server responds 404 for /auth/legal-consent. */
    suspend fun read(): LegalConsentStatus? = try {
        execute("legal-consent", "GET")
    } catch (e: NuphosApi.Failure.Http) {
        if (e.code == 404) null else throw e
    }

    suspend fun save(
        termsVersion: String,
        termsAccepted: Boolean,
        privacyVersion: String,
        privacyAccepted: Boolean,
    ): LegalConsentStatus {
        val body = buildJsonObject {
            putJsonObject("terms") {
                put("version", termsVersion)
                put("accepted", termsAccepted)
            }
            putJsonObject("privacy") {
                put("version", privacyVersion)
                put("accepted", privacyAccepted)
            }
        }
        return execute("legal-consent", "PUT", body.toString())
    }

    suspend fun document(doc: LegalDocId): LegalDocumentPayload =
        execute("legal-consent/document/${doc.wire}", "GET")

    private suspend inline fun <reified T> execute(
        path: String,
        method: String,
        jsonBody: String? = null,
    ): T = withContext(Dispatchers.IO) {
        NuphosApi.requireSafeRequestPath(path)
        val request = Request.Builder()
            .url("$origin/auth/$path")
            .header("Accept", "application/json")
            .header("Authorization", "Bearer $token")
            .header("Accept-Language", OnboardingLanguage.code(Locale.getDefault()))
            .header("x-atlas-client", Http.clientHeader())
            .header("x-mexerica-legal-consent-version", LEGAL_CONSENT_VERSION)
            .method(method, jsonBody?.toRequestBody(Http.jsonMedia))
            .build()
        val response = try {
            Http.client.newCall(request).execute()
        } catch (_: IOException) {
            throw NuphosApi.Failure.Offline
        }
        response.use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 401) throw NuphosApi.Failure.Unauthorized
            if (!res.isSuccessful) {
                throw NuphosApi.Failure.Http(res.code, raw.ifBlank { null })
            }
            Http.json.decodeFromString(raw)
        }
    }
}
