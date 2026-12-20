package ai.nuphos.android.benchmark

import ai.nuphos.android.NuphosApplication
import ai.nuphos.android.data.Http
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.AgentConversationDetail
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.NuphosUser
import ai.nuphos.android.model.Team
import ai.nuphos.android.session.AgentStore
import ai.nuphos.android.session.AiAccess
import ai.nuphos.android.session.AuthSession
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.Base64
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.BufferedSource
import okio.Pipe
import okio.buffer
import java.util.UUID
import kotlin.concurrent.thread

/**
 * A signed-in session over a synthetic backend, for the benchmark builds only. Every request the app makes
 * is answered in-process by [FixtureBackend]; nothing reaches the network, so the numbers measure the app.
 *
 * - [SCENARIO_SCROLL] loads a long transcript of mixed Markdown, reasoning and tool parts to scroll through.
 * - [SCENARIO_STREAM] loads a short transcript; when the benchmark asks, the fixture activity sends one
 *   message and the backend streams the reply as paced `text-delta` events, like a real agent turn.
 */
internal object BenchmarkFixture {
    const val SESSION_ID = "benchmark-fixture"
    const val TITLE = "Benchmark fixture"
    const val SCENARIO_SCROLL = "scroll"
    const val SCENARIO_STREAM = "stream"
    /** Mexerica (MEP-1285): a photo the person sent and the Bot's answer, in Brazilian Portuguese, for screenshots. */
    const val SCENARIO_PHOTO = "photo"
    const val PROMPT = "Summarise the deployment and list every follow-up."

    /** Not a credential: the fixture backend accepts anything and the real backend is never called. */
    private const val TOKEN = "benchmark-fixture-synthetic-token"
    private val team = Team(id = "benchmark-team", name = "Benchmark workspace", isOwner = true)

    class Installed(val scenario: String, val auth: AuthSession, val store: AgentStore)

    private var installed: Installed? = null

    @Synchronized
    fun install(app: NuphosApplication, scenario: String): Installed {
        installed?.let { if (it.scenario == scenario) return it else it.store.disposeForConsent() }
        val client = OkHttpClient.Builder().addInterceptor(FixtureBackend(scenario)).build()
        Http.client = client
        Http.chatClient = client
        val auth = AuthSession(app, app.tokenStore)
        auth.adoptSynthetic(TOKEN, NuphosUser.preview)
        AiAccess.activate(TOKEN)
        AiAccess.grant(TOKEN)
        val store = AgentStore(TOKEN, app)
        store.selectedTeam = team
        store.acceptMemberships(listOf(team))
        // Never block the main thread on the share mailbox: binding completes by hopping back to the
        // main dispatcher, so a runBlocking here deadlocks the activity before its first frame.
        app.incomingShareScope.launch { app.incomingShares.bindAccount(NuphosUser.preview.id) }
        return Installed(scenario, auth, store).also { installed = it }
    }
}

private class FixtureBackend(private val scenario: String) : Interceptor {
    private val detail: String by lazy {
        val messages = when (scenario) {
            BenchmarkFixture.SCENARIO_SCROLL -> FixtureTranscript.long()
            BenchmarkFixture.SCENARIO_PHOTO -> FixtureTranscript.photo()
            else -> FixtureTranscript.short()
        }
        Http.json.encodeToString(
            AgentConversationDetail.serializer(),
            AgentConversationDetail(
                messages = messages,
                title = if (scenario == BenchmarkFixture.SCENARIO_PHOTO) "Assistente" else BenchmarkFixture.TITLE,
                isOwner = true,
                canManage = true,
            ),
        )
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val path = request.url.encodedPath
        return when {
            path == "/agent/chat" && request.method == "POST" -> stream(request)
            path == "/agent/conversations/${BenchmarkFixture.SESSION_ID}" -> json(request, detail)
            else -> json(request, "{}")
        }
    }

    private fun json(request: Request, body: String): Response = Response.Builder()
        .request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
        .header("Content-Type", Http.jsonMedia.toString())
        .body(body.toResponseBody(Http.jsonMedia))
        .build()

    /** The reply arrives as server-sent events, one `text-delta` every [STREAM_INTERVAL_MS], on a daemon thread. */
    private fun stream(request: Request): Response {
        val pipe = Pipe(256L * 1024)
        thread(name = "benchmark-sse", isDaemon = true) {
            pipe.sink.buffer().use { sink ->
                fun emit(json: String) {
                    sink.writeUtf8("data: $json\n\n")
                    sink.flush()
                }
                emit("""{"type":"start","messageId":"reply-${UUID.randomUUID()}"}""")
                emit("""{"type":"text-start","id":"t"}""")
                for (piece in FixtureTranscript.streamPieces()) {
                    emit(buildJsonObject { put("type", "text-delta"); put("id", "t"); put("delta", piece) }.toString())
                    Thread.sleep(STREAM_INTERVAL_MS)
                }
                emit("""{"type":"text-end","id":"t"}""")
                emit("""{"type":"atlas-turn-complete"}""")
                emit("""{"type":"atlas-stream-done"}""")
            }
        }
        val media = "text/event-stream".toMediaType()
        val body = object : ResponseBody() {
            override fun contentType() = media
            override fun contentLength() = -1L
            override fun source(): BufferedSource = pipe.source.buffer()
        }
        return Response.Builder()
            .request(request).protocol(Protocol.HTTP_1_1).code(200).message("fixture")
            .header("Content-Type", media.toString())
            .body(body)
            .build()
    }

    private companion object {
        /** 313 pieces, so the reply streams for roughly twelve seconds: long enough for a frame-time
         *  distribution, short enough for five iterations. */
        const val STREAM_INTERVAL_MS = 40L
    }
}

/** Deterministic transcripts: the same bytes every run, so iterations compare. */
internal object FixtureTranscript {
    private const val LONG_TURNS = 80

    fun short(): List<ChatMessage> = listOf(
        ChatMessage.user("Which pods restarted overnight?"),
        assistant(0, "Two pods restarted: `api-7c9d` at 02:14 and `worker-4f1a` at 03:40. Both came back within a minute."),
    )

    /** A made-up supplement bottle, drawn here so no picture is stored or fetched. */
    fun photo(): List<ChatMessage> = listOf(
        ChatMessage(
            id = "photo-question",
            role = ChatMessage.Role.User,
            parts = listOf(
                ChatPart.File(mediaType = "image/jpeg", filename = "Foto.jpg", url = bottlePhoto()),
                ChatPart.Text(text = "Quantos mg tem cada comprimido?", state = ChatPart.StreamState.Done),
            ),
        ),
        ChatMessage(
            id = "photo-answer",
            role = ChatMessage.Role.Assistant,
            parts = listOf(ChatPart.Text(
                id = "photo-answer-text",
                text = "Cada comprimido tem **10 mg** de biotina (10.000 mcg). O frasco vem com 60 comprimidos.",
                state = ChatPart.StreamState.Done,
            )),
        ),
    )

    private fun bottlePhoto(): String {
        val bitmap = Bitmap.createBitmap(600, 800, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.shader = LinearGradient(0f, 0f, 0f, 800f, Color.rgb(150, 120, 90), Color.rgb(210, 168, 126), Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, 600f, 800f, paint)
        paint.shader = null
        paint.color = Color.rgb(235, 235, 230)
        canvas.drawRoundRect(RectF(215f, 90f, 385f, 190f), 14f, 14f, paint)
        paint.color = Color.rgb(245, 245, 240)
        canvas.drawRoundRect(RectF(170f, 170f, 430f, 720f), 40f, 40f, paint)
        paint.color = Color.WHITE
        canvas.drawRect(170f, 300f, 430f, 620f, paint)
        paint.color = Color.rgb(232, 120, 30)
        canvas.drawRect(170f, 300f, 430f, 390f, paint)
        paint.textAlign = Paint.Align.CENTER
        paint.typeface = Typeface.DEFAULT_BOLD
        fun label(text: String, y: Float, size: Float, color: Int) {
            paint.textSize = size
            paint.color = color
            canvas.drawText(text, 300f, y, paint)
        }
        label("VITA+", 362f, 46f, Color.WHITE)
        label("Biotina", 455f, 44f, Color.rgb(40, 40, 40))
        label("10 mg", 515f, 40f, Color.rgb(232, 120, 30))
        label("60 comprimidos", 585f, 24f, Color.rgb(90, 90, 90))
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out)
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    fun long(): List<ChatMessage> = buildList {
        repeat(LONG_TURNS) { turn ->
            add(ChatMessage.user("Turn $turn: ${USER_PROMPTS[turn % USER_PROMPTS.size]}"))
            add(assistant(turn, ASSISTANT_BODIES[turn % ASSISTANT_BODIES.size].replace("{n}", turn.toString())))
        }
    }

    /** 2,033 characters of Markdown in 313 word-sized pieces, so the reply renders as it streams. */
    fun streamPieces(): List<String> {
        val words = STREAMED_REPLY.split(" ")
        return words.mapIndexed { index, word -> if (index == words.lastIndex) word else "$word " }
    }

    private fun assistant(turn: Int, body: String): ChatMessage {
        val parts = buildList<ChatPart> {
            if (turn % 3 == 0) add(ChatPart.Reasoning(id = "r$turn", text = "Checking the cluster state before answering turn $turn.", state = ChatPart.StreamState.Done))
            if (turn % 4 == 1) add(ChatPart.Tool(
                toolCallId = "call-$turn", toolName = "kubectl", isDynamic = false, state = ChatPart.Tool.State.OutputAvailable,
                input = JsonValue.obj("command" to JsonValue.Str("kubectl get pods -n prod")),
                output = JsonValue.obj("stdout" to JsonValue.Str("api-7c9d   1/1   Running   2   14h\nworker-4f1a   1/1   Running   1   14h")),
            ))
            add(ChatPart.Text(id = "t$turn", text = body, state = ChatPart.StreamState.Done))
        }
        return ChatMessage(id = "assistant-$turn", role = ChatMessage.Role.Assistant, parts = parts)
    }

    private val USER_PROMPTS = listOf(
        "What changed in the last deploy?",
        "Show me the slow queries from this morning.",
        "Why is the queue backing up?",
        "Draft the incident note for the team.",
    )

    private val ASSISTANT_BODIES = listOf(
        "The deploy {n} rolled out **three services**. Nothing failed, but the gateway now logs at debug level.\n\n" +
            "- `gateway` 2.14.0 → 2.14.1\n- `billing` 1.9.3 → 1.10.0\n- `notifier` unchanged\n\n" +
            "Rolling back is one command if the error rate moves.",
        "Here are the five slowest statements since 06:00 for turn {n}:\n\n" +
            "| Query | p95 | Calls |\n|---|---|---|\n| `SELECT … FROM events` | 840 ms | 1,204 |\n| `UPDATE sessions` | 410 ms | 9,881 |\n| `INSERT INTO audit` | 95 ms | 22,410 |\n\n" +
            "The first one is missing an index on `events(team_id, created_at)`.",
        "The queue grows because the consumer pauses on every retry. A short excerpt from turn {n}:\n\n" +
            "```kotlin\nwhile (true) {\n    val job = queue.take()\n    runCatching { handle(job) }.onFailure { delay(30_000) }\n}\n```\n\n" +
            "Moving the delay to the failed job alone keeps the others flowing.",
        "## Incident note {n}\n\n**Impact.** Sign-in was slow for about nine minutes.\n\n**Cause.** A certificate renewal restarted the auth pods together.\n\n" +
            "**Next.** Stagger the restarts and alert on pod churn.\n\n1. Add a pod disruption budget\n2. Alert on more than two restarts in five minutes\n3. Review the renewal job's schedule",
    )

    private val STREAMED_REPLY = buildString {
        append("## Deployment summary\n\nThe release went out in three waves and every wave passed its smoke test. ")
        append("The gateway took the longest because its rollout waits for connection draining, which is expected.\n\n")
        append("### What changed\n\n")
        repeat(6) { append("- Service ${'a' + it}: dependency bumps, a configuration cleanup, and the metrics endpoint now reports build information.\n") }
        append("\n### Follow-ups\n\n")
        repeat(8) { append("${it + 1}. Follow-up ${it + 1}: confirm the dashboard panels for the new metrics show data, then close the tracking ticket.\n") }
        append("\n```yaml\nrollout:\n  strategy: canary\n  steps:\n    - weight: 10\n    - pause: 5m\n    - weight: 50\n    - pause: 10m\n```\n\n")
        append("Nothing else needs attention tonight. The error budget is intact and the queue depth returned to its baseline within ten minutes of the final wave.")
    }
}
