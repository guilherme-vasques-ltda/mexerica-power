package ai.nuphos.android.mexerica

import ai.nuphos.android.data.Http
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.zip.GZIPOutputStream
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test

class ConditionalGetInterceptorTest {
    private class Answer(val body: String, val etag: String? = "W/\"$body\"", val type: String = "application/json",
        val status: Int = 200, val extra: String = "", val cut: Boolean = false, val on304: String? = etag)

    /** Answers like the backend: gzip bodies, weak tags, an empty 304 when the tag matches. */
    private class Backend(@Volatile var answer: (Map<String, String>) -> Answer) : AutoCloseable {
        val seen = CopyOnWriteArrayList<Map<String, String>>()
        val statuses = CopyOnWriteArrayList<Int>()
        private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        val url = "http://127.0.0.1:${server.localPort}/list"

        init {
            Thread {
                while (!server.isClosed) {
                    val socket = runCatching { server.accept() }.getOrNull() ?: break
                    Thread { runCatching { socket.use(::serve) } }.apply { isDaemon = true; start() }
                }
            }.apply { isDaemon = true; start() }
        }

        private fun serve(socket: Socket) {
            val input = socket.getInputStream().bufferedReader()
            input.readLine()
            val headers = generateSequence { input.readLine().takeIf(String::isNotEmpty) }
                .associate { it.substringBefore(":").lowercase() to it.substringAfter(":").trim() }
            seen += headers
            val reply = answer(headers)
            val out = socket.getOutputStream()
            if (reply.etag != null && headers["if-none-match"] == reply.etag) {
                statuses += 304
                out.write("HTTP/1.1 304 X\r\n${reply.on304?.let { "ETag: $it\r\n" }.orEmpty()}Connection: close\r\n\r\n".toByteArray())
                return
            }
            statuses += reply.status
            val bytes = ByteArrayOutputStream().also { raw -> GZIPOutputStream(raw).use { it.write(reply.body.toByteArray()) } }.toByteArray()
            val tag = reply.etag?.let { "ETag: $it\r\n" }.orEmpty()
            out.write(("HTTP/1.1 ${reply.status} X\r\nContent-Type: ${reply.type}\r\nContent-Encoding: gzip\r\n" +
                "Content-Length: ${bytes.size}\r\n$tag${reply.extra}Connection: close\r\n\r\n").toByteArray())
            out.write(bytes, 0, if (reply.cut) bytes.size / 2 else bytes.size)
        }

        override fun close() = server.close()
    }

    private val gets = ConditionalGetInterceptor()
    private val client = OkHttpClient.Builder().addInterceptor(gets).build()
    private val backend = Backend { Answer("[1]") }

    @After fun stop() = backend.close()

    private fun open(token: String = "a", path: String = "", edit: Request.Builder.() -> Unit = {}): Response =
        client.newCall(Request.Builder().url(backend.url + path).header("Authorization", "Bearer $token").apply(edit).build()).execute()

    private fun read(token: String = "a", path: String = ""): String = open(token, path).use {
        assertEquals(200, it.code)
        assertEquals("json", it.body.contentType()?.subtype)
        it.body.string()
    }

    private fun tagsSent() = backend.seen.map { it["if-none-match"] }

    @Test fun anUnchangedListIsReadFromMemoryAndAChangedOneIsNew() {
        assertEquals(listOf("[1]", "[1]"), List(2) { read() })
        backend.answer = { Answer("[2]") }
        assertEquals(listOf("[2]", "[2]"), List(2) { read() })
        assertEquals(listOf(200, 304, 200, 304), backend.statuses.toList())
    }

    @Test fun anotherAccountNeverSendsOrReadsTheFirstOnesBody() {
        backend.answer = { Answer(if (it["authorization"] == "Bearer a") "[\"a\"]" else "[\"b\"]", etag = "W/\"same\"") }
        assertEquals(listOf("[\"a\"]", "[\"b\"]", "[\"a\"]", "[\"b\"]"), listOf("a", "b", "a", "b").map { read(it) })
        assertEquals(listOf(null, null, "W/\"same\"", "W/\"same\""), tagsSent())
    }

    @Test fun signOutForgetsEveryBodyIncludingOneStillArriving() {
        read()
        gets.clear()
        val arriving = open()
        gets.clear()
        assertEquals("[1]", arriving.use { it.body.string() })
        read()
        assertEquals(listOf(null, null, null), tagsSent())
    }

    @Test fun aBodyCutHalfwayFailsWhileReadingAndIsNotKept() {
        val long = (1..5_000).joinToString(",", "[", "]")
        backend.answer = { Answer(long, etag = "\"x\"", cut = true) }
        val response = open()
        assertThrows(IOException::class.java) { response.use { it.body.string() } }
        backend.answer = { Answer(long, etag = "\"x\"") }
        assertEquals(long, read())
        assertEquals(listOf(null, null), tagsSent())
    }

    @Test fun onlyTaggedJsonThatMayBeStoredIsKept() {
        listOf(Answer("{}", etag = null), Answer("{}", extra = "Cache-Control: private, no-store\r\n"),
            Answer("data: {}\n\n", etag = "\"s\"", type = "text/event-stream"), Answer("{}", status = 403),
            Answer("\"${"x".repeat(ConditionalGetInterceptor.MAX_ENTRY_BYTES)}\"", etag = "\"big\"")).forEach { reply ->
            backend.answer = { reply }
            repeat(2) { open().use { assertEquals(reply.body, it.body.string()); assertEquals(reply.status, it.code) } }
        }
        backend.answer = { Answer("{}") }
        repeat(2) { open { post("{}".toRequestBody()) }.close() }
        // The Vault's reads ask for this themselves.
        repeat(2) { open { header("Cache-Control", "no-store") }.use { assertEquals("{}", it.body.string()) } }
        assertEquals(List(14) { null }, tagsSent())
    }

    @Test fun a304ForAnotherTagIsReadAgainInFull() {
        backend.answer = { Answer("[1]", on304 = "W/\"other\"") }
        assertEquals(listOf("[1]", "[1]"), List(2) { read() })
        assertEquals(listOf(200, 304, 200), backend.statuses.toList())
    }

    @Test fun theOldestBodiesLeaveFirst() {
        repeat(ConditionalGetInterceptor.MAX_ENTRIES + 1) { read(path = "?p=$it") }
        read(path = "?p=1")
        assertNotNull(tagsSent().last())
        read(path = "?p=0")
        assertEquals(null, tagsSent().last())

        val big = "\"${"x".repeat(ConditionalGetInterceptor.MAX_ENTRY_BYTES - 10)}\""
        backend.answer = { Answer(big, etag = "\"big\"") }
        val fit = ConditionalGetInterceptor.MAX_BYTES / big.length
        repeat(fit + 1) { read(path = "?big=$it") }
        read(path = "?big=1")
        assertNotNull(tagsSent().last())
        read(path = "?big=0")
        assertEquals(null, tagsSent().last())
    }

    @Test fun theAppsClientsUseIt() {
        assertSame(Http.conditionalGets, Http.client.interceptors.last())
        assertSame(Http.conditionalGets, Http.chatClient.interceptors.last())
    }
}
