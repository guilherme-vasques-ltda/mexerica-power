package ai.nuphos.android.mexerica.files

import ai.nuphos.android.data.BackendOrigin
import ai.nuphos.android.data.Http
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import okio.source
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.TimeUnit

/** The routes of one Bot's files (MEP-180) on the signed-in server. Redirects are never followed. */
class BotStorageApi(
    private val token: String,
    internal val teamId: String?,
    private val bot: String,
    private val client: OkHttpClient = Http.client,
    private val origin: String = BackendOrigin.forToken(token),
    private val bytesClient: OkHttpClient = plainClient,
    /** Set for the Drive of [teamId] in place of the Bot's files (MEP-1833). */
    val drive: DriveScope? = null,
) {
    /** A refusal, with the server's code and its message already in the person's language, when it sent them. */
    class Failed(val status: Int, val code: String? = null, val serverMessage: String? = null) : IOException("bot storage: HTTP $status")

    companion object {
        /** A JSON answer of the storage routes is small; a bigger one is not the server's. */
        const val MAX_ANSWER_BYTES = 4L * 1024 * 1024
        private const val MAX_ERROR_BYTES = 64L * 1024

        /** The bytes go without the person's sign-in, and a redirect is an error, never followed. */
        private val plainClient: OkHttpClient by lazy {
            OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
                .readTimeout(60, TimeUnit.SECONDS).callTimeout(10, TimeUnit.MINUTES).build()
        }

        /** What the server announces; an old server (404), {} or any failure shows nothing. */
        suspend fun capabilities(token: String, client: OkHttpClient = Http.client, origin: String = BackendOrigin.forToken(token)): StorageCapabilities =
            runCatching { StorageCapabilities.parse(get(client, origin, token, BotStoragePaths.CAPABILITIES)) }.getOrDefault(StorageCapabilities.NONE)

        /** The person's quota, asked only of a server that announces it. */
        suspend fun quota(token: String, capabilities: StorageCapabilities, client: OkHttpClient = Http.client, origin: String = BackendOrigin.forToken(token)): StorageQuota? {
            if (!capabilities.botStorage || !capabilities.quota) return null
            return runCatching { StorageQuota.parse(get(client, origin, token, BotStoragePaths.QUOTA)) }.getOrNull()
        }

        private suspend fun get(client: OkHttpClient, origin: String, token: String, path: String): String =
            call(client, Http.authorizedGet(origin.removeSuffix("/") + path, token))

        private suspend fun call(client: OkHttpClient, request: Request): String = withContext(Dispatchers.IO) {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    val answer = runCatching { response.body.source().takeIf { !it.request(MAX_ERROR_BYTES + 1) }?.buffer?.readUtf8() }.getOrNull()
                    throw Failed(response.code, errorCode(answer), errorMessage(answer))
                }
                val source = response.body.source()
                if (source.request(MAX_ANSWER_BYTES + 1)) throw IOException("bot storage: answer too large")
                source.buffer.readUtf8()
            }
        }
    }

    internal fun jsonOf(vararg fields: Pair<String, String?>) =
        buildJsonObject { fields.forEach { (key, value) -> value?.let { put(key, it) } } }.toString()

    private fun at(rest: String, vararg extra: Pair<String, String?>) =
        if (drive == null) BotStoragePaths.at(bot, teamId, rest, *extra)
        else BotStoragePaths.drive(teamId ?: throw IOException("drive: no team"), drive == DriveScope.PERSONAL, rest, *extra)

    internal suspend fun send(method: String, path: String, body: String? = null): String {
        val request = Request.Builder()
            .url(origin.removeSuffix("/") + path)
            .method(method, body?.toRequestBody(Http.jsonMedia) ?: if (method == "POST" || method == "PATCH") "".toRequestBody(Http.jsonMedia) else null)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
        return call(client, request)
    }

    suspend fun list(folder: String) = FileListing.parse(send("GET", at("files", "folder" to folder)))
    /** One file by its id, wherever it was moved to; only a server that announces `fileLinks` answers. */
    suspend fun file(fileId: String) = storedFileOf(Json.parseToJsonElement(send("GET", at(BotStoragePaths.file(fileId)))))
        ?: throw IOException("bot storage: unreadable file")
    suspend fun trashList() = FileListing.parse(send("GET", at("files", "trash" to "true")))
    suspend fun usage() = SpaceUsage.parse(send("GET", at("usage")))
    suspend fun deletions() = DeletionRequest.parseList(send("GET", at("deletions")))
    suspend fun trash(fileId: String) { send("POST", at(BotStoragePaths.file(fileId) + "/trash")) }
    suspend fun restore(fileId: String) { send("POST", at(BotStoragePaths.file(fileId) + "/restore")) }
    suspend fun delete(fileId: String) { send("DELETE", at(BotStoragePaths.file(fileId))) }
    /** Renames or moves a file; only what is given changes. */
    suspend fun changeFile(fileId: String, name: String? = null, folder: String? = null) {
        send("PATCH", at(BotStoragePaths.file(fileId)), jsonOf("name" to name, "folder" to folder))
    }
    suspend fun createFolder(folder: String) { send("POST", at("folders"), jsonOf("folder" to folder)) }
    /** Renames or moves a folder with everything in it. */
    suspend fun renameFolder(folder: String, to: String) { send("PATCH", at("folders"), jsonOf("folder" to folder, "to" to to)) }
    /** Its files go to the trash and its documents are archived. */
    suspend fun deleteFolder(folder: String) { send("DELETE", at("folders", "folder" to folder)) }
    suspend fun confirmDeletion(requestId: String) { send("POST", at(BotStoragePaths.deletion(requestId) + "/confirm")) }
    suspend fun dismissDeletion(requestId: String) { send("POST", at(BotStoragePaths.deletion(requestId) + "/dismiss")) }

    private fun team(rest: String) = BotStoragePaths.team(teamId ?: throw IOException("bot storage: no team"), rest)

    /** Where the person's new files go in this team; null with no bucket of their own. */
    suspend fun connection() = StorageConnection.parse(send("GET", team("connection")))
    /** The person's bucket and the services on offer, for the "Connect my storage" page (MEP-1270). */
    suspend fun connectionPage() = StorageConnectionPage.parse(send("GET", team("connection")))
    /** The server tests the bucket before it saves; changing a connection is the same call again. */
    suspend fun saveConnection(form: StorageForm) = StorageConnection.parse(send("PUT", team("connection"), form.body()))
        ?: throw IOException("bot storage: unreadable connection")
    /** New files go back to the server's storage; nothing in the bucket is deleted. */
    suspend fun disconnect() { send("DELETE", team("connection")) }
    suspend fun moves() = StorageMove.parseList(send("GET", team("moves")))
    suspend fun startMove() = StorageMove.parse(send("POST", team("moves")))
    suspend fun move(moveId: String) = StorageMove.parse(send("GET", team(BotStoragePaths.move(moveId))))
    /** The person's explicit yes: removes the old copies of the files already moved. */
    suspend fun confirmMove(moveId: String) = StorageMove.parse(send("POST", team(BotStoragePaths.move(moveId) + "/confirm")))
    suspend fun cancelMove(moveId: String) = StorageMove.parse(send("POST", team(BotStoragePaths.move(moveId) + "/cancel")))

    suspend fun backup() = BackupResult.parse(send("POST", at("backup")))
        ?: throw IOException("bot storage: unreadable backup")

    /** All the Bot's conversations, or only [conversationId]. */
    suspend fun exportConversations(conversationId: String? = null) = ExportResult.parse(send("POST", at("conversations/export"),
        kotlinx.serialization.json.buildJsonObject { conversationId?.let { put("conversationId", kotlinx.serialization.json.JsonPrimitive(it)) } }.toString()))
        ?: throw IOException("bot storage: unreadable export")

    /** Deletes the trash the person saw, one file at a time, never a file that arrived after; stops at the first refusal. */
    suspend fun emptyTrash(snapshot: TrashSnapshot) { snapshot.fileIds.forEach { delete(it) } }

    /**
     * Sends a file into [folder]: the server answers with a short signed link on itself, and the bytes go there as a
     * stream of exactly [size] bytes, without the person's sign-in. The file the server confirms is returned.
     */
    suspend fun upload(folder: String, name: String, size: Long, contentType: String?, open: () -> InputStream?): StoredFile {
        val body = buildJsonObject {
            put("folder", folder)
            put("name", name)
            put("size", size)
            contentType?.let { put("contentType", it) }
        }.toString()
        val ticket = UploadTicket.parse(send("POST", at("files"), body), origin)
            ?: throw IOException("bot storage: refused upload link")
        val bytes = object : RequestBody() {
            override fun contentType() = contentType?.toMediaTypeOrNull()
            override fun contentLength() = size
            override fun isOneShot() = true
            override fun writeTo(sink: BufferedSink) {
                (open() ?: throw IOException("bot storage: unreadable file")).source().use { sink.writeAll(it) }
            }
        }
        val answer = call(bytesClient, Request.Builder().url(ticket.url).put(bytes).header("Accept", "application/json").build())
        val confirmed = runCatching { Json.parseToJsonElement(answer) }.getOrNull() as? JsonObject
        return storedFileOf(confirmed?.get("file")) ?: ticket.file
    }

    /** Writes the file's bytes to [out], from the server's own short-lived ticket link only. */
    suspend fun download(fileId: String, out: OutputStream) {
        val link = downloadUrl(send("GET", at(BotStoragePaths.file(fileId) + "/download")), origin)
            ?: throw IOException("bot storage: refused download link")
        withContext(Dispatchers.IO) {
            bytesClient.newCall(Request.Builder().url(link).get().build()).execute().use { response ->
                if (!response.isSuccessful) throw Failed(response.code)
                response.body.byteStream().copyTo(out)
            }
        }
    }

    /**
     * Saves [file] to the person's destination only after its bytes arrived whole (2xx and the listed size) in a private
     * temporary file under [tempDir]. Until then the destination is never opened; on any failure, the temporary file's
     * creation included, it is deleted and [discardDestination] is tried once, best effort, for the picker's empty document.
     */
    suspend fun saveTo(file: StoredFile, tempDir: File, openDestination: () -> OutputStream?, discardDestination: () -> Unit) {
        var temp: File? = null
        try {
            val part = withContext(Dispatchers.IO) { File.createTempFile("bot-file-", ".part", tempDir).also { temp = it } }
            withContext(Dispatchers.IO) { part.outputStream().use { download(file.id, it) } }
            withContext(Dispatchers.IO) {
                if (part.length() != file.size) throw IOException("bot storage: incomplete download")
                openDestination()?.use { out -> part.inputStream().use { it.copyTo(out) } }
                    ?: throw IOException("bot storage: no destination")
            }
        } catch (failure: Throwable) {
            runCatching { discardDestination() }
            throw failure
        } finally {
            temp?.let { withContext(NonCancellable + Dispatchers.IO) { it.delete() } }
        }
    }
}
