package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.FormField
import ai.nuphos.android.mexerica.files.FormProblem
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.StorageConnection
import ai.nuphos.android.mexerica.files.StorageConnectionPage
import ai.nuphos.android.mexerica.files.StorageForm
import ai.nuphos.android.mexerica.files.StorageService
import ai.nuphos.android.mexerica.files.UploadTicket
import ai.nuphos.android.mexerica.files.canUpload
import ai.nuphos.android.mexerica.files.refusalText
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.util.Collections

/** "Connect my storage" and "Upload file" against the server's contract, new and old (MEP-1270). */
class MyStorageTest {
    private val connection = "{\"id\":\"c1\",\"service\":\"r2\",\"bucket\":\"fotos-da-familia\",\"region\":\"auto\",\"endpoint\":\"https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com\",\"accessKeyIdTail\":\"7Q2K\",\"state\":\"ok\",\"createdAt\":\"2026-12-01T10:00:00.000Z\",\"updatedAt\":\"2026-12-01T10:00:00.000Z\",\"later\":true}"
    private val services = "[{\"id\":\"r2\",\"label\":\"Cloudflare R2\",\"endpoint\":\"required\"},{\"id\":\"aws\",\"label\":\"Amazon S3\",\"endpoint\":\"none\"},{\"id\":\"b2\",\"label\":\"Backblaze B2\",\"endpoint\":\"required\"},{\"id\":\"bunny\",\"label\":\"Bunny Storage\",\"endpoint\":\"required\",\"testing\":true},{\"id\":\"mamute\",\"label\":\"Mamute Cloud\",\"endpoint\":\"required\"},{\"id\":\"s3\",\"label\":\"S3\",\"endpoint\":\"required\"}]"
    private val file = "{\"id\":\"f1\",\"folder\":\"recebidos\",\"name\":\"nota.pdf\",\"size\":5,\"contentType\":\"application/pdf\",\"state\":\"pending\",\"origin\":\"upload\",\"createdAt\":\"2026-12-01T10:00:00.000Z\",\"updatedAt\":\"2026-12-01T10:00:00.000Z\"}"
    private val r2 = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"

    private class Asked(val line: String, val body: String, val type: String?)

    private fun server(answers: Map<String, Pair<Int, String?>>, asked: MutableList<Asked> = Collections.synchronizedList(mutableListOf())) =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val body = exchange.requestBody.readBytes().decodeToString()
                asked += Asked("${exchange.requestMethod} ${exchange.requestURI}", body, exchange.requestHeaders.getFirst("Content-Type"))
                val key = "${exchange.requestMethod} ${exchange.requestURI.path}"
                val (status, answer) = answers.entries.firstOrNull { key.endsWith(it.key) }?.value ?: (404 to null)
                if (answer == null) exchange.sendResponseHeaders(status, -1) else {
                    val bytes = answer.replace("{origin}", "http://127.0.0.1:${address.port}").toByteArray()
                    exchange.sendResponseHeaders(status, bytes.size.toLong())
                    exchange.responseBody.use { it.write(bytes) }
                }
                exchange.close()
            }
            start()
        }

    private fun api(server: HttpServer) =
        BotStorageApi("token", "t1", "b1", OkHttpClient(), "http://127.0.0.1:${server.address.port}", OkHttpClient())

    private fun valid(service: StorageService) = StorageForm(service, "fotos-da-familia",
        address = when (service) {
            StorageService.R2 -> r2
            StorageService.B2 -> "https://s3.us-west-004.backblazeb2.com"
            StorageService.BUNNY -> "https://de-s3.storage.bunnycdn.com"
            StorageService.MAMUTE -> "https://s3-us-east-1.mamutecloud.com"
            StorageService.AWS -> ""
        },
        region = if (service == StorageService.AWS) "sa-east-1" else "", keyId = "AKIAEXAMPLE7Q2K", secret = "segredo-ficticio-123")

    @Test fun theEntryShowsOnlyWhenTheServerAnnouncesItsOwnBuckets() {
        assertTrue(StorageCapabilities.parse("{\"botStorage\":true,\"botStorageS3\":true,\"botStorageMove\":true}").s3)
        listOf("{\"botStorage\":true}", "{\"botStorage\":true,\"botStorageS3\":\"true\"}", "{\"botStorage\":true,\"botStorageS3\":1}",
            "{\"botStorageS3\":true}", "{}", "", null).forEach { assertFalse(it, StorageCapabilities.parse(it).s3) }
    }

    @Test fun thePageReadsTheConnectionAndTheServicesThisAppKnowsInItsOrder() {
        val page = StorageConnectionPage.parse("{\"connection\":$connection,\"services\":$services}")
        assertEquals(StorageConnection("fotos-da-familia", "r2", "ok", "auto", r2, "7Q2K"), page.connection)
        assertEquals(listOf("r2", "aws", "b2", "bunny", "mamute"), page.services.map { it.service.id })
        assertEquals(listOf(false, false, false, true, false), page.services.map { it.testing })
        assertEquals("Bunny Storage", page.label("bunny"))
        assertEquals("S3", page.label("S3"))
        assertFalse(page.connection!!.needsReconnect)
        assertTrue(StorageConnection.parse("{\"connection\":${connection.replace("\"ok\"", "\"reconnect\"")}}")!!.needsReconnect)
    }

    @Test fun anOldOrOddAnswerShowsNoConnectionAndNoUnknownService() {
        listOf(null, "", "{}", "[]", "not json", "{\"connection\":null}", "{\"connection\":{\"bucket\":\"x\"}}").forEach {
            val page = StorageConnectionPage.parse(it)
            assertNull(it, page.connection)
            assertTrue(it, page.services.isEmpty())
        }
        val odd = StorageConnectionPage.parse("{\"connection\":null,\"services\":[{\"id\":\"aws\",\"endpoint\":\"required\"},{\"id\":\"r2\",\"label\":\"\"},{\"id\":\"gcs\",\"label\":\"G\"},{\"id\":1},\"b2\"]}")
        assertEquals(listOf(StorageService.R2), odd.services.map { it.service })
        assertEquals("Cloudflare R2", odd.services.single().label)
    }

    @Test fun aValidFormOfEachServicePassesAndSendsOnlyWhatTheServiceTakes() {
        StorageService.entries.forEach { service ->
            val form = valid(service)
            assertEquals(service.name, emptyMap<FormField, FormProblem>(), form.problems())
            val body = Json.parseToJsonElement(form.body()).jsonObject
            assertEquals(service.id, body["service"]!!.jsonPrimitive.content)
            assertEquals("fotos-da-familia", body["bucket"]!!.jsonPrimitive.content)
            assertEquals("segredo-ficticio-123", body["secretAccessKey"]!!.jsonPrimitive.content)
            if (service == StorageService.AWS) {
                assertEquals("sa-east-1", body["region"]!!.jsonPrimitive.content)
                assertNull(body["endpoint"])
            } else {
                assertNull(body["region"])
                assertEquals(form.address, body["endpoint"]!!.jsonPrimitive.content)
            }
        }
    }

    @Test fun addressesFollowTheServersRules() {
        val ok = mapOf(
            StorageService.R2 to listOf(r2, "$r2/", r2.replace(".r2.", ".eu.r2."), r2.replace(".r2.", ".fedramp.r2."), " ${r2.uppercase().replace("HTTPS", "https")} "),
            StorageService.B2 to listOf("https://s3.us-west-004.backblazeb2.com", "https://s3.eu-central-003.backblazeb2.com/"),
            StorageService.BUNNY to listOf("de", "ny", "uk", "sg", "se", "la", "jh", "syd").map { "https://$it-s3.storage.bunnycdn.com" },
            StorageService.MAMUTE to listOf("https://s3-us-east-1.mamutecloud.com", "https://s3-sa-east-1.mamutecloud.com"),
        )
        ok.forEach { (service, addresses) -> addresses.forEach {
            assertNull("$service $it", valid(service).copy(address = it).problems()[FormField.ADDRESS])
        } }
        val bad = mapOf(
            StorageService.R2 to listOf("", r2.replace("https", "http"), "$r2:443", "$r2/fotos-da-familia", "$r2//", "https://user@${r2.removePrefix("https://")}",
                "$r2?x=1", "https://abc.r2.cloudflarestorage.com", r2.replace(".r2.", ".us.r2."), "https://s3.us-west-004.backblazeb2.com"),
            StorageService.B2 to listOf("s3.us-west-004.backblazeb2.com", "https://us-west-004.backblazeb2.com", "https://s3.us-west-004.backblazeb2.com.evil.example"),
            StorageService.BUNNY to listOf("https://storage.bunnycdn.com", "https://br-s3.storage.bunnycdn.com", "https://de.storage.bunnycdn.com"),
            StorageService.MAMUTE to listOf("https://s3.mamutecloud.com", "https://s3-useast1.mamutecloud.com", "https://mamutecloud.com"),
        )
        bad.forEach { (service, addresses) -> addresses.forEach {
            assertEquals("$service $it", FormProblem.ADDRESS, valid(service).copy(address = it).problems()[FormField.ADDRESS])
        } }
    }

    @Test fun bucketRegionAndKeysFollowTheServersRules() {
        listOf("ab", "-abc", "abc-", "Fotos", "fotos_da_familia", "a".repeat(64), "").forEach {
            assertEquals(it, FormProblem.BUCKET, valid(StorageService.R2).copy(bucket = it).problems()[FormField.BUCKET])
        }
        listOf("abc", "a.b-c", "a".repeat(63)).forEach { assertNull(it, valid(StorageService.R2).copy(bucket = it).problems()[FormField.BUCKET]) }
        listOf("", "us-east", "useast1", "US-EAST-1", "us-east-12").forEach {
            assertEquals(it, FormProblem.REGION, valid(StorageService.AWS).copy(region = it).problems()[FormField.REGION])
        }
        assertNull(valid(StorageService.AWS).copy(region = "ap-southeast-2").problems()[FormField.REGION])
        assertNull(valid(StorageService.BUNNY).copy(keyId = "zona").problems()[FormField.KEY_ID])
        listOf("abc", "com espaco", "a".repeat(257), "chave#1").forEach {
            assertEquals(it, FormProblem.KEY_ID, valid(StorageService.R2).copy(keyId = it).problems()[FormField.KEY_ID])
        }
        listOf("", "1234567", "com espaco1", "a".repeat(513)).forEach {
            assertEquals(it, FormProblem.SECRET, valid(StorageService.R2).copy(secret = it).problems()[FormField.SECRET])
        }
    }

    @Test fun changingOpensWithWhatItHadAndAsksForTheSecretAgain() {
        val form = StorageForm.changing(StorageConnection.parse("{\"connection\":$connection}")!!, StorageService.AWS)
        assertEquals(StorageForm(StorageService.R2, "fotos-da-familia", r2, "auto", changing = true), form)
        assertEquals("", form.keyId)
        assertEquals(FormProblem.SECRET_AGAIN, form.problems()[FormField.SECRET])
        assertEquals(FormProblem.KEY_ID, form.problems()[FormField.KEY_ID])
        val unknown = StorageForm.changing(StorageConnection("b", "s3", "ok"), StorageService.AWS)
        assertEquals(StorageService.AWS, unknown.service)
        assertFalse(valid(StorageService.R2).toString().contains("segredo"))
    }

    @Test fun refusalsShowOnlyTheServersOwnMessage() {
        assertEquals("O bucket não foi encontrado.", refusalText(BotStorageApi.Failed(400, "storage_bucket_not_found", "O bucket não foi encontrado.")))
        assertEquals("Could not reach the bucket", refusalText(BotStorageApi.Failed(400, "storage_connection_failed", " Could not reach the bucket ")))
        assertEquals("ab", refusalText(BotStorageApi.Failed(400, null, "a\u0007b\n")))
        assertEquals(300, refusalText(BotStorageApi.Failed(400, null, "x".repeat(1000)))!!.length)
        assertNull(refusalText(BotStorageApi.Failed(500)))
        assertNull(refusalText(BotStorageApi.Failed(400, "invalid_request", "  ")))
        assertNull(refusalText(IOException("java.net.ConnectException: refused")))
    }

    @Test fun connectSendsTheFormAndReadsTheConnection() {
        val asked = Collections.synchronizedList(mutableListOf<Asked>())
        val s = server(mapOf(
            "GET /agent/teams/t1/mexerica-storage/connection" to (200 to "{\"connection\":null,\"services\":$services}"),
            "PUT /agent/teams/t1/mexerica-storage/connection" to (200 to "{\"connection\":$connection}"),
            "DELETE /agent/teams/t1/mexerica-storage/connection" to (200 to "{\"ok\":true}"),
        ), asked)
        try {
            val page = runBlocking { api(s).connectionPage() }
            assertNull(page.connection)
            assertEquals(5, page.services.size)
            val saved = runBlocking { api(s).saveConnection(valid(StorageService.R2)) }
            assertEquals("7Q2K", saved.keyTail)
            runBlocking { api(s).disconnect() }
            assertEquals(listOf("GET /agent/teams/t1/mexerica-storage/connection", "PUT /agent/teams/t1/mexerica-storage/connection",
                "DELETE /agent/teams/t1/mexerica-storage/connection"), asked.map { it.line })
            val sent = Json.parseToJsonElement(asked[1].body).jsonObject
            assertEquals(setOf("service", "bucket", "endpoint", "accessKeyId", "secretAccessKey"), sent.keys)
        } finally { s.stop(0) }
    }

    @Test fun aRefusedConnectionCarriesTheCodeAndTheTranslatedMessage() {
        val cases = listOf(
            400 to "{\"error\":{\"code\":\"storage_bucket_not_found\",\"message\":\"Não encontramos esse bucket.\"}}",
            400 to "{\"error\":{\"code\":\"storage_keys_refused\",\"message\":\"O serviço recusou as chaves.\"}}",
            400 to "{\"error\":{\"code\":\"storage_connection_invalid\",\"message\":\"Endereço inválido.\"}}",
            400 to "{\"error\":{\"code\":\"invalid_request\",\"message\":\"Pedido inválido.\"}}",
            403 to "{\"error\":{\"code\":\"storage_person_only\",\"message\":\"Só a pessoa pode fazer isso.\"}}",
            400 to "{\"error\":{\"code\":\"storage_connection_failed\",\"message\":\"Could not connect to the bucket\"}}",
        )
        cases.forEach { (status, answer) ->
            val s = server(mapOf("PUT /agent/teams/t1/mexerica-storage/connection" to (status to answer)))
            try {
                val failure = assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api(s).saveConnection(valid(StorageService.AWS)) } }
                assertEquals(status, failure.status)
                val error = Json.parseToJsonElement(answer).jsonObject["error"]!!.jsonObject
                assertEquals(error["code"]!!.jsonPrimitive.content, failure.code)
                assertEquals(error["message"]!!.jsonPrimitive.content, refusalText(failure))
                assertFalse(failure.message!!.contains("segredo"))
            } finally { s.stop(0) }
        }
        val old = server(emptyMap())
        try {
            val failure = assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api(old).connectionPage() } }
            assertEquals(404, failure.status)
            assertNull(refusalText(failure))
        } finally { old.stop(0) }
    }

    @Test fun uploadAsksForALinkAndStreamsTheBytesThere() {
        val asked = Collections.synchronizedList(mutableListOf<Asked>())
        val s = server(mapOf(
            "POST /agent/bots/b1/mexerica-storage/files" to (201 to "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk.1\",\"expiresAt\":\"2026-12-01T10:05:00.000Z\"}}"),
            "PUT /mexerica-storage/objects/tk.1" to (200 to "{\"file\":${file.replace("pending", "ready")}}"),
        ), asked)
        try {
            val sent = runBlocking { api(s).upload("recebidos", "nota.pdf", 5, "application/pdf") { ByteArrayInputStream("12345".toByteArray()) } }
            assertTrue(sent.ready)
            assertEquals("POST /agent/bots/b1/mexerica-storage/files?teamId=t1", asked[0].line)
            val body = Json.parseToJsonElement(asked[0].body).jsonObject
            assertEquals("recebidos", body["folder"]!!.jsonPrimitive.content)
            assertEquals("nota.pdf", body["name"]!!.jsonPrimitive.content)
            assertEquals("5", body["size"]!!.jsonPrimitive.content)
            assertEquals("application/pdf", body["contentType"]!!.jsonPrimitive.content)
            assertEquals("PUT /mexerica-storage/objects/tk.1", asked[1].line)
            assertEquals("12345", asked[1].body)
        } finally { s.stop(0) }
    }

    @Test fun anUploadWithoutATypeOrAConfirmationStillWorks() {
        val asked = Collections.synchronizedList(mutableListOf<Asked>())
        val s = server(mapOf(
            "POST /agent/bots/b1/mexerica-storage/files" to (201 to "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk\"}}"),
            "PUT /mexerica-storage/objects/tk" to (200 to "{}"),
        ), asked)
        try {
            val sent = runBlocking { api(s).upload("gerados/artifacts", "a", 0, null) { ByteArrayInputStream(ByteArray(0)) } }
            assertEquals("f1", sent.id)
            assertNull(Json.parseToJsonElement(asked[0].body).jsonObject["contentType"])
        } finally { s.stop(0) }
    }

    @Test fun aLinkThatIsNotTheServersOwnIsNeverSentTo() {
        val asked = Collections.synchronizedList(mutableListOf<Asked>())
        listOf(
            "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"https://elsewhere.example/mexerica-storage/objects/tk\"}}",
            "{\"file\":$file,\"upload\":{\"method\":\"POST\",\"url\":\"{origin}/mexerica-storage/objects/tk\"}}",
            "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/other/tk\"}}",
            "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk?x=1\"}}",
            "{\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk\"}}",
            "{}",
        ).forEach { answer ->
            asked.clear()
            val s = server(mapOf("POST /agent/bots/b1/mexerica-storage/files" to (201 to answer)), asked)
            try {
                assertThrows(answer, IOException::class.java) { runBlocking { api(s).upload("recebidos", "a", 1, null) { ByteArrayInputStream(byteArrayOf(1)) } } }
                assertEquals(answer, 1, asked.size)
            } finally { s.stop(0) }
        }
        assertNull(UploadTicket.parse(null, "http://127.0.0.1"))
    }

    @Test fun anUploadOverTheLimitOrRefusedSaysTheServersWords() {
        val s = server(mapOf(
            "POST /agent/bots/b1/mexerica-storage/files" to (413 to "{\"error\":{\"code\":\"storage_file_too_large\",\"message\":\"O arquivo passa do limite de 100 MB.\"}}"),
        ))
        try {
            val failure = assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api(s).upload("recebidos", "a", 1, null) { ByteArrayInputStream(byteArrayOf(1)) } } }
            assertEquals("O arquivo passa do limite de 100 MB.", refusalText(failure))
        } finally { s.stop(0) }
        val put = server(mapOf(
            "POST /agent/bots/b1/mexerica-storage/files" to (201 to "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk\"}}"),
            "PUT /mexerica-storage/objects/tk" to (403 to "{\"error\":{\"code\":\"storage_ticket_invalid\",\"message\":\"Este link expirou.\"}}"),
        ))
        try {
            val failure = assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api(put).upload("recebidos", "a", 1, null) { ByteArrayInputStream(byteArrayOf(1)) } } }
            assertEquals("storage_ticket_invalid", failure.code)
        } finally { put.stop(0) }
        val unreadable = server(mapOf(
            "POST /agent/bots/b1/mexerica-storage/files" to (201 to "{\"file\":$file,\"upload\":{\"method\":\"PUT\",\"url\":\"{origin}/mexerica-storage/objects/tk\"}}"),
        ))
        try {
            assertThrows(IOException::class.java) { runBlocking { api(unreadable).upload("recebidos", "a", 1, null) { null } } }
        } finally { unreadable.stop(0) }
    }

    @Test fun filesGoOnlyIntoAnOpenFolderTheBotCanWrite() {
        listOf("recebidos", "gerados", "whatsapp", "conversas", "backups", "exportacoes", "gerados/artifacts", "gerados/artifacts/relatorio", "gerados/outra")
            .forEach { assertTrue(it, canUpload(it, canWrite = true)) }
        assertFalse(canUpload("recebidos", canWrite = false))
        assertFalse(canUpload(null, canWrite = true))
        listOf("outra", "recebidos/sub", "gerados/", "/recebidos", "gerados//artifacts", "")
            .forEach { assertFalse(it, canUpload(it, canWrite = true)) }
    }
}
