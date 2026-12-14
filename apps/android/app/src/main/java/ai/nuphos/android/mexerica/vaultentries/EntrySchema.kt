package ai.nuphos.android.mexerica.vaultentries

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import java.net.IDN
import java.text.Normalizer
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle

/**
 * The typed Vault entry (MEP-561), the same rules as Desktop's
 * `apps/desktop/electron/mexerica/vault-entries/schema.ts`; EntrySchemaTest checks both against
 * its `vectors.json`. A field is `bot` (the site's origin, the login, the username: shown on the
 * person's devices and, once shared with a computer, to a Bot) or masked (never sent to the AI).
 */
object EntrySchema {
    const val VERSION = 2
    const val MAX_ENTRY_BYTES = 64 * 1024
    const val MAX_FILE_BYTES = 10 * 1024 * 1024

    enum class Kind { TEXT, SECRET, MULTILINE, ORIGIN, DATE, PHONE }

    data class Field(val id: String, val bot: Boolean, val kind: Kind, val required: Boolean = false)

    val TYPES = listOf("site", "api_key", "login", "document", "identity", "note")

    val FIELDS: Map<String, List<Field>> = mapOf(
        "site" to listOf(Field("site", true, Kind.ORIGIN, true), Field("login", true, Kind.TEXT, true), Field("password", false, Kind.SECRET, true)),
        "api_key" to listOf(Field("key", false, Kind.SECRET, true)),
        "login" to listOf(Field("username", true, Kind.TEXT, true), Field("password", false, Kind.SECRET, true)),
        "document" to listOf(
            Field("category", false, Kind.TEXT), Field("number", false, Kind.TEXT), Field("issuer", false, Kind.TEXT),
            Field("issued", false, Kind.DATE), Field("expires", false, Kind.DATE),
        ),
        "identity" to listOf(
            Field("fullName", false, Kind.TEXT, true), Field("gender", false, Kind.TEXT), Field("birthDate", false, Kind.DATE),
            Field("occupation", false, Kind.TEXT), Field("workAddress", false, Kind.MULTILINE), Field("homeAddress", false, Kind.MULTILINE),
            Field("workPhone", false, Kind.PHONE), Field("mainPhone", false, Kind.PHONE),
        ),
        "note" to listOf(Field("text", false, Kind.MULTILINE, true)),
    )

    val FILE_MIMES = listOf("application/pdf", "image/jpeg", "image/png")

    data class FileRef(val obj: String, val name: String, val mime: String, val size: Long, val key: String)

    data class Entry(
        val type: String,
        val title: String,
        val alias: String? = null,
        val fields: Map<String, String> = emptyMap(),
        val file: FileRef? = null,
    )

    data class Error(val field: String, val code: String)

    sealed interface Checked {
        data class Ok(val entry: Entry) : Checked
        data class Refused(val errors: List<Error>) : Checked
    }

    private val CONTROL = Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]")
    private val CONTROL_OR_NEWLINE = Regex("[\\u0000-\\u001F\\u007F]")
    private val DATE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    private val PHONE = Regex("^\\+?[\\d\\s().-]{3,30}(?:\\s*(?:x|ext\\.?|ramal)\\s*\\d{1,6})?$", RegexOption.IGNORE_CASE)
    private val BASE64_KEY = Regex("^[A-Za-z0-9+/]{43}=$")
    private val OBJECT = Regex("^[A-Za-z0-9_-]{16,64}$")
    private val SITE = Regex("^https://([\\p{L}\\p{N}\\p{M}.-]+)(?::(\\d{1,5}))?(?:[/?#][^\\s\\\\]*)?$", RegexOption.IGNORE_CASE)
    private val ASCII = Regex("^[\\x21-\\x7E]*$")
    private val ENTRY_KEYS = setOf("v", "type", "title", "alias", "fields", "file")
    private val FILE_KEYS = setOf("object", "name", "mime", "size", "key")
    private val STRICT_DATE = DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT)

    private fun hasLoneSurrogate(text: String): Boolean {
        var i = 0
        while (i < text.length) {
            val c = text[i]
            if (Character.isHighSurrogate(c)) {
                if (i + 1 >= text.length || !Character.isLowSurrogate(text[i + 1])) return true
                i += 2
                continue
            }
            if (Character.isLowSurrogate(c)) return true
            i++
        }
        return false
    }

    private fun jsTrim(text: String) = text.trim { it.isWhitespace() || it == '\uFEFF' }

    private fun codePoints(text: String) = text.codePointCount(0, text.length)

    private fun nfc(text: String) = Normalizer.normalize(text, Normalizer.Form.NFC)

    /** A numeric last label is one a URL parser rewrites (0x7f.1, 1.2.3): only a dotted quad is kept. */
    private fun numericHostOk(host: String): Boolean {
        val labels = host.split('.')
        if (!Regex("^(0x[0-9a-f]*|\\d+)$", RegexOption.IGNORE_CASE).matches(labels.last())) return true
        return labels.size == 4 && labels.all { Regex("^(0|[1-9]\\d{0,2})$").matches(it) && it.toInt() <= 255 }
    }

    /** The site's origin only: https, no user or password; path, query and fragment are dropped. */
    fun siteOrigin(input: String): String? {
        val match = SITE.matchEntire(jsTrim(input)) ?: return null
        if (!input.trim().startsWith("https://", ignoreCase = true)) return null
        val host = match.groupValues[1]
        val port = match.groups[2]?.value
        if (host.startsWith('.') || host.endsWith('.') || host.contains("..")) return null
        if (port != null && (port.startsWith('0') || port.toInt() !in 1..65_535)) return null
        val ascii = try {
            IDN.toASCII(host.lowercase(), IDN.USE_STD3_ASCII_RULES).lowercase()
        } catch (_: IllegalArgumentException) {
            return null
        }
        if (ascii.isEmpty() || !numericHostOk(ascii)) return null
        if (ASCII.matches(host) && ascii != host.lowercase()) return null
        return "https://$ascii" + if (port != null && port != "443") ":$port" else ""
    }

    // As Desktop's Date.UTC, which reads a two-digit year as 19xx: years below 100 are no date.
    private fun realDate(value: String) =
        DATE.matches(value) && value.take(4).toInt() >= 100 && runCatching { LocalDate.parse(value, STRICT_DATE) }.isSuccess

    private sealed interface Result {
        data class Value(val value: String) : Result
        data class Fail(val code: String) : Result
    }

    private fun checkField(spec: Field, raw: String, today: String): Result {
        val value = jsTrim(raw)
        return when (spec.kind) {
            Kind.SECRET -> Result.Value(raw)
            Kind.ORIGIN -> siteOrigin(raw)?.let { Result.Value(it) } ?: Result.Fail("invalid_site")
            Kind.DATE -> when {
                !realDate(value) -> Result.Fail("invalid_date")
                spec.id == "birthDate" && value > today -> Result.Fail("future_date")
                else -> Result.Value(value)
            }
            Kind.PHONE -> if (PHONE.matches(value)) Result.Value(value) else Result.Fail("invalid_phone")
            Kind.MULTILINE -> if (CONTROL.containsMatchIn(raw)) Result.Fail("control_character") else Result.Value(nfc(raw))
            Kind.TEXT -> if (CONTROL_OR_NEWLINE.containsMatchIn(value)) Result.Fail("control_character") else Result.Value(nfc(value))
        }
    }

    private fun labelError(value: String, max: Int): String? = when {
        value.isEmpty() -> "required"
        codePoints(value) > max -> "too_long"
        CONTROL_OR_NEWLINE.containsMatchIn(value) -> "control_character"
        else -> null
    }

    private fun checkLabel(field: String, input: JsonElement?, max: Int, errors: MutableList<Error>): String? {
        val text = (input as? JsonPrimitive)?.takeIf { it.isString }?.content
        if (text != null && hasLoneSurrogate(text)) {
            errors += Error(field, "invalid_text")
            return null
        }
        val value = jsTrim(nfc(text ?: ""))
        val code = labelError(value, max)
        if (code != null) errors += Error(field, code)
        return if (code == null) value else null
    }

    private fun string(element: JsonElement?) = (element as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun checkFile(file: JsonElement?): FileRef? {
        val o = file as? JsonObject ?: return null
        if (o.keys.any { it !in FILE_KEYS }) return null
        val obj = string(o["object"]) ?: return null
        val name = string(o["name"]) ?: return null
        val mime = string(o["mime"]) ?: return null
        val sizeElement = o["size"] as? JsonPrimitive ?: return null
        if (sizeElement.isString) return null
        val size = sizeElement.longOrNull ?: return null
        if (sizeElement.doubleOrNull != size.toDouble()) return null
        val key = string(o["key"]) ?: return null
        if (!OBJECT.matches(obj) || jsTrim(name).isEmpty() || name.length > 255 || CONTROL_OR_NEWLINE.containsMatchIn(name) ||
            mime !in FILE_MIMES || size < 1 || size > MAX_FILE_BYTES || !BASE64_KEY.matches(key)
        ) return null
        return FileRef(obj, jsTrim(name), mime, size, key)
    }

    private fun refused(field: String, code: String) = Checked.Refused(listOf(Error(field, code)))

    /** Checks and normalises an entry; unknown versions, types, keys and fields are refused, never guessed. */
    fun check(input: JsonElement?, today: String): Checked {
        val o = input as? JsonObject ?: return refused("", "not_an_entry")
        val v = o["v"] as? JsonPrimitive
        if (v == null || v.isString || v.booleanOrNull != null || v.longOrNull != VERSION.toLong() || v.content.contains('.')) return refused("v", "unknown_version")
        val type = string(o["type"])
        if (type == null || type !in TYPES) return refused("type", "unknown_type")
        val errors = o.keys.filter { it !in ENTRY_KEYS }.map { Error(it, "unknown_field") }.toMutableList()
        val title = checkLabel("title", o["title"], 80, errors)
        var alias: String? = null
        if (o.containsKey("alias")) {
            if (type == "note") errors += Error("alias", "not_allowed") else alias = checkLabel("alias", o["alias"], 50, errors)
        }
        val specs = FIELDS.getValue(type)
        val given = o["fields"] as? JsonObject
        if (given == null) errors += Error("fields", "not_an_object")
        val fields = linkedMapOf<String, String>()
        given?.keys?.filter { id -> specs.none { it.id == id } }?.forEach { errors += Error(it, "unknown_field") }
        for (spec in specs) {
            val element = given?.get(spec.id)
            val raw = when {
                element == null -> null
                element is JsonPrimitive && element.isString -> element.content
                else -> {
                    errors += Error(spec.id, "not_a_string")
                    continue
                }
            }
            if (raw == null || jsTrim(raw).isEmpty()) {
                if (spec.required) errors += Error(spec.id, "required")
                continue
            }
            if (hasLoneSurrogate(raw)) {
                errors += Error(spec.id, "invalid_text")
                continue
            }
            when (val result = checkField(spec, raw, today)) {
                is Result.Fail -> errors += Error(spec.id, result.code)
                is Result.Value -> if (jsTrim(result.value).isEmpty()) {
                    if (spec.required) errors += Error(spec.id, "required")
                } else fields[spec.id] = result.value
            }
        }
        val issued = fields["issued"]
        val expires = fields["expires"]
        if (type == "document" && issued != null && expires != null && expires < issued) errors += Error("expires", "before_issued")
        var file: FileRef? = null
        if (type == "document") {
            file = checkFile(o["file"])
            if (file == null) errors += Error("file", if (o["file"] == null) "required" else "invalid_file")
        } else if (o.containsKey("file")) errors += Error("file", "not_allowed")
        if (errors.isNotEmpty() || title == null) return Checked.Refused(errors)
        val entry = Entry(type, title, alias, fields, file)
        if (canonicalJson(entry).toByteArray(Charsets.UTF_8).size > MAX_ENTRY_BYTES) return refused("", "too_large")
        return Checked.Ok(entry)
    }

    private fun quote(text: String): String {
        val out = StringBuilder("\"")
        for (c in text) {
            when (c) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\u000C' -> out.append("\\f")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (c < ' ') out.append("\\u%04x".format(c.code)) else out.append(c)
            }
        }
        return out.append('"').toString()
    }

    /** The bytes an entry is measured and sealed by, as Desktop's JSON.stringify writes them. */
    fun canonicalJson(entry: Entry): String = buildString {
        append("{\"v\":").append(VERSION).append(",\"type\":").append(quote(entry.type))
        append(",\"title\":").append(quote(entry.title))
        entry.alias?.let { append(",\"alias\":").append(quote(it)) }
        append(",\"fields\":{")
        append(FIELDS.getValue(entry.type).mapNotNull { spec -> entry.fields[spec.id]?.let { quote(spec.id) + ":" + quote(it) } }.joinToString(","))
        append("}")
        entry.file?.let {
            append(",\"file\":{\"object\":").append(quote(it.obj)).append(",\"name\":").append(quote(it.name))
            append(",\"mime\":").append(quote(it.mime)).append(",\"size\":").append(it.size).append(",\"key\":").append(quote(it.key)).append("}")
        }
        append("}")
    }

    fun maskedIds(type: String) = FIELDS.getValue(type).filter { !it.bot }.map { it.id }

    /** JsonNull-safe: an entry body Desktop or a phone sealed, parsed back. */
    fun parse(json: String): JsonElement? = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(json) }.getOrNull()
        ?.takeUnless { it is JsonNull || it is JsonArray }
}
