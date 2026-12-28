package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import ai.nuphos.android.data.NuphosWeb
import ai.nuphos.android.session.openedUrl
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder

private const val BROWSE = "browse:"
private const val LINK = "browse:link:"
private val ID = Regex("[A-Za-z0-9_-]{1,128}")
private val PATH = Regex("/teams/([a-fA-F0-9]{24})/drive/([^/]+)/?")

/** Where a Drive link leads on the phone. */
sealed interface DriveDestination {
    data class Document(val id: String) : DriveDestination
    data class Folder(val scope: DriveScope, val folder: String) : DriveDestination
    /** [folder] is null when the server finds the file by id. */
    data class File(val scope: DriveScope, val folder: String?, val id: String) : DriveDestination
}

/** The internal link of the Desktop: a destination only, never a permission. */
data class DriveLink(val teamId: String, val filter: String) {
    val url get() = "${NuphosWeb.SITE_URL}/teams/$teamId/drive/${encode(filter)}"

    /** Null when the phone has no screen for it: another person's Drive, a group's or a Bot's, or nonsense. */
    fun destination(userId: String): DriveDestination? {
        if (!filter.startsWith(LINK)) {
            return filter.removePrefix(BROWSE).takeIf { filter.startsWith(BROWSE) && ID.matches(it) }?.let(DriveDestination::Document)
        }
        val fields = runCatching { Json.parseToJsonElement(filter.removePrefix(LINK)) }.getOrNull() as? JsonArray ?: return null
        if (fields.size != 4) return null
        fun text(i: Int) = (fields[i] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val scope = when {
            text(0) == "personal" && text(1) == userId -> DriveScope.PERSONAL
            text(0) == "team" && text(1) == "" -> DriveScope.TEAM
            else -> return null
        }
        val folder = text(2)
        if (fields[2] != JsonNull && (folder == null || folder.length > 1024)) return null
        if (fields[3] == JsonNull) return folder?.takeIf { it.isNotEmpty() }?.let { DriveDestination.Folder(scope, it) }
        val id = text(3)?.takeIf(ID::matches) ?: return null
        return DriveDestination.File(scope, folder, id)
    }

    companion object {
        /** The link "Copy link" gives for [row]; [fileLinks] is whether the server finds a file by its id. */
        internal fun of(teamId: String, row: DriveRow, scope: DriveScope, userId: String, fileLinks: Boolean): DriveLink {
            if (row is DriveRow.Document) return DriveLink(teamId, BROWSE + row.entry.id)
            val path = when (row) {
                is DriveRow.File -> row.file.folder.takeIf { !fileLinks }
                else -> (row as DriveRow.Folder).path
            }
            val fields = JsonArray(listOf(
                JsonPrimitive(scope.id),
                JsonPrimitive(if (scope == DriveScope.PERSONAL) userId else ""),
                JsonPrimitive(path),
                JsonPrimitive((row as? DriveRow.File)?.file?.id),
            ))
            return DriveLink(teamId, LINK + fields.toString())
        }

        fun parse(value: String): DriveLink? = runCatching {
            val uri = URI(value)
            if (uri.scheme != "https" || uri.rawAuthority != URI(NuphosWeb.SITE_URL).rawAuthority ||
                uri.rawQuery != null || uri.rawFragment != null) return null
            val match = PATH.matchEntire(uri.rawPath ?: return null) ?: return null
            val filter = URLDecoder.decode(match.groupValues[2].replace("+", "%2B"), "UTF-8")
            DriveLink(match.groupValues[1], filter).takeIf { filter.startsWith(BROWSE) }
        }.getOrNull()

        /** The link as it arrives from outside: itself, or inside the site's "open in the app" address. */
        fun parseIncoming(value: String): DriveLink? = parse(value) ?: openedUrl(value)?.let(::parse)
    }
}

/** encodeURIComponent, which URLEncoder is not quite. */
private fun encode(text: String) = URLEncoder.encode(text, "UTF-8")
    .replace("+", "%20").replace("%21", "!").replace("%27", "'").replace("%28", "(").replace("%29", ")").replace("%7E", "~")

/** The link waiting to be shown; a newer tap replaces it. */
class PendingDriveLink {
    private val mutable = MutableStateFlow<DriveLink?>(null)
    val value = mutable.asStateFlow()
    fun offer(link: DriveLink) { mutable.value = link }
    fun clear() { mutable.value = null }
    fun restore(url: String?) {
        if (mutable.value == null) url?.let(DriveLink::parse)?.let(::offer)
    }
}

internal fun copyDriveLink(context: Context, link: DriveLink) {
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Mexerica Drive", link.url))
    Toast.makeText(context, R.string.mexerica_drive_link_copied, Toast.LENGTH_SHORT).show()
}
