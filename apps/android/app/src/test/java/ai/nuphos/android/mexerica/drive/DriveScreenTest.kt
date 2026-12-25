package ai.nuphos.android.mexerica.drive

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.DriveEntry
import ai.nuphos.android.mexerica.files.DrivePage
import ai.nuphos.android.mexerica.files.DriveScope
import ai.nuphos.android.mexerica.files.FileListing
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.createDocument
import ai.nuphos.android.mexerica.files.driveRows
import ai.nuphos.android.mexerica.files.folderRefusal
import ai.nuphos.android.mexerica.files.foldersIn
import ai.nuphos.android.mexerica.files.validContent
import ai.nuphos.android.mexerica.files.validTitle
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.InetSocketAddress
import java.util.Collections

/** MEP-1833: the personal and team Drive over a fake server. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class DriveScreenTest {
    @get:Rule val compose = createComposeRule()

    private val asked = Collections.synchronizedList(mutableListOf<String>())
    @Volatile private var canWrite = true
    @Volatile private var version = 3
    @Volatile private var content = "# Plano\n\nAbrir a loja em **março**.\n\n- Escolher o ponto\n- Contratar"
    @Volatile private var failDocuments = false
    @Volatile private var many = 0

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val body = exchange.requestBody.readBytes().decodeToString()
            val uri = exchange.requestURI.toString()
            asked += "${exchange.requestMethod} $uri $body".trim()
            val (status, answer) = answer(exchange.requestMethod, uri, body)
            val bytes = answer.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }

    @After fun stop() = server.stop(0)

    private fun document(id: String, title: String, folder: String, owner: String = "me", archived: Boolean = false, scope: String = "personal") =
        """{"id":"$id","title":"$title","folder":"$folder","scope":"$scope","ownerId":"$owner","version":$version,"updatedAt":"2026-12-20T10:00:00.000Z",
            "template":false,"archived":$archived,"canEdit":true,"canManage":${owner == "me"},"canPublish":false}"""

    private fun answer(method: String, uri: String, body: String): Pair<Int, String> {
        val file = """{"id":"f1","folder":"","name":"contrato.pdf","size":48213,"state":"ready","createdAt":"2026-12-20T10:00:00.000Z",
            "updatedAt":"2026-12-20T10:00:00.000Z","purgeAfter":${if ("trash=true" in uri) "\"2027-01-20T10:00:00.000Z\"" else "null"}}"""
        return when {
            uri.endsWith("/drive/documents") && method == "GET" -> if (failDocuments) 500 to "{}" else 200 to "[" + listOf(
                document("d1", "Plano da loja", ""), document("d2", "Ata", "Clientes/2027"),
                document("d3", "Orçamento da Bia", "", owner = "bia"), document("d4", "Antigo", "", archived = true),
                document("d5", "Metas da equipe", "", scope = "team")).plus(List(many) { document("m$it", "Documento $it", "") }).joinToString(",") + "]"
            "/drive/documents/" in uri && method == "PATCH" ->
                if (!body.startsWith("{\"version\":$version,")) 409 to """{"error":{"code":"drive_version_conflict"}}""" else { version++; 200 to "{}" }
            "/drive/documents" in uri -> 200 to document(if (method == "POST") "novo" else uri.substringAfterLast('/'), "Plano da loja", "")
                .dropLast(1) + ""","sequence":7,"content":${kotlinx.serialization.json.JsonPrimitive(content)}}"""
            "/files?" in uri && "trash=true" in uri -> 200 to """{"files":[$file],"folders":[],"canWrite":$canWrite}"""
            "/files?folder=Documentos" in uri -> 200 to """{"files":[],"folders":[],"canWrite":$canWrite}"""
            "/files?" in uri -> 200 to """{"files":[$file],"folders":["Documentos","Imagens","Planilhas"],"canWrite":$canWrite}"""
            else -> 200 to "{}"
        }
    }

    private val allDark = System.getenv("DRIVE_RENDERS_DARK") != null

    private fun open(dark: Boolean = allDark, folders: Boolean = true) {
        val capabilities = StorageCapabilities.parse(
            """{"botStorage":true,"botStorageShared":true,"botStorageDocuments":true,"driveFolders":$folders}""")
        compose.setContent {
            NuphosTheme(darkTheme = dark) {
                DrivePage({ BotStorageApi("token", "t1", "", OkHttpClient(), "http://127.0.0.1:${server.address.port}", OkHttpClient(), it) },
                    "me", capabilities) {}
            }
        }
    }

    private fun waitFor(tag: String) = compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
    private fun waitForText(text: String) = compose.waitUntil(10_000) { compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }
    private fun until(done: () -> Boolean) = compose.waitUntil(10_000) { compose.waitForIdle(); done() }
    private fun sent(start: String) = synchronized(asked) { asked.filter { it.startsWith(start) } }
    private fun tap(text: String, scroll: Boolean = true) = compose.onAllNodesWithText(text).onFirst().let { if (scroll) it.performScrollTo() else it }.performClick()
    private fun menu(name: String, action: String) {
        compose.onNodeWithContentDescription("Ações de $name").performScrollTo().performClick()
        waitForText(action)
        tap(action, scroll = false)
    }

    /** Pictures for review, in light or, with DRIVE_RENDERS_DARK, in dark. */
    private fun save(name: String, dialog: Boolean = false, popup: Boolean = false) {
        val out = System.getenv("DRIVE_RENDERS") ?: return
        compose.waitForIdle()
        val node = if (dialog) compose.onNode(isDialog()) else if (popup) compose.onNode(isPopup()) else compose.onRoot()
        File(out).mkdirs()
        File(out, "android-${if (allDark) name.replace("claro", "escuro") else name}.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun anOlderServerHasNoDrive() {
        assertFalse(StorageCapabilities.parse("""{"botStorage":true,"botStorageShared":true}""").drive)
        assertFalse(StorageCapabilities.parse("""{"botStorageShared":true,"botStorageDocuments":true}""").drive)
        assertTrue(StorageCapabilities.parse("""{"botStorage":true,"botStorageShared":true,"botStorageDocuments":true}""").drive)
    }

    @Test fun foldersComeFromFilesAndDocuments() {
        assertEquals(listOf("a"), foldersIn(listOf("", "a", "a/b", "ab").take(3), ""))
        assertEquals(listOf("b"), foldersIn(listOf("a", "a/b/c", "ab/d"), "a"))
        val documents = DriveEntry.parseList("[${document("1", "x", "Clientes/2027")},${document("2", "y", "", archived = true)},${document("3", "z", "", scope = "team")}]")
        val listing = FileListing.parse("""{"files":[],"folders":["Imagens","Clientes"],"canWrite":true}""")
        assertEquals(listOf("Clientes", "Imagens"), driveRows(documents, listing, DriveScope.PERSONAL, "", archived = false).folders)
        assertEquals(listOf("2"), driveRows(documents, null, DriveScope.PERSONAL, "", archived = true).documents.map { it.id })
        assertEquals(listOf("3"), driveRows(documents, listing, DriveScope.TEAM, "", archived = false).documents.map { it.id })
        assertEquals("a/b: c?", validTitle(" a/b: c? "))
        assertNull(validTitle("x".repeat(161)))
        assertFalse(validContent("x".repeat(250_001)))
        assertEquals(R.string.mexerica_drive_no_place, folderRefusal(BotStorageApi.Failed(409, "drive_no_place")))
    }

    @Test fun thePersonalAndTheTeamDriveAskTheirOwnRoutes() {
        open()
        waitForText("Plano da loja")
        compose.onNodeWithText("Metas da equipe", substring = true).assertDoesNotExist()
        save("pessoal-claro")
        compose.onNodeWithTag("mexerica-drive-team").performClick()
        waitForText("Metas da equipe")
        assertEquals(1, sent("GET /agent/teams/t1/personal/mexerica-storage/files?folder=").size)
        assertEquals(1, sent("GET /agent/teams/t1/mexerica-storage/files?folder=").size)
        save("equipe-claro")
        tap("Documentos")
        waitFor("mexerica-drive-empty")
        save("pasta-vazia-claro")
    }

    @Test fun darkScreens() {
        open(dark = true)
        waitForText("Plano da loja")
        save("pessoal-escuro")
        tap("Plano da loja")
        waitFor("mexerica-drive-content")
        save("documento-escuro")
        compose.onNodeWithTag("mexerica-drive-edit").performClick()
        waitFor("mexerica-drive-write-content")
        save("editar-escuro")
    }

    @Test fun aReaderSeesNothingToChange() {
        canWrite = false
        open()
        waitForText("contrato.pdf")
        listOf("mexerica-drive-new-document", "mexerica-folders-new", "mexerica-files-upload").forEach { compose.onAllNodesWithTag(it).assertCountEquals(0) }
        compose.onAllNodesWithText("Lixeira", substring = true).assertCountEquals(1)
        save("so-leitura-claro")
    }

    @Test fun aServerWithoutFoldersStillKeepsFilesAndDocuments() {
        open(folders = false)
        waitForText("contrato.pdf")
        compose.onAllNodesWithTag("mexerica-folders-new").assertCountEquals(0)
        compose.onAllNodesWithTag("mexerica-files-upload").assertCountEquals(1)
    }

    @Test fun aSharedDocumentIsNotMovedNorArchived() {
        open()
        waitForText("Orçamento da Bia")
        compose.onAllNodesWithText("Compartilhados comigo", substring = true).assertCountEquals(1)
        compose.onNodeWithContentDescription("Ações de Orçamento da Bia").performScrollTo().performClick()
        waitForText("Renomear")
        listOf("Mover", "Arquivar").forEach { compose.onAllNodesWithText(it).assertCountEquals(0) }
    }

    @Test fun aFileGoesToTheTrashOnlyAfterTheQuestionAndComesBack() {
        open()
        waitForText("contrato.pdf")
        compose.onNodeWithContentDescription("Ações de contrato.pdf").performScrollTo().performClick()
        waitForText("Mover para a lixeira")
        save("menu-arquivo-claro", popup = true)
        tap("Mover para a lixeira", scroll = false)
        waitFor("mexerica-folders-confirm")
        save("confirmar-lixeira-claro", dialog = true)
        assertEquals(0, sent("POST").size)
        compose.onNodeWithTag("mexerica-folders-confirm").performClick()
        until { sent("POST /agent/teams/t1/personal/mexerica-storage/files/f1/trash").size == 1 }
        compose.onNodeWithTag("mexerica-drive-view-trash").performScrollTo().performClick()
        waitForText("Restaurar")
        save("lixeira-claro")
        tap("Restaurar")
        until { sent("POST /agent/teams/t1/personal/mexerica-storage/files/f1/restore").size == 1 }
    }

    /** Straight on the client: Compose never goes idle here with a text field inside a dialog, so the two naming dialogs are not driven. */
    @Test fun aNewFolderAndANewDocumentAskWhatTheServerExpects() = runBlocking {
        val api = BotStorageApi("token", "t1", "", OkHttpClient(), "http://127.0.0.1:${server.address.port}", OkHttpClient(), DriveScope.PERSONAL)
        api.createFolder("Fornecedores")
        assertEquals("""POST /agent/teams/t1/personal/mexerica-storage/folders {"folder":"Fornecedores"}""", sent("POST").single())
        assertEquals("novo", api.createDocument("", "Pauta", null).entry.id)
        assertEquals("""POST /agent/teams/t1/drive/documents {"scope":"personal","title":"Pauta","content":"","folder":"","template":false}""", sent("POST").last())
    }

    @Test fun aDocumentMovesWithWhatIsWritten() {
        open()
        waitForText("Plano da loja")
        menu("Plano da loja", "Mover")
        waitFor("mexerica-folders-confirm")
        waitForText("Clientes")
        compose.onNodeWithTag("mexerica-folders-confirm").assertIsNotEnabled()
        compose.onAllNodesWithText("Clientes").let { it[it.fetchSemanticsNodes().size - 1] }.performClick()
        waitForText("2027")
        save("mover-claro", dialog = true)
        compose.onNodeWithTag("mexerica-folders-confirm").performClick()
        until { sent("PATCH").isNotEmpty() }
        val body = sent("PATCH /agent/teams/t1/drive/documents/d1").single()
        assertTrue(body, "\"folder\":\"Clientes\"" in body && "Abrir a loja" in body && "\"title\":\"Plano da loja\"" in body)
    }

    @Test fun aSaveNeverCoversANewerVersionUnasked() {
        open()
        waitForText("Plano da loja")
        tap("Plano da loja")
        waitFor("mexerica-drive-content")
        save("documento-claro")
        compose.onNodeWithTag("mexerica-drive-edit").performClick()
        waitFor("mexerica-drive-write-content")
        compose.onNodeWithTag("mexerica-drive-write-content").performTextReplacement("Meu texto")
        content = "Texto da Bia"
        version = 4
        compose.onNodeWithTag("mexerica-drive-save").performClick()
        waitFor("mexerica-drive-newer")
        waitForText("Texto da Bia")
        assertEquals(4, version)
        save("conflito-claro")
        compose.onNodeWithTag("mexerica-drive-save").assertIsNotEnabled()
        compose.onNodeWithTag("mexerica-drive-save-mine").performClick()
        until { version == 5 }
        assertTrue(sent("PATCH").last().contains("\"version\":4") && sent("PATCH").last().contains("Meu texto"))
    }

    @Test fun aConflictInALongDocumentStaysInSightAndDiscardAsksFirst() {
        content = List(60) { "Passo $it do plano da loja." }.joinToString("\n\n")
        open()
        waitForText("Plano da loja")
        tap("Plano da loja")
        waitFor("mexerica-drive-content")
        compose.onNodeWithTag("mexerica-drive-edit").performClick()
        waitFor("mexerica-drive-write-content")
        val mine = "Meu texto\n\n$content"
        compose.onNodeWithTag("mexerica-drive-write-content").performTextReplacement(mine)
        compose.onNodeWithTag("mexerica-drive-write-content").performTouchInput { swipeUp() }
        content = "Texto da Bia\n\n$content"
        version = 4
        compose.onNodeWithTag("mexerica-drive-save").performClick()
        waitFor("mexerica-drive-save-mine")
        listOf("mexerica-drive-notice", "mexerica-drive-save-mine", "mexerica-drive-discard-mine").forEach { compose.onNodeWithTag(it).assertIsDisplayed() }
        save("conflito-longo-claro")
        compose.onNodeWithTag("mexerica-drive-discard-mine").performClick()
        waitFor("mexerica-drive-discard")
        save("conflito-descartar-claro", dialog = true)
        tap("Continuar editando", scroll = false)
        compose.waitForIdle()
        compose.onNodeWithTag("mexerica-drive-write-content").assertTextContains(mine)
        compose.onNodeWithTag("mexerica-drive-discard-mine").performClick()
        waitFor("mexerica-drive-discard")
        compose.onNodeWithTag("mexerica-drive-discard").performClick()
        waitFor("mexerica-drive-content")
        waitForText("Texto da Bia")
        assertEquals(1, sent("PATCH").size)
    }

    @Test fun theListKeepsItsPlaceAfterADocument() {
        many = 30
        open()
        waitForText("Documento 28")
        compose.onNodeWithText("Documento 28").performScrollTo().assertIsDisplayed().performClick()
        waitFor("mexerica-drive-content")
        compose.onNodeWithTag("account-page-back").performClick()
        waitForText("Documento 28")
        compose.waitForIdle()
        compose.onNodeWithText("Documento 28").assertIsDisplayed()
    }

    @Test fun whatWasReadStaysWhenTheDocumentsFail() {
        failDocuments = true
        open()
        waitForText("contrato.pdf")
        waitForText("Não foi possível carregar alguns itens.")
    }
}
