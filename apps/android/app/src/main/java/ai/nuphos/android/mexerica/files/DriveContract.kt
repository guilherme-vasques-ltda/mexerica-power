package ai.nuphos.android.mexerica.files

import ai.nuphos.android.R
import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.io.IOException
import java.text.Normalizer

/** The two Drives of a team on the phone (MEP-1833). */
enum class DriveScope(val id: String) { PERSONAL("personal"), TEAM("team") }

private const val MAX_TITLE = 160
private const val MAX_CONTENT = 250_000

/** A document as the Drive lists it. */
data class DriveEntry(
    val id: String,
    val title: String,
    val folder: String,
    val scope: String,
    val ownerId: String,
    val version: Long,
    val updatedAt: String,
    val archived: Boolean,
    val canEdit: Boolean,
    val canManage: Boolean,
) {
    /** A document someone shared sits in its owner's folders, which are not this person's. */
    fun sharedWith(userId: String) = scope == DriveScope.PERSONAL.id && ownerId != userId

    companion object {
        fun parseList(body: String?): List<DriveEntry> =
            (parsed(body) as? JsonArray ?: throw IOException("drive: unreadable documents")).mapNotNull(::entryOf)
    }
}

/** An open document; [sequence] is what archiving and restoring answer to. */
data class DriveDocument(val entry: DriveEntry, val content: String, val template: Boolean, val sequence: Long?) {
    companion object {
        fun parse(body: String?): DriveDocument {
            val o = parsed(body) as? JsonObject
            val entry = o?.let(::entryOf)
            val content = o?.get("content").text()
            if (entry == null || content == null) throw IOException("drive: unreadable document")
            return DriveDocument(entry, content, o.isTrue("template"), o["sequence"].number())
        }
    }
}

/** A computer of the person's that can keep their documents. */
data class DriveHost(val id: String, val label: String, val state: String) {
    companion object {
        fun parseList(body: String?): List<DriveHost> = ((parsed(body) as? JsonObject)?.get("hosts") as? JsonArray).orEmpty().mapNotNull { raw ->
            val o = raw as? JsonObject ?: return@mapNotNull null
            DriveHost(o["id"].text() ?: return@mapNotNull null, o["label"].text() ?: return@mapNotNull null, o["state"].text().orEmpty())
        }
    }
}

/** What an open place of the Drive shows. */
data class DriveRows(val folders: List<String>, val documents: List<DriveEntry>, val files: List<StoredFile>)

/** The folders right inside [folder] that [paths] go through. */
fun foldersIn(paths: List<String>, folder: String): List<String> {
    val prefix = if (folder.isEmpty()) "" else "$folder/"
    return paths.filter { it.length > prefix.length && it.startsWith(prefix) }.map { it.removePrefix(prefix).substringBefore('/') }.distinct()
}

/** The same rows the computer shows: a folder exists when a file, a document or a person made it. */
fun driveRows(documents: List<DriveEntry>, listing: FileListing?, scope: DriveScope, folder: String, archived: Boolean): DriveRows {
    val here = documents.filter { it.scope == scope.id && it.archived == archived }
    return DriveRows(
        (listing?.folders.orEmpty() + foldersIn(here.map { it.folder }, folder)).distinct().sortedWith(String.CASE_INSENSITIVE_ORDER),
        here.filter { it.folder == folder }.sortedByDescending { it.updatedAt },
        listing?.files.orEmpty(),
    )
}

/** A document's title is free text, unlike a file's name. */
fun validTitle(typed: String): String? = Normalizer.normalize(typed.trim(), Normalizer.Form.NFC).takeIf { it.length in 1..MAX_TITLE }
fun validContent(content: String): Boolean = content.length <= MAX_CONTENT && '\u0000' !in content

internal fun drivePath(context: Context, folder: String): String =
    if (folder.isEmpty()) context.getString(R.string.mexerica_drive_title) else folder.replace("/", " / ")

private fun BotStorageApi.path(id: String? = null) = BotStoragePaths.documents(teamId ?: throw IOException("drive: no team"), id)

internal suspend fun BotStorageApi.documents() = DriveEntry.parseList(send("GET", path()))
internal suspend fun BotStorageApi.document(id: String) = DriveDocument.parse(send("GET", path(id)))
internal suspend fun BotStorageApi.documentHosts() =
    DriveHost.parseList(send("GET", BotStoragePaths.documentHosts(teamId ?: throw IOException("drive: no team"))))

/** An empty document in [folder]; [host] is the computer the person chose to keep it, when the server asked. */
internal suspend fun BotStorageApi.createDocument(folder: String, title: String, host: String? = null) =
    DriveDocument.parse(send("POST", path(), buildJsonObject {
        put("scope", (drive ?: throw IOException("drive: no place")).id)
        put("title", title)
        put("content", "")
        put("folder", folder)
        put("template", false)
        host?.let { put("host", it) }
    }.toString()))

/** Saves over [document] as it was read; a newer version on the server is refused, never overwritten. */
internal suspend fun BotStorageApi.editDocument(
    document: DriveDocument, title: String = document.entry.title, content: String = document.content, folder: String = document.entry.folder,
) {
    send("PATCH", path(document.entry.id), buildJsonObject {
        put("version", document.entry.version)
        putJsonObject("change") {
            put("action", "edit")
            put("title", title)
            put("content", content)
            put("folder", folder)
            put("template", document.template)
        }
    }.toString())
}

/** Renames or moves a document, keeping what is written in it. */
internal suspend fun BotStorageApi.changeDocument(id: String, title: String? = null, folder: String? = null) {
    val now = document(id)
    editDocument(now, title = title ?: now.entry.title, folder = folder ?: now.entry.folder)
}

internal suspend fun BotStorageApi.setArchived(id: String, archived: Boolean) {
    val now = document(id)
    val sequence = now.sequence ?: throw IOException("drive: unavailable document")
    send("PATCH", path(id), buildJsonObject {
        put("version", now.entry.version)
        putJsonObject("change") {
            put("action", if (archived) "archive" else "restore")
            put("expectedSequence", sequence)
        }
    }.toString())
}

private fun parsed(body: String?): JsonElement? = body?.let { runCatching { Json.parseToJsonElement(it) }.getOrNull() }
private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonElement?.number(): Long? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull
private fun JsonObject.isTrue(key: String) = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true

private fun entryOf(raw: JsonElement): DriveEntry? {
    val o = raw as? JsonObject ?: return null
    return DriveEntry(
        id = o["id"].text() ?: return null,
        title = o["title"].text() ?: return null,
        folder = o["folder"].text() ?: return null,
        scope = o["scope"].text() ?: return null,
        ownerId = o["ownerId"].text() ?: return null,
        version = o["version"].number() ?: return null,
        updatedAt = o["updatedAt"].text() ?: return null,
        archived = o.isTrue("archived"),
        canEdit = o.isTrue("canEdit"),
        canManage = o.isTrue("canManage"),
    )
}
