package ai.nuphos.android.mexerica.vaultpassword

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/** MEP-1017: the routes and answers as the server's client-contract.json shows them. */
class VaultPasswordApiTest {
    private val contract = Http.json.parseToJsonElement(File("../../backend/src/mexerica/vault-password/client-contract.json").readText()).jsonObject
    private val examples = contract.getValue("examples").jsonObject
    private fun example(name: String) = examples.getValue(name).toString()

    private class Seen(val method: String, val path: String, val body: JsonObject?)

    private fun api(status: Int, body: String, seen: MutableList<Seen> = mutableListOf()) = VaultPasswordApi("token", OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request()
            val sent = request.body?.let { Buffer().also(it::writeTo).readUtf8() }
            seen += Seen(request.method, request.url.encodedPath, sent?.let { Http.json.parseToJsonElement(it).jsonObject })
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build())

    @Test fun `the capability is read, and an older server without it is not asked`() = runTest {
        val seen = mutableListOf<Seen>()
        assertTrue(api(200, contract.getValue("capability").toString(), seen).available())
        assertEquals("/mexerica-vault/capabilities", seen.single().path)
        assertFalse(api(200, "{}").available())
        assertFalse(api(200, """{"vaultPassword":2}""").available())
        assertFalse(api(404, """{"error":{"code":"not_found"}}""").available())
    }

    @Test fun `the record and its absence read as the contract shows`() = runTest {
        val seen = mutableListOf<Seen>()
        val record = api(200, example("password"), seen).record()!!
        assertEquals("GET", seen.single().method)
        assertEquals("/mexerica-vault/password", seen.single().path)
        val shown = examples.getValue("password").jsonObject.getValue("password").jsonObject
        assertEquals(shown.getValue("publicKey").jsonPrimitive.content, record.publicKey)
        assertEquals(shown.getValue("sealed").jsonPrimitive.content, record.sealed)
        assertEquals(VaultPasswordCrypto.DEFAULT_KDF, record.kdf)
        assertEquals("0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233", record.endorsements.single().deviceId)
        assertNull(api(200, example("passwordNone")).record())
    }

    @Test fun `a write sends exactly the fields the server accepts`() = runTest {
        val seen = mutableListOf<Seen>()
        val record = api(200, example("password")).record()!!
        api(200, example("password"), seen).put(PasswordWrite(record.kind, record.kdf, record.salt, record.publicKey, record.sealed, null, record.endorsements))
        val sent = seen.single()
        assertEquals("PUT", sent.method)
        assertEquals("/mexerica-vault/password", sent.path)
        assertEquals(setOf("kind", "kdf", "salt", "publicKey", "sealed", "previous", "endorsements"), sent.body!!.keys)
        assertEquals("null", sent.body.getValue("previous").toString())
        assertEquals(setOf("name", "memoryKiB", "iterations", "parallelism"), sent.body.getValue("kdf").jsonObject.keys)
        assertEquals(setOf("deviceId", "mac"), sent.body.getValue("endorsements").jsonArray.single().jsonObject.keys)
    }

    @Test fun `the old wraps go with a write only when there are some`() = runTest {
        val seen = mutableListOf<Seen>()
        val record = api(200, example("password")).record()!!
        val taken = OldWraps(listOf(Wrap("item", "A", "r", "w")), listOf(WrapRef("item", "B", "r")))
        api(200, example("password"), seen).put(PasswordWrite(record.kind, record.kdf, record.salt, record.publicKey, record.sealed, "p", record.endorsements, taken))
        assertEquals("""[{"target":"item","ref":"A","revision":"r","wrapped":"w"}]""", seen.single().body!!.getValue("wraps").toString())
        assertEquals("""[{"target":"item","ref":"B","revision":"r"}]""", seen.single().body!!.getValue("unopened").toString())
        assertTrue(api(200, """{"vaultPassword":1,"vaultPasswordWraps":1}""").takesWraps())
        assertFalse(api(200, """{"vaultPassword":1}""").takesWraps())
        assertFalse(api(500, "").takesWraps())
    }

    @Test fun `each route goes where the server mounts it`() = runTest {
        val seen = mutableListOf<Seen>()
        api(201, example("challenge"), seen).challenge("d")
        api(200, example("enroll"), seen).enroll("c", "a", "e")
        api(204, "", seen).endorse("p", "d", "m")
        api(201, example("challenge"), seen).holderChallenge("d")
        api(200, example("holderProof"), seen).holderProof("c", "a")
        api(200, example("wraps"), seen).wraps().let { wraps ->
            assertEquals(listOf(false, true), wraps.map { it.stale })
        }
        api(200, example("putWraps"), seen).putWraps("p", listOf(Wrap("item", "OPENAI_API_KEY", "r", "w")))
        assertEquals(listOf(
            "POST /mexerica-vault/password/challenge", "POST /mexerica-vault/password/enroll",
            "POST /mexerica-vault/password/endorsements", "POST /mexerica-vault/password/holder/challenge",
            "POST /mexerica-vault/password/holder/proof", "GET /mexerica-vault/password/wraps", "PUT /mexerica-vault/password/wraps",
        ), seen.map { "${it.method} ${it.path}" })
        assertEquals(setOf("challengeId", "answer", "endorsement"), seen[1].body!!.keys)
        assertEquals(setOf("publicKey", "deviceId", "mac"), seen[2].body!!.keys)
        assertEquals(setOf("publicKey", "wraps"), seen[6].body!!.keys)
        assertEquals(setOf("target", "ref", "revision", "wrapped"), seen[6].body!!.getValue("wraps").jsonArray.single().jsonObject.keys)
        assertEquals(emptyList<ListedWrap>(), api(200, example("wrapsNone")).wraps())
    }

    @Test fun `a new Vault key that waits says so in the app's own words`() = runTest {
        suspend fun said(status: Int, code: String): String {
            try { api(status, """{"error":{"code":"$code","message":"The server's sentence."}}""").record() }
            catch (e: NuphosApi.Failure.Http) { return e.message }
            error("no refusal")
        }
        assertEquals(
            "Some items in your Vault have not reached this device yet, so the password was not changed. " +
                "Try again in a few minutes, or change it on a device that opens them.",
            said(422, "vault_password_items_left"),
        )
        // What an app without words for the code shows: the server's sentence for a 422, general words for a 409.
        assertEquals("The server's sentence.", said(422, "vault_password_new_code"))
        assertEquals("Something changed while you were editing. Refresh and try again.", said(409, "vault_password_new_code"))
    }

    @Test fun `a refusal carries the server's code`() = runTest {
        for (code in contract.getValue("errors").jsonArray.map { it.jsonPrimitive.content }) {
            try { api(409, """{"error":{"code":"$code","message":"text"}}""").record(); fail(code) }
            catch (e: NuphosApi.Failure.Http) { assertEquals(code, e.errorCode); assertEquals(409, e.code) }
        }
    }
}
