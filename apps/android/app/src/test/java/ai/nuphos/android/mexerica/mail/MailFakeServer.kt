package ai.nuphos.android.mexerica.mail

import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import java.util.Collections
import java.util.concurrent.CopyOnWriteArrayList

/** The `/mexerica-mail/v1` routes with made-up mail. Answers are written as the server's contract writes them. */
internal class MailFakeServer(var accounts: Int = 1) {
    class Call(val method: String, val path: String, val query: String?, val body: String)

    val calls: MutableList<Call> = CopyOnWriteArrayList()
    var offered = true
    var active = true
    var features = emptyList<String>()
    /** Accounts that refuse every search. */
    var noSearch = emptySet<String>()
    var refuse: Pair<String, String>? = null
    var folders = """[{"path":"INBOX","name":"INBOX","role":"inbox","unread":1},{"path":"Sent","name":"Sent","role":"sent","unread":0},{"path":"Projects","name":"Projects","role":"other","unread":0}]"""
    /** Gmail's labels are a tree on screen; another provider's folders are a flat list. */
    var provider = "imap"
    val gone: MutableSet<String> = Collections.synchronizedSet(mutableSetOf())
    @Volatile var draft: String? = null
    private var revision = 0

    fun sent(method: String, end: String) = calls.filter { it.method == method && it.path.endsWith(end) }

    val api get() = MailApi("synthetic", TEAM, "https://mail.example.com".toHttpUrl(), OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val body = Buffer().also { request.body?.writeTo(it) }.readUtf8()
        val path = request.url.encodedPath.removePrefix("/mexerica-mail/v1/$TEAM")
        calls += Call(request.method, path, request.url.encodedQuery, body)
        val refused = refuse?.takeIf { (at, _) -> "${request.method} $path".endsWith(at) }
            ?: ("" to "mail_search_unsupported").takeIf { request.url.queryParameter("q") != null && noSearch.any { "/$it/" in path } }
        val answer = when {
            !offered -> null
            refused != null -> """{"error":{"code":"${refused.second}","message":"Synthetic refusal"}}"""
            else -> answer(request, path, body)
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(if (answer == null) 404 else if (refused != null) 409 else 200).message("fixture")
            .body((answer ?: """{"error":{"code":"not_found","message":"Synthetic"}}""").toResponseBody(Http.jsonMedia)).build()
    }.build())

    private fun answer(request: Request, path: String, body: String): String = when {
        path == "/state" || path == "/activate" || path == "/deactivate" -> {
            if (path != "/state") active = path == "/activate"
            """{"mail":{"version":1,"providers":["imap"]${if (features.isEmpty()) "" else features.joinToString(",", ",\"features\":[", "]") { "\"$it\"" }}},"active":$active}"""
        }
        path == "/accounts" && request.method == "GET" -> """{"accounts":[${ACCOUNTS.take(accounts).joinToString(",")}]}""".replace("\"provider\":\"imap\"", "\"provider\":\"$provider\"")
        path == "/accounts" -> { accounts = 1; """{"account":${ACCOUNTS[0]}}""" }
        path.endsWith("/folders") -> """{"folders":$folders}"""
        path.endsWith("/messages") -> {
            val account = path.split("/")[2]
            val rows = if (account == "a1") listOf(row("m1", "Bia Souza", "Reforma da cozinha", "2026-12-22T13:05:00.000Z", false), row("m2", "Caio Lima", "Almoço na quinta?", "2026-12-21T15:20:00.000Z", true))
                else listOf(row("m9", "Contabilidade Horizonte", "Recibo de novembro", "2026-12-18T12:00:00.000Z", true, account))
            """{"messages":[${rows.filterNot { it.first in gone }.joinToString(",") { it.second }}],"nextCursor":null}"""
        }
        path.endsWith("/actions") -> {
            val act = JsonValue.parse(body)!!
            if (act["action"]?.stringValue in setOf("archive", "trash")) act["messageIds"]!!.arrayValue!!.forEach { gone += it.stringValue!! }
            """{"ok":true}"""
        }
        "/messages/" in path -> message(images = request.url.queryParameter("images") == "1")
        path == "/drafts" && request.method == "GET" -> """{"drafts":[${draft.orEmpty()}]}"""
        path.endsWith("/send") -> { draft = null; """{"state":"sent","rejected":[],"savedToSent":true}""" }
        path.startsWith("/drafts") && request.method == "DELETE" -> { draft = null; """{"ok":true}""" }
        path.startsWith("/drafts") -> {
            val input = body.removePrefix("{").removeSuffix("}")
            revision++
            draft = """{"id":"d1","isReply":${"replyTo\":\"" in body},"attachments":[],"state":"draft","digest":"digest-$revision","updatedAt":"2026-12-22T13:10:00.000Z",$input,"revision":$revision}"""
            """{"draft":$draft${if ("\"forward\":\"" in body) ",\"leftOut\":[\"video.mp4\"]" else ""}}"""
        }
        else -> error("no fixture for ${request.method} $path")
    }

    private fun row(id: String, name: String, subject: String, date: String, read: Boolean, account: String = "a1") = id to
        """{"id":"$id","accountId":"$account","from":[{"name":"$name","address":"${name.substringBefore(' ').lowercase()}@example.com"}],"to":[{"name":"Ana Prado","address":"ana@example.com"}],
            "subject":"$subject","date":"$date","read":$read,"starred":${id == "m9"},"answered":${id == "m2"},"hasAttachments":${id == "m1"}}"""

    private fun message(images: Boolean) = """{"message":{"id":"m1","accountId":"a1","from":[{"name":"Bia Souza","address":"bia@example.com"}],"to":[{"name":"Ana Prado","address":"ana@example.com"}],
        "cc":[{"name":"","address":"caio@example.com"}],"replyTo":[],"subject":"Reforma da cozinha","date":"2026-12-22T13:05:00.000Z","read":false,"starred":false,"text":"Oi, Ana!\nO piso chega na quarta.",
        "html":"<p>Oi, Ana!</p>${if (images) "<img src=\\\"https://images.example.com/k.png\\\">" else "<img>"}","blockedImages":${if (images) 0 else 1},"truncated":false,
        "attachments":[{"id":"2","name":"cronograma.pdf","type":"application/pdf","bytes":48213}]}}"""

    companion object {
        const val TEAM = "507f1f77bcf86cd799439011"
        private val ACCOUNTS = listOf(
            """{"id":"a1","provider":"imap","address":"ana@example.com","displayName":"Ana Prado","color":"orange","status":"connected"}""",
            """{"id":"a2","provider":"imap","address":"ana@studio.example.com","displayName":"Ana Prado","color":"green","status":"connected"}""")
    }
}
