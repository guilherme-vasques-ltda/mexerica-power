package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.BotStoragePaths
import ai.nuphos.android.mexerica.files.Confirm
import ai.nuphos.android.mexerica.files.DeletionRequest
import ai.nuphos.android.mexerica.files.FileListing
import ai.nuphos.android.mexerica.files.SpaceUsage
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.StorageQuota
import ai.nuphos.android.mexerica.files.StoredFile
import ai.nuphos.android.mexerica.files.TrashSnapshot
import ai.nuphos.android.mexerica.files.Wording
import ai.nuphos.android.mexerica.files.confirmWords
import ai.nuphos.android.mexerica.files.deletionWords
import ai.nuphos.android.mexerica.files.downloadUrl
import ai.nuphos.android.mexerica.files.safeName
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetSocketAddress
import java.util.Collections

class BotStorageTest {
    private val file = "{\"id\":\"f1\",\"folder\":\"gerados\",\"name\":\"a.pdf\",\"size\":2048,\"contentType\":\"application/pdf\",\"state\":\"ready\",\"origin\":\"bot\",\"createdAt\":\"2026-12-01T10:00:00.000Z\",\"updatedAt\":\"2026-12-01T10:00:00.000Z\"}"

    /** A server answering each path with a body, or a status when the body is null; it records the paths asked. */
    private fun server(answers: Map<String, Pair<Int, String?>>, asked: MutableList<String> = Collections.synchronizedList(mutableListOf())) =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                exchange.requestBody.readBytes()
                val path = exchange.requestURI.path
                asked += "${exchange.requestMethod} ${exchange.requestURI}"
                val (status, body) = answers.entries.firstOrNull { path.endsWith(it.key) }?.value ?: (404 to null)
                if (body == null) exchange.sendResponseHeaders(status, -1) else {
                    val bytes = body.toByteArray()
                    exchange.sendResponseHeaders(status, bytes.size.toLong())
                    exchange.responseBody.use { it.write(bytes) }
                }
                exchange.close()
            }
            start()
        }

    @Test fun anOldServerWithoutTheCapabilitiesHidesTheScreen() {
        listOf(null, "", "{}", "not json", "[]", "{\"botStorage\":\"true\"}", "{\"botStorage\":1}", "{\"botStorageQuota\":true}")
            .forEach { assertEquals(it, StorageCapabilities.NONE, StorageCapabilities.parse(it)) }
        val old = server(emptyMap())
        try {
            val off = runBlocking { BotStorageApi.capabilities("token", OkHttpClient(), "http://127.0.0.1:${old.address.port}") }
            assertEquals(StorageCapabilities.NONE, off)
            assertNull(runBlocking { BotStorageApi.quota("token", off, OkHttpClient(), "http://127.0.0.1:${old.address.port}") })
        } finally { old.stop(0) }
    }

    @Test fun aNewServerShowsTheScreenAndItsQuotaOnlyWhenAnnounced() {
        val asked = Collections.synchronizedList(mutableListOf<String>())
        val new = server(mapOf(
            "/mexerica-storage/capabilities" to (200 to "{\"botStorage\":true,\"botStorageQuota\":true,\"botStorageS3\":true,\"later\":1}"),
            "/mexerica-storage/usage" to (200 to "{\"bytes\":900,\"limitBytes\":1000,\"freeBytes\":100}"),
        ), asked)
        val origin = "http://127.0.0.1:${new.address.port}"
        try {
            val on = runBlocking { BotStorageApi.capabilities("token", OkHttpClient(), origin) }
            assertEquals(StorageCapabilities(botStorage = true, shared = false, quota = true, s3 = true), on)
            assertEquals(StorageQuota(900, 1000, 100), runBlocking { BotStorageApi.quota("token", on, OkHttpClient(), origin) })
            asked.clear()
            assertNull(runBlocking { BotStorageApi.quota("token", on.copy(quota = false), OkHttpClient(), origin) })
            assertEquals(emptyList<String>(), asked.toList())
        } finally { new.stop(0) }
    }

    @Test fun nothingManagedWithoutTheCapability() {
        val withoutManaged = StorageCapabilities.parse("{\"botStorage\":true,\"botStorageQuota\":true}")
        val withManaged = StorageCapabilities.parse("{\"botStorage\":true,\"botStorageManaged\":true}")
        assertTrue(withoutManaged.botStorage && withManaged.botStorage)
        // The screen offers no managed space at all: no string of it says "managed" in any language.
        val words = Regex("managed|gerenciad|gestionad|géré|gérés|dikelola|管理|관리|จัดการ", RegexOption.IGNORE_CASE)
        val res = File("src/main/res")
        val files = res.listFiles()!!.filter { it.name.startsWith("values") }.mapNotNull { File(it, "strings_mexerica_files.xml").takeIf(File::exists) }
        assertEquals(22, files.size)
        files.forEach { assertFalse(it.path, words.containsMatchIn(it.readText())) }
        val source = File("src/main/java/ai/nuphos/android/mexerica/files").listFiles()!!.joinToString("\n") { it.readText() }
        assertFalse(Regex("managed", RegexOption.IGNORE_CASE).containsMatchIn(source))
    }

    @Test fun everyLanguageHasEveryString() {
        val names = Regex("name=\"([a-z_]+)\"")
        val res = File("src/main/res")
        val base = names.findAll(File(res, "values/strings_mexerica_files.xml").readText()).map { it.groupValues[1] }.toSet()
        val dirs = res.listFiles()!!.filter { it.name.startsWith("values-") && File(it, "strings_mexerica_voice.xml").exists() }
        assertEquals(21, dirs.size)
        dirs.forEach { dir ->
            assertEquals(dir.name, base, names.findAll(File(dir, "strings_mexerica_files.xml").readText()).map { it.groupValues[1] }.toSet())
        }
    }

    private val words = Wording({ id, args -> "$id$args" }, { "$it files" }, { "$it B" })
    private val bucketNote = "${R.string.mexerica_files_bucket_note}[]"
    private val request = DeletionRequest("d1", listOf("f1", "f2"), 3, "", false)

    @Test fun theBucketNoteSaysWhatStaysWithTheBucketsOwner() {
        val note = Regex("<string name=\"mexerica_files_bucket_note\">([^<]+)</string>")
        val res = File("src/main/res")
        assertEquals("If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.",
            note.find(File(res, "values/strings_mexerica_files.xml").readText())?.groupValues?.get(1))
        assertEquals("Se os arquivos estão num espaço de armazenamento próprio, as versões antigas e as cópias que ficarem lá continuam com quem é dono desse espaço.",
            note.find(File(res, "values-pt-rBR/strings_mexerica_files.xml").readText())?.groupValues?.get(1))
    }

    @Test fun deletingOneFileForGoodShowsTheBucketNote() {
        val (_, body) = confirmWords(Confirm.File(StoredFile("f1", "gerados", "a.txt", 5, true, "2026-12-01")), words)
        assertTrue(body, body.startsWith("${R.string.mexerica_files_delete_one_body}[]") && body.endsWith("\n\n$bucketNote"))
    }

    @Test fun confirmingTheBotsDeletionShowsTheBucketNote() {
        val (_, body) = confirmWords(Confirm.Deletion(request), words)
        assertTrue(body, body.startsWith("${R.string.mexerica_files_delete_many_body}[2 files, 3 B]") && body.endsWith("\n\n$bucketNote"))
    }

    @Test fun emptyingTheTrashShowsTheBucketNote() {
        val (_, body) = confirmWords(Confirm.Trash(TrashSnapshot(listOf("f1"), 5)), words)
        assertTrue(body, body.startsWith("${R.string.mexerica_files_delete_many_body}[1 files, 5 B]") && body.endsWith("\n\n$bucketNote"))
    }

    @Test fun theBotsDeletionCardShowsTheBucketNote() {
        assertEquals("${R.string.mexerica_files_deletion_lost}[2 files, 3 B]" to bucketNote, deletionWords(request, words))
    }

    @Test fun readsTheListingsUsageAndRequests() {
        val listing = FileListing.parse("{\"files\":[$file,{\"id\":3}],\"folders\":[\"rel\",4],\"canWrite\":true}")
        assertEquals(1, listing.files.size)
        assertEquals(listOf("rel"), listing.folders)
        assertTrue(listing.canWrite)
        assertFalse(FileListing.parse("{\"files\":[],\"canWrite\":\"yes\"}").canWrite)
        val usage = SpaceUsage.parse("{\"bytes\":700,\"folders\":{\"gerados\":{\"bytes\":500,\"files\":2},\"recebidos\":{\"bytes\":100,\"files\":1}},\"trash\":{\"bytes\":100,\"files\":1}}")
        assertEquals(listOf<String?>("gerados", "recebidos", null), usage.biggest().map { it.first })
        val requests = DeletionRequest.parseList("{\"deletions\":[{\"id\":\"r1\",\"fileIds\":[\"f1\",\"x\"],\"bytes\":10,\"reason\":\"old\",\"createdAt\":\"a\",\"expiresAt\":\"b\",\"confirmed\":true},{\"id\":\"bad\"}]}")
        assertEquals(1, requests.size)
        assertTrue(requests[0].confirmed)
        val (found, unknown) = requests[0].filesIn(listing.files)
        assertEquals(listOf("f1"), found.map { it.id })
        assertEquals(1, unknown)
    }

    @Test fun aZeroLimitIsARealLimitAndNullIsNone() {
        assertEquals(100 to StorageQuota.Level.FULL, StorageQuota.parse("{\"bytes\":0,\"limitBytes\":0,\"freeBytes\":0}")!!.meter())
        assertNull(StorageQuota.parse("{\"bytes\":5,\"limitBytes\":null}")!!.meter())
        assertEquals(90 to StorageQuota.Level.NEAR, StorageQuota.parse("{\"bytes\":900,\"limitBytes\":1000}")!!.meter())
        assertEquals(50 to StorageQuota.Level.OK, StorageQuota.parse("{\"bytes\":500,\"limitBytes\":1000,\"freeBytes\":500}")!!.meter())
        assertEquals(100 to StorageQuota.Level.FULL, StorageQuota.parse("{\"bytes\":1200,\"limitBytes\":1000}")!!.meter())
        assertNull(StorageQuota.parse("{}"))
    }

    @Test fun onlyTheServersOwnTicketLinkIsTaken() {
        val server = "https://files.example.test"
        val ok = "https://files.example.test/mexerica-storage/objects/eyJm.abc-_9"
        assertEquals(ok, downloadUrl("{\"url\":\"$ok\"}", server))
        assertEquals("https://files.example.test/api/mexerica-storage/objects/t1",
            downloadUrl("{\"url\":\"https://files.example.test/api/mexerica-storage/objects/t1\"}", "https://files.example.test/api"))
        listOf(
            "https://bucket.example.test/mexerica-storage/objects/t1",
            "http://files.example.test/mexerica-storage/objects/t1",
            "https://files.example.test:8443/mexerica-storage/objects/t1",
            "https://user:pw@files.example.test/mexerica-storage/objects/t1",
            "https://files.example.test/mexerica-storage/objects/t1?x=1",
            "https://files.example.test/mexerica-storage/objects/t1?",
            "https://files.example.test/mexerica-storage/objects/t1#f",
            "https://files.example.test/mexerica-storage/objects/a/b",
            "https://files.example.test/mexerica-storage/objects/..",
            "https://files.example.test/mexerica-storage/objects/",
            "https://files.example.test/agent/mexerica-storage/objects/t1",
            "https://files.example.test/mexerica-storage/objects/t%2F1",
            "javascript:alert(1)",
        ).forEach { assertNull(it, downloadUrl("{\"url\":\"$it\"}", server)) }
        assertNull(downloadUrl("{\"url\":\"https://files.example.test/other/mexerica-storage/objects/t1\"}", "https://files.example.test/api"))
        assertNull(downloadUrl("{}", server))
        assertNull(downloadUrl("not json", server))
    }

    @Test fun emptyingTheTrashDeletesOnlyWhatThePersonSaw() {
        val late = file.replace("\"f1\"", "\"f2\"")
        val asked = Collections.synchronizedList(mutableListOf<String>())
        val srv = server(mapOf("/files/f1" to (200 to "{}"), "/files/f2" to (200 to "{}"),
            "/files" to (200 to "{\"files\":[$file,$late],\"folders\":[],\"canWrite\":true}")), asked)
        try {
            val seen = FileListing.parse("{\"files\":[$file],\"folders\":[],\"canWrite\":true}").trashSnapshot()
            assertEquals(listOf("f1"), seen.fileIds)
            assertEquals(2048L, seen.bytes)
            val api = BotStorageApi("token", "team", "bot1", OkHttpClient(), "http://127.0.0.1:${srv.address.port}")
            runBlocking { api.emptyTrash(seen) }
            assertEquals(listOf("DELETE"), asked.map { it.substringBefore(' ') }.distinct())
            assertTrue(asked.single().contains("/files/f1"))
            assertFalse(asked.any { it.contains("/files/f2") })
        } finally { srv.stop(0) }
    }

    @Test fun aRedirectIsNeverFollowedAndTheTicketGoesWithoutTheSignIn() {
        val asked = Collections.synchronizedList(mutableListOf<String>())
        var auth: String? = "unset"
        lateinit var origin: String
        val srv = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val path = exchange.requestURI.path
                asked += path
                val (status, body) = when {
                    path.endsWith("/files/ok/download") -> 200 to "{\"url\":\"$origin/mexerica-storage/objects/t1\"}"
                    path.endsWith("/files/hop/download") -> 200 to "{\"url\":\"$origin/mexerica-storage/objects/t2\"}"
                    path.endsWith("/files/far/download") -> 200 to "{\"url\":\"https://elsewhere.example.test/x\"}"
                    path == "/mexerica-storage/objects/t1" -> { auth = exchange.requestHeaders.getFirst("Authorization"); 200 to "bytes" }
                    path == "/mexerica-storage/objects/t2" -> { exchange.responseHeaders.add("Location", "$origin/mexerica-storage/objects/t1"); 302 to "" }
                    else -> 404 to ""
                }
                val bytes = body.toByteArray()
                exchange.sendResponseHeaders(status, if (bytes.isEmpty()) -1 else bytes.size.toLong())
                if (bytes.isNotEmpty()) exchange.responseBody.use { it.write(bytes) }
                exchange.close()
            }
            start()
        }
        origin = "http://127.0.0.1:${srv.address.port}"
        try {
            val client = OkHttpClient.Builder().followRedirects(false).build()
            val api = BotStorageApi("token", "team", "bot1", client, origin)
            val out = ByteArrayOutputStream()
            runBlocking { api.download("ok", out) }
            assertEquals("bytes", out.toString())
            assertNull(auth)
            asked.clear()
            assertThrows(BotStorageApi.Failed::class.java) { runBlocking { api.download("hop", ByteArrayOutputStream()) } }
            assertFalse(asked.contains("/mexerica-storage/objects/t1"))
            asked.clear()
            assertThrows(java.io.IOException::class.java) { runBlocking { api.download("far", ByteArrayOutputStream()) } }
            assertEquals(1, asked.size)
        } finally { srv.stop(0) }
    }

    @Test fun aFileReachesTheDestinationOnlyWhenItArrivedWhole() {
        lateinit var origin: String
        val srv = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val path = exchange.requestURI.path
                val ticket = Regex("/files/(\\w+)/download$").find(path)?.groupValues?.get(1)
                when {
                    ticket != null -> {
                        val body = "{\"url\":\"$origin/mexerica-storage/objects/$ticket\"}".toByteArray()
                        exchange.sendResponseHeaders(200, body.size.toLong()); exchange.responseBody.use { it.write(body) }
                    }
                    path.endsWith("/objects/whole") -> { exchange.sendResponseHeaders(200, 5); exchange.responseBody.use { it.write("bytes".toByteArray()) } }
                    path.endsWith("/objects/cut") -> {
                        exchange.sendResponseHeaders(200, 5000)
                        exchange.responseBody.write(ByteArray(100)); exchange.responseBody.flush()
                    }
                    path.endsWith("/objects/short") -> { exchange.sendResponseHeaders(200, 3); exchange.responseBody.use { it.write("byt".toByteArray()) } }
                    else -> exchange.sendResponseHeaders(500, -1)
                }
                exchange.close()
            }
            start()
        }
        origin = "http://127.0.0.1:${srv.address.port}"
        val temp = kotlin.io.path.createTempDirectory("bot-files").toFile()
        try {
            val api = BotStorageApi("token", "team", "bot1", OkHttpClient(), origin)
            fun stored(id: String) = ai.nuphos.android.mexerica.files.StoredFile(id, "gerados", "a.txt", 5, true, "2026-12-01")
            var opened = 0
            var discarded = 0
            val destination = ByteArrayOutputStream()
            runBlocking { api.saveTo(stored("whole"), temp, { opened++; destination }, { discarded++ }) }
            assertEquals("bytes", destination.toString())
            assertEquals(1 to 0, opened to discarded)
            assertTrue(temp.list()!!.isEmpty())

            // Cut in the middle, short of the listed size, or refused: the destination is never opened, the temporary file
            // is gone, and the empty document the picker made is asked to go, even when that refuses too.
            listOf("cut", "short", "gone").forEach { id ->
                opened = 0; discarded = 0
                assertThrows(java.io.IOException::class.java) {
                    runBlocking { api.saveTo(stored(id), temp, { opened++; destination }, { discarded++; throw SecurityException("no") }) }
                }
                assertEquals(id, 0 to 1, opened to discarded)
                assertTrue(id, temp.list()!!.isEmpty())
            }

            // No temporary file can be made: nothing is asked of the server, and the picker's document is discarded once.
            opened = 0; discarded = 0
            val notADirectory = File(temp, "plain").apply { writeText("x") }
            assertThrows(java.io.IOException::class.java) {
                runBlocking { api.saveTo(stored("whole"), notADirectory, { opened++; destination }, { discarded++; throw SecurityException("no") }) }
            }
            assertEquals(0 to 1, opened to discarded)
            notADirectory.delete()

            // A destination that cannot be written is discarded too, and nothing is left behind.
            discarded = 0
            assertThrows(java.io.IOException::class.java) { runBlocking { api.saveTo(stored("whole"), temp, { null }, { discarded++ }) } }
            assertEquals(1, discarded)
            assertTrue(temp.list()!!.isEmpty())
        } finally { srv.stop(0); temp.deleteRecursively() }
    }

    @Test fun aDocumentWithoutARecoverableDownloadIsDiscardedOnce() {
        val file = ai.nuphos.android.mexerica.files.StoredFile("f1", "gerados", "a.txt", 5, true, "2026-12-01", null)
        val saved = mutableListOf<Pair<String, String>>()
        val discarded = mutableListOf<String>()
        ai.nuphos.android.mexerica.files.onPicked(null, "doc", { f, d -> saved += f.id to d }, { discarded += it; throw SecurityException("no") })
        assertEquals(listOf("doc"), discarded)
        assertTrue(saved.isEmpty())
        discarded.clear()
        ai.nuphos.android.mexerica.files.onPicked(file, null as String?, { f, d -> saved += f.id to d }, { discarded += it })
        assertTrue(saved.isEmpty() && discarded.isEmpty())
        ai.nuphos.android.mexerica.files.onPicked(file, "doc", { f, d -> saved += f.id to d }, { discarded += it })
        assertEquals(listOf("f1" to "doc"), saved)
        assertTrue(discarded.isEmpty())

        // The pending file outlives the activity's recreation while the picker is open.
        val saver = ai.nuphos.android.mexerica.files.StoredFileSaver
        val scope = androidx.compose.runtime.saveable.SaverScope { true }
        val kept = with(saver) { scope.save(file.copy(purgeAfter = "2026-12-30")) }!!
        assertEquals(file.copy(purgeAfter = "2026-12-30"), saver.restore(kept))
        assertEquals(file, saver.restore(with(saver) { scope.save(file) }!!))
        assertNull(with(saver) { scope.save(null) }?.let { saver.restore(it) })
    }

    @Test fun theOpenPickerSurvivesTheActivitysRecreation() {
        // What the Bot's details, the files sheet and the pending download keep while the system's picker is open.
        val file = ai.nuphos.android.mexerica.files.StoredFile("f1", "gerados", "a.txt", 5, true, "2026-12-01")
        val before = androidx.compose.runtime.saveable.SaveableStateRegistry(null) { true }
        val details = true
        val open = true
        val pending: ai.nuphos.android.mexerica.files.StoredFile? = file
        before.registerProvider("detailsOpen") { details }
        before.registerProvider("open") { open }
        before.registerProvider("downloading") {
            with(ai.nuphos.android.mexerica.files.StoredFileSaver) { androidx.compose.runtime.saveable.SaverScope { true }.save(pending) }
        }
        val after = androidx.compose.runtime.saveable.SaveableStateRegistry(before.performSave()) { true }
        assertEquals(true, after.consumeRestored("detailsOpen"))
        assertEquals(true, after.consumeRestored("open"))
        val restored = after.consumeRestored("downloading")?.let { ai.nuphos.android.mexerica.files.StoredFileSaver.restore(it) }
        assertEquals(file, restored)

        // The picker's answer then reaches the restored download and is saved, not discarded.
        val saved = mutableListOf<Pair<String, String>>()
        val discarded = mutableListOf<String>()
        ai.nuphos.android.mexerica.files.onPicked(restored, "doc", { f, d -> saved += f.id to d }, { discarded += it })
        assertEquals(listOf("f1" to "doc"), saved)
        assertTrue(discarded.isEmpty())
    }

    @Test fun aCancelledSaveLeavesNoTemporaryFile() {
        lateinit var origin: String
        val srv = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val path = exchange.requestURI.path
                if (path.endsWith("/download")) {
                    val body = "{\"url\":\"$origin/mexerica-storage/objects/slow\"}".toByteArray()
                    exchange.sendResponseHeaders(200, body.size.toLong()); exchange.responseBody.use { it.write(body) }
                } else {
                    exchange.sendResponseHeaders(200, 5)
                    Thread.sleep(1500)
                    runCatching { exchange.responseBody.use { it.write("bytes".toByteArray()) } }
                }
                exchange.close()
            }
            start()
        }
        origin = "http://127.0.0.1:${srv.address.port}"
        val temp = kotlin.io.path.createTempDirectory("bot-files").toFile()
        try {
            val api = BotStorageApi("token", "team", "bot1", OkHttpClient(), origin)
            var opened = 0
            var discarded = 0
            runBlocking {
                val job = launch(kotlinx.coroutines.Dispatchers.Default) {
                    api.saveTo(ai.nuphos.android.mexerica.files.StoredFile("f1", "gerados", "a.txt", 5, true, "2026-12-01"), temp,
                        { opened++; ByteArrayOutputStream() }, { discarded++ })
                }
                while (temp.list()!!.isEmpty() && job.isActive) kotlinx.coroutines.delay(10)
                job.cancel()
                job.join()
            }
            assertEquals(0 to 1, opened to discarded)
            assertTrue(temp.list()!!.isEmpty())
        } finally { srv.stop(0); temp.deleteRecursively() }
    }

    @Test fun pathsCarryTheTeamAndRefuseOddIds() {
        assertEquals("/agent/bots/b-1/mexerica-storage/files?folder=gerados%2Frel&teamId=t1",
            BotStoragePaths.at("b-1", "t1", "files", "folder" to "gerados/rel"))
        assertEquals("/agent/bots/b/mexerica-storage/files/f1/trash", BotStoragePaths.at("b", null, BotStoragePaths.file("f1") + "/trash"))
        listOf("../x", "a/b", "", "a?b").forEach { bad -> assertThrows(IllegalArgumentException::class.java) { BotStoragePaths.safeId(bad) } }
        assertEquals("a_b.txt", safeName("a/b.txt"))
        assertEquals("file", safeName("..."))
    }
}
