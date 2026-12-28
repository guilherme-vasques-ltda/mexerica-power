package ai.nuphos.android.mexerica.files

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.InsertDriveFile
import androidx.compose.material.icons.automirrored.outlined.TextSnippet
import androidx.compose.material.icons.outlined.AudioFile
import androidx.compose.material.icons.outlined.Code
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material.icons.outlined.VideoFile
import androidx.compose.ui.graphics.vector.ImageVector
import java.text.Normalizer

/** The types the Desktop draws apart. */
internal enum class FileKind(val icon: ImageVector) {
    IMAGE(Icons.Outlined.Image),
    VIDEO(Icons.Outlined.VideoFile),
    AUDIO(Icons.Outlined.AudioFile),
    ARCHIVE(Icons.Outlined.FolderZip),
    PDF(Icons.Outlined.PictureAsPdf),
    SHEET(Icons.Outlined.TableChart),
    TEXT(Icons.AutoMirrored.Outlined.TextSnippet),
    CODE(Icons.Outlined.Code),
    OTHER(Icons.AutoMirrored.Outlined.InsertDriveFile),
}

internal fun extensionOf(name: String): String = name.lastIndexOf('.').let { if (it > 0) name.substring(it + 1).lowercase() else "" }

private val byExtension = mapOf(
    FileKind.IMAGE to "png svg jpg jpeg webp gif heic avif",
    FileKind.VIDEO to "mp4 mov webm mkv",
    FileKind.AUDIO to "mp3 m4a wav ogg flac",
    FileKind.ARCHIVE to "zip tar gz tgz 7z rar",
    FileKind.PDF to "pdf",
    FileKind.SHEET to "xlsx xls csv tsv numbers",
    FileKind.TEXT to "md txt doc docx rtf",
    FileKind.CODE to "ts tsx js jsx py go rs sh json yaml yml toml sql html css",
).flatMap { (kind, extensions) -> extensions.split(' ').map { it to kind } }.toMap()

internal fun fileKind(name: String, contentType: String?): FileKind = when {
    contentType?.startsWith("image/") == true -> FileKind.IMAGE
    contentType?.startsWith("video/") == true -> FileKind.VIDEO
    contentType?.startsWith("audio/") == true -> FileKind.AUDIO
    else -> byExtension[extensionOf(name)] ?: FileKind.OTHER
}

internal val documentIcon = Icons.Outlined.Description

/** In the order of [INITIAL_FOLDERS]. */
private val folderSymbols = listOf(
    Icons.Outlined.Description, Icons.Outlined.TableChart, Icons.Outlined.Image,
    Icons.Outlined.PlayArrow, Icons.Outlined.Inbox, Icons.Outlined.Inventory2,
)

private fun plain(name: String) = Normalizer.normalize(name, Normalizer.Form.NFC).lowercase()

private val symbolByName: Map<String, ImageVector> =
    INITIAL_FOLDERS.flatMap { names -> names.mapIndexed { i, name -> plain(name) to folderSymbols[i] } }.toMap()

/** The symbol of a first folder, in any of the languages, at the top of a Drive only. */
internal fun folderSymbol(path: String): ImageVector? = if ('/' in path) null else symbolByName[plain(path)]
