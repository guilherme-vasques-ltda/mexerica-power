package ai.nuphos.android.mexerica.files

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * Where a person's new files go in a team (MEP-180 S6): their own bucket, or null for none. The server never sends a
 * key back, only the last characters of its id.
 */
data class StorageConnection(
    val bucket: String,
    val service: String,
    val state: String,
    val region: String? = null,
    val endpoint: String? = null,
    val keyTail: String? = null,
) {
    /** The keys stopped working and the person has to type them again. */
    val needsReconnect: Boolean get() = state == "reconnect"

    companion object {
        fun parse(body: String?): StorageConnection? {
            val o = body?.let(::jsonObject)?.get("connection") as? JsonObject ?: return null
            val bucket = o["bucket"].string() ?: return null
            if (o["id"].string() == null) return null
            return StorageConnection(bucket, o["service"].string().orEmpty(), o["state"].string().orEmpty(),
                o["region"].string(), o["endpoint"].string(), o["accessKeyIdTail"].string())
        }
    }
}

/** Where a move sends the files. A place this app does not know reads as [Kind.OTHER] and is shown as the server's. */
data class MovePlace(val kind: Kind, val bucket: String? = null) {
    enum class Kind { BUCKET, DEVICE, SERVER, OTHER }

    companion object {
        fun of(raw: JsonElement?): MovePlace {
            val o = raw as? JsonObject ?: return MovePlace(Kind.OTHER)
            return when (o["provider"].string()) {
                "s3" -> MovePlace(Kind.BUCKET, o["bucket"].string())
                "device" -> MovePlace(Kind.DEVICE)
                "local" -> MovePlace(Kind.SERVER)
                else -> MovePlace(Kind.OTHER)
            }
        }
    }
}

data class MoveFailure(val name: String?, val reason: String, val retrying: Boolean)

/**
 * One move of a person's files and its progress, from the server's `publicMove`. The old copies go only after the
 * person's explicit yes, which the server takes once the copying stopped ([canConfirm]); a copying move can be stopped.
 */
data class StorageMove(
    val id: String,
    val state: State,
    val to: MovePlace,
    val counts: Map<String, Long>,
    val oldCopies: Long,
    val failures: List<MoveFailure>,
    val destinationChanged: Boolean,
) {
    enum class State { COPYING, COPIED, CANCELLED, CLEANING, DONE, UNKNOWN }

    val total: Long get() = counts.values.sum()
    /** Files whose copy is settled one way or the other. */
    val settled: Long get() = SETTLED.sumOf { counts[it] ?: 0L }
    val canCancel: Boolean get() = state == State.COPYING
    val canConfirm: Boolean get() = (state == State.COPIED || state == State.CANCELLED) && oldCopies > 0
    /** A move still taking a step of the person's: the screen keeps asking for its progress. */
    val running: Boolean get() = state == State.COPYING || state == State.CLEANING

    companion object {
        private val SETTLED = listOf("moved", "removed", "failed", "skipped")

        fun parse(body: String?): StorageMove? = body?.let(::jsonObject)?.get("move")?.let(::moveOf)

        fun parseList(body: String?): List<StorageMove> =
            (body?.let(::jsonObject)?.get("moves") as? JsonArray).orEmpty().mapNotNull(::moveOf)

        private fun moveOf(raw: JsonElement): StorageMove? {
            val o = raw as? JsonObject ?: return null
            val id = o["id"].string() ?: return null
            val state = when (o["state"].string() ?: return null) {
                "copying" -> State.COPYING
                "copied" -> State.COPIED
                "cancelled" -> State.CANCELLED
                "cleaning" -> State.CLEANING
                "done" -> State.DONE
                else -> State.UNKNOWN
            }
            val counts = (o["files"] as? JsonObject).orEmpty()
                .mapNotNull { (key, value) -> (value as? JsonObject)?.get("files").number()?.let { key to it } }.toMap()
            val failures = (o["failures"] as? JsonArray).orEmpty().mapNotNull { item ->
                val f = item as? JsonObject ?: return@mapNotNull null
                MoveFailure(f["name"].string(), f["reason"].string() ?: "copy_failed", f["retrying"].flag())
            }
            return StorageMove(id, state, MovePlace.of(o["to"]), counts, o["oldCopies"].number() ?: 0, failures,
                o["reason"].string() == "destination_changed")
        }
    }
}

/** A copy of the Bot, saved in its backups folder (MEP-180 S10), and what did not fit in it. */
data class BackupResult(val file: StoredFile, val leftOut: Long) {
    companion object {
        fun parse(body: String?): BackupResult? {
            val o = body?.let(::jsonObject) ?: return null
            val file = storedFile(o["file"]) ?: return null
            val left = (o["left"] as? JsonObject).orEmpty().values.sumOf { it.number() ?: 0L }
            return BackupResult(file, left)
        }
    }
}

/** The Bot's conversations, saved in its conversations folder, and how many did not fit. */
data class ExportResult(val file: StoredFile, val conversations: Long, val conversationsLeft: Long) {
    companion object {
        fun parse(body: String?): ExportResult? {
            val o = body?.let(::jsonObject) ?: return null
            val file = storedFile(o["file"]) ?: return null
            val left = (o["left"] as? JsonObject)?.get("conversations").number() ?: 0
            return ExportResult(file, o["conversations"].number() ?: 0, left)
        }
    }
}

/** What went wrong, in the terms the screen tells the person. */
enum class StorageProblem {
    /** The person's computer, where the file lives (MEP-180 S11), is off or did not answer: nothing is lost. */
    COMPUTER_OFF,
    /** Another copy or export is being made; try again soon. */
    BUSY,
    /** A move is already running in this team. */
    MOVE_RUNNING,
    OTHER;

    companion object {
        fun of(failure: Throwable): StorageProblem {
            val failed = failure as? BotStorageApi.Failed ?: return OTHER
            return when {
                failed.status == 503 && failed.code == "storage_unavailable" -> COMPUTER_OFF
                failed.status == 429 && failed.code == "storage_export_busy" -> BUSY
                failed.status == 409 && failed.code == "storage_move_running" -> MOVE_RUNNING
                else -> OTHER
            }
        }
    }
}

/** The code of a server's error answer, `{"error":{"code":...}}`, or null. */
fun errorCode(body: String?): String? =
    ((body?.let(::jsonObject)?.get("error") as? JsonObject)?.get("code")).string()

private fun storedFile(raw: JsonElement?): StoredFile? = raw?.let { FileListing.parse("{\"files\":[$it]}").files.firstOrNull() }
private fun jsonObject(body: String): JsonObject? = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
private fun JsonElement?.string(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonElement?.flag(): Boolean = (this as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
private fun JsonElement?.number(): Long? {
    val value = (this as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null
    return if (value.isFinite() && value >= 0 && value <= Long.MAX_VALUE) value.toLong() else null
}
