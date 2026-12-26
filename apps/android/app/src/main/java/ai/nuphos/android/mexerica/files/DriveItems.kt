package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import java.math.BigInteger
import java.text.Collator
import java.util.Locale

/** One thing in an open folder of a Drive. */
internal sealed interface DriveRow {
    val key: String
    val name: String
    val modified: String? get() = null
    val bytes: Long? get() = null

    data class Folder(val path: String) : DriveRow {
        override val key get() = "dir:$path"
        override val name get() = nameOf(path)
    }

    data class Document(val entry: DriveEntry) : DriveRow {
        override val key get() = "doc:${entry.id}"
        override val name get() = entry.title
        override val modified get() = entry.updatedAt
    }

    data class File(val file: StoredFile) : DriveRow {
        override val key get() = "file:${file.id}"
        override val name get() = file.name
        override val modified get() = file.updatedAt
        override val bytes get() = file.size
    }
}

internal enum class DriveOrder(val label: Int, val column: Int) {
    NAME(R.string.mexerica_drive_sort_name_az, R.string.mexerica_drive_name),
    REVERSE(R.string.mexerica_drive_sort_name_za, R.string.mexerica_drive_name),
    MODIFIED(R.string.mexerica_drive_last_modified, R.string.mexerica_drive_last_modified),
    SIZE(R.string.mexerica_drive_size, R.string.mexerica_drive_size),
}

/** Date and size are offered only when something on screen has one. */
internal fun offeredOrders(rows: List<DriveRow>): List<DriveOrder> = DriveOrder.entries.filter { order ->
    when (order) {
        DriveOrder.MODIFIED -> rows.any { it.modified != null }
        DriveOrder.SIZE -> rows.any { it.bytes != null }
        else -> true
    }
}

private val pieces = Regex("\\d+|\\D+")

/** "Aula 2" before "Aula 10", without telling capitals or accents apart. */
internal fun nameOrder(locale: Locale = Locale.getDefault()): Comparator<String> {
    val collator = Collator.getInstance(locale).apply { strength = Collator.PRIMARY }
    return Comparator { a, b ->
        val left = pieces.findAll(a).map { it.value }.toList()
        val right = pieces.findAll(b).map { it.value }.toList()
        for (i in 0 until minOf(left.size, right.size)) {
            val (x, y) = left[i] to right[i]
            val result = if (x.first().isDigit() && y.first().isDigit()) BigInteger(x).compareTo(BigInteger(y)) else collator.compare(x, y)
            if (result != 0) return@Comparator result
        }
        left.size - right.size
    }
}

/** Folders stay ahead; what has no date or size goes last, by name. */
internal fun sortRows(rows: List<DriveRow>, order: DriveOrder, locale: Locale = Locale.getDefault()): List<DriveRow> {
    val names = nameOrder(locale)
    val byName = Comparator<DriveRow> { a, b -> names.compare(a.name, b.name) }
    val chosen = when (order) {
        DriveOrder.NAME -> byName
        DriveOrder.REVERSE -> byName.reversed()
        DriveOrder.MODIFIED -> Comparator<DriveRow> { a, b -> (b.modified ?: "").compareTo(a.modified ?: "") }.then(byName)
        DriveOrder.SIZE -> Comparator<DriveRow> { a, b -> (b.bytes ?: -1).compareTo(a.bytes ?: -1) }.then(byName)
    }
    val (folders, items) = rows.partition { it is DriveRow.Folder }
    return folders.sortedWith(chosen) + items.sortedWith(chosen)
}

/** The rows of the open [folder]; the names of [DriveRows.folders] are its direct ones. */
internal fun DriveRows.all(folder: String): List<DriveRow> = folders.map { DriveRow.Folder(pathIn(folder, it)) } +
    documents.map { DriveRow.Document(it) } + files.map { DriveRow.File(it) }
