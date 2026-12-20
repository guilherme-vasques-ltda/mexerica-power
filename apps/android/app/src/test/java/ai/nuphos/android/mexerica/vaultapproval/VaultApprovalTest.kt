package ai.nuphos.android.mexerica.vaultapproval

import ai.nuphos.android.R
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.model.Words
import ai.nuphos.android.vault.VaultCrypto
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** MEP-539: the device proof and what approving and removing tell the person, by the server's contract. */
class VaultApprovalTest {
    private val vector = Http.json.parseToJsonElement(File("../../backend/src/mexerica/vault-approval/proof-vectors.json").readText())
        .jsonObject.mapValues { it.value.jsonPrimitive.content }

    @Test fun `the answer matches the server's fixed vector`() {
        val key = VaultCrypto.fromB64(vector.getValue("devicePrivateKey"))
        assertEquals(vector["devicePublicKey"], VaultCrypto.b64(VaultCrypto.publicKeyFromPrivate(key)))
        assertEquals(vector["answer"], VaultProof.answer(key, vector.getValue("ephemeral"), vector.getValue("nonce"),
            vector.getValue("userId"), vector.getValue("challengeId"), vector.getValue("deviceId")))
    }

    private class FakeRoutes(var refuse: Int = 1, val removed: Boolean? = true, val proofError: NuphosApi.Failure.Http? = null) : VaultApprovalRoutes {
        val calls = mutableListOf<String>()
        private fun gate(what: String) {
            calls += what
            if (refuse > 0) { refuse--; throw NuphosApi.Failure.Http(403, "Do this from another device already in your Vault", "vault_approver_required") }
        }
        override suspend fun challenge(deviceId: String) = VaultChallenge("challenge", VaultCrypto.b64(VaultCrypto.generateDeviceKey().publicKey), VaultCrypto.b64(ByteArray(32))).also { calls += "challenge $deviceId" }
        override suspend fun prove(challengeId: String, answer: String): String {
            calls += "prove $challengeId $answer"
            proofError?.let { throw it }
            return "phone"
        }
        override suspend fun approve(deviceId: String) = gate("approve $deviceId")
        override suspend fun remove(deviceId: String): Boolean? { gate("remove $deviceId"); return removed }
    }

    private val phone = VaultCrypto.generateDeviceKey()

    @Test fun `a refused approval proves this phone's key and tries once more`() = runTest {
        val ephemeral = VaultCrypto.generateDeviceKey()
        val nonce = VaultCrypto.b64(ByteArray(32) { 5 })
        val calls = mutableListOf<String>()
        var refuse = 1
        val real = object : VaultApprovalRoutes {
            override suspend fun challenge(deviceId: String) = VaultChallenge("c1", VaultCrypto.b64(ephemeral.publicKey), nonce).also { calls += "challenge $deviceId" }
            override suspend fun prove(challengeId: String, answer: String): String { calls += "prove $challengeId $answer"; return "phone" }
            override suspend fun approve(deviceId: String) {
                calls += "approve $deviceId"
                if (refuse-- > 0) throw NuphosApi.Failure.Http(403, null, "vault_approver_required")
            }
            override suspend fun remove(deviceId: String): Boolean? = null
        }
        VaultApprover(real, "user", { 2 }, { "phone" }, { phone.privateKey.copyOf() }).approve("laptop")
        val expected = VaultProof.answer(ephemeral.privateKey, VaultCrypto.b64(phone.publicKey), nonce, "user", "c1", "phone")
        assertEquals(listOf("approve laptop", "challenge phone", "prove c1 $expected", "approve laptop"), calls)
    }

    @Test fun `a second refusal is not retried again`() = runTest {
        val routes = FakeRoutes(refuse = 2)
        val error = assertThrows(NuphosApi.Failure.Http::class.java) {
            kotlinx.coroutines.runBlocking { VaultApprover(routes, "user", { 2 }, { "phone" }, { ByteArray(32) { 7 } }).approve("laptop") }
        }
        assertEquals("vault_approver_required", error.errorCode)
        assertEquals(listOf("approve laptop", "challenge phone", "prove", "approve laptop"), routes.calls.map { if (it.startsWith("prove")) "prove" else it })
    }

    @Test fun `without vaultApproval nothing is proven`() = runTest {
        for (version in listOf(null, 1)) {
            val routes = FakeRoutes()
            assertThrows(NuphosApi.Failure.Http::class.java) {
                kotlinx.coroutines.runBlocking { VaultApprover(routes, "user", { version }, { "phone" }, { phone.privateKey.copyOf() }).approve("laptop") }
            }
            assertEquals(listOf("approve laptop"), routes.calls)
        }
    }

    @Test fun `a phone not enrolled here never asks for a challenge`() = runTest {
        val routes = FakeRoutes()
        var asked = false
        assertThrows(NuphosApi.Failure.Http::class.java) {
            kotlinx.coroutines.runBlocking { VaultApprover(routes, "user", { asked = true; 2 }, { null }, { phone.privateKey.copyOf() }).remove("laptop") }
        }
        assertEquals(listOf("remove laptop"), routes.calls)
        assertTrue(!asked)
    }

    @Test fun `a declined lock screen keeps the server's refusal`() = runTest {
        val routes = FakeRoutes()
        val error = assertThrows(NuphosApi.Failure.Http::class.java) {
            kotlinx.coroutines.runBlocking { VaultApprover(routes, "user", { 2 }, { "phone" }, { null }).approve("laptop") }
        }
        assertEquals("vault_approver_required", error.errorCode)
        assertEquals(listOf("approve laptop", "challenge phone"), routes.calls)
    }

    @Test fun `a failed proof shows the server's error`() = runTest {
        val routes = FakeRoutes(proofError = NuphosApi.Failure.Http(403, "This device could not be confirmed; try again", "vault_proof_failed"))
        val error = assertThrows(NuphosApi.Failure.Http::class.java) {
            kotlinx.coroutines.runBlocking { VaultApprover(routes, "user", { 2 }, { "phone" }, { phone.privateKey.copyOf() }).approve("laptop") }
        }
        assertTrue(error.errorCode in VaultApprover.SERVER_CODES)
        assertEquals("This device could not be confirmed; try again", error.message)
    }

    @Test fun `each server error reads as the server said it`() {
        mapOf(
            "vault_approver_required" to (403 to "Do this from another device already in your Vault"),
            "vault_proof_failed" to (403 to "This device could not be confirmed; try again"),
            "vault_proof_limit" to (429 to "Too many attempts; try again in a few minutes"),
            "vault_last_enrolled" to (409 to "This is the last device in your Vault; it stays"),
            "vault_session_required" to (403 to "Sign in on this device to do this"),
        ).forEach { (code, said) ->
            assertTrue(code in VaultApprover.SERVER_CODES)
            assertEquals(said.second, NuphosApi.Failure.Http(said.first, said.second, code).message)
        }
    }

    @Test fun `removal says what happened to the other device's session, or nothing new on an old server`() = runTest {
        suspend fun removal(answer: Boolean?, target: String) =
            VaultApprover(FakeRoutes(refuse = 0, removed = answer), "user", { 2 }, { "phone" }, { null }).remove(target)
        assertEquals(VaultRemoval.OLD, removal(null, "laptop"))
        assertEquals(VaultRemoval.OLD, removal(null, "phone"))
        assertNull(VaultRemoval.OLD.text)
        assertEquals(VaultRemoval.SESSION_ENDED, removal(true, "laptop"))
        assertEquals(VaultRemoval.SESSION_KEPT, removal(false, "laptop"))
        assertEquals(VaultRemoval.THIS_DEVICE, removal(false, "phone"))
        assertEquals("Laptop left the Vault and its session was ended. If it was signed in some other way, end those sessions in Signed-in devices.",
            Words(VaultRemoval.SESSION_ENDED.text!!, "Laptop"))
        assertEquals("Laptop left the Vault, but its session was not ended. If it was lost or stolen, end its session in Signed-in devices.",
            Words(VaultRemoval.SESSION_KEPT.text!!, "Laptop"))
        assertEquals("This device left the Vault. You are still signed in to this account.", Words(VaultRemoval.THIS_DEVICE.text!!, "Phone"))
        assertEquals(R.string.vault_removed_this_device, VaultRemoval.THIS_DEVICE.text)
    }

    @Test fun `every language has the new texts`() {
        val keys = listOf("vault_removed_session_ended", "vault_removed_session_kept", "vault_removed_this_device", "vault_error_approver_required",
            "vault_error_proof_failed", "vault_error_proof_limit", "vault_error_last_enrolled", "vault_error_session_required")
        val languages = File("src/main/res").listFiles()!!.filter { File(it, "strings.xml").exists() }
        val files = languages.map { File(it, "strings_mexerica_vault_trust.xml") }
        assertTrue(languages.size > 20)
        files.forEach { assertTrue("${it.parentFile.name} has strings_mexerica_vault_trust.xml", it.exists()) }
        files.forEach { file -> keys.forEach { key -> assertTrue("$key in ${file.parentFile.name}", file.readText().contains("name=\"$key\"")) } }
    }

    private fun api(status: Int, body: String, seen: MutableList<String> = mutableListOf()) = VaultApprovalApi("token", OkHttpClient.Builder()
        .addInterceptor { chain ->
            seen += "${chain.request().method} ${chain.request().url.encodedPath}"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build())

    @Test fun `removal reads 204 as an old server and 200 as the session's fate`() = runTest {
        val seen = mutableListOf<String>()
        assertNull(api(204, "", seen).remove("laptop"))
        assertEquals(true, api(200, """{"sessionEnded":true}""").remove("laptop"))
        assertEquals(false, api(200, """{"sessionEnded":false}""").remove("laptop"))
        assertEquals(listOf("DELETE /vault/devices/laptop"), seen)
    }

    @Test fun `challenge and proof follow the server's routes`() = runTest {
        val seen = mutableListOf<String>()
        val challenge = api(200, """{"challengeId":"c1","ephemeral":"e","nonce":"n","expiresAt":"2026-12-14T00:00:00.000Z"}""", seen).challenge("phone")
        assertEquals(VaultChallenge("c1", "e", "n", "2026-12-14T00:00:00.000Z"), challenge)
        assertEquals("phone", api(200, """{"deviceId":"phone"}""", seen).prove("c1", "a"))
        assertEquals(listOf("POST /vault/devices/phone/challenge", "POST /vault/devices/proof"), seen)
        val error = assertThrows(NuphosApi.Failure.Http::class.java) {
            kotlinx.coroutines.runBlocking { api(429, """{"error":{"code":"vault_proof_limit","message":"Too many attempts; try again in a few minutes"}}""").challenge("phone") }
        }
        assertEquals(429, error.code)
        assertEquals("vault_proof_limit", error.errorCode)
    }
}
