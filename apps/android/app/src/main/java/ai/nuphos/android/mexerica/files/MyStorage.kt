package ai.nuphos.android.mexerica.files

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * The services this app can connect a bucket of the person's own to (MEP-1270), in the order shown. Each pins the
 * address it accepts with the server's own rules; the generic "s3" is not offered here.
 */
enum class StorageService(val id: String, val label: String, private val host: Regex?) {
    R2("r2", "Cloudflare R2", Regex("^[a-f0-9]{32}(\\.(eu|fedramp))?\\.r2\\.cloudflarestorage\\.com$")),
    AWS("aws", "Amazon S3", null),
    B2("b2", "Backblaze B2", Regex("^s3\\.[a-z0-9-]{1,40}\\.backblazeb2\\.com$")),
    BUNNY("bunny", "Bunny Storage", Regex("^(de|ny|uk|sg|se|la|jh|syd)-s3\\.storage\\.bunnycdn\\.com$")),
    MAMUTE("mamute", "Mamute Cloud", Regex("^s3-[a-z]{2}(-[a-z]+)+-\\d\\.mamutecloud\\.com$"));

    /** Amazon S3 takes only a region; every other service takes only its address. */
    val needsAddress: Boolean get() = host != null

    /** The server's address alone: https, the service's host, no port, user, path, query or fragment; one final slash is fine. */
    fun acceptsAddress(address: String): Boolean {
        val pattern = host ?: return false
        val match = ADDRESS.matchEntire(address) ?: return false
        return pattern.matches(match.groupValues[1])
    }

    companion object {
        private val ADDRESS = Regex("^https://([a-z0-9.-]+)/?$")
        fun of(id: String?): StorageService? = entries.firstOrNull { it.id == id }
    }
}

/** A service the server offers and this app knows, with the server's name for it. */
data class OfferedService(val service: StorageService, val label: String, val testing: Boolean)

/** The connection screen's answer: the person's bucket in this team, or null, and the services on offer. */
data class StorageConnectionPage(val connection: StorageConnection?, val services: List<OfferedService>) {
    /** The server's name of a service, or this app's when the server did not list it. */
    fun label(service: String): String =
        services.firstOrNull { it.service.id == service }?.label ?: StorageService.of(service)?.label ?: service

    companion object {
        fun parse(body: String?): StorageConnectionPage {
            val root = body?.let(::objectOf)
            val listed = (root?.get("services") as? JsonArray).orEmpty().mapNotNull { item ->
                val o = item as? JsonObject ?: return@mapNotNull null
                val service = StorageService.of(o["id"].text()) ?: return@mapNotNull null
                val endpoint = o["endpoint"].text()
                if (endpoint != null && (endpoint == "required") != service.needsAddress) return@mapNotNull null
                OfferedService(service, o["label"].text()?.takeIf { it.isNotBlank() } ?: service.label, o.isTrue("testing"))
            }.associateBy { it.service }
            return StorageConnectionPage(StorageConnection.parse(body), StorageService.entries.mapNotNull { listed[it] })
        }
    }
}

enum class FormField { BUCKET, ADDRESS, REGION, KEY_ID, SECRET }

/** What is wrong with one field, checked here with the server's rules before anything is sent. */
enum class FormProblem { BUCKET, ADDRESS, REGION, KEY_ID, SECRET, SECRET_AGAIN }

/** The keys a person types to connect or change a bucket. The keys are never kept after they are sent. */
data class StorageForm(
    val service: StorageService,
    val bucket: String = "",
    val address: String = "",
    val region: String = "",
    val keyId: String = "",
    val secret: String = "",
    /** Changing a connection: every key is typed again, and an empty secret says so. */
    val changing: Boolean = false,
) {
    fun problems(): Map<FormField, FormProblem> = buildMap {
        if (!BUCKET.matches(bucket.trim())) put(FormField.BUCKET, FormProblem.BUCKET)
        if (service.needsAddress) {
            if (!service.acceptsAddress(address.trim().lowercase())) put(FormField.ADDRESS, FormProblem.ADDRESS)
        } else if (!REGION.matches(region.trim())) put(FormField.REGION, FormProblem.REGION)
        if (!KEY_ID.matches(keyId.trim())) put(FormField.KEY_ID, FormProblem.KEY_ID)
        if (secret.isEmpty() && changing) put(FormField.SECRET, FormProblem.SECRET_AGAIN)
        else if (!SECRET.matches(secret)) put(FormField.SECRET, FormProblem.SECRET)
    }

    /** The body of the PUT: the region only for Amazon S3, the address only for the others. */
    fun body(): String = buildJsonObject {
        put("service", service.id)
        put("bucket", bucket.trim())
        if (service.needsAddress) put("endpoint", address.trim().lowercase()) else put("region", region.trim())
        put("accessKeyId", keyId.trim())
        put("secretAccessKey", secret)
    }.toString()

    /** The secret is never printed, not even in a log of this form. */
    override fun toString() = "StorageForm(service=$service, changing=$changing)"

    companion object {
        private val BUCKET = Regex("^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$")
        private val REGION = Regex("^[a-z]{2}(-[a-z]+)+-\\d$")
        private val KEY_ID = Regex("^[A-Za-z0-9+/=_.-]{4,256}$")
        private val SECRET = Regex("^\\S{8,512}$")

        /** Changing a connection opens with what it had; the keys start empty. */
        fun changing(connection: StorageConnection, fallback: StorageService): StorageForm {
            val service = StorageService.of(connection.service) ?: fallback
            return StorageForm(service, connection.bucket, connection.endpoint.orEmpty(), connection.region.orEmpty(), changing = true)
        }
    }
}

/**
 * The words of a refusal: the server's own message, already in the person's language (an old server's English
 * included), or null for the screen's generic sentence. Never an answer that is not the server's error.
 */
fun refusalText(failure: Throwable): String? {
    val message = (failure as? BotStorageApi.Failed)?.serverMessage ?: return null
    return message.filterNot { it.isISOControl() }.trim().take(MAX_REFUSAL).takeIf { it.isNotEmpty() }
}

private const val MAX_REFUSAL = 300

/** Where a file can be sent: an open folder of the Bot's own, or any of the [drive]; never the trash, only with write access. */
fun canUpload(place: String?, canWrite: Boolean, drive: Boolean = false): Boolean {
    if (place == null || !canWrite) return false
    if (drive) return true
    val parts = place.split('/')
    if (parts.any { it.isEmpty() } || parts.first() !in BOT_FOLDERS) return false
    return parts.size == 1 || parts[0] == "gerados"
}

/** The server's answer to a new file: the file and where its bytes go, only to this app's own server. */
data class UploadTicket(val file: StoredFile, val url: String) {
    companion object {
        fun parse(body: String?, server: String): UploadTicket? {
            val root = body?.let(::objectOf) ?: return null
            val upload = root["upload"] as? JsonObject ?: return null
            if (upload["method"].text() != "PUT") return null
            val url = objectUrl(upload["url"].text(), server) ?: return null
            val file = storedFileOf(root["file"]) ?: return null
            return UploadTicket(file, url)
        }
    }
}

/** The file in an answer's "file", or null. */
fun storedFileOf(raw: JsonElement?): StoredFile? =
    raw?.let { FileListing.parse("{\"files\":[$it]}").files.firstOrNull() }

/** The message of a server's error answer, {"error":{"message":...}}, or null. */
fun errorMessage(body: String?): String? =
    ((body?.let(::objectOf)?.get("error") as? JsonObject)?.get("message")).text()

private fun objectOf(body: String): JsonObject? = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
private fun JsonObject.isTrue(key: String) = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
private fun JsonElement?.text(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

/** A file the person picked: the name to give it, its exact size and its type, as the system tells them. */
data class PickedFile(val name: String, val size: Long, val type: String?)

/** Reads a picked document's name, size and type; null when its size cannot be known, so nothing partial is sent. */
fun pickedFile(resolver: android.content.ContentResolver, uri: android.net.Uri): PickedFile? {
    var name: String? = null
    var size: Long? = null
    resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME, android.provider.OpenableColumns.SIZE), null, null, null)?.use { row ->
        if (row.moveToFirst()) {
            name = row.getString(0)
            if (!row.isNull(1)) size = row.getLong(1)
        }
    }
    val length = size?.takeIf { it >= 0 } ?: resolver.openAssetFileDescriptor(uri, "r")?.use { it.length }?.takeIf { it >= 0 } ?: return null
    return PickedFile(safeName(name.orEmpty()), length, resolver.getType(uri))
}
