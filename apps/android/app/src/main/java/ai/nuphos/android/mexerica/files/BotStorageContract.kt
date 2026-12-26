package ai.nuphos.android.mexerica.files

import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.net.URLEncoder

/**
 * What the server offers for a Bot's files (MEP-180), from `GET /agent/mexerica-storage/capabilities`.
 * Each key counts only when exactly true: an old server answers 404 or {} and nothing is shown.
 */
data class StorageCapabilities(
    val botStorage: Boolean,
    val shared: Boolean,
    val quota: Boolean,
    /** Moving the person's files to where new files go now (S6): only with a bucket of one's own on offer. */
    val move: Boolean = false,
    /** A copy of the Bot and an export of its conversations (S10). */
    val backup: Boolean = false,
    /** Files that may live on the person's own computer (S11). */
    val device: Boolean = false,
    /** Connecting a bucket of the person's own (MEP-1270). */
    val s3: Boolean = false,
    /** Folders made, renamed and deleted on their own (MEP-1805). */
    val folders: Boolean = false,
    /** The personal and team Drive, with its documents (MEP-1833). */
    val drive: Boolean = false,
    /** The person may keep the pages their Bots make online (MEP-2205). */
    val pages: Boolean = false,
    /** The server builds the file of a page, so the phone may publish and update one (MEP-2213). */
    val pagesPublish: Boolean = false,
) {
    companion object {
        val NONE = StorageCapabilities(botStorage = false, shared = false, quota = false)

        fun parse(body: String?): StorageCapabilities {
            val root = body?.let(::objectOf) ?: return NONE
            if (!root.isTrue("botStorage")) return NONE
            return StorageCapabilities(true, root.isTrue("botStorageShared"), root.isTrue("botStorageQuota"),
                move = root.isTrue("botStorageS3") && root.isTrue("botStorageMove"),
                backup = root.isTrue("botStorageBackup"),
                device = root.isTrue("botStorageDevice"),
                s3 = root.isTrue("botStorageS3"),
                folders = root.isTrue("driveFolders"),
                drive = root.isTrue("botStorageShared") && root.isTrue("botStorageDocuments"),
                pages = root.isTrue("botPages"),
                pagesPublish = root.isTrue("botPages") && root.isTrue("botPagesAssemble"))
        }
    }
}

/** The six folders every Bot has, in the order the Desktop shows them. */
val BOT_FOLDERS = listOf("recebidos", "gerados", "whatsapp", "conversas", "backups", "exportacoes")

data class StoredFile(
    val id: String,
    val folder: String,
    val name: String,
    val size: Long,
    val ready: Boolean,
    val createdAt: String,
    val purgeAfter: String? = null,
    val contentType: String? = null,
    val updatedAt: String? = null,
)

/** Keeps the file being saved across the activity's recreation while the system's picker is open. */
val StoredFileSaver: Saver<StoredFile?, Any> = listSaver(
    save = { file -> file?.run { listOf(id, folder, name, size, ready, createdAt, purgeAfter, contentType, updatedAt) } ?: emptyList() },
    restore = { saved ->
        if (saved.size != 9) null
        else StoredFile(saved[0] as String, saved[1] as String, saved[2] as String, saved[3] as Long, saved[4] as Boolean,
            saved[5] as String, saved[6] as String?, saved[7] as String?, saved[8] as String?)
    },
)

/**
 * What to do with the document the picker made: save the pending file into it, or, with no download to recover, discard
 * it once, so no empty document is left behind. No document, nothing to do.
 */
fun <T : Any> onPicked(pending: StoredFile?, document: T?, save: (StoredFile, T) -> Unit, discard: (T) -> Unit) {
    if (document == null) return
    if (pending == null) runCatching { discard(document) } else save(pending, document)
}

data class FileListing(
    val files: List<StoredFile>,
    val folders: List<String>,
    val canWrite: Boolean,
    /** Sent with the top of a space; null from an older server. */
    val lockedFolders: List<String>? = null,
    /** A link to a file may leave its folder out: the server finds it by id. */
    val fileLinks: Boolean = false,
) {
    /** The files shown in the trash when the person is asked, frozen: only these are deleted. */
    fun trashSnapshot() = TrashSnapshot(files.map { it.id }, files.sumOf { it.size })

    companion object {
        val EMPTY = FileListing(emptyList(), emptyList(), false)

        fun parse(body: String?): FileListing {
            val root = body?.let(::objectOf) ?: return EMPTY
            return FileListing(
                (root["files"] as? JsonArray).orEmpty().mapNotNull(::fileOf),
                (root["folders"] as? JsonArray).orEmpty().mapNotNull { it.text() },
                root.isTrue("canWrite"),
                (root["lockedFolders"] as? JsonArray)?.mapNotNull { it.text() },
                root.isTrue("fileLinks"),
            )
        }
    }
}

data class UsageCount(val bytes: Long, val files: Long)

data class SpaceUsage(val bytes: Long, val folders: Map<String, UsageCount>, val trash: UsageCount) {
    /** The folders and the trash, biggest first: what takes up the most of the Bot's space. */
    fun biggest(): List<Pair<String?, Long>> =
        (BOT_FOLDERS.map { it to (folders[it]?.bytes ?: 0L) } + (null to trash.bytes))
            .filter { it.second > 0 }
            .sortedByDescending { it.second }

    companion object {
        fun parse(body: String?): SpaceUsage {
            val root = body?.let(::objectOf) ?: return SpaceUsage(0, emptyMap(), UsageCount(0, 0))
            val folders = (root["folders"] as? JsonObject).orEmpty().mapValues { countOf(it.value) }
            return SpaceUsage(root["bytes"].count() ?: 0, folders, countOf(root["trash"]))
        }
    }
}

data class DeletionRequest(
    val id: String,
    val fileIds: List<String>,
    val bytes: Long,
    val reason: String,
    /** The person already said yes and the deletion stopped half way: it can only be resumed. */
    val confirmed: Boolean,
) {
    /** The files named that the person can see in her own Bot's space; the rest are only counted. */
    fun filesIn(known: List<StoredFile>): Pair<List<StoredFile>, Int> {
        val byId = known.associateBy { it.id }
        val found = fileIds.mapNotNull { byId[it] }
        return found to (fileIds.size - found.size)
    }

    companion object {
        fun parseList(body: String?): List<DeletionRequest> {
            val list = body?.let(::objectOf)?.get("deletions") as? JsonArray ?: return emptyList()
            return list.mapNotNull { item ->
                val o = item as? JsonObject ?: return@mapNotNull null
                val id = o["id"].text() ?: return@mapNotNull null
                val ids = o["fileIds"] as? JsonArray ?: return@mapNotNull null
                val bytes = o["bytes"].count() ?: return@mapNotNull null
                if (o["createdAt"].text() == null || o["expiresAt"].text() == null) return@mapNotNull null
                DeletionRequest(id, ids.mapNotNull { it.text() }, bytes, o["reason"].text().orEmpty(), o.isTrue("confirmed"))
            }
        }
    }
}

/** The person's quota. A null limit is no limit; a zero limit is a real one, with no space at all. */
data class StorageQuota(val bytes: Long, val limitBytes: Long?, val freeBytes: Long?) {
    enum class Level { OK, NEAR, FULL }

    /** How full it is: near from 90%, full when nothing is left; null without a limit. */
    fun meter(): Pair<Int, Level>? {
        val limit = limitBytes ?: return null
        if (limit == 0L) return 100 to Level.FULL
        val percent = minOf(100L, Math.round(bytes.toDouble() / limit * 100)).toInt()
        val level = when {
            (freeBytes ?: 0) <= 0 -> Level.FULL
            percent >= 90 -> Level.NEAR
            else -> Level.OK
        }
        return percent to level
    }

    companion object {
        fun parse(body: String?): StorageQuota? {
            val root = body?.let(::objectOf) ?: return null
            val bytes = root["bytes"].count() ?: return null
            val limit = root["limitBytes"].count()
            val free = if (limit == null) null else root["freeBytes"].count() ?: maxOf(0, limit - bytes)
            return StorageQuota(bytes, limit, free)
        }
    }
}

/** The routes of one Bot's space, with its team as a query. Ids are checked before they go in a path. */
object BotStoragePaths {
    private val ID = Regex("^[\\w-]{1,128}$")

    fun safeId(value: String): String = value.also { require(ID.matches(it)) { "Invalid id" } }

    private fun query(values: List<Pair<String, String?>>): String = values.filter { it.second != null }
        .joinToString("&") { "${it.first}=${URLEncoder.encode(it.second, "UTF-8")}" }
        .let { if (it.isEmpty()) "" else "?$it" }

    fun at(bot: String, teamId: String?, rest: String, vararg extra: Pair<String, String?>): String =
        "/agent/bots/${safeId(bot)}/mexerica-storage/$rest" + query(extra.toList() + ("teamId" to teamId))

    /** The same routes for the person's own Drive in a team, or the team's (MEP-1833). */
    fun drive(teamId: String, personal: Boolean, rest: String, vararg extra: Pair<String, String?>): String =
        "/agent/teams/${safeId(teamId)}/${if (personal) "personal/" else ""}mexerica-storage/$rest" + query(extra.toList())

    fun documents(teamId: String, id: String? = null) =
        "/agent/teams/${safeId(teamId)}/drive/documents" + (id?.let { "/" + safeId(it) } ?: "")

    fun documentHosts(teamId: String) = "/agent/teams/${safeId(teamId)}/drive/hosts"

    fun file(fileId: String) = "files/${safeId(fileId)}"
    fun deletion(requestId: String) = "deletions/${safeId(requestId)}"

    /** The person's own routes in a team: where new files go and the moves of the old ones (S6). */
    fun team(teamId: String, rest: String) = "/agent/teams/${safeId(teamId)}/mexerica-storage/$rest"
    fun move(moveId: String) = "moves/${safeId(moveId)}"

    const val CAPABILITIES = "/agent/mexerica-storage/capabilities"
    const val QUOTA = "/agent/mexerica-storage/usage"
}

/**
 * The link a file's bytes may be fetched from, or null. Only this app's own server: the same
 * scheme, host and port as the configured API, under its path, at
 * `/mexerica-storage/objects/<ticket>`, with no credentials, query or fragment. Anything else is refused.
 */
fun downloadUrl(body: String?, server: String): String? = objectUrl(body?.let(::objectOf)?.get("url").text(), server)

/** A link to a file's bytes on this app's own server, with the same checks as [downloadUrl], or null. */
fun objectUrl(link: String?, server: String): String? {
    if (link == null) return null
    if (link.any { it == '?' || it == '#' || it == '\\' || it.isWhitespace() }) return null
    val url = link.toHttpUrlOrNull() ?: return null
    val base = server.toHttpUrlOrNull() ?: return null
    if (url.scheme != base.scheme || url.host != base.host || url.port != base.port) return null
    if (url.username.isNotEmpty() || url.password.isNotEmpty()) return null
    val prefix = base.encodedPath.removeSuffix("/")
    val path = url.encodedPath
    if (!path.startsWith("$prefix/mexerica-storage/objects/")) return null
    val ticket = path.removePrefix("$prefix/mexerica-storage/objects/")
    if (!TICKET.matches(ticket) || ticket.all { it == '.' }) return null
    return url.toString()
}

private val TICKET = Regex("^[A-Za-z0-9_.-]+$")

private fun objectOf(body: String): JsonObject? = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
private fun JsonObject.isTrue(key: String) = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonElement?.count(): Long? {
    val value = (this as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null
    return if (value.isFinite() && value >= 0 && value <= Long.MAX_VALUE) value.toLong() else null
}
private fun countOf(raw: JsonElement?): UsageCount {
    val o = raw as? JsonObject
    return UsageCount(o?.get("bytes").count() ?: 0, o?.get("files").count() ?: 0)
}

private fun fileOf(raw: JsonElement): StoredFile? {
    val o = raw as? JsonObject ?: return null
    val id = o["id"].text() ?: return null
    val folder = o["folder"].text() ?: return null
    val name = o["name"].text() ?: return null
    val size = o["size"].count() ?: return null
    val created = o["createdAt"].text() ?: return null
    return StoredFile(id, folder, name, size, o["state"].text() == "ready", created, o["purgeAfter"].text(),
        o["contentType"].text(), o["updatedAt"].text())
}

/** The trash the person agreed to empty: these ids and nothing that arrived after. */
data class TrashSnapshot(val fileIds: List<String>, val bytes: Long)
