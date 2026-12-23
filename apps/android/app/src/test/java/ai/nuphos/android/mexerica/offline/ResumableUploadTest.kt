package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.AttachmentTransfers
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ComposerAttachment
import kotlinx.coroutines.test.runTest
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

/** MEP-725: a file goes on from the parts the store already has. */
class ResumableUploadTest {
    private val bytes = ByteArray(10) { it.toByte() }
    private val attachment = ComposerAttachment(name = "video.mp4", kind = ComposerAttachment.Kind.File(bytes, "video/mp4"))

    private companion object { fun group(number: Int) = "0123456789abcdef0123456$number" }

    private class Store : AttachmentTransfers.Transport {
        val calls = mutableListOf<String>()
        val puts = mutableListOf<Int>()
        val held = sortedMapOf<Int, ByteArray>()
        val types = mutableSetOf<String?>()
        var groups = 0
        var gone = false
        var failPut: (Int) -> Boolean = { false }
        private val sizes = listOf(4, 4, 2)
        override suspend fun api(method: String, path: String, token: String, body: JsonValue?): String {
            calls += path.substringAfterLast('/')
            if (path.endsWith("file-transfers")) {
                groups++
                gone = false
                return """{"groupId":"${group(groups)}","direction":"upload","status":"pending","expiresAt":"2099-01-01T00:00:00Z","files":[{"id":"file1","fileName":"video.mp4","relPath":"1-video.mp4","uploadUrl":"https://store.example/whole","expiresAt":"2099-01-01T00:00:00Z"}]}"""
            }
            if (gone) throw AgentChatApi.Conflict.Other("gone", "expired", 410)
            if (path.endsWith("/parts")) return sizes.mapIndexed { index, size ->
                val url = if (index + 1 in held) "" else ""","uploadUrl":"https://store.example/part/${index + 1}""""
                """{"number":${index + 1},"offset":${index * 4},"size":$size$url}"""
            }.joinToString(",", """{"contentType":"video/mp4","parts":[""", "]}")
            return """{"groupId":"${group(groups)}","direction":"upload","status":"ready","expiresAt":"2099-01-01T00:00:00Z","files":[{"id":"file1","fileName":"video.mp4","relPath":"1-video.mp4","status":"ready","size":10}]}"""
        }
        override suspend fun put(url: String, mime: String, bytes: ByteArray, pending: AttachmentTransfers.Pending, progress: (Long) -> Unit) = fail("the whole file must not go")
        override suspend fun put(request: Request, pending: AttachmentTransfers.Pending) {
            val number = request.url.pathSegments.last().toInt()
            puts += number
            if (failPut(number)) throw IOException("connection lost")
            types += request.body!!.contentType()?.toString()
            held[number] = okio.Buffer().also { request.body!!.writeTo(it) }.readByteArray()
            assertEquals(request.body!!.contentLength(), held[number]!!.size.toLong())
        }
    }

    private fun helper(store: Store, resumes: Boolean = true) = AttachmentTransfers(store, resumes = { resumes })

    @Test fun everyPartGoesOnceWithItsOwnBytes() = runTest {
        val store = Store()
        val helper = helper(store)
        val written = mutableListOf<Long>()
        val ready = helper.prepare("token", "team", helper.retain(listOf(attachment))) {
            if (it.stage == AttachmentTransfers.Stage.Uploading) written += it.bytesWritten
        }
        assertEquals(group(1), ready.groupId)
        assertEquals(listOf(1, 2, 3), store.puts)
        assertArrayEquals(bytes, store.held.values.reduce(ByteArray::plus))
        assertEquals(setOf<String?>("video/mp4"), store.types)
        assertEquals(listOf(0L, 4L, 8L, 10L), written)
    }

    @Test fun afterADropOnlyTheMissingPartsGo() = runTest {
        val store = Store().apply { failPut = { it == 2 } }
        val helper = helper(store)
        val pending = helper.retain(listOf(attachment))
        assertTrue(runCatching { helper.prepare("token", "team", pending) }.exceptionOrNull() is IOException)
        val saved = pending.intent
        store.puts.clear()
        store.failPut = { false }
        val later = helper.retain(listOf(attachment)).also { it.intent = saved }
        assertEquals(group(1), helper.prepare("token", "team", later).groupId)
        assertEquals(listOf(2, 3), store.puts)
        assertEquals(1, store.groups)
        assertArrayEquals(bytes, store.held.values.reduce(ByteArray::plus))
    }

    @Test fun anExpiredGroupStartsAgain() = runTest {
        val store = Store()
        val helper = helper(store)
        val pending = helper.retain(listOf(attachment))
        helper.prepare("token", "team", pending)
        store.gone = true
        store.held.clear()
        assertEquals(group(2), helper.prepare("token", "team", pending).groupId)
        assertEquals(group(2), pending.intent?.groupId)
        assertEquals(2, store.groups)
    }

    @Test fun aServerWithoutTheCapabilityIsNeverAskedForParts() = runTest {
        val store = Store()
        val helper = helper(store, resumes = false)
        assertTrue(runCatching { helper.prepare("token", "team", helper.retain(listOf(attachment))) }.exceptionOrNull() is AssertionError)
        assertFalse("parts" in store.calls)
        assertTrue(store.puts.isEmpty())
    }
}
