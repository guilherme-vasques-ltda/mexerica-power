package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultKey
import com.google.crypto.tink.subtle.X25519
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/** The server's /mexerica-vault routes, in memory, as the backend's store answers. */
private class FakeApi : EntryApi("t", okhttp3.OkHttpClient()) {
    val entries = linkedMapOf<String, StoredEntry>()
    val files = mutableMapOf<String, ByteArray>()
    val bodies = mutableListOf<Pair<String, List<String>>>()
    var caps: EntryCapabilities? = EntryCapabilities(2, documents = true)

    override suspend fun capabilities() = caps
    override suspend fun list() = entries.values.map { ListedEntry(it.id, it.revision, it.summary, it.keys, it.rekey, it.updatedAt) }
    override suspend fun get(id: String) = entries[id] ?: throw NuphosApi.Failure.Http(404, null, null)
    override suspend fun put(id: String, summary: String, body: String, keys: List<VaultKey>, revision: Int?, files: List<String>): ListedEntry {
        if (entries[id]?.revision != revision) throw NuphosApi.Failure.Http(409, null, "vault_entry_changed")
        bodies += body to files
        val stored = StoredEntry(id, (revision ?: 0) + 1, summary, body, keys, false, "now")
        entries[id] = stored
        return ListedEntry(stored.id, stored.revision, stored.summary, stored.keys, false, "now")
    }
    override suspend fun remove(id: String, revision: Int) {
        if (entries[id]?.revision != revision) throw NuphosApi.Failure.Http(409, null, null)
        entries.remove(id)
    }
    override suspend fun putFile(id: String, sealed: ByteArray) { files[id] = sealed }
    override suspend fun getFile(id: String) = files.getValue(id)
}

class EntryClientTest {
    private val phone = X25519.generatePrivateKey()
    private val laptop = X25519.generatePrivateKey()
    private val api = FakeApi()
    private fun device(id: String, key: ByteArray, state: String = "enrolled") =
        VaultDevice(id, id, Base64.getEncoder().encodeToString(X25519.publicFromPrivate(key)), state)
    private var devices = listOf(device("phone", phone), device("laptop", laptop), device("pending", X25519.generatePrivateKey(), "pending"))
    /** The devices confirmed on this phone (MEP-658); the rest wait, as VaultTrust records it. */
    private val confirmedHere = mutableSetOf("phone", "laptop")
    private val waiting = mutableListOf<String>()
    private fun client(me: String, key: ByteArray, id: String = "123e4567-e89b-42d3-a456-426614174000") =
        EntryClient(api, "u1", me, { key.copyOf() }, { devices }, { "2026-12-13" }, { id }, confirmed = { listed, ref ->
            val (to, left) = listed.partition { it.id in confirmedHere }
            left.forEach { waiting += "${it.id} $ref" }
            to
        })
    private val bank = EntrySchema.Entry("site", "Banco X", "Banco X",
        mapOf("site" to "https://banco.example/login", "login" to "maria", "password" to "pw-fictional"))

    @Test fun `an entry round-trips normalised, and the server holds only ciphertext`() = runBlocking {
        val saved = client("phone", phone).save(bank)
        assertEquals("123e4567-e89b-42d3-a456-426614174000" to 1, saved)
        val stored = api.entries.values.toString()
        for (plain in listOf("Banco X", "banco.example", "maria", "pw-fictional", "site")) assertFalse(plain, stored.contains(plain))
        val opened = client("phone", phone).read(saved.first)
        assertEquals("https://banco.example", opened.entry.fields["site"])
        assertEquals(listOf("phone"), opened.deviceIds)
        assertEquals(listOf("site" to "Banco X"), client("phone", phone).list().map { it.type to it.title })
    }

    @Test fun `every summary has the same size whatever the title`() = runBlocking {
        val sizes = listOf("A", "Portal de fornecedores e parceiros internacionais", "🔐".repeat(80)).mapIndexed { i, title ->
            val id = "123e4567-e89b-42d3-a456-42661417400$i"
            client("phone", phone, id).save(bank.copy(title = title))
            api.entries.getValue(id).summary.length
        }
        assertEquals(1, sizes.toSet().size)
    }

    @Test fun `a key goes to this phone and the enrolled devices asked for, never a pending one`() = runBlocking {
        val saved = client("phone", phone).save(bank, deviceIds = listOf("laptop", "pending"))
        assertEquals(listOf("phone", "laptop"), api.entries.getValue(saved.first).keys.map { it.deviceId })
        assertEquals("Banco X", client("laptop", laptop).read(saved.first).entry.title)
    }

    @Test fun `an entry Desktop or a phone cannot open is listed as unavailable`() = runBlocking {
        val saved = client("phone", phone).save(bank)
        assertNull(client("laptop", laptop).list().single().title)
        assertThrows(EntryClient.Unavailable::class.java) { runBlocking { client("laptop", laptop).read(saved.first) } }
        Unit
    }

    @Test fun `a server answering with another entry is refused`() = runBlocking {
        val a = client("phone", phone, "aaaaaaaa-e89b-42d3-a456-426614174000").save(bank).first
        val b = client("phone", phone, "bbbbbbbb-e89b-42d3-a456-426614174000").save(bank.copy(title = "B")).first
        api.entries[a] = api.entries.getValue(b)
        assertThrows(EntryClient.Unavailable::class.java) { runBlocking { client("phone", phone).read(a) } }
        api.entries[a] = api.entries.getValue(b).copy(id = a)
        assertThrows(Exception::class.java) { runBlocking { client("phone", phone).read(a) } }
        Unit
    }

    @Test fun `an id is lowercase on the wire whatever the case given`() = runBlocking {
        val saved = client("phone", phone, "CCCCCCCC-E89B-42D3-A456-426614174000").save(bank)
        assertEquals("cccccccc-e89b-42d3-a456-426614174000", saved.first)
        assertEquals("Banco X", client("phone", phone).read("CCCCCCCC-E89B-42D3-A456-426614174000").entry.title)
    }

    @Test fun `an invalid entry never reaches the server`() = runBlocking {
        val refused = runCatching { client("phone", phone).save(bank.copy(fields = bank.fields + ("site" to "http://x.com"))) }
            .exceptionOrNull() as EntryClient.Refused
        assertEquals(listOf(EntrySchema.Error("site", "invalid_site")), refused.errors)
        assertTrue(api.entries.isEmpty())
    }

    @Test fun `an edit and a delete name the revision they read`() = runBlocking {
        val c = client("phone", phone)
        val (id) = c.save(bank)
        assertEquals(id to 2, c.save(bank.copy(title = "Banco Y"), id, 1))
        assertTrue(runCatching { c.save(bank, id, 1) }.isFailure)
        assertTrue(runCatching { c.remove(id, 1) }.isFailure)
        c.remove(id, 2)
        assertTrue(api.entries.isEmpty())
    }

    @Test fun `an entry a departed device held is sealed again under a new key, for the same devices`() = runBlocking {
        val (id) = client("phone", phone).save(bank, deviceIds = listOf("laptop"))
        val old = EntrySeal.unwrapKey(api.entries.getValue(id).keys[0].wrapped, EntrySeal.Bound("u1", id), phone)
        api.entries[id] = api.entries.getValue(id).copy(rekey = true)
        assertEquals(1, client("phone", phone).rotateLeft())
        val after = api.entries.getValue(id)
        assertEquals(2, after.revision)
        assertFalse(EntrySeal.unwrapKey(after.keys[0].wrapped, EntrySeal.Bound("u1", id), phone).contentEquals(old))
        assertEquals(listOf("phone", "laptop"), after.keys.map { it.deviceId })
        assertEquals(0, client("phone", phone).rotateLeft())
    }

    @Test fun `a document file goes up sealed, is listed in the write, and comes back whole`() = runBlocking {
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) + "fictional scan".toByteArray()
        val c = client("phone", phone)
        val ref = assertNotNull(c.attach("rg.PNG", png)).let { c.attach("rg.PNG", png)!! }
        assertFalse(String(api.files.getValue(ref.obj), Charsets.ISO_8859_1).contains("fictional"))
        val (id) = c.save(EntrySchema.Entry("document", "RG", fields = mapOf("category" to "RG"), file = ref))
        assertEquals(listOf(ref.obj), api.bodies.last().second)
        val (name, bytes) = c.fileOf(id)
        assertEquals("rg.PNG", name)
        assertArrayEquals(png, bytes)
        assertNull(c.attach("x.exe", "MZ".toByteArray()))
        assertNull(c.attach("big.pdf", "%PDF-".toByteArray() + ByteArray(EntrySchema.MAX_FILE_BYTES)))
    }

    @Test fun `documents are offered only when the server keeps their files`() = runBlocking {
        assertTrue(client("phone", phone).documents())
        api.caps = EntryCapabilities(2, documents = false)
        assertFalse(client("phone", phone).documents())
        assertTrue(client("phone", phone).available())
        api.caps = null
        assertFalse(client("phone", phone).available())
    }

    @Test fun `a saved copy ends in the extension of its checked kind`() {
        assertEquals("setup.pdf", EntryFiles.withExtension("setup.exe", "application/pdf"))
        assertEquals("foto.JPEG", EntryFiles.withExtension("foto.JPEG", "image/jpeg"))
        assertEquals("file.png", EntryFiles.withExtension(".bashrc", "image/png"))
    }

    @Test fun `a new key goes only to the devices confirmed on this phone, the rest wait for it`() = runBlocking {
        confirmedHere.remove("laptop")
        val saved = client("phone", phone).save(bank, deviceIds = listOf("laptop"))
        assertEquals(listOf("phone"), api.entries.getValue(saved.first).keys.map { it.deviceId })
        assertEquals(listOf("laptop entry:${saved.first}"), waiting)
    }

    @Test fun `sealing again never adds a device the server put in the entry`() = runBlocking {
        val saved = client("phone", phone).save(bank, deviceIds = listOf("laptop"))
        devices = devices + device("extra", X25519.generatePrivateKey())
        val stored = api.entries.getValue(saved.first)
        api.entries[saved.first] = stored.copy(keys = stored.keys + VaultKey("extra", "x"), rekey = true)
        assertEquals(1, client("phone", phone).rotateLeft())
        assertEquals(listOf("phone", "laptop"), api.entries.getValue(saved.first).keys.map { it.deviceId })
        assertEquals(listOf("extra entry:${saved.first}"), waiting)
    }
}
