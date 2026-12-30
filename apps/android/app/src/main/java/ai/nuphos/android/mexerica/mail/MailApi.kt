package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.data.NuphosApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import java.io.IOException
import java.util.concurrent.TimeUnit

/** What a draft being written asks of the server. An interface so its rules are tested without one. */
interface MailDraftApi {
    suspend fun drafts(): List<MailDraft>
    suspend fun createDraft(body: MailDraftInput): MailDraft
    suspend fun forward(body: MailDraftInput): MailCreatedDraft
    suspend fun updateDraft(id: String, revision: Int, body: MailDraftInput): MailDraft
    suspend fun deleteDraft(id: String)
    suspend fun attach(id: String, revision: Int, file: MailFile): MailDraft
    suspend fun detach(id: String, attachmentId: String, revision: Int): MailDraft
    suspend fun reopen(id: String, revision: Int): MailDraft
    suspend fun send(id: String, revision: Int, digest: String): MailSendResult
}

/** A file picked on the phone, held in memory until the server has it. */
class MailFile(val name: String, val type: String?, val bytes: ByteArray)

/**
 * The person's E-mail on `/mexerica-mail/v1/:teamId` (MEP-1722). The server talks to the mail providers;
 * nothing here writes to the device, and no answer is cached on disk.
 */
class MailApi(
    private val token: String,
    private val teamId: String,
    private val origin: HttpUrl = NuphosApi.baseUrl(token).toHttpUrl(),
    client: OkHttpClient = Http.client,
) : MailDraftApi {
    // A send that lost its connection may have gone out, so nothing is ever repeated on its own.
    private val client = client.newBuilder().retryOnConnectionFailure(false).cache(null)
        .readTimeout(60, TimeUnit.SECONDS).build()
    private val sender = this.client.newBuilder()
        .readTimeout(120, TimeUnit.SECONDS).callTimeout(120, TimeUnit.SECONDS).build()

    @Serializable private data class Accounts(val accounts: List<MailAccount>)
    @Serializable private data class Account(val account: MailAccount)
    @Serializable private data class Choices(val addresses: List<String>)
    @Serializable private data class Folders(val folders: List<MailFolder>)
    @Serializable private data class Message(val message: MailMessage)
    @Serializable private data class Drafts(val drafts: List<MailDraft>)
    @Serializable private data class Draft(val draft: MailDraft)
    @Serializable private data class Gmail(val address: String, val displayName: String)
    @Serializable private data class Password(val password: String)
    @Serializable private data class Act(val messageIds: List<String>, val action: String)
    @Serializable private data class Revision(val revision: Int)
    @Serializable private data class Send(val revision: Int, val digest: String)

    /** Null when the server has no E-mail: the area is not shown there. */
    suspend fun state(): MailState? = try {
        call<MailState>("GET", listOf("state")).takeIf { it.mail.version >= 1 }
    } catch (e: MailFailure) {
        if (e.status == 404) null else throw e
    }

    suspend fun activate(): MailState = call("POST", listOf("activate"))
    suspend fun deactivate(): MailState = call("POST", listOf("deactivate"))

    suspend fun accounts(): List<MailAccount> = call<Accounts>("GET", listOf("accounts")).accounts
    suspend fun connect(body: MailConnect): MailAccount = call<Account>("POST", listOf("accounts"), json(body)).account
    suspend fun gmailChoices(): List<String> = call<Choices>("GET", listOf("accounts", "gmail")).addresses
    suspend fun connectGmail(address: String, displayName: String): MailAccount =
        call<Account>("POST", listOf("accounts", "gmail"), json(Gmail(address, displayName))).account
    suspend fun changePassword(accountId: String, password: String): MailAccount =
        call<Account>("PATCH", listOf("accounts", accountId), json(Password(password))).account
    suspend fun removeAccount(accountId: String) { raw("DELETE", listOf("accounts", accountId)) }

    suspend fun folders(accountId: String): List<MailFolder> =
        call<Folders>("GET", listOf("accounts", accountId, "folders")).folders

    suspend fun messages(accountId: String, folder: String, q: String, cursor: String?): MailMessages =
        call("GET", listOf("accounts", accountId, "messages"), query = buildList {
            add("folder" to folder)
            if (q.isNotBlank()) add("q" to q.trim().take(300))
            if (cursor != null) add("cursor" to cursor)
        })

    /** [images] only after the person asked for them in this message. */
    suspend fun message(accountId: String, id: String, images: Boolean): MailMessage =
        call<Message>("GET", listOf("accounts", accountId, "messages", id),
            query = if (images) listOf("images" to "1") else emptyList()).message

    suspend fun act(accountId: String, ids: List<String>, action: MailAction) {
        ids.chunked(MailLimits.BULK).forEach { raw("POST", listOf("accounts", accountId, "actions"), json(Act(it, action.wire))) }
    }

    suspend fun download(accountId: String, messageId: String, attachmentId: String): ByteArray =
        execute(client, request("GET", listOf("accounts", accountId, "messages", messageId, "attachments", attachmentId))) { source ->
            if (source.request(MailLimits.DOWNLOAD_BYTES + 1)) throw MailFailure("mail_too_large")
            source.readByteArray()
        }

    override suspend fun drafts(): List<MailDraft> = call<Drafts>("GET", listOf("drafts")).drafts
    override suspend fun createDraft(body: MailDraftInput) = call<Draft>("POST", listOf("drafts"), json(body)).draft
    /** The server reads every file of the message before it answers. */
    override suspend fun forward(body: MailDraftInput): MailCreatedDraft =
        decode(execute(sender, request("POST", listOf("drafts"), json(body))) { it.readUtf8() })
    override suspend fun updateDraft(id: String, revision: Int, body: MailDraftInput) =
        call<Draft>("PUT", listOf("drafts", id), json(body.copy(revision = revision))).draft
    override suspend fun deleteDraft(id: String) { raw("DELETE", listOf("drafts", id)) }
    override suspend fun attach(id: String, revision: Int, file: MailFile): MailDraft = call<Draft>(
        "POST", listOf("drafts", id, "attachments"),
        file.bytes.toRequestBody((file.type ?: "application/octet-stream").toMediaTypeOrNull() ?: OCTETS),
        listOf("name" to MailRules.fileName(file.name), "revision" to revision.toString()),
    ).draft
    override suspend fun detach(id: String, attachmentId: String, revision: Int) =
        call<Draft>("DELETE", listOf("drafts", id, "attachments", attachmentId), query = listOf("revision" to revision.toString())).draft
    override suspend fun reopen(id: String, revision: Int) =
        call<Draft>("POST", listOf("drafts", id, "reopen"), json(Revision(revision))).draft
    override suspend fun send(id: String, revision: Int, digest: String): MailSendResult =
        decode(execute(sender, request("POST", listOf("drafts", id, "send"), oneShot(json(Send(revision, digest))))) { it.readUtf8() })

    private fun oneShot(body: RequestBody) = object : RequestBody() {
        override fun contentType() = body.contentType()
        override fun contentLength() = body.contentLength()
        override fun isOneShot() = true
        override fun writeTo(sink: BufferedSink) = body.writeTo(sink)
    }

    private inline fun <reified T> json(body: T): RequestBody = Http.json.encodeToString(body).toRequestBody(Http.jsonMedia)

    private inline fun <reified T> decode(answer: String): T =
        runCatching { Http.json.decodeFromString<T>(answer) }.getOrElse { throw MailFailure(null) }

    private suspend inline fun <reified T> call(
        method: String, path: List<String>, body: RequestBody? = null, query: List<Pair<String, String>> = emptyList(),
    ): T = decode(raw(method, path, body, query))

    private suspend fun raw(
        method: String, path: List<String>, body: RequestBody? = null, query: List<Pair<String, String>> = emptyList(),
    ): String = execute(client, request(method, path, body, query)) { it.readUtf8() }

    private fun request(
        method: String, path: List<String>, body: RequestBody? = null, query: List<Pair<String, String>> = emptyList(),
    ): Request {
        val url = origin.newBuilder().apply {
            (listOf("mexerica-mail", "v1", teamId) + path).forEach { addPathSegment(segment(it)) }
            query.forEach { (name, value) -> addQueryParameter(name, value) }
        }.build()
        return Request.Builder().url(url)
            .method(method, body ?: if (method in setOf("POST", "PUT", "PATCH")) ByteArray(0).toRequestBody() else null)
            .header("Authorization", "Bearer $token")
            .header("Accept", "application/json")
            .header("x-atlas-client", Http.clientHeader())
            .build()
    }

    /** One path segment, as on Desktop: an id with a slash or made of dots is never sent. */
    private fun segment(value: String): String {
        if (value.isEmpty() || value.length > 900 || value == "." || value == ".." || value.any { it == '/' || it == '\\' })
            throw MailFailure("mail_not_found")
        return value
    }

    private suspend fun <T> execute(client: OkHttpClient, request: Request, read: (okio.BufferedSource) -> T): T =
        withContext(Dispatchers.IO) {
            try {
                client.newCall(request).execute().use { response ->
                    if (response.isSuccessful) read(response.body.source())
                    else throw MailFailure(errorCode(response.body.string()), response.code)
                }
            } catch (_: IOException) {
                throw MailFailure(null)
            }
        }

    private fun errorCode(answer: String): String? = JsonValue.parse(answer)?.let { (it["error"] ?: it)["code"]?.stringValue }

    private companion object {
        val OCTETS = "application/octet-stream".toMediaTypeOrNull()
    }
}
