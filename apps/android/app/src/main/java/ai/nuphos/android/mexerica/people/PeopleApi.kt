package ai.nuphos.android.mexerica.people

import ai.nuphos.android.data.AgentChatApi
import ai.nuphos.android.data.JsonValue
import kotlinx.coroutines.CancellationException
import java.net.URLEncoder
import java.time.Instant
import java.util.UUID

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
class PeopleApi(private val token: String, private val teamId: String, private val userId: String) {
    private val base get() = "teams/${URLEncoder.encode(teamId, "UTF-8")}/personal-people/v1"
    private val headers get() = mapOf("X-Mexerica-Expected-User" to userId)

    private fun newOpId(): String = "${System.currentTimeMillis()}-${UUID.randomUUID().toString().lowercase()}"

    private suspend fun call(method: String, route: String, body: JsonValue? = null): JsonValue? = try {
        val raw = AgentChatApi.send(method, "$base/$route", token, body = body, headers = headers)
        if (raw.isBlank()) null else JsonValue.parse(raw)
    } catch (e: CancellationException) {
        throw e
    } catch (e: AgentChatApi.Conflict.Other) {
        when {
            e.status == 403 || e.status == 404 -> throw PeopleError.Unavailable
            e.status == 409 && e.code == "personal_people_conflict" -> throw PeopleError.Conflict
            else -> throw PeopleError.Failed(e.serverMessage)
        }
    } catch (e: Exception) {
        throw PeopleError.Failed(e.message ?: "error")
    }

    suspend fun capability(): PeopleCapabilities? = try {
        val json = call("GET", "capability") ?: return null
        if (json["personalPeople"]?.boolValue != true || json["version"]?.numberValue?.toInt() != 1) null
        else PeopleCapabilities(
            teamName = json["teamName"]?.stringValue,
            extras = (json["personExtras"]?.numberValue?.toInt() ?: 0) >= 1,
            history = (json["personLog"]?.numberValue?.toInt() ?: 0) >= 1,
        )
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    suspend fun snapshot(): List<PersonalPerson> {
        val json = call("GET", "snapshot") ?: return emptyList()
        return json["people"]?.arrayValue.orEmpty().mapNotNull(::parsePerson)
    }

    suspend fun create(name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("person.create"),
                "id" to JsonValue.Str(UUID.randomUUID().toString().lowercase()),
                "opId" to JsonValue.Str(newOpId()),
                "fields" to fieldsJson(name, relation, contact, notes, emptyList(), emptyList(), emptyList(), caps),
            ),
        )
    }

    suspend fun edit(existing: PersonalPerson, name: String, relation: String, contact: String, notes: String, caps: PeopleCapabilities) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("person.edit"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(newOpId()),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
                "fields" to fieldsJson(name, relation, contact, notes, existing.dates, existing.routines, existing.log, caps),
            ),
        )
    }

    suspend fun addHistory(existing: PersonalPerson, text: String, caps: PeopleCapabilities) {
        val entry = PersonLogEntry(
            id = UUID.randomUUID().toString().lowercase(),
            at = Instant.now().toString(),
            text = text.trim().take(400),
            sessionId = null,
        )
        val updatedLog = (listOf(entry) + existing.log).take(30)
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("person.edit"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(newOpId()),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
                "fields" to fieldsJson(existing.name, existing.relation, existing.contact.orEmpty(), existing.notes, existing.dates, existing.routines, updatedLog, caps),
            ),
        )
    }

    suspend fun delete(existing: PersonalPerson) {
        call(
            "POST",
            "apply",
            JsonValue.obj(
                "kind" to JsonValue.Str("person.delete"),
                "id" to JsonValue.Str(existing.id),
                "opId" to JsonValue.Str(newOpId()),
                "baseRev" to JsonValue.Number(existing.rev.toDouble()),
            ),
        )
    }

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
            put("name", JsonValue.Str(name.trim().take(120)))
            put("relation", JsonValue.Str(relation.trim().take(60)))
            put("notes", JsonValue.Str(notes.take(4000)))
            if (caps.extras) put("contact", JsonValue.Str(contact.trim().take(200)))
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
