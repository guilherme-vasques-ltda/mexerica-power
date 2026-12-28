package ai.nuphos.android.mexerica.notes

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.net.URLEncoder
import java.util.UUID

object NotesLimits {
    const val MAX_TITLE = 200
    const val MAX_CATEGORY = 40
    const val MAX_BODY = 100_000

    sealed interface Problem {
        data object Empty : Problem
        data class TitleTooLong(val count: Int) : Problem
        data class CategoryTooLong(val count: Int) : Problem
        data class BodyTooLong(val count: Int) : Problem
    }

    fun validate(title: String, body: String, category: String): Problem? {
        val trimmedTitle = title.trim()
        val trimmedCategory = category.trim()
        if (trimmedTitle.isEmpty() && body.trim().isEmpty()) return Problem.Empty
        if (trimmedTitle.length > MAX_TITLE) return Problem.TitleTooLong(trimmedTitle.length)
        if (trimmedCategory.length > MAX_CATEGORY) return Problem.CategoryTooLong(trimmedCategory.length)
        if (body.length > MAX_BODY) return Problem.BodyTooLong(body.length)
        return null
    }
}

data class NotesCapabilities(val teamName: String?, val extras: Boolean)

data class NoteSummary(
    val id: String,
    val rev: Int,
    val title: String,
    val category: String,
    val color: String = "",
    val pinned: Boolean = false,
    val archived: Boolean = false,
    val preview: String = "",
    val createdAt: String = "",
    val updatedAt: String = "",
)

data class PersonalNote(
    val id: String,
    val rev: Int,
    val title: String,
    val body: String,
    val category: String,
    val color: String = "",
    val pinned: Boolean = false,
    val archived: Boolean = false,
    val createdAt: String = "",
    val updatedAt: String = "",
)

sealed class NotesError(message: String) : Exception(message) {
    data object Unavailable : NotesError("unavailable")
    data object Conflict : NotesError("conflict")
    data object Gone : NotesError("gone")
    class Failed(msg: String) : NotesError(msg)
}

/** Talks directly to `/teams/:teamId/personal-notes/v1` with `X-Mexerica-Expected-User`. */
class NotesApi(
    private val teamId: String,
    private val userId: String,
    private val transport: suspend (method: String, path: String, body: JsonValue?, headers: Map<String, String>) -> String,
) {
    constructor(token: String, teamId: String, userId: String) : this(
        teamId = teamId,
        userId = userId,
        transport = { method, path, body, headers ->
            AgentChatApi.send(method, path, token, body = body, headers = headers)
        },
    )

    private val base get() = "teams/${URLEncoder.encode(teamId, "UTF-8")}/personal-notes/v1"
    private val headers get() = mapOf("X-Mexerica-Expected-User" to userId)

    companion object {
        fun newOpId(): String = "${System.currentTimeMillis()}-${UUID.randomUUID().toString().lowercase()}"
        fun newId(): String = UUID.randomUUID().toString().lowercase()
    }

    private suspend fun call(method: String, route: String, body: JsonValue? = null): JsonValue? = try {
        val raw = transport(method, "$base/$route", body, headers)
        if (raw.isBlank()) null else JsonValue.parse(raw)
    } catch (e: CancellationException) {
        throw e
    } catch (e: AgentChatApi.Conflict.Other) {
        when {
            e.status == 403 || e.status == 404 -> throw NotesError.Unavailable
            e.status == 409 && e.code in setOf("personal_notes_conflict", "personal_notes_duplicate") -> throw NotesError.Conflict
            e.status == 409 && e.code == "personal_notes_gone" -> throw NotesError.Gone
            else -> throw NotesError.Failed(e.serverMessage)
        }
    } catch (e: NotesError) {
        throw e
    } catch (e: Exception) {
        throw NotesError.Failed(e.message ?: "error")
    }

    /** Distinguishes server unavailability (403/404/unsupported) from network/5xx failures. */
    suspend fun capability(): NotesCapabilities {
        if (teamId.isBlank() || userId.isBlank()) throw NotesError.Unavailable
        val json = call("GET", "capability") ?: throw NotesError.Unavailable
        if (json["personalNotes"]?.boolValue != true || json["version"]?.numberValue?.toInt() != 1) {
            throw NotesError.Unavailable
        }
        return NotesCapabilities(
            teamName = json["teamName"]?.stringValue,
            extras = (json["noteExtras"]?.numberValue?.toInt() ?: 0) >= 1,
        )
    }

    suspend fun list(): List<NoteSummary> {
        val json = call("GET", "notes") ?: return emptyList()
        return json["notes"]?.arrayValue.orEmpty().mapNotNull(::parseSummary)
    }

    suspend fun search(query: String): List<NoteSummary> {
        val json = call("POST", "search", JsonValue.obj("query" to JsonValue.Str(query))) ?: return emptyList()
        return json["notes"]?.arrayValue.orEmpty().mapNotNull(::parseSummary)
    }

    suspend fun read(id: String): PersonalNote {
        val json = call("GET", "notes/${URLEncoder.encode(id, "UTF-8")}") ?: throw NotesError.Failed("Empty response")
        return parseNote(json) ?: throw NotesError.Failed("Invalid note")
    }

    suspend fun create(id: String, opId: String, title: String, body: String, category: String, pinned: Boolean, extras: Boolean) {
        call(
            "POST",
            "apply",
            encodeCreate(id, opId, title, body, category, pinned, extras),
        )
    }

    suspend fun edit(existing: PersonalNote, opId: String, title: String, body: String, category: String, pinned: Boolean, extras: Boolean) {
        call(
            "POST",
            "apply",
            encodeEdit(existing, opId, title, body, category, pinned, extras),
        )
    }

    /** What was sent and got no answer, by the note and the version it was written from. It may have landed. */
    private val unanswered = mutableMapOf<String, MutableSet<JsonValue>>()

    /**
     * Saves over [current], or creates [draftId], each time as a new request: the server takes one for 24 hours. Null once
     * the note holds this text, or the note as it changed elsewhere. A text this phone sent from the same version, whose
     * answer was lost, is not a change made elsewhere: the save goes on over it.
     */
    suspend fun save(current: PersonalNote?, draftId: String, title: String, body: String, category: String, pinned: Boolean, extras: Boolean): PersonalNote? {
        val id = current?.id ?: draftId
        val start = "$id ${current?.rev ?: 0}"
        val fields = fieldsJson(title, body, category, current?.color.orEmpty(), pinned, current?.archived == true, extras)
        var base = current
        while (true) {
            try {
                base?.let { edit(it, newOpId(), title, body, category, pinned, extras) }
                    ?: create(draftId, newOpId(), title, body, category, pinned, extras)
            } catch (_: NotesError.Conflict) {
                val latest = read(id)
                val held = fieldsJson(latest.title, latest.body, latest.category, latest.color, latest.pinned, latest.archived, extras)
                if (held != fields) {
                    if (held !in unanswered[start].orEmpty() || latest.rev == base?.rev) return latest
                    base = latest
                    continue
                }
            } catch (e: NotesError.Failed) {
                unanswered.getOrPut(start, ::mutableSetOf) += fields
                throw e
            }
            unanswered -= start
            return null
        }
    }

    suspend fun delete(existing: PersonalNote, opId: String) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("note.delete"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(opId),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            ),
        )
    }

    fun encodeCreate(id: String, opId: String, title: String, body: String, category: String, pinned: Boolean, extras: Boolean): JsonValue =
        JsonValue.obj(
            "kind" to JsonValue.Str("note.create"),
            "id" to JsonValue.Str(id),
            "opId" to JsonValue.Str(opId),
            "fields" to fieldsJson(title, body, category, "", pinned, false, extras),
        )

    fun encodeEdit(existing: PersonalNote, opId: String, title: String, body: String, category: String, pinned: Boolean, extras: Boolean): JsonValue =
        JsonValue.obj(
            "kind" to JsonValue.Str("note.edit"),
            "id" to JsonValue.Str(existing.id),
            "opId" to JsonValue.Str(opId),
            "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            "fields" to fieldsJson(title, body, category, existing.color, pinned, existing.archived, extras),
        )

    private fun fieldsJson(
        title: String,
        body: String,
        category: String,
        color: String,
        pinned: Boolean,
        archived: Boolean,
        extras: Boolean,
    ): JsonValue = JsonValue.Obj(
        buildMap {
            put("title", JsonValue.Str(title.trim()))
            put("body", JsonValue.Str(body))
            put("category", JsonValue.Str(category.trim()))
            if (extras) {
                put("color", JsonValue.Str(color))
                put("pinned", JsonValue.Bool(pinned))
                put("archived", JsonValue.Bool(archived))
            }
        },
    )

    private fun parseSummary(json: JsonValue): NoteSummary? {
        val id = json["id"]?.stringValue ?: return null
        val rev = json["rev"]?.numberValue?.toInt() ?: return null
        return NoteSummary(
            id = id,
            rev = rev,
            title = json["title"]?.stringValue.orEmpty(),
            category = json["category"]?.stringValue.orEmpty(),
            color = json["color"]?.stringValue.orEmpty(),
            pinned = json["pinned"]?.boolValue == true,
            archived = json["archived"]?.boolValue == true,
            preview = json["preview"]?.stringValue.orEmpty(),
            createdAt = json["createdAt"]?.stringValue.orEmpty(),
            updatedAt = json["updatedAt"]?.stringValue.orEmpty(),
        )
    }

    private fun parseNote(json: JsonValue): PersonalNote? {
        val id = json["id"]?.stringValue ?: return null
        val rev = json["rev"]?.numberValue?.toInt() ?: return null
        return PersonalNote(
            id = id,
            rev = rev,
            title = json["title"]?.stringValue.orEmpty(),
            body = json["body"]?.stringValue.orEmpty(),
            category = json["category"]?.stringValue.orEmpty(),
            color = json["color"]?.stringValue.orEmpty(),
            pinned = json["pinned"]?.boolValue == true,
            archived = json["archived"]?.boolValue == true,
            createdAt = json["createdAt"]?.stringValue.orEmpty(),
            updatedAt = json["updatedAt"]?.stringValue.orEmpty(),
        )
    }
}
