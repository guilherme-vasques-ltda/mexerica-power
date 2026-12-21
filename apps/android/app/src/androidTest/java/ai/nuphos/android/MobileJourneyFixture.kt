package ai.nuphos.android

import ai.nuphos.android.data.AccountApi
import ai.nuphos.android.data.JsonValue
import okhttp3.Request
import okio.Buffer

internal class MobileJourneyFixture(private val team: String, private val teams: String) {
    @Volatile var offline = false
    @Volatile var note = "Feira de domingo"
    @Volatile var person = "Contato de exemplo"
    private val prefix = "/teams/$team/"

    fun respond(request: Request): Pair<Int, String>? {
        val route = request.url.encodedPath.removePrefix(prefix)
        if (offline && (route.startsWith("personal-") || route.startsWith("berga/"))) return 503 to "{}"
        if (request.method == "POST") {
            if (route == "/agent/conversations/roteiro/read") return 200 to """{"activitySeq":0,"readSeq":0}"""
            val command = JsonValue.parse(Buffer().also { request.body!!.writeTo(it) }.readUtf8()) ?: return null
            val fields = command["fields"] ?: return null
            when (route) {
                "personal-notes/v1/apply" -> note = fields["title"]?.stringValue ?: return null
                "personal-people/v1/apply" -> person = fields["name"]?.stringValue ?: return null
                else -> return null
            }
            return 200 to """{"revision":2}"""
        }
        if (request.method != "GET") return null
        return 200 to when (route) {
            "/teams" -> teams
            "/teams/discoverable" -> """{"teams":[]}"""
            "/auth/ai-consent" -> """{"version":"${AccountApi.AI_CONSENT_VERSION}","accepted":true}"""
            "agent-runtimes" -> """{"runtimes":[{"id":"example","provider":"codex","label":"Exemplo","status":"active","kind":"managed"}]}"""
            "favorites" -> """{"entries":[],"revision":0}"""
            "personal-notes/v1/capability" -> """{"personalNotes":true,"noteExtras":1,"version":1}"""
            "personal-notes/v1/notes" -> """{"notes":[{"id":"n1","rev":1,"title":"$note","category":"Compras","preview":"Comprar frutas e flores"}]}"""
            "personal-notes/v1/notes/n1" -> """{"id":"n1","rev":1,"title":"$note","category":"Compras","body":"Comprar frutas e flores"}"""
            "personal-people/v1/capability" -> """{"personalPeople":true,"version":1,"personExtras":1,"personLog":1}"""
            "personal-people/v1/snapshot" -> """{"people":[{"id":"p1","rev":1,"name":"$person","relation":"Equipe da feira","notes":"Confirmar o local",
                "log":[{"id":"l1","at":"2026-12-12T15:00:00Z","text":"Alinhamos o horário"}]}]}"""
            "berga/capabilities" -> """{"berga":1}"""
            "berga/tower" -> when (request.url.queryParameter("cursor")) {
                null -> """{"items":[],"nextCursor":"segunda"}"""
                "segunda" -> """{"items":[{"sessionId":"roteiro","title":"Revisar o roteiro","status":"attention"}]}"""
                else -> return null
            }
            "/agent/conversations/roteiro" -> """{"sessionId":"roteiro","title":"Revisar o roteiro","isOwner":true,"messageCount":1,"messagesFirstIndex":0,
                "messages":[{"id":"resposta","role":"assistant","parts":[{"type":"text","text":"O roteiro está pronto para revisão."}]}]}"""
            else -> "{}"
        }
    }
}
