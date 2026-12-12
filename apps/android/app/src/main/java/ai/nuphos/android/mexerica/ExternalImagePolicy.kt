package ai.nuphos.android.mexerica

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.NuphosWeb
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * Which Markdown and HTML images the app may fetch on its own. Opening a chat must not contact a site
 * the person did not choose, so only the app's own server loads by itself.
 * Any other https image waits behind a card the person taps; other schemes (http, file, content, data) never load.
 */
object ExternalImagePolicy {
    fun serverOrigins(): List<String> = listOf(BackendOrigin.current, NuphosWeb.SITE_URL)

    /** Whether [url] loads without a tap: only our own server. */
    fun autoLoads(url: String, serverOrigins: List<String> = serverOrigins()): Boolean {
        val target = httpsTarget(url) ?: return false
        if (OriginHostGuard.blocks(target.host) || OriginHostGuard.blocksMarker(target)) return false
        return serverOrigins.any { sameOrigin(target, it) }
    }

    /**
     * Whether a load of [original] may follow a redirect to [destination]: to our own server, or within the site the person chose. A redirect anywhere else would reach a site they were never shown.
     */
    fun followsRedirect(original: HttpUrl, destination: HttpUrl, serverOrigins: List<String> = serverOrigins()): Boolean {
        if (autoLoads(destination.toString(), serverOrigins)) return true
        val target = httpsTarget(destination.toString()) ?: return false
        if (OriginHostGuard.blocks(target.host) || OriginHostGuard.blocksMarker(target)) return false
        return original.scheme == "https" && target.host.trimEnd('.').equals(original.host.trimEnd('.'), ignoreCase = true)
    }

    /** The domain a card names for [url], or null when the address can never be loaded, even on a tap. */
    fun cardHost(url: String): String? = httpsTarget(url)?.host?.trimEnd('.')?.takeIf { it.isNotEmpty() }

    private fun httpsTarget(url: String): HttpUrl? =
        url.toHttpUrlOrNull()?.takeIf { it.scheme == "https" && it.username.isEmpty() && it.password.isEmpty() }

    private fun sameOrigin(target: HttpUrl, origin: String): Boolean {
        val server = origin.toHttpUrlOrNull() ?: return false
        return server.scheme == "https" && target.port == server.port &&
            target.host.trimEnd('.').equals(server.host.trimEnd('.'), ignoreCase = true)
    }
}
