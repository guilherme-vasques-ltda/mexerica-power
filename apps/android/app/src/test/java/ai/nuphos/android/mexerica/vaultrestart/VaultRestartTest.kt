package ai.nuphos.android.mexerica.vaultrestart

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.NuphosApi
import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.mexerica.vaultrestart.VaultRestartFlow.Stage
import ai.nuphos.android.vault.VaultCrypto
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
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
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant

/** MEP-731: starting the Vault again on Android, against the server's shared contract and a stand-in server. */
class VaultRestartTest {
    private val contract = Http.json.parseToJsonElement(File("../../backend/src/mexerica/vault-restart/client-contract.json").readText()).jsonObject
    private val examples = contract.getValue("examples").jsonObject
    private fun example(name: String) = examples.getValue(name).toString()

    @Test fun `every example of the contract reads`() {
        val password = Http.json.decodeFromString<RestartChallenge>(example("challengePassword"))
        assertEquals(listOf("password"), password.steps)
        assertNull(password.browserUrl)
        val social = Http.json.decodeFromString<RestartChallenge>(example("challengeSocial"))
        assertEquals(listOf("social"), social.steps)
        assertTrue(social.browserUrl!!.startsWith("https://"))
        assertEquals(listOf("mfa"), Http.json.decodeFromString<RestartAnswer>(example("answerPending")).steps)
        val done = Http.json.decodeFromString<RestartAnswer>(example("answerDone"))
        assertEquals(emptyList<String>(), done.steps)
        assertEquals(43, done.receipt!!.length)
        val restarted = Http.json.decodeFromString<Restarted>(example("restart"))
        assertEquals(1, restarted.generation)
        assertEquals(2, restarted.sessionsEnded)
        assertEquals("enrolled", restarted.device.state)
        assertEquals(RestartNotice(1, "2026-01-01T00:04:00.000Z", false), Http.json.decodeFromString<RestartNotice>(example("notice")))
        assertTrue(Http.json.decodeFromString<RestartNotice>(example("noticeRetired")).retiredHere)
        assertEquals(RestartNotice(0, null, false), Http.json.decodeFromString<RestartNotice>(example("noticeNever")))
        assertEquals(VaultRestartFlow.METHODS, contract.getValue("methods").jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf(VaultRestartFlow.PASSWORD, VaultRestartFlow.SOCIAL, VaultRestartFlow.EMAIL_CODE, VaultRestartFlow.MFA),
            contract.getValue("steps").jsonArray.map { it.jsonPrimitive.content })
        assertEquals(VaultRestartApi.ANNOUNCED, contract.getValue("capability").jsonObject.getValue("vaultRestart").jsonPrimitive.content.toInt())
    }

    @Test fun `every restart error is said in the app's words, by its code`() {
        contract.getValue("errors").jsonArray.map { it.jsonPrimitive.content }
            .filter { it.startsWith("vault_restart") }
            .forEach { code ->
                val said = NuphosApi.Failure.Http(400, "server words", code).message
                assertNotEquals(code, "server words", said)
            }
        assertEquals("This account does not sign in this way.", NuphosApi.Failure.Http(400, "x", "vault_restart_method").message)
    }

    private class Keys : RestartKeys {
        val events = mutableListOf<String>()
        var failKeep = 0
        override fun forgetOld() { events += "forget" }
        override fun keep(deviceId: String, publicKey: String, privateKey: ByteArray) {
            if (failKeep-- > 0) throw IllegalStateException("locked")
            events += "keep $deviceId $publicKey ${privateKey.size == 32 && privateKey.any { it != 0.toByte() }}"
        }
    }

    /** A stand-in server: each answer is taken in order; every call is written down. */
    private inner class Server(
        var announce: Boolean = true,
        val challenge: String = "challengePassword",
        val answers: MutableList<String> = mutableListOf("answerDone"),
        var restartError: Exception? = null,
        var challengeError: Exception? = null,
        var notice: String = "notice",
    ) : VaultRestartRoutes {
        val calls = mutableListOf<String>()
        val keys = mutableListOf<String>()
        override suspend fun announced(): Boolean { calls += "capabilities"; return announce }
        override suspend fun challenge(method: String): RestartChallenge {
            calls += "challenge $method"
            challengeError?.let { throw it }
            return Http.json.decodeFromString(example(challenge))
        }
        override suspend fun answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?): RestartAnswer {
            calls += "answer " + listOfNotNull(password?.let { "password=$it" }, mfaCode?.let { "mfa=$it" }, emailCode?.let { "email=$it" }).joinToString(" ")
            return Http.json.decodeFromString(example(answers.removeAt(0)))
        }
        override suspend fun sendEmailCode(challengeId: String) { calls += "email-code" }
        override suspend fun restart(receipt: String, name: String, publicKey: String, endOtherSessions: Boolean): Restarted {
            calls += "restart $name $endOtherSessions"
            keys += publicKey
            restartError?.let { throw it }
            return Http.json.decodeFromString(example("restart"))
        }
        override suspend fun notice(): RestartNotice { calls += "notice"; return Http.json.decodeFromString(example(notice)) }
    }

    private fun flow(server: Server, keys: Keys = Keys()) = VaultRestartFlow(server, keys, "Pixel (Android)")

    @Test fun `password - warning, proof, new key, summary`() = runTest {
        val server = Server()
        val keys = Keys()
        val flow = flow(server, keys)
        assertEquals(Stage.Warning, flow.stage)
        assertTrue(flow.endOtherSessions)
        flow.accept()
        flow.choose("password")
        assertEquals(VaultRestartFlow.PASSWORD, (flow.stage as Stage.Proving).step)
        flow.answer(password = "fictional-password")
        assertTrue(flow.stage is Stage.Ready)
        assertEquals(emptyList<String>(), keys.events)
        flow.finish()
        assertEquals(Stage.Done(generation = 1, sessionsEnded = 2), flow.stage)
        assertEquals(listOf("challenge password", "answer password=fictional-password", "restart Pixel (Android) true"), server.calls)
        assertEquals(listOf("forget", "keep 8b3e4c1a-3d6f-4e50-9c91-4f7a0d3e2c33 ${server.keys.single()} true"), keys.events)
        assertEquals(32, VaultCrypto.fromB64(server.keys.single()).size)
    }

    @Test fun `the warning must be accepted before anything is asked`() = runTest {
        val server = Server()
        val flow = flow(server)
        assertThrows(IllegalStateException::class.java) { runBlocking { flow.choose("password") } }
        assertEquals(emptyList<String>(), server.calls)
    }

    @Test fun `social - the browser, then an empty answer for what is left`() = runTest {
        val server = Server(challenge = "challengeSocial", answers = mutableListOf("answerPending", "answerDone"))
        val flow = flow(server)
        flow.accept()
        flow.choose("google")
        val proving = flow.stage as Stage.Proving
        assertEquals(VaultRestartFlow.SOCIAL, proving.step)
        assertEquals("https://mexerica.example/auth/social/vault-restart/begin?t=fictional", proving.browserUrl)
        flow.returnedFromBrowser()
        assertEquals(VaultRestartFlow.MFA, (flow.stage as Stage.Proving).step)
        flow.answer(mfaCode = "123456")
        assertTrue(flow.stage is Stage.Ready)
        assertEquals(listOf("challenge google", "answer ", "answer mfa=123456"), server.calls)
    }

    @Test fun `email code - sent on request, then answered`() = runTest {
        val calls = mutableListOf<String>()
        val server = object : VaultRestartRoutes by Server() {
            override suspend fun challenge(method: String): RestartChallenge {
                calls += "challenge $method"
                return RestartChallenge("c1", "2026-01-01T00:05:00.000Z", listOf("social", "email_code"), "https://mexerica.example/x")
            }
            override suspend fun answer(challengeId: String, password: String?, mfaCode: String?, emailCode: String?): RestartAnswer {
                calls += "answer ${emailCode ?: ""}"
                return if (emailCode == null) RestartAnswer(listOf("email_code")) else RestartAnswer(emptyList(), "r".repeat(43), "2026-01-01T00:05:00.000Z")
            }
            override suspend fun sendEmailCode(challengeId: String) { calls += "email-code $challengeId" }
        }
        val flow = VaultRestartFlow(server, Keys(), "Pixel")
        flow.accept()
        flow.choose("apple")
        flow.returnedFromBrowser()
        val proving = flow.stage as Stage.Proving
        assertEquals(VaultRestartFlow.EMAIL_CODE, proving.step)
        assertFalse(proving.emailSent)
        flow.sendEmailCode()
        assertTrue((flow.stage as Stage.Proving).emailSent)
        flow.answer(emailCode = "654321")
        assertEquals(Stage.Ready("r".repeat(43)), flow.stage)
        assertEquals(listOf("challenge apple", "answer ", "email-code c1", "answer 654321"), calls)
    }

    @Test fun `mfa after the password, and keeping the other sessions`() = runTest {
        val server = Server(answers = mutableListOf("answerPending", "answerDone"))
        val flow = flow(server)
        flow.accept()
        flow.choose("password")
        flow.answer(password = "fictional-password")
        assertEquals(VaultRestartFlow.MFA, (flow.stage as Stage.Proving).step)
        flow.answer(mfaCode = "000111")
        assertTrue(flow.stage is Stage.Ready)
        flow.endOtherSessions = false
        flow.finish()
        assertEquals("restart Pixel (Android) false", server.calls.last())
    }

    private fun api(answers: Map<String, Pair<Int, String>>, seen: MutableList<String> = mutableListOf()) = VaultRestartApi("token", OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request()
            val body = request.body?.let { Buffer().also { b -> it.writeTo(b) }.readUtf8() }
            seen += "${request.method} ${request.url.encodedPath}" + (body?.let { " $it" } ?: "")
            val (status, text) = answers[request.url.encodedPath] ?: (404 to """{"error":{"code":"not_found","message":"Not found"}}""")
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("")
                .body(text.toResponseBody("application/json".toMediaType())).build()
        }.build())

    @Test fun `a server without the announcement offers nothing and is asked nothing else`() = runTest {
        assertFalse(api(mapOf("/mexerica-vault/capabilities" to (200 to """{"vaultEntries":{"version":1}}"""))).announced())
        assertFalse(api(mapOf("/mexerica-vault/capabilities" to (200 to """{"vaultRestart":2}"""))).announced())
        assertFalse(api(emptyMap()).announced())
        assertTrue(api(mapOf("/mexerica-vault/capabilities" to (200 to contract.getValue("capability").toString()))).announced())
        val server = Server(announce = false)
        assertEquals(VaultRestartNotice.Opened(false, null), VaultRestartNotice.onOpen(server))
        assertEquals(listOf("capabilities"), server.calls)
        assertFalse(restartOffered(announced = false, mine = null))
        assertFalse(restartOffered(announced = true, mine = VaultDevice("d", "Phone", "k", "enrolled")))
        assertTrue(restartOffered(announced = true, mine = null))
        assertTrue(restartOffered(announced = true, mine = VaultDevice("d", "Phone", "k", "pending")))
    }

    @Test fun `the real routes send what the server reads`() = runTest {
        val seen = mutableListOf<String>()
        val api = api(mapOf(
            "/vault/restart/challenge" to (201 to example("challengePassword")),
            "/vault/restart/challenge/answer" to (200 to example("answerDone")),
            "/vault/restart/challenge/email-code" to (200 to "{}"),
            "/vault/restart" to (201 to example("restart")),
            "/vault/restart/notice" to (200 to example("noticeRetired")),
        ), seen)
        api.challenge("password")
        api.answer("c1")
        api.answer("c1", password = "p", mfaCode = "1", emailCode = "2")
        api.sendEmailCode("c1")
        assertEquals(2, api.restart("r", "Pixel", "k", true).sessionsEnded)
        assertTrue(api.notice().retiredHere)
        assertEquals(listOf(
            """POST /vault/restart/challenge {"method":"password"}""",
            """POST /vault/restart/challenge/answer {"challengeId":"c1"}""",
            """POST /vault/restart/challenge/answer {"challengeId":"c1","password":"p","mfaCode":"1","emailCode":"2"}""",
            """POST /vault/restart/challenge/email-code {"challengeId":"c1"}""",
            """POST /vault/restart {"receipt":"r","device":{"name":"Pixel","publicKey":"k"},"endOtherSessions":true}""",
            "GET /vault/restart/notice",
        ), seen)
        val failure = assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking {
            api(mapOf("/vault/restart/challenge" to (400 to """{"error":{"code":"vault_restart_method","message":"No"}}"""))).challenge("apple")
        } }
        assertEquals("vault_restart_method", failure.errorCode)
    }

    @Test fun `vault_restarted on a write shows the notice`() = runTest {
        val retired = NuphosApi.Failure.Http(403, "Your Vault was started again on another device.", "vault_restarted")
        val server = Server(notice = "noticeRetired")
        val text = VaultRestartNotice.forFailure(retired, server) { "1 Jan 2026" }
        assertEquals("Your Vault was started again on 1 Jan 2026 (generation 1). This device is no longer in it, so it cannot change the Vault.", text)
        assertNull(VaultRestartNotice.forFailure(NuphosApi.Failure.Http(409, null, "vault_devices_changed"), server))
        val failing = object : VaultRestartRoutes by server { override suspend fun notice(): RestartNotice = throw NuphosApi.Failure.Http(500, null) }
        assertEquals("Your Vault was started again on another device. This device is no longer in it.", VaultRestartNotice.forFailure(retired, failing))
        assertEquals("Your Vault was started again on another device. This device is no longer in it.", retired.message)
        assertEquals(VaultRestartNotice.Opened(true, text), VaultRestartNotice.onOpen(server) { at -> assertEquals(Instant.parse("2026-01-01T00:04:00Z"), at); "1 Jan 2026" })
        assertEquals(VaultRestartNotice.Opened(true, null), VaultRestartNotice.onOpen(Server(notice = "notice")))
    }

    @Test fun `a refused method keeps the person on the choice`() = runTest {
        val server = Server(challengeError = NuphosApi.Failure.Http(400, "This account does not sign in this way", "vault_restart_method"))
        val flow = flow(server)
        flow.accept()
        val error = assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking { flow.choose("apple") } }
        assertEquals("vault_restart_method", error.errorCode)
        assertEquals("This account does not sign in this way.", error.message)
        assertEquals(Stage.Method, flow.stage)
    }

    @Test fun `the old key is forgotten only after the 201`() = runTest {
        val keys = Keys()
        val server = Server(answers = mutableListOf("answerDone", "answerDone"), restartError = NuphosApi.Failure.Http(409, null, "vault_restart_conflict"))
        val flow = flow(server, keys)
        flow.accept(); flow.choose("password"); flow.answer(password = "p")
        assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking { flow.finish() } }
        assertEquals(emptyList<String>(), keys.events)
        assertTrue(flow.stage is Stage.Ready)

        server.restartError = NuphosApi.Failure.Http(403, null, "vault_restart_proof_invalid")
        assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking { flow.finish() } }
        assertEquals(emptyList<String>(), keys.events)
        assertEquals(Stage.Method, flow.stage)

        server.restartError = null
        keys.failKeep = 1
        flow.choose("password"); flow.answer(password = "p")
        assertThrows(IllegalStateException::class.java) { runBlocking { flow.finish() } }
        assertEquals(listOf("forget"), keys.events)
        assertTrue(flow.stage is Stage.Keeping)
        flow.keep()
        assertEquals(Stage.Done(1, 2), flow.stage)
        assertEquals(listOf("forget", "keep 8b3e4c1a-3d6f-4e50-9c91-4f7a0d3e2c33 ${server.keys.last()} true"), keys.events)
    }

    /** The server's refusal while an item opens only on a Box (MEP-733), as the contract shows it. */
    private fun boxReader(): NuphosApi.Failure.Http {
        val refused = examples.getValue("refusedBoxReader").jsonObject
        val error = refused.getValue("error").jsonObject
        assertEquals(setOf("code", "message"), error.keys)
        return NuphosApi.Failure.Http(refused.getValue("status").jsonPrimitive.content.toInt(),
            error.getValue("message").jsonPrimitive.content, error.getValue("code").jsonPrimitive.content)
    }

    private val boxReaderText = "The restart was not done. An item opens only on a Box. Keep a copy on a personal device and check that you can open it there before trying again."

    @Test fun `an item only a Box opens refuses the challenge, and nothing changes`() = runTest {
        val keys = Keys()
        val server = Server(challengeError = boxReader())
        val flow = flow(server, keys)
        flow.accept()
        val error = assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking { flow.choose("password") } }
        assertEquals(409, error.code)
        assertEquals(boxReaderText, error.message)
        assertEquals(Stage.Method, flow.stage)
        assertEquals(listOf("challenge password"), server.calls)
        assertEquals(emptyList<String>(), keys.events)
    }

    @Test fun `an item only a Box opens refuses the restart at the end, and nothing changes`() = runTest {
        val keys = Keys()
        val server = Server(restartError = boxReader())
        val flow = flow(server, keys)
        flow.accept(); flow.choose("password"); flow.answer(password = "p")
        val ready = flow.stage
        val error = assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking { flow.finish() } }
        assertEquals(boxReaderText, error.message)
        assertEquals(ready, flow.stage)
        assertEquals(emptyList<String>(), keys.events)
        assertEquals(listOf("challenge password", "answer password=p", "restart Pixel (Android) true"), server.calls)
        val seen = mutableListOf<String>()
        val refused = examples.getValue("refusedBoxReader").jsonObject
        val viaHttp = assertThrows(NuphosApi.Failure.Http::class.java) { runBlocking {
            api(mapOf("/vault/restart" to (409 to refused.toString())), seen).restart("r", "Pixel", "k", true)
        } }
        assertEquals("vault_restart_box_reader", viaHttp.errorCode)
        assertEquals(boxReaderText, viaHttp.message)
    }

    @Test fun `every language has the new texts`() {
        val keys = Regex("""name="(vault_restart_\w+)"""").findAll(File("src/main/res/values/strings_mexerica_vault_restart.xml").readText()).map { it.groupValues[1] }.toList()
        assertTrue(keys.size > 40)
        val files = File("src/main/res").listFiles()!!.map { File(it, "strings_mexerica_vault_restart.xml") }.filter { it.exists() }
        assertEquals(11, files.size)
        files.forEach { file -> keys.forEach { key -> assertTrue("$key in ${file.parentFile.name}", file.readText().contains("name=\"$key\"")) } }
    }
}
