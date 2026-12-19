package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.files.BackupResult
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.ExportResult
import ai.nuphos.android.mexerica.files.MovePlace
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.StorageConnection
import ai.nuphos.android.mexerica.files.StorageMove
import ai.nuphos.android.mexerica.files.StorageProblem
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.InetSocketAddress
import java.util.Collections

/** The S6, S10 and S11 screens against the server's contract, both ways (MEP-180). */
class BotStoragePlacesTest {
    private val file = "{\"id\":\"f1\",\"folder\":\"backups\",\"name\":\"backup.zip\",\"size\":10,\"contentType\":\"application/zip\",\"state\":\"ready\",\"origin\":\"backup\",\"createdAt\":\"2026-12-01T10:00:00.000Z\",\"updatedAt\":\"2026-12-01T10:00:00.000Z\",\"later\":1}"
    private val move = "{\"id\":\"m1\",\"state\":\"copied\",\"to\":{\"provider\":\"s3\",\"connectionId\":\"c1\",\"bucket\":\"mine\"},\"files\":{\"moved\":{\"files\":3,\"bytes\":30},\"failed\":{\"files\":1,\"bytes\":5}},\"oldCopies\":3,\"failures\":[{\"fileId\":\"f9\",\"name\":null,\"reason\":\"copy_failed\",\"retrying\":false}],\"createdAt\":\"2026-12-01T10:00:00.000Z\",\"updatedAt\":\"2026-12-01T10:00:00.000Z\"}"

    private class Asked(val line: String, val body: String)

    private fun server(answers: Map<String, Pair<Int, String?>>, asked: MutableList<Asked> = Collections.synchronizedList(mutableListOf())) =
        HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                val body = exchange.requestBody.readBytes().decodeToString()
                asked += Asked("${exchange.requestMethod} ${exchange.requestURI}", body)
                val (status, answer) = answers.entries.firstOrNull { "${exchange.requestMethod} ${exchange.requestURI.path}".endsWith(it.key) }?.value ?: (404 to null)
                if (answer == null) exchange.sendResponseHeaders(status, -1) else {
                    val bytes = answer.toByteArray()
                    exchange.sendResponseHeaders(status, bytes.size.toLong())
                    exchange.responseBody.use { it.write(bytes) }
                }
                exchange.close()
            }
            start()
        }

    private fun api(server: HttpServer) = BotStorageApi("token", "team1", "bot1", OkHttpClient(), "http://127.0.0.1:${server.address.port}")

    @Test fun aServerWithoutTheCapabilityHidesEachScreen() {
        val old = StorageCapabilities.parse("{\"botStorage\":true,\"botStorageQuota\":true}")
        assertFalse(old.move || old.backup || old.device)
        // The move needs both keys, and a key counts only when exactly true.
        assertFalse(StorageCapabilities.parse("{\"botStorage\":true,\"botStorageMove\":true}").move)
        assertFalse(StorageCapabilities.parse("{\"botStorage\":true,\"botStorageS3\":true,\"botStorageMove\":\"true\"}").move)
        assertFalse(StorageCapabilities.parse("{\"botStorage\":true,\"botStorageBackup\":1,\"botStorageDevice\":\"yes\"}").backup)
        // Without bot files at all, nothing shows, whatever else is announced.
        assertEquals(StorageCapabilities.NONE, StorageCapabilities.parse("{\"botStorageS3\":true,\"botStorageMove\":true,\"botStorageBackup\":true,\"botStorageDevice\":true}"))
        val all = StorageCapabilities.parse("{\"botStorage\":true,\"botStorageS3\":true,\"botStorageMove\":true,\"botStorageBackup\":true,\"botStorageDevice\":true,\"botStorageSomethingNew\":true}")
        assertTrue(all.move && all.backup && all.device)
        val gone = server(emptyMap())
        try {
            assertEquals(StorageCapabilities.NONE, runBlocking { BotStorageApi.capabilities("token", OkHttpClient(), "http://127.0.0.1:${gone.address.port}") })
        } finally { gone.stop(0) }
    }

    @Test fun aMoveIsReadAsTheServerWritesItAndUnknownFieldsAreIgnored() {
        val parsed = StorageMove.parse("{\"move\":$move,\"extra\":[1]}")!!
        assertEquals(StorageMove.State.COPIED, parsed.state)
        assertEquals(MovePlace(MovePlace.Kind.BUCKET, "mine"), parsed.to)
        assertEquals(4L, parsed.total)
        assertEquals(4L, parsed.settled)
        assertEquals(3L, parsed.oldCopies)
        assertTrue(parsed.canConfirm)
        assertFalse(parsed.canCancel)
        assertNull(parsed.failures.single().name)
        val list = StorageMove.parseList("{\"moves\":[$move,{\"id\":\"m2\"},7]}")
        assertEquals(listOf("m1"), list.map { it.id })
        assertTrue(StorageMove.parseList("{}").isEmpty())
    }

    @Test fun aStateOrPlaceFromANewerServerOffersNoAction() {
        val newer = StorageMove.parse("{\"move\":{\"id\":\"m3\",\"state\":\"paused\",\"to\":{\"provider\":\"elsewhere\"},\"oldCopies\":2}}")!!
        assertEquals(StorageMove.State.UNKNOWN, newer.state)
        assertEquals(MovePlace.Kind.OTHER, newer.to.kind)
        assertFalse(newer.canConfirm || newer.canCancel || newer.running)
        assertEquals(MovePlace.Kind.DEVICE, StorageMove.parse("{\"move\":{\"id\":\"m4\",\"state\":\"copying\",\"to\":{\"provider\":\"device\"}}}")!!.to.kind)
        // Nothing to remove: no yes is asked.
        assertFalse(StorageMove.parse("{\"move\":{\"id\":\"m5\",\"state\":\"cancelled\",\"oldCopies\":0}}")!!.canConfirm)
    }

    @Test fun theConnectionIsOnlyRead() {
        assertNull(StorageConnection.parse("{\"connection\":null,\"services\":[]}"))
        assertNull(StorageConnection.parse("404"))
        val mine = StorageConnection.parse("{\"connection\":{\"id\":\"c1\",\"service\":\"r2\",\"bucket\":\"mine\",\"region\":\"auto\",\"accessKeyIdTail\":\"abcd\",\"state\":\"ok\",\"newField\":{}}}")
        assertEquals(StorageConnection("mine", "r2", "ok", region = "auto", keyTail = "abcd"), mine)
    }

    @Test fun backupAndExportResultsTakeTheFileAndIgnoreTheRest() {
        val backup = BackupResult.parse("{\"file\":$file,\"left\":{\"memories\":2,\"routines\":1,\"instructionCharacters\":0,\"later\":\"x\"},\"more\":true}")!!
        assertEquals("backups", backup.file.folder)
        assertEquals(3L, backup.leftOut)
        val export = ExportResult.parse("{\"file\":${file.replace("backups", "conversas")},\"conversations\":4,\"left\":{\"conversations\":1,\"messages\":9}}")!!
        assertEquals("conversas", export.file.folder)
        assertEquals(4L to 1L, export.conversations to export.conversationsLeft)
        assertNull(BackupResult.parse("{\"left\":{}}"))
    }

    @Test fun theRoutesAreTheServersOwn() {
        val asked = Collections.synchronizedList(mutableListOf<Asked>())
        val s = server(mapOf(
            "GET /agent/teams/team1/mexerica-storage/connection" to (200 to "{\"connection\":null,\"services\":[]}"),
            "GET /agent/teams/team1/mexerica-storage/moves" to (200 to "{\"moves\":[$move]}"),
            "POST /agent/teams/team1/mexerica-storage/moves" to (201 to "{\"move\":$move}"),
            "/moves/m1" to (200 to "{\"move\":$move}"),
            "/moves/m1/confirm" to (200 to "{\"move\":$move}"),
            "/moves/m1/cancel" to (200 to "{\"move\":$move}"),
            "/bots/bot1/mexerica-storage/backup" to (200 to "{\"file\":$file,\"left\":{}}"),
            "/bots/bot1/mexerica-storage/conversations/export" to (200 to "{\"file\":$file,\"conversations\":1,\"left\":{}}"),
        ), asked)
        try {
            val api = api(s)
            runBlocking {
                assertNull(api.connection())
                assertEquals(1, api.moves().size)
                api.startMove(); api.move("m1"); api.confirmMove("m1"); api.cancelMove("m1")
                api.backup(); api.exportConversations(); api.exportConversations("c-1")
            }
            assertEquals(listOf(
                "GET /agent/teams/team1/mexerica-storage/connection",
                "GET /agent/teams/team1/mexerica-storage/moves",
                "POST /agent/teams/team1/mexerica-storage/moves",
                "GET /agent/teams/team1/mexerica-storage/moves/m1",
                "POST /agent/teams/team1/mexerica-storage/moves/m1/confirm",
                "POST /agent/teams/team1/mexerica-storage/moves/m1/cancel",
                "POST /agent/bots/bot1/mexerica-storage/backup?teamId=team1",
                "POST /agent/bots/bot1/mexerica-storage/conversations/export?teamId=team1",
                "POST /agent/bots/bot1/mexerica-storage/conversations/export?teamId=team1",
            ), asked.map { it.line })
            assertEquals("{}", asked[7].body)
            assertEquals("{\"conversationId\":\"c-1\"}", asked[8].body)
        } finally { s.stop(0) }
    }

    @Test fun aComputerThatIsOffIsToldApartFromAnyOtherFailure() {
        val s = server(mapOf(
            "/bots/bot1/mexerica-storage/backup" to (503 to "{\"error\":{\"code\":\"storage_unavailable\",\"message\":\"x\"}}"),
            "/conversations/export" to (503 to "{\"error\":{\"code\":\"storage_provider_unavailable\"}}"),
            "POST /agent/teams/team1/mexerica-storage/moves" to (409 to "{\"error\":{\"code\":\"storage_move_running\"}}"),
        ))
        try {
            val api = api(s)
            fun problem(block: suspend () -> Unit) = StorageProblem.of(runCatching { runBlocking { block() } }.exceptionOrNull()!!)
            assertEquals(StorageProblem.COMPUTER_OFF, problem { api.backup() })
            assertEquals(StorageProblem.OTHER, problem { api.exportConversations() })
            assertEquals(StorageProblem.MOVE_RUNNING, problem { api.startMove() })
            // An old server without the move routes: a plain failure, never "computer off".
            assertEquals(StorageProblem.OTHER, problem { api.moves() })
        } finally { s.stop(0) }
        assertEquals(StorageProblem.OTHER, StorageProblem.of(java.io.IOException("offline")))
    }

    @Test fun everyLanguageHasEveryStorageString() {
        val names = Regex("name=\"([a-z_]+)\"")
        val res = File("src/main/res")
        val base = names.findAll(File(res, "values/strings_mexerica_storage.xml").readText()).map { it.groupValues[1] }.toSet()
        val dirs = res.listFiles()!!.filter { it.name.startsWith("values-") && File(it, "strings_mexerica_files.xml").exists() }
        assertEquals(10, dirs.size)
        dirs.forEach { dir ->
            assertEquals(dir.name, base, names.findAll(File(dir, "strings_mexerica_storage.xml").readText()).map { it.groupValues[1] }.toSet())
        }
    }
}
