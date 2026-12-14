package ai.nuphos.android.data

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The notes keyring (MEP-538) is refused inside VaultApi itself, before any request is made. */
class VaultApiNameTest {
    private var requests = 0
    private val client = OkHttpClient.Builder().addInterceptor { requests++; error("no request should be made") }.build()
    private val api = VaultApi("t", client)

    @Test fun `reading, writing or deleting a kept name makes no request`() {
        val kept = "mexerica.project-notes.team-1"
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.item(kept) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.delete(kept) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.put(kept, "c", emptyList(), null) } }
        assertThrows(IllegalArgumentException::class.java) { runBlocking { api.item("a/b") } }
        assertEquals(0, requests)
    }
}
