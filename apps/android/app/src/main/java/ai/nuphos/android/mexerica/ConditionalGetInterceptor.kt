package ai.nuphos.android.mexerica

import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.asResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import okio.ByteString
import okio.ForwardingSource
import okio.Source
import okio.buffer

/**
 * JSON bodies the backend tagged with an ETag, so a poll that finds nothing new costs a 304
 * instead of the whole list, as on Desktop (conditional-get.ts). Every read still asks the
 * server. Kept in memory only, apart from OkHttp's cache, which writes to disk.
 */
class ConditionalGetInterceptor : Interceptor {
    /** The bearer is part of the key: one account never reads another's body. */
    private data class Key(val url: HttpUrl, val bearer: String)
    private class Stored(val etag: String, val type: MediaType?, val body: ByteString)

    private val entries = LinkedHashMap<Key, Stored>(16, 0.75f, true)
    private var bytes = 0
    private var epoch = 0

    @Synchronized fun clear() {
        entries.clear()
        bytes = 0
        epoch++
    }

    @Synchronized private fun find(key: Key): Pair<Stored?, Int> = entries[key] to epoch

    @Synchronized private fun forget(key: Key) {
        entries.remove(key)?.let { bytes -= it.body.size }
    }

    /** A body that finishes after [clear] belongs to a session that ended. */
    @Synchronized private fun store(key: Key, stored: Stored, started: Int) {
        if (started != epoch) return
        forget(key)
        entries[key] = stored
        bytes += stored.body.size
        while (bytes > MAX_BYTES || entries.size > MAX_ENTRIES) forget(entries.keys.first())
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val key = keyOf(request) ?: return chain.proceed(request)
        val (stored, started) = find(key)
        val response = chain.proceed(
            if (stored == null) request else request.newBuilder().header("If-None-Match", stored.etag).build(),
        )
        if (stored == null || response.code != 304) return keep(key, response, started)
        response.close()
        // RFC 9111 4.3.4: only a 304 for the stored tag may reuse its body.
        if (response.header("ETag")?.let(::opaque) != opaque(stored.etag)) {
            forget(key)
            return keep(key, chain.proceed(request), started)
        }
        return response.newBuilder().request(request).code(200).message("OK")
            .apply { stored.type?.let { header("Content-Type", it.toString()) } }
            .body(stored.body.toResponseBody(stored.type)).build()
    }

    /** Copies the body while the caller reads it, so a cut connection fails where it always did and stores nothing. */
    private fun keep(key: Key, response: Response, started: Int): Response {
        val etag = response.header("ETag")
        val body = response.body
        val type = body.contentType()
        if (response.code != 200 || etag == null || type?.subtype != "json" || response.cacheControl.noStore ||
            response.header("Content-Encoding") != null || body.contentLength() > MAX_ENTRY_BYTES) return response
        val copied = Copying(body.source()) { store(key, Stored(etag, type, it), started) }
        return response.newBuilder().body(copied.buffer().asResponseBody(type, body.contentLength())).build()
    }

    private class Copying(source: Source, private val done: (ByteString) -> Unit) : ForwardingSource(source) {
        private var copy: Buffer? = Buffer()

        override fun read(sink: Buffer, byteCount: Long): Long {
            val count = super.read(sink, byteCount)
            val kept = copy ?: return count
            if (count == -1L || kept.size + count > MAX_ENTRY_BYTES) copy = null
            if (count == -1L) done(kept.readByteString()) else if (copy != null) sink.copyTo(kept, sink.size - count, count)
            return count
        }
    }

    internal companion object {
        const val MAX_ENTRIES = 64
        const val MAX_BYTES = 4_000_000
        const val MAX_ENTRY_BYTES = 1_000_000

        private fun keyOf(request: Request): Key? {
            val bearer = request.header("Authorization")
            if (request.method != "GET" || bearer == null || request.header("If-None-Match") != null ||
                request.header("Range") != null || request.cacheControl.noStore) return null
            return Key(request.url, bearer)
        }

        private fun opaque(etag: String) = etag.trim().removePrefix("W/")
    }
}
