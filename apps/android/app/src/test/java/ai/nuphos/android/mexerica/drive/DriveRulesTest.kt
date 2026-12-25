package ai.nuphos.android.mexerica.drive

import ai.nuphos.android.mexerica.files.DriveDestination
import ai.nuphos.android.mexerica.files.DriveEntry
import ai.nuphos.android.mexerica.files.DriveLink
import ai.nuphos.android.mexerica.files.DriveOrder
import ai.nuphos.android.mexerica.files.DriveRow
import ai.nuphos.android.mexerica.files.DriveScope
import ai.nuphos.android.mexerica.files.FileKind
import ai.nuphos.android.mexerica.files.FileListing
import ai.nuphos.android.mexerica.files.FolderAsk
import ai.nuphos.android.mexerica.files.INITIAL_FOLDERS
import ai.nuphos.android.mexerica.files.StoredFile
import ai.nuphos.android.mexerica.files.fileKind
import ai.nuphos.android.mexerica.files.folderSymbol
import ai.nuphos.android.mexerica.files.moveEach
import ai.nuphos.android.mexerica.files.notMovedNames
import ai.nuphos.android.mexerica.files.offeredOrders
import ai.nuphos.android.mexerica.files.selectableMove
import ai.nuphos.android.mexerica.files.sortRows
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.Locale

/** Sorting, icons, selection, moving and the internal links of the Drive. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = android.app.Application::class)
class DriveRulesTest {
    private val team = "0123456789abcdef01234567"

    private fun file(name: String, size: Long = 1, updated: String? = null, ready: Boolean = true) =
        DriveRow.File(StoredFile(name, "", name, size, ready, "2026-12-01T10:00:00.000Z", updatedAt = updated))

    private fun document(title: String, owner: String = "me", canEdit: Boolean = true) =
        DriveRow.Document(DriveEntry(title, title, "", "personal", owner, 1, "2026-12-10T10:00:00.000Z", false, canEdit, true))

    private fun names(rows: List<DriveRow>, order: DriveOrder) = sortRows(rows, order, Locale.ENGLISH).map { it.name }

    @Test fun foldersStayAheadAndNumbersCountAsNumbers() {
        val rows = listOf(file("aula 10", 5, "2026-12-03"), DriveRow.Folder("zeta"), file("Aula 2", 9), document("beta"), DriveRow.Folder("Alfa"))
        assertEquals(listOf("Alfa", "zeta", "Aula 2", "aula 10", "beta"), names(rows, DriveOrder.NAME))
        assertEquals(listOf("zeta", "Alfa", "beta", "aula 10", "Aula 2"), names(rows, DriveOrder.REVERSE))
        assertEquals(listOf("Alfa", "zeta", "beta", "aula 10", "Aula 2"), names(rows, DriveOrder.MODIFIED))
        assertEquals(listOf("Alfa", "zeta", "Aula 2", "aula 10", "beta"), names(rows, DriveOrder.SIZE))
    }

    @Test fun dateAndSizeAreOfferedOnlyWhenSomethingHasThem() {
        assertEquals(listOf(DriveOrder.NAME, DriveOrder.REVERSE), offeredOrders(listOf(DriveRow.Folder("a"))))
        assertEquals(listOf(DriveOrder.NAME, DriveOrder.REVERSE, DriveOrder.MODIFIED), offeredOrders(listOf(document("a"))))
        assertEquals(listOf(DriveOrder.NAME, DriveOrder.REVERSE, DriveOrder.SIZE), offeredOrders(listOf(file("a"))))
    }

    @Test fun iconsFollowTheTypeAndTheFirstFoldersInEveryLanguage() {
        assertEquals(FileKind.IMAGE, fileKind("foto", "image/heic"))
        assertEquals(FileKind.VIDEO, fileKind("a.MOV", null))
        assertEquals(FileKind.AUDIO, fileKind("a.bin", "audio/ogg"))
        assertEquals(FileKind.ARCHIVE, fileKind("a.zip", null))
        assertEquals(FileKind.PDF, fileKind("a.pdf", "application/octet-stream"))
        assertEquals(FileKind.SHEET, fileKind("a.csv", null))
        assertEquals(FileKind.TEXT, fileKind("a.md", null))
        assertEquals(FileKind.CODE, fileKind("a.kt.json", null))
        assertEquals(FileKind.OTHER, fileKind(".env", null))
        INITIAL_FOLDERS.forEach { language -> language.forEach { assertNotNull(it, folderSymbol(it)) } }
        assertEquals(folderSymbol("Documents"), folderSymbol("documentos"))
        assertNull(folderSymbol("Clientes"))
        assertNull(folderSymbol("Clientes/Documentos"))
    }

    @Test fun olderListingsStillReadWithoutTypeOrDate() {
        val read = FileListing.parse("""{"files":[{"id":"f","folder":"","name":"a","size":1,"createdAt":"2026-12-01"}],"folders":[],"canWrite":true}""")
        assertNull(read.files.single().updatedAt)
        assertNull(read.files.single().contentType)
    }

    @Test fun onlyWhatThisPersonMayMoveIsSelected() {
        fun movable(row: DriveRow, locked: Boolean = false, canWrite: Boolean = true, folders: Boolean = true) =
            selectableMove(row, "me", canWrite, folders, locked)
        assertNotNull(movable(document("a")))
        assertNull(movable(document("a", owner = "bia")))
        assertNull(movable(document("a", canEdit = false)))
        assertNotNull(movable(file("a")))
        assertNull(movable(file("a", ready = false)))
        assertNull(movable(file("a"), canWrite = false))
        assertEquals(FolderAsk.MoveFolder("Clientes"), movable(DriveRow.Folder("Clientes")))
        assertNull(movable(DriveRow.Folder("Documentos"), locked = true))
        assertNull(movable(DriveRow.Folder("Clientes"), folders = false))
    }

    @Test fun aRefusalDoesNotStopTheOthers() = runBlocking {
        val asked = mutableListOf<String>()
        val stayed = moveEach(listOf("a", "b", "c")) {
            asked += it
            if (it == "b") throw IOException("no")
        }
        assertEquals(listOf("a", "b", "c"), asked)
        assertEquals(listOf("b"), stayed.map { it.first })
        assertEquals("a, b, c +2 more", notMovedNames(listOf("a", "b", "c", "d", "e")) { "+$it more" })
    }

    @Test fun linksGoAndComeBackInTheDesktopsForm() {
        val folder = DriveLink.of(team, DriveRow.Folder("Clientes/Ana & Bia's"), DriveScope.PERSONAL, "me", fileLinks = true)
        assertEquals("""browse:link:["personal","me","Clientes/Ana & Bia's",null]""", folder.filter)
        assertEquals("https://web.mexerica.app/teams/$team/drive/browse%3Alink%3A%5B%22personal%22%2C%22me%22%2C%22" +
            "Clientes%2FAna%20%26%20Bia's%22%2Cnull%5D", folder.url)
        assertEquals(folder, DriveLink.parse(folder.url))
        assertEquals(DriveDestination.Folder(DriveScope.PERSONAL, "Clientes/Ana & Bia's"), folder.destination("me"))
        val byId = DriveLink.of(team, file("f1"), DriveScope.TEAM, "me", fileLinks = true)
        assertEquals(DriveDestination.File(DriveScope.TEAM, null, "f1"), DriveLink.parse(byId.url)?.destination("me"))
        val inFolder = DriveLink.of(team, file("f1"), DriveScope.TEAM, "me", fileLinks = false)
        assertEquals(DriveDestination.File(DriveScope.TEAM, "", "f1"), inFolder.destination("me"))
        val document = DriveLink.of(team, document("d1"), DriveScope.PERSONAL, "me", fileLinks = true)
        assertEquals(DriveDestination.Document("d1"), DriveLink.parse(document.url)?.destination("me"))
        assertEquals(document, DriveLink.parseIncoming("mexerica://open?url=" + java.net.URLEncoder.encode(document.url, "UTF-8")))
    }

    @Test fun aLinkFromElsewhereOrToAScreenThePhoneLacksLeadsNowhere() {
        val url = DriveLink(team, "browse:d1").url
        listOf(url.replace("https", "http"), url.replace("web.mexerica.app", "web.mexerica.app.example"),
            url.replace("web.mexerica.app", "a@web.mexerica.app"), "$url?x=1", "$url#x", url.replace(team, "t1"), "$url/extra",
        ).forEach { assertNull(it, DriveLink.parse(it)) }
        listOf("""browse:link:["personal","bia","a",null]""", """browse:link:["group","g1","a",null]""",
            """browse:link:["bot","b1","a",null]""", """browse:link:["team","","",null]""", """browse:link:["team","",null,"a/b"]""",
            "browse:folder:a", "browse:", "browse:link:{}",
        ).forEach { assertNull(it, DriveLink(team, it).destination("me")) }
    }
}
