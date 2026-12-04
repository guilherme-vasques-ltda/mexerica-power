package ai.nuphos.android.mexerica

import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException

/**
 * Agents cite sent files as `![caption](https://nuphos.ai/_reply-images/<id>)`. The marker is a
 * format shared with the server, not an address: Markdown images must never fetch it.
 */
object OriginHostGuard : Interceptor {
    fun blocks(host: String): Boolean {
        val h = host.lowercase().trimEnd('.')
        return h == "nuphos.ai" || h.endsWith(".nuphos.ai")
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val url = chain.request().url
        if (blocks(url.host)) throw IOException("blocked image host")
        return chain.proceed(chain.request())
    }
}
