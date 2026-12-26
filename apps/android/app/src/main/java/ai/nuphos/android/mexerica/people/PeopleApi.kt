package ai.nuphos.android.mexerica.people

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.net.URLEncoder
import java.time.Instant
import java.util.UUID

object PeopleLimits {
    const val MAX_NAME = 120
    const val MAX_RELATION = 60
    const val MAX_CONTACT = 200
    const val MAX_NOTES = 4_000
    const val MAX_LOG_TEXT = 400
    const val MAX_LOG_ENTRIES = 30

    sealed interface Problem {
        data object EmptyName : Problem
        data class NameTooLong(val count: Int) : Problem
        data class RelationTooLong(val count: Int) : Problem
        data class ContactTooLong(val count: Int) : Problem
        data class NotesTooLong(val count: Int) : Problem
        data object EmptyHistory : Problem
        data class HistoryTooLong(val count: Int) : Problem
    }

    fun validatePerson(name: String, relation: String, contact: String, notes: String): Problem? {
        val trimmedName = name.trim()
        val trimmedRelation = relation.trim()
        val trimmedContact = contact.trim()
        if (trimmedName.isEmpty()) return Problem.EmptyName
        if (trimmedName.length > MAX_NAME) return Problem.NameTooLong(trimmedName.length)
        if (trimmedRelation.length > MAX_RELATION) return Problem.RelationTooLong(trimmedRelation.length)
        if (trimmedContact.length > MAX_CONTACT) return Problem.ContactTooLong(trimmedContact.length)
        if (notes.length > MAX_NOTES) return Problem.NotesTooLong(notes.length)
        return null
    }

    fun validateHistory(text: String): Problem? {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return Problem.EmptyHistory
        if (trimmed.length > MAX_LOG_TEXT) return Problem.HistoryTooLong(trimmed.length)
        return null
    }
}

data class PeopleCapabilities(val teamName: String?, val extras: Boolean, val history: Boolean)

data class PersonDate(val id: String, val label: String, val month: Int, val day: Int, val year: Int?)
data class PersonRoutine(val id: String, val label: String, val unit: String, val every: Int, val start: String, val lastDone: String?, val paused: Boolean)
data class PersonLogEntry(val id: String, val at: String, val text: String, val sessionId: String?)

data class PersonalPerson(
    val id: String,
    val rev: Int,
    val name: String,
    val relation: String = "",
    val notes: String = "",
    val contact: String? = null,
    val dates: List<PersonDate> = emptyList(),
    val routines: List<PersonRoutine> = emptyList(),
    val log: List<PersonLogEntry> = emptyList(),
) {
    val initials: String
        get() = name.trim().split(Regex("\\s+")).take(2).mapNotNull { it.firstOrNull()?.uppercaseChar() }
            .joinToString("").ifEmpty { "?" }
}

sealed class PeopleError(message: String) : Exception(message) {
    data object Unavailable : PeopleError("unavailable")
    data object Conflict : PeopleError("conflict")
    class Failed(msg: String) : PeopleError(msg)
}

/** Talks directly to `/teams/:teamId/personal-people/v1` with `X-Mexerica-Expected-User`. */
class PeopleApi(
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

    private val base get() = "teams/${URLEncoder.encode(teamId, "UTF-8")}/personal-people/v1"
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
            route == "apply" && e.status == 404 && e.code == "not_found" -> throw PeopleError.Conflict
            e.status == 403 || e.status == 404 -> throw PeopleError.Unavailable
            e.status == 409 && e.code in setOf("personal_people_conflict", "personal_people_duplicate") -> throw PeopleError.Conflict
            else -> throw PeopleError.Failed(e.serverMessage)
        }
    } catch (e: PeopleError) {
        throw e
    } catch (e: Exception) {
        throw PeopleError.Failed(e.message ?: "error")
    }

    /** Distinguishes server unavailability (403/404/unsupported) from network/5xx failures. */
    suspend fun capability(): PeopleCapabilities {
        if (teamId.isBlank() || userId.isBlank()) throw PeopleError.Unavailable
        val json = call("GET", "capability") ?: throw PeopleError.Unavailable
        if (json["personalPeople"]?.boolValue != true || json["version"]?.numberValue?.toInt() != 1) {
            throw PeopleError.Unavailable
        }
        return PeopleCapabilities(
            teamName = json["teamName"]?.stringValue,
            extras = (json["personExtras"]?.numberValue?.toInt() ?: 0) >= 1,
            history = (json["personLog"]?.numberValue?.toInt() ?: 0) >= 1,
        )
    }

    suspend fun snapshot(): List<PersonalPerson> {
        val rows = call("GET", "snapshot")?.get("people")?.arrayValue ?: throw PeopleError.Failed("snapshot")
        return rows.map { parsePerson(it) ?: throw PeopleError.Failed("person") }
    }

    suspend fun create(id: String, opId: String, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities) {
        call("POST", "apply", encodeCreate(id, opId, name, relation, contact, notes, caps))
    }

    suspend fun edit(existing: PersonalPerson, opId: String, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities) {
        call("POST", "apply", encodeEdit(existing, opId, name, relation, contact, notes, caps))
    }

    /** What was sent and got no answer, by the contact and the version it was written from. It may have landed. */
    private val unanswered = mutableMapOf<String, MutableSet<JsonValue>>()

    /**
     * Saves over [current], or creates [draftId], each time as a new request: the server takes one for 24 hours. A text this
     * phone sent from the same version, whose answer was lost, is not a change made elsewhere: the save goes on over it.
     */
    suspend fun save(current: PersonalPerson?, draftId: String, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities) {
        val id = current?.id ?: draftId
        val start = "$id ${current?.rev ?: 0}"
        val fields = fieldsJson(name, relation, contact, notes, current?.dates.orEmpty(), current?.routines.orEmpty(), current?.log.orEmpty(), caps)
        var base = current
        while (true) {
            try {
                base?.let { edit(it, newOpId(), name, relation, contact, notes, caps) }
                    ?: create(draftId, newOpId(), name, relation, contact, notes, caps)
            } catch (e: PeopleError.Conflict) {
                val latest = snapshot().firstOrNull { it.id == id } ?: throw e
                val held = fieldsJson(latest.name, latest.relation, latest.contact.orEmpty(), latest.notes, latest.dates, latest.routines, latest.log, caps)
                if (held != fields) {
                    if (held !in unanswered[start].orEmpty() || latest.rev == base?.rev) throw e
                    base = latest
                    continue
                }
            } catch (e: PeopleError.Failed) {
                unanswered.getOrPut(start, ::mutableSetOf) += fields
                throw e
            }
            unanswered -= start
            return
        }
    }

    /** The history line sent for each contact that got no answer. It may have landed. */
    private val unansweredLine = mutableMapOf<String, PersonLogEntry>()

    /**
     * Adds a line over the newest read of the contact: every other field goes back as the server has it, so a change made
     * elsewhere stays and there is nothing to ask. After a lost answer, the text typed now takes the place of the one that
     * was sent, unless that one is already on the page.
     */
    suspend fun addHistory(existing: PersonalPerson, text: String, caps: PeopleCapabilities) {
        val typed = text.trim()
        var sent = unansweredLine[existing.id]
        val shown = existing.log.firstOrNull { it.id == sent?.id }
        if (shown != null && (shown.text == typed || sent?.text != typed)) {
            unansweredLine -= existing.id
            if (shown.text == typed) return
            sent = null
        }
        val entry = PersonLogEntry(sent?.id ?: newId(), Instant.now().toString(), typed, null)
        var base = existing
        try {
            while (true) {
                // The newest line is the last one, as the server, the computer and the Bots keep it.
                val log = (base.log.filterNot { it.id == entry.id } + entry).takeLast(PeopleLimits.MAX_LOG_ENTRIES)
                try {
                    call("POST", "apply", encodeEdit(base.copy(log = log), newOpId(), base.name, base.relation, base.contact.orEmpty(), base.notes, caps))
                    break
                } catch (e: PeopleError.Conflict) {
                    val latest = snapshot().firstOrNull { it.id == base.id }
                    if (latest == null || latest.rev == base.rev) throw e
                    if (latest.log.any { it.id == entry.id && it.text == entry.text }) break
                    base = latest
                }
            }
            unansweredLine -= existing.id
        } catch (e: Exception) {
            // Leaving the page while it is sent is an answer lost too.
            if (e is PeopleError.Failed || e is CancellationException) unansweredLine[existing.id] = entry
            throw e
        }
    }

    suspend fun delete(existing: PersonalPerson, opId: String) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("person.delete"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(opId),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            ),
        )
    }

    fun encodeCreate(id: String, opId: String, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities): JsonValue =
        JsonValue.obj(
            "kind" to JsonValue.Str("person.create"),
            "id" to JsonValue.Str(id),
            "opId" to JsonValue.Str(opId),
            "fields" to fieldsJson(name, relation, contact, notes, emptyList(), emptyList(), emptyList(), caps),
        )

    fun encodeEdit(existing: PersonalPerson, opId: String, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities): JsonValue =
        JsonValue.obj(
            "kind" to JsonValue.Str("person.edit"),
            "id" to JsonValue.Str(existing.id),
            "opId" to JsonValue.Str(opId),
            "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            "fields" to fieldsJson(name, relation, contact, notes, existing.dates, existing.routines, existing.log, caps),
        )

    private fun fieldsJson(
        name: String,
        relation: String,
        contact: String,
        notes: String,
        dates: List<PersonDate>,
        routines: List<PersonRoutine>,
        log: List<PersonLogEntry>,
        caps: PeopleCapabilities,
    ): JsonValue = JsonValue.Obj(
        buildMap {
            put("name", JsonValue.Str(name.trim()))
            put("relation", JsonValue.Str(relation.trim()))
            put("notes", JsonValue.Str(notes))
            if (caps.extras) put("contact", JsonValue.Str(contact.trim()))
            put("dates", JsonValue.Arr(dates.map { d ->
                JsonValue.Obj(mapOf(
                    "id" to JsonValue.Str(d.id),
                    "label" to JsonValue.Str(d.label),
                    "month" to JsonValue.Number(d.month.toDouble()),
                    "day" to JsonValue.Number(d.day.toDouble()),
                    "year" to (d.year?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null),
                ))
            }))
            put("routines", JsonValue.Arr(routines.map { r ->
                JsonValue.Obj(mapOf(
                    "id" to JsonValue.Str(r.id),
                    "label" to JsonValue.Str(r.label),
                    "unit" to JsonValue.Str(r.unit),
                    "every" to JsonValue.Number(r.every.toDouble()),
                    "start" to JsonValue.Str(r.start),
                    "lastDone" to (r.lastDone?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                    "paused" to JsonValue.Bool(r.paused),
                ))
            }))
            if (caps.history) {
                put("log", JsonValue.Arr(log.map { entry ->
                    JsonValue.Obj(buildMap {
                        put("id", JsonValue.Str(entry.id))
                        put("at", JsonValue.Str(entry.at))
                        put("text", JsonValue.Str(entry.text))
                        entry.sessionId?.let { put("sessionId", JsonValue.Str(it)) }
                    })
                }))
            }
        },
    )

    private fun parsePerson(json: JsonValue): PersonalPerson? {
        val id = json["id"]?.stringValue ?: return null
        val rev = json["rev"]?.numberValue?.toInt() ?: return null
        val dates = json["dates"]?.arrayValue.orEmpty().mapNotNull { d ->
            val dId = d["id"]?.stringValue ?: return@mapNotNull null
            PersonDate(dId, d["label"]?.stringValue.orEmpty(), d["month"]?.numberValue?.toInt() ?: 1,
                d["day"]?.numberValue?.toInt() ?: 1, d["year"]?.numberValue?.toInt())
        }
        val routines = json["routines"]?.arrayValue.orEmpty().mapNotNull { r ->
            val rId = r["id"]?.stringValue ?: return@mapNotNull null
            PersonRoutine(rId, r["label"]?.stringValue.orEmpty(), r["unit"]?.stringValue ?: "month",
                r["every"]?.numberValue?.toInt() ?: 1, r["start"]?.stringValue.orEmpty(),
                r["lastDone"]?.stringValue, r["paused"]?.boolValue == true)
        }
        val log = json["log"]?.arrayValue.orEmpty().mapNotNull { entry ->
            val lId = entry["id"]?.stringValue ?: return@mapNotNull null
            PersonLogEntry(lId, entry["at"]?.stringValue.orEmpty(), entry["text"]?.stringValue.orEmpty(), entry["sessionId"]?.stringValue)
        }
        return PersonalPerson(
            id = id,
            rev = rev,
            name = json["name"]?.stringValue.orEmpty(),
            relation = json["relation"]?.stringValue.orEmpty(),
            notes = json["notes"]?.stringValue.orEmpty(),
            contact = json["contact"]?.stringValue,
            dates = dates,
            routines = routines,
            log = log,
        )
    }
}
