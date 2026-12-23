package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.FolderAsk
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.StoredFile
import ai.nuphos.android.mexerica.files.canHoldFolders
import ai.nuphos.android.mexerica.files.canMoveTo
import ai.nuphos.android.mexerica.files.folderRefusal
import ai.nuphos.android.mexerica.files.validName
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.InetSocketAddress
import java.util.Collections

/** Folders of a Bot's files, and renaming and moving what is in them (MEP-1805). */
class BotFoldersTest {
    private val file = StoredFile("f1", "gerados/a", "nota.pdf", 5, true, "2026-12-01T10:00:00.000Z", null)

    @Test fun anOldServerOffersNoFolders() {
        val old = StorageCapabilities.parse("{\"botStorage\":true,\"botStorageShared\":true}")
        val new = StorageCapabilities.parse("{\"botStorage\":true,\"driveFolders\":true}")
        assertFalse(canHoldFolders("gerados", canWrite = true, old))
        assertTrue(canHoldFolders("gerados", canWrite = true, new))
        assertTrue(canHoldFolders("gerados/a/b", canWrite = true, new))
        assertFalse(canHoldFolders("gerados", canWrite = false, new))
        assertFalse(StorageCapabilities.parse("{\"botStorage\":true,\"driveFolders\":\"true\"}").folders)
        listOf(null, "recebidos", "backups", "gerados/2/3/4/5/6/7/8").forEach { assertFalse("$it", canHoldFolders(it, canWrite = true, new)) }
    }

    @Test fun namesTheServerRefusesAreRefusedHere() {
        assertEquals("Clientes 2027", validName("  Clientes 2027 "))
        assertEquals("\u00e1", validName("a\u0301"))
        listOf("", "  ", "a/b", "a?", "..", "fim.", "a\nb", "x".repeat(256)).forEach { assertNull(it, validName(it)) }
    }

    @Test fun nothingMovesToWhereItIsNorIntoItself() {
        val moveFile = FolderAsk.MoveFile(file)
        assertTrue(canMoveTo(moveFile, "recebidos"))
        assertTrue(canMoveTo(moveFile, "gerados"))
        listOf(null, "gerados/a", "recebidos/sub").forEach { assertFalse("$it", canMoveTo(moveFile, it)) }
        val moveFolder = FolderAsk.MoveFolder("gerados/a/b")
        assertTrue(canMoveTo(moveFolder, "gerados"))
        assertTrue(canMoveTo(moveFolder, "gerados/a/bc"))
        listOf(null, "gerados/a", "gerados/a/b", "gerados/a/b/c", "recebidos").forEach { assertFalse("$it", canMoveTo(moveFolder, it)) }
    }

    @Test fun everyChangeGoesToItsRoute() = runBlocking {
        val asked = Collections.synchronizedList(mutableListOf<String>())
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { exchange ->
                asked += "${exchange.requestMethod} ${exchange.requestURI} ${exchange.requestBody.readBytes().decodeToString()}".trim()
                exchange.sendResponseHeaders(200, 2)
                exchange.responseBody.use { it.write("{}".toByteArray()) }
            }
            start()
        }
        try {
            val api = BotStorageApi("token", "t1", "b1", OkHttpClient(), "http://127.0.0.1:${server.address.port}", OkHttpClient())
            api.createFolder("gerados/Novos")
            api.renameFolder("gerados/Novos", "gerados/B")
            api.deleteFolder("gerados/B&C")
            api.changeFile("f1", name = "b.pdf")
            api.changeFile("f1", folder = "recebidos")
        } finally {
            server.stop(0)
        }
        val base = "/agent/bots/b1/mexerica-storage"
        assertEquals(listOf(
            "POST $base/folders?teamId=t1 {\"folder\":\"gerados/Novos\"}",
            "PATCH $base/folders?teamId=t1 {\"folder\":\"gerados/Novos\",\"to\":\"gerados/B\"}",
            "DELETE $base/folders?folder=gerados%2FB%26C&teamId=t1",
            "PATCH $base/files/f1?teamId=t1 {\"name\":\"b.pdf\"}",
            "PATCH $base/files/f1?teamId=t1 {\"folder\":\"recebidos\"}",
        ), asked)
    }

    @Test fun aRefusalIsSaidInWords() {
        assertEquals(R.string.mexerica_folders_taken, folderRefusal(BotStorageApi.Failed(409, "storage_folder_exists")))
        assertEquals(R.string.mexerica_folders_forbidden, folderRefusal(BotStorageApi.Failed(403, "drive_forbidden")))
        assertNull(folderRefusal(IOException("offline")))
    }
}
