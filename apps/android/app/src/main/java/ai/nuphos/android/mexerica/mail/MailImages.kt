package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.mexerica.OriginHostGuard
import android.webkit.WebResourceResponse
import okhttp3.CacheControl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

internal class MailImages(transport: Interceptor? = null) {
    private val client = OriginHostGuard.client(
        OkHttpClient.Builder().cache(null).retryOnConnectionFailure(false).callTimeout(20, TimeUnit.SECONDS),
    ).newBuilder().apply {
        if (transport != null) addInterceptor(transport)
    }.build()

    fun fetch(address: String): WebResourceResponse {
        val url = address.toHttpUrlOrNull()
        if (url == null || url.scheme != "https" || url.username.isNotEmpty() || url.password.isNotEmpty() ||
            OriginHostGuard.blocks(url.host) || OriginHostGuard.blocksMarker(url)
        ) return unavailable()

        val request = Request.Builder().url(url).header("Accept", "image/*")
            .header(OriginHostGuard.MESSAGE_IMAGE_HEADER, "1")
            .cacheControl(CacheControl.Builder().noStore().build()).build()
        return try {
            val response = client.newCall(request).execute()
            val body = response.body
            val type = body.contentType()
            if (response.code != 200 || type?.type != "image") {
                response.close()
                unavailable()
            } else {
                WebResourceResponse("${type.type}/${type.subtype}", null, 200, "OK", NO_STORE, body.byteStream())
            }
        } catch (_: IOException) {
            unavailable()
        }
    }

    companion object {
        private val NO_STORE = mapOf("Cache-Control" to "no-store")
        val shared by lazy { MailImages() }

        fun unavailable() =
            WebResourceResponse("text/plain", "utf-8", 403, "Blocked", NO_STORE, ByteArrayInputStream(ByteArray(0)))
    }
}
