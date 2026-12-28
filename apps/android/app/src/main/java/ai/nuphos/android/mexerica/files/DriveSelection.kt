package ai.nuphos.android.mexerica.files

import kotlinx.coroutines.CancellationException

/**
 * How [row] would move, or null when it cannot be selected: a document this person edits and nobody shared with
 * them, a file that is ready where they write, a folder that is not locked where folders can change.
 */
internal fun selectableMove(row: DriveRow, userId: String, canWrite: Boolean, holdsFolders: Boolean, locked: Boolean): FolderAsk? = when (row) {
    is DriveRow.Folder -> FolderAsk.MoveFolder(row.path).takeIf { holdsFolders && !locked }
    is DriveRow.Document -> FolderAsk.MoveDocument(row.entry)
        .takeIf { row.entry.canEdit && !row.entry.archived && !row.entry.sharedWith(userId) }
    is DriveRow.File -> FolderAsk.MoveFile(row.file).takeIf { canWrite && row.file.ready }
}

/** Moves one by one; a refusal does not stop the others. Returns what stayed, with why. */
internal suspend fun <T> moveEach(items: List<T>, move: suspend (T) -> Unit): List<Pair<T, Throwable>> = items.mapNotNull { item ->
    try {
        move(item)
        null
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (failure: Exception) {
        item to failure
    }
}

/** Up to three names, then how many more. */
internal fun notMovedNames(names: List<String>, more: (Int) -> String): String =
    names.take(3).joinToString(", ") + if (names.size > 3) " " + more(names.size - 3) else ""
