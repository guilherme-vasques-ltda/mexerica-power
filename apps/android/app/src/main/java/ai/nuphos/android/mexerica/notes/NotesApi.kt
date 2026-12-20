package ai.nuphos.android.mexerica.notes

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.net.URLEncoder
import java.util.UUID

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
    class Failed(msg: String) : NotesError(msg)
}

/** Talks directly to `/teams/:teamId/personal-notes/v1` with `X-Mexerica-Expected-User`. */
class NotesApi(private val token: String, private val teamId: String, private val userId: String) {
    private val base get() = "teams/${URLEncoder.encode(teamId, "UTF-8")}/personal-notes/v1"
    private val headers get() = mapOf("X-Mexerica-Expected-User" to userId)

    private fun newOpId(): String = "${System.currentTimeMillis()}-${UUID.randomUUID().toString().lowercase()}"

    private suspend fun call(method: String, route: String, body: JsonValue? = null): JsonValue? = try {
        val raw = AgentChatApi.send(method, "$base/$route", token, body = body, headers = headers)
        if (raw.isBlank()) null else JsonValue.parse(raw)
    } catch (e: CancellationException) {
        throw e
    } catch (e: AgentChatApi.Conflict.Other) {
        when {
            e.status == 403 || e.status == 404 -> throw NotesError.Unavailable
            e.status == 409 && (e.code == "personal_notes_conflict" || e.code == "personal_notes_gone") -> throw NotesError.Conflict
            else -> throw NotesError.Failed(e.serverMessage)
        }
    } catch (e: Exception) {
        throw NotesError.Failed(e.message ?: "error")
    }

    suspend fun capability(): NotesCapabilities? = try {
        val json = call("GET", "capability") ?: return null
        if (json["personalNotes"]?.boolValue != true || json["version"]?.numberValue?.toInt() != 1) null
        else NotesCapabilities(
            teamName = json["teamName"]?.stringValue,
            extras = (json["noteExtras"]?.numberValue?.toInt() ?: 0) >= 1,
        )
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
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

    suspend fun create(title: String, body: String, category: String, pinned: Boolean, extras: Boolean) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("note.create"),
                "id" to JsonValue.Str(UUID.randomUUID().toString().lowercase()),
                "opId" to JsonValue.Str(newOpId()),
                "fields" to fieldsJson(title, body, category, "", pinned, false, extras),
            ),
        )
    }

    suspend fun edit(existing: PersonalNote, title: String, body: String, category: String, pinned: Boolean, extras: Boolean) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("note.edit"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(newOpId()),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
                "fields" to fieldsJson(title, body, category, existing.color, pinned, existing.archived, extras),
            ),
        )
    }

    suspend fun delete(existing: PersonalNote) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("note.delete"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(newOpId()),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            ),
        )
    }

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
            put("title", JsonValue.Str(title.trim().take(200)))
            put("body", JsonValue.Str(body))
            put("category", JsonValue.Str(category.trim().take(40)))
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
