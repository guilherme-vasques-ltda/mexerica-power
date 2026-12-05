package ai.nuphos.android.mexerica.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** The conversation a call talks to, through the same paths the chat screen uses. */
interface LiveCallChat {
    /** Null once the text went out as the person's message; otherwise why not, as a short category. */
    fun send(text: String): String?
    val working: Boolean
    val approval: LiveCallApproval?
    fun recent(count: Int): List<Pair<String, String>>
    /** The Bot's last reply with text, as its message id and text. */
    val latestReply: Pair<String, String>?
    /** Whether the "allow once" answer went out. */
    fun allowOnce(card: String): Boolean
}

/**
 * The call's turn-taking and its five tools, apart from sound and sockets so it can be tested.
 * Runs on one thread; [send] writes one event to the provider.
 */
class LiveCallOperator(
    private val chat: LiveCallChat,
    private val send: (String) -> Unit,
    private val play: (ByteArray) -> Unit,
    private val silence: () -> Unit,
    private val now: () -> Long,
) {
    var ready = false
        private set
    var personSpeaking = false
        private set
    /** Set when the voice was asked to hang up; the caller ends the call once the audio is done. */
    var endRequested = false
        private set
    var lastActivity = now()
        private set

    private var clock = 0L
    private var personSpokeAt = 0L
    private var lastUpdateAt = 0L
    private val cardsSeenAt = mutableMapOf<String, Long>()
    private var awaitingResponse = false
    private var activeResponse: String? = null
    private val cancelled = mutableSetOf<String>()
    private val answered = mutableSetOf<String>()
    private val updates = ArrayDeque<String>()

    private val free get() = ready && !personSpeaking && !awaitingResponse && activeResponse == null && !endRequested

    fun handle(event: LiveCallEvent) {
        when (event) {
            LiveCallEvent.Ready -> { ready = true; flush() }
            LiveCallEvent.SpeechStarted -> {
                personSpeaking = true
                lastActivity = now()
                silence()
                activeResponse?.takeIf { it !in cancelled }?.let { cancelled += it; send(LiveCallEvents.cancelResponse()) }
            }
            LiveCallEvent.SpeechStopped -> { personSpeaking = false; lastActivity = now() }
            LiveCallEvent.Committed -> {
                personSpeaking = false
                personSpokeAt = ++clock
                awaitingResponse = true
                lastActivity = now()
            }
            is LiveCallEvent.ResponseCreated -> { activeResponse = event.id; awaitingResponse = false }
            is LiveCallEvent.Audio -> if (event.responseId !in cancelled) { lastActivity = now(); play(event.pcm) }
            is LiveCallEvent.ToolCall -> {
                val output = run(event.name, event.arguments) ?: return
                answered += event.responseId
                send(LiveCallEvents.toolOutput(event.callId, output))
            }
            is LiveCallEvent.ResponseDone -> {
                if (activeResponse == event.id) activeResponse = null
                cancelled -= event.id
                if (answered.remove(event.id) && !endRequested) {
                    awaitingResponse = true
                    send(LiveCallEvents.createResponse())
                } else flush()
            }
            // A refused event of ours must not leave the call waiting for a response that never comes.
            LiveCallEvent.ProviderError -> { awaitingResponse = false; flush() }
            LiveCallEvent.Other -> Unit
        }
    }

    /** A card the call has now seen, from the moment the call began or showed later. */
    fun cardSeen(card: String) { if (card !in cardsSeenAt) cardsSeenAt[card] = ++clock }

    /** The Bot's news, sent as data once nobody is talking and no answer is being made. */
    fun botUpdate(text: String) { updates.addLast(text); flush() }

    fun silentFor(at: Long, playingUntil: Long): Long =
        if (personSpeaking || at < playingUntil) 0 else at - maxOf(lastActivity, playingUntil)

    private fun flush() {
        if (!free || updates.isEmpty()) return
        while (updates.isNotEmpty()) send(LiveCallEvents.botUpdate(updates.removeFirst()))
        lastUpdateAt = ++clock
        awaitingResponse = true
        send(LiveCallEvents.createResponse())
    }

    private fun run(name: String, arguments: String): JsonObject? {
        val args = runCatching { Json.parseToJsonElement(arguments.ifBlank { "{}" }) }.getOrNull() as? JsonObject ?: JsonObject(emptyMap())
        fun text(key: String) = (args[key] as? JsonPrimitive)?.content
        return when (name) {
            "send_to_bot" -> {
                val words = text("text")?.trim().orEmpty()
                val refused = if (words.isEmpty()) "empty" else chat.send(LiveCallText.cut(words, MAX_SEND_CHARS))
                buildJsonObject { if (refused == null) put("sent", true) else put("error", refused) }
            }
            "bot_status" -> buildJsonObject {
                val approval = chat.approval
                approval?.let { cardSeen(it.card) }
                put("state", if (approval != null) "waiting_approval" else if (chat.working) "working" else "idle")
                if (approval != null) putJsonObject("approval") {
                    put("card", approval.card)
                    put("what", approval.what)
                    put("voice_can_allow", approval.voiceCanAllow)
                }
            }
            "recent_messages" -> buildJsonObject {
                val count = (args["count"] as? JsonPrimitive)?.let { it.intOrNull ?: it.content.toIntOrNull() } ?: 6
                putJsonArray("messages") {
                    chat.recent(count.coerceIn(1, 20)).forEach { (from, said) -> addJsonObject { put("from", from); put("text", said) } }
                }
            }
            "answer_approval" -> {
                val card = text("card").orEmpty()
                when (LiveCallApproval.answer(card, chat.approval, personSpokeAt, lastUpdateAt, cardsSeenAt[card])) {
                    LiveCallApproval.Answer.Allow ->
                        buildJsonObject { if (chat.allowOnce(card)) put("allowed", true) else put("error", "not_allowed") }
                    LiveCallApproval.Answer.AppOnly -> buildJsonObject { put("app_only", true) }
                    LiveCallApproval.Answer.NotAsked -> buildJsonObject { put("error", "not_asked") }
                }
            }
            "end_call" -> { endRequested = true; null }
            else -> buildJsonObject { put("error", "unknown") }
        }
    }

    companion object {
        const val MAX_SEND_CHARS = 8000
    }
}
