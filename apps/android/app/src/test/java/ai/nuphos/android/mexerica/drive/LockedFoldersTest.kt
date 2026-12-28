package ai.nuphos.android.mexerica.drive

import ai.nuphos.android.mexerica.files.FileListing
import ai.nuphos.android.mexerica.files.INITIAL_FOLDERS
import ai.nuphos.android.mexerica.files.isLockedFolder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The folders the server refuses to rename, move or delete. */
class LockedFoldersTest {
    @Test fun theNamesAreTheServersNames() {
        val shared = Json.parseToJsonElement(File("../../../packages/personal-areas/src/drive-folders.json").readText()).jsonObject
        assertEquals(21, INITIAL_FOLDERS.size)
        assertEquals(shared.values.map { list -> list.jsonArray.map { it.jsonPrimitive.content } }, INITIAL_FOLDERS)
    }

    @Test fun everyFolderOfABotIsLocked() {
        assertTrue(isLockedFolder(botSpace = true, "gerados/a", "Novos", locked = null))
        assertTrue(isLockedFolder(botSpace = true, "gerados", "artifacts", locked = emptyList()))
    }

    @Test fun theServerSaysWhichFoldersOfTheTopAreLocked() {
        val listing = FileListing.parse("""{"files":[],"folders":[],"canWrite":true,"lockedFolders":["Entregas"]}""")
        assertTrue(isLockedFolder(botSpace = false, "", "Entregas", listing.lockedFolders))
        assertFalse(isLockedFolder(botSpace = false, "", "Documentos", listing.lockedFolders))
        assertFalse(isLockedFolder(botSpace = false, "Clientes", "Entregas", listing.lockedFolders))
    }

    @Test fun anOlderServerLocksTheFirstNamesInAnyLanguageAtTheTop() {
        assertNull(FileListing.parse("""{"files":[],"folders":[],"canWrite":true}""").lockedFolders)
        listOf("Documents", "Entregas", "成果物").forEach { assertTrue(it, isLockedFolder(botSpace = false, "", it, null)) }
        assertFalse(isLockedFolder(botSpace = false, "", "Clientes", null))
        assertFalse(isLockedFolder(botSpace = false, "Clientes", "Documents", null))
    }
}
