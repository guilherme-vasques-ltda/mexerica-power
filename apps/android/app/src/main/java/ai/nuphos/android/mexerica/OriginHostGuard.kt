package ai.nuphos.android.mexerica

import coil3.network.NetworkFetcher
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import okhttp3.Dns
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.io.IOException
import java.net.InetAddress

class BlockedHostException(host: String) : IOException("blocked host $host")

/**
 * Agents cite sent files as `![caption](https://nuphos.ai/_reply-images/<id>)`. The marker is a
 * format shared with the server, not an address: Markdown images must never reach that host,
 * directly or through a redirect.
 */
object OriginHostGuard : Interceptor {
    private const val MAX_REDIRECTS = 5

    /** Set on the requests of images from a message: their redirects must stay where [ExternalImagePolicy] allows. */
    const val MESSAGE_IMAGE_HEADER = "X-Mexerica-Message-Image"

    fun blocks(host: String): Boolean {
        val h = host.lowercase().trimEnd('.')
        return h == "nuphos.ai" || h.endsWith(".nuphos.ai")
    }

    /**
     * A reply-image marker on EITHER host is a server reference, never a fetch
     * target. The brand host itself stays reachable: transfer downloads are
     * signed URLs on our own backend, unlike the marker.
     */
    fun blocksMarker(url: okhttp3.HttpUrl): Boolean {
        val h = url.host.lowercase().trimEnd('.')
        return (h == "nuphos.ai" || h.endsWith(".nuphos.ai") || h == "mexerica.app" || h.endsWith(".mexerica.app")) &&
            url.encodedPath.startsWith("/_reply-images/")
    }

    fun dns(delegate: Dns = Dns.SYSTEM): Dns = object : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            if (blocks(hostname)) throw BlockedHostException(hostname)
            return delegate.lookup(hostname)
        }
    }

    /** OkHttp's own redirects skip application interceptors, so this client follows them here. */
    fun client(base: OkHttpClient.Builder = OkHttpClient.Builder()): OkHttpClient =
        base.followRedirects(false).followSslRedirects(false).dns(dns()).addInterceptor(this).build()

    private val imageClient by lazy { client() }

    /** Every Coil loader that may read a remote URL adds this before its other components. */
    fun imageFetcher(): NetworkFetcher.Factory = OkHttpNetworkFetcherFactory(callFactory = { imageClient })

    override fun intercept(chain: Interceptor.Chain): Response {
        val ruled = chain.request().header(MESSAGE_IMAGE_HEADER) != null
        var request = chain.request().newBuilder().removeHeader(MESSAGE_IMAGE_HEADER).build()
        val original = request.url
        repeat(MAX_REDIRECTS + 1) {
            if (blocks(request.url.host) || blocksMarker(request.url)) throw BlockedHostException(request.url.host)
            val response = chain.proceed(request)
            val location = response.header("Location")?.let { response.request.url.resolve(it) }
            if (!response.isRedirect || location == null) return response
            response.close()
            if (ruled && !ExternalImagePolicy.followsRedirect(original, location)) throw BlockedHostException(location.host)
            request = request.newBuilder().url(location).apply {
                if (response.code in 301..303 && request.method != "GET" && request.method != "HEAD") method("GET", null)
            }.build()
        }
        throw IOException("too many redirects")
    }
}
