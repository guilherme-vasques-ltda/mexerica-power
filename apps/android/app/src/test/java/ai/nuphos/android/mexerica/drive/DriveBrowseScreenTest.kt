package ai.nuphos.android.mexerica.drive

import ai.nuphos.android.mexerica.files.BotStorageApi
import ai.nuphos.android.mexerica.files.DriveLink
import ai.nuphos.android.mexerica.files.DriveLinkPage
import ai.nuphos.android.mexerica.files.DrivePage
import ai.nuphos.android.mexerica.files.DriveScope
import ai.nuphos.android.mexerica.files.StorageCapabilities
import ai.nuphos.android.mexerica.files.drivePreferences
import ai.nuphos.android.ui.theme.NuphosTheme
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.test.core.app.ApplicationProvider
import com.sun.net.httpserver.HttpServer
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.InetSocketAddress
import java.util.Collections

/** Grid and list, locked folders, details, selection and links of the Drive, over a fake server with made-up data. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = android.app.Application::class, qualifiers = "pt-rBR-w411dp-h891dp-xhdpi")
class DriveBrowseScreenTest {
    @get:Rule val compose = createComposeRule()

    private val team = "0123456789abcdef01234567"
    private val asked = Collections.synchronizedList(mutableListOf<String>())
    @Volatile private var refused: String? = null

    private fun file(id: String, name: String, size: Long, type: String, day: Int, folder: String = "") =
        """{"id":"$id","folder":"$folder","name":"$name","size":$size,"contentType":"$type","state":"ready",
            "createdAt":"2026-12-0${day}T10:00:00.000Z","updatedAt":"2026-12-0${day}T10:00:00.000Z"}"""

    private val files = listOf(
        file("f1", "contrato.pdf", 48213, "application/pdf", 3), file("f2", "vitrine.jpg", 812_000, "image/jpeg", 5),
        file("f3", "apresentacao.mp4", 9_400_000, "video/mp4", 2), file("f4", "jingle.mp3", 2_100_000, "audio/mpeg", 4),
        file("f5", "fotos.zip", 5_300_000, "application/zip", 1), file("f6", "vendas.xlsx", 31_000, "application/vnd.ms-excel", 6),
    )

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            val body = exchange.requestBody.readBytes().decodeToString()
            val uri = exchange.requestURI.toString()
            asked += "${exchange.requestMethod} $uri $body".trim()
            val (status, answer) = answer(exchange.requestMethod, uri)
            val bytes = answer.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }

    @After fun stop() = server.stop(0)

    private fun answer(method: String, uri: String): Pair<Int, String> = when {
        method == "PATCH" && refused?.let { it in uri } == true -> 403 to """{"error":{"code":"storage_read_only"}}"""
        method != "GET" -> 200 to "{}"
        uri.endsWith("/drive/documents") -> 200 to """[{"id":"d1","title":"Plano da loja","folder":"","scope":"personal","ownerId":"me",
            "version":3,"updatedAt":"2026-12-07T10:00:00.000Z","template":false,"archived":false,"canEdit":true,"canManage":true}]"""
        "/files/f1?" in uri || uri.endsWith("/files/f1") -> 200 to files[0]
        "/files/" in uri -> 404 to """{"error":{"code":"not_found"}}"""
        "folder=Clientes" in uri -> 200 to """{"files":[${List(6) { file("c$it", "proposta $it.pdf", 10, "application/pdf", 1, "Clientes") }.joinToString(",")}],
            "folders":[],"canWrite":true,"fileLinks":true}"""
        else -> 200 to """{"files":[${files.joinToString(",")}],
            "folders":["Documentos","Planilhas","Imagens","Áudios e vídeos","Recebidos","Entregas","Clientes"],"canWrite":true,"fileLinks":true,
            "lockedFolders":["Documentos","Planilhas","Imagens","Áudios e vídeos","Recebidos","Entregas"]}"""
    }

    private val dark = System.getenv("DRIVE_RENDERS_DARK") != null
    private val offered = StorageCapabilities.parse("""{"botStorage":true,"botStorageShared":true,"botStorageDocuments":true,"driveFolders":true}""")
    private fun api(scope: DriveScope) =
        BotStorageApi("token", team, "", OkHttpClient(), "http://127.0.0.1:${server.address.port}", OkHttpClient(), scope)

    private fun open() = compose.setContent { NuphosTheme(darkTheme = dark) { DrivePage(::api, "me", offered) {} } }
    private fun openLink(filter: String) = compose.setContent {
        NuphosTheme(darkTheme = dark) { DriveLinkPage(DriveLink(team, filter), "me", { offered }, ::api) {} }
    }

    private fun waitFor(tag: String) = compose.waitUntil(10_000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
    private fun waitForText(text: String) = compose.waitUntil(10_000) { compose.onAllNodes(hasText(text, substring = true)).fetchSemanticsNodes().isNotEmpty() }
    private fun menu(name: String) {
        compose.onNodeWithContentDescription("Ações de $name").performScrollTo().performClick()
        waitForText("Detalhes")
    }
    private fun tap(text: String) = compose.onAllNodesWithText(text).onFirst().performClick()
    private fun sent(start: String) = synchronized(asked) { asked.filter { it.startsWith(start) } }

    private fun save(name: String, dialog: Boolean = false, popup: Boolean = false) {
        val out = System.getenv("DRIVE_RENDERS") ?: return
        compose.waitForIdle()
        val node = if (dialog) compose.onNode(isDialog()) else if (popup) compose.onNode(isPopup()) else compose.onRoot()
        File(out).mkdirs()
        File(out, "android-$name-${if (dark) "escuro" else "claro"}.png").outputStream().use {
            node.captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test fun gridComesFirstAndListIsKeptOnTheDevice() {
        open()
        waitForText("contrato.pdf")
        save("grade")
        compose.onNodeWithTag("mexerica-drive-list").performClick()
        compose.waitForIdle()
        save("lista")
        assertFalse(drivePreferences(ApplicationProvider.getApplicationContext()).getBoolean("grid", true))
        compose.onNodeWithTag("mexerica-drive-sort").performClick()
        waitForText("Nome (Z–A)")
        save("ordenar", popup = true)
    }

    @Test fun aLockedFolderIsOpenedButNeverChanged() {
        open()
        waitForText("Clientes")
        compose.onAllNodesWithContentDescription("Pasta bloqueada").assertCountEquals(6)
        menu("Documentos")
        listOf("Renomear", "Mover", "Excluir", "Selecionar").forEach { compose.onAllNodesWithText(it).assertCountEquals(0) }
        save("pasta-bloqueada", popup = true)
    }

    @Test fun detailsListAFolderOnlyWhenAsked() {
        open()
        waitForText("Clientes")
        assertEquals(0, sent("GET /agent/teams/$team/personal/mexerica-storage/files?folder=Clientes").size)
        menu("Clientes")
        tap("Detalhes")
        waitFor("mexerica-drive-details")
        waitForText("e mais 2")
        save("detalhes-pasta", dialog = true)
    }

    @Test fun detailsOfAFileDoNotDownloadIt() {
        open()
        waitForText("contrato.pdf")
        menu("contrato.pdf")
        tap("Detalhes")
        waitFor("mexerica-drive-details")
        waitForText("PDF")
        save("detalhes-arquivo", dialog = true)
        assertEquals(0, asked.count { "/download" in it })
    }

    @Test fun aLongPressSelectsAndOnlyTheFailedStaySelected() {
        refused = "/files/f2"
        open()
        waitForText("contrato.pdf")
        compose.onNodeWithText("contrato.pdf").performScrollTo().performTouchInput { longClick() }
        waitFor("mexerica-drive-selection")
        compose.onNodeWithText("vitrine.jpg").performScrollTo().performClick()
        waitForText("2 selecionados")
        save("selecao")
        compose.onNodeWithTag("mexerica-drive-move").performClick()
        waitFor("mexerica-folders-confirm")
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Clientes").fetchSemanticsNodes().size > 1 }
        compose.onAllNodesWithText("Clientes").let { it[it.fetchSemanticsNodes().size - 1] }.performClick()
        compose.waitForIdle()
        save("mover-varios", dialog = true)
        compose.onNodeWithTag("mexerica-folders-confirm").performClick()
        waitFor("mexerica-drive-not-moved")
        waitForText("1 selecionado")
        save("mover-parcial")
        assertEquals(2, sent("PATCH").size)
    }

    @Test fun aLinkToAFileShowsItsDetails() {
        openLink("""browse:link:["personal","me",null,"f1"]""")
        waitFor("mexerica-drive-details")
        waitForText("contrato.pdf")
        assertEquals(0, asked.count { "/download" in it })
    }

    @Test fun aLinkTheServerRefusesIsNotAvailableAndCanGoToTheDrive() {
        openLink("""browse:link:["personal","me",null,"gone"]""")
        waitFor("mexerica-drive-link-retry")
        save("link-indisponivel")
        compose.onNodeWithTag("mexerica-drive-link-home").performClick()
        waitForText("contrato.pdf")
    }

    @Test fun anotherPersonsDriveIsNeverAsked() {
        openLink("""browse:link:["personal","bia","Segredos",null]""")
        waitFor("mexerica-drive-link-retry")
        assertEquals(0, asked.size)
    }
}
