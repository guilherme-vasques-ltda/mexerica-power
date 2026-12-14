package ai.nuphos.android.mexerica.vaultentries

import ai.nuphos.android.data.VaultDevice
import ai.nuphos.android.data.VaultKey
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.Base64
import java.util.UUID

/**
 * The phone's client of typed Vault entries (MEP-561), as Desktop's
 * `electron/mexerica/vault-entries/client.ts`: an entry is checked before it is sealed and after it
 * is opened, the id asked for is the id read (a server answering with another entry is refused),
 * ids are lowercase, and a newer client's entry is shown as unavailable, never written back.
 */
class EntryClient(
    private val api: EntryApi,
    private val userId: String,
    private val deviceId: String,
    /** This phone's private key, after the biometric or device credential; null when refused. */
    private val privateKey: suspend () -> ByteArray?,
    private val devices: suspend () -> List<VaultDevice>,
    private val today: () -> String,
    private val newId: () -> String = { UUID.randomUUID().toString() },
    /** The listed devices a new key for `entry:ID` may go to: the ones confirmed on this phone (MEP-658). */
    private val confirmed: (List<VaultDevice>, String) -> List<VaultDevice>,
) {
    class Refused(val errors: List<EntrySchema.Error>) : Exception("This entry is not valid.")
    class Unavailable(message: String) : Exception(message)

    data class Summary(val id: String, val revision: Int, val updatedAt: String, val deviceIds: List<String>,
                       val rekey: Boolean, val type: String?, val title: String?)

    data class Opened(val entry: EntrySchema.Entry, val revision: Int, val deviceIds: List<String>)

    private fun bound(id: String) = EntrySeal.Bound(userId, id)

    private fun keyFor(keys: List<VaultKey>, id: String, private: ByteArray): ByteArray? =
        keys.firstOrNull { it.deviceId == deviceId }?.let { EntrySeal.unwrapKey(it.wrapped, bound(id), private) }

    suspend fun available() = api.capabilities()?.version == EntrySchema.VERSION

    suspend fun documents() = api.capabilities()?.let { it.version == EntrySchema.VERSION && it.documents } == true

    /** Every entry, its summary opened when this phone holds its key; null type and title when not. */
    suspend fun list(): List<Summary> {
        val listed = api.list()
        val private = privateKey() ?: throw Unavailable("Unlock your Vault to read this item.")
        return try {
            listed.map { found ->
                val shown = runCatching {
                    val key = keyFor(found.keys, found.id, private) ?: return@runCatching null
                    val summary = Json.parseToJsonElement(
                        String(EntrySeal.openPart(key, "summary", bound(found.id), found.revision, found.summary)).trimEnd(),
                    ).jsonObject
                    val type = summary["type"]?.jsonPrimitive?.content
                    if (summary["v"]?.jsonPrimitive?.int != EntrySchema.VERSION || type !in EntrySchema.TYPES) null
                    else type to summary.getValue("title").jsonPrimitive.content
                }.getOrNull()
                Summary(found.id, found.revision, found.updatedAt, found.keys.map { it.deviceId }, found.rekey, shown?.first, shown?.second)
            }
        } finally { private.fill(0) }
    }

    suspend fun read(asked: String): Opened {
        val id = asked.lowercase()
        val found = api.get(id)
        if (found.id != id) throw Unavailable("The server answered with another entry.")
        val private = privateKey() ?: throw Unavailable("Unlock your Vault to read this item.")
        try {
            val key = keyFor(found.keys, id, private) ?: throw Unavailable("This entry is not shared with this device.")
            val body = String(EntrySeal.openPart(key, "body", bound(id), found.revision, found.body))
            val checked = EntrySchema.check(EntrySchema.parse(body), today())
            if (checked !is EntrySchema.Checked.Ok) throw Unavailable("This entry was saved by a newer app. Update Mexerica to open it.")
            return Opened(checked.entry, found.revision, found.keys.map { it.deviceId })
        } finally { private.fill(0) }
    }

    /** Saves under a new key for this phone and the enrolled [deviceIds]; [id] and [revision] as read, none for new. */
    suspend fun save(entry: EntrySchema.Entry, id: String? = null, revision: Int? = null, deviceIds: List<String> = emptyList()): Pair<String, Int> {
        val json = Json.parseToJsonElement(EntrySchema.canonicalJson(entry))
        val checked = EntrySchema.check(json, today())
        if (checked is EntrySchema.Checked.Refused) throw Refused(checked.errors)
        val ok = (checked as EntrySchema.Checked.Ok).entry
        val target = (id ?: newId()).lowercase()
        val next = (revision ?: 0) + 1
        val key = EntrySeal.newKey()
        val wanted = setOf(deviceId) + deviceIds
        val keys = confirmed(devices().filter { it.enrolled && it.id in wanted }, "entry:$target").map {
            VaultKey(it.id, EntrySeal.wrapKey(key, bound(target), Base64.getDecoder().decode(it.publicKey)))
        }
        val summaryJson = "{\"v\":${EntrySchema.VERSION},\"type\":${Json.encodeToString(ok.type)},\"title\":${Json.encodeToString(ok.title)}}"
            .toByteArray()
        // Padded with spaces to a fixed size, so it says nothing of the title's length.
        val summary = summaryJson + ByteArray(SUMMARY_BYTES - summaryJson.size) { ' '.code.toByte() }
        val saved = api.put(
            target,
            EntrySeal.sealPart(key, "summary", bound(target), next, summary),
            EntrySeal.sealPart(key, "body", bound(target), next, EntrySchema.canonicalJson(ok).toByteArray()),
            keys,
            revision,
            listOfNotNull(ok.file?.obj),
        )
        key.fill(0)
        return saved.id to saved.revision
    }

    suspend fun remove(id: String, revision: Int) = api.remove(id.lowercase(), revision)

    /** Seals again what a departed device held and this phone opens; returns how many. */
    suspend fun rotateLeft(): Int {
        var done = 0
        for (summary in list()) {
            if (!summary.rekey || summary.type == null) continue
            val opened = runCatching { read(summary.id) }.getOrNull() ?: continue
            if (runCatching { save(opened.entry, summary.id, opened.revision, opened.deviceIds) }.isSuccess) done++
        }
        return done
    }

    /** Seals and uploads a document's file; null for a file that is too large or of another kind. */
    suspend fun attach(name: String, bytes: ByteArray): EntrySchema.FileRef? {
        if (bytes.isEmpty() || bytes.size > EntrySchema.MAX_FILE_BYTES) return null
        val mime = EntryFiles.sniff(bytes) ?: return null
        val obj = UUID.randomUUID().toString()
        val key = EntrySeal.newKey()
        api.putFile(obj, EntrySeal.sealFile(key, userId, obj, bytes))
        return EntrySchema.FileRef(obj, name, mime, bytes.size.toLong(), EntrySeal.b64(key))
    }

    /** The file of document [id], opened, named with the extension of its checked kind. */
    suspend fun fileOf(id: String): Pair<String, ByteArray> {
        val file = read(id).entry.file ?: throw Unavailable("This entry has no file.")
        val plain = EntrySeal.openFile(Base64.getDecoder().decode(file.key), userId, file.obj, api.getFile(file.obj))
        if (plain.size.toLong() != file.size) throw Unavailable("This file does not match its entry.")
        return EntryFiles.withExtension(file.name, file.mime) to plain
    }

    companion object { const val SUMMARY_BYTES = 1024 }
}

object EntryFiles {
    private val PNG = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

    /** The kind a file's first bytes say it is: PDF, JPEG or PNG, never by its name. */
    fun sniff(bytes: ByteArray): String? = when {
        bytes.size >= 5 && String(bytes, 0, 5, Charsets.ISO_8859_1) == "%PDF-" -> "application/pdf"
        bytes.size >= 3 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() -> "image/jpeg"
        bytes.size >= 8 && bytes.copyOf(8).contentEquals(PNG) -> "image/png"
        else -> null
    }

    private val EXTENSIONS = mapOf("application/pdf" to ".pdf", "image/jpeg" to ".jpg", "image/png" to ".png")

    fun withExtension(name: String, mime: String): String {
        val extension = EXTENSIONS[mime] ?: ""
        if (name.lowercase().endsWith(extension) || (mime == "image/jpeg" && name.lowercase().endsWith(".jpeg"))) return name
        val stem = name.replace(Regex("\\.[^./\\\\]*$"), "")
        return (stem.ifEmpty { "file" }) + extension
    }
}
