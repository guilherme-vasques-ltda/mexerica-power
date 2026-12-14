package ai.nuphos.android.mexerica.vaultentries

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.util.Base64

/** Desktop's sealing vectors (apps/desktop/electron/mexerica/vault-entries/seal-vectors.json). */
class EntrySealTest {
    private val root = generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
        .first { File(it, "apps/desktop").isDirectory }
    private val v = Json.parseToJsonElement(File(root, "apps/desktop/electron/mexerica/vault-entries/seal-vectors.json").readText()).jsonObject
    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private fun str(o: kotlinx.serialization.json.JsonObject, k: String) = o.getValue(k).jsonPrimitive.content
    private val key = hex(str(v, "entryKey"))
    private val nonce = hex(str(v, "nonce"))
    private val bound = EntrySeal.Bound(str(v, "userId"), str(v, "id"))

    @Test fun `summary and body parts seal and open byte for byte as on Desktop`() {
        for (p in v.getValue("parts").jsonArray.map { it.jsonObject }) {
            val purpose = str(p, "purpose")
            val revision = p.getValue("revision").jsonPrimitive.int
            assertEquals(str(p, "sealed"), EntrySeal.sealPart(key, purpose, bound, revision, str(p, "plain").toByteArray(), nonce))
            assertEquals(str(p, "plain"), String(EntrySeal.openPart(key, purpose, bound, revision, str(p, "sealed"))))
        }
    }

    @Test fun `a part moved to another id, person, revision or purpose does not open`() {
        val p = v.getValue("parts").jsonArray[0].jsonObject
        val sealed = str(p, "sealed")
        assertThrows(Exception::class.java) { EntrySeal.openPart(key, "summary", bound.copy(id = bound.id.uppercase()), 1, sealed) }
        assertThrows(Exception::class.java) { EntrySeal.openPart(key, "summary", bound.copy(userId = "other"), 1, sealed) }
        assertThrows(Exception::class.java) { EntrySeal.openPart(key, "summary", bound, 2, sealed) }
        assertThrows(Exception::class.java) { EntrySeal.openPart(key, "body", bound, 1, sealed) }
    }

    @Test fun `a document file seals as on Desktop`() {
        val f = v.getValue("file").jsonObject
        val fileKey = hex(str(f, "fileKey"))
        val sealed = Base64.getDecoder().decode(str(f, "sealed"))
        assertArrayEquals(sealed, EntrySeal.sealFile(fileKey, bound.userId, str(f, "object"), str(f, "plain").toByteArray(), nonce))
        assertEquals(str(f, "plain"), String(EntrySeal.openFile(fileKey, bound.userId, str(f, "object"), sealed)))
        assertThrows(Exception::class.java) { EntrySeal.openFile(fileKey, "other", str(f, "object"), sealed) }
    }

    @Test fun `the entry key Desktop wrapped opens here, and a key wrapped here opens back`() {
        val w = v.getValue("wrap").jsonObject
        val privateKey = hex(str(w, "recipientPrivateKey"))
        assertArrayEquals(key, EntrySeal.unwrapKey(str(w, "wrapped"), bound, privateKey))
        assertThrows(Exception::class.java) { EntrySeal.unwrapKey(str(w, "wrapped"), bound.copy(id = "x"), privateKey) }
        val publicKey = Base64.getDecoder().decode(str(w, "recipientPublicKey"))
        assertArrayEquals(key, EntrySeal.unwrapKey(EntrySeal.wrapKey(key, bound, publicKey), bound, privateKey))
    }
}
