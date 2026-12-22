package ai.nuphos.android.mexerica

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException

/** Reads the platform catalog the way Desktop's main process does: ask what the server announces, then read, nothing else. */
class PlatformCatalogApi(
    private val http: suspend (method: String, path: String, query: List<Pair<String, String>>, body: JsonValue?) -> String,
) {
    constructor(token: String) : this({ method, path, query, body -> AgentChatApi.send(method, path, token, query, body) })

    private suspend fun json(path: String) = http("GET", path, emptyList(), null).let { if (it.isBlank()) null else JsonValue.parse(it) }

    /** Any failure (no route, no announcement, a refusal, a bad shape) is "not available", so the screen stays as it was. */
    suspend fun read(teamId: String): PlatformResult = try {
        if (!PlatformCatalogContract.announced(json(PlatformCatalogContract.capabilitiesPath(teamId)))) PlatformResult.NotAvailable
        else PlatformCatalogContract.decodeCatalog(json(PlatformCatalogContract.catalogPath(teamId)))
            ?.let { PlatformResult.Available(it) } ?: PlatformResult.NotAvailable
    } catch (e: CancellationException) { throw e } catch (_: Exception) { PlatformResult.NotAvailable }
}
