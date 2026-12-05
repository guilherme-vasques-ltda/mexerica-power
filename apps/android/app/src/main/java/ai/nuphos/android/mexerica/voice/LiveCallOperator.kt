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
    /** Every approval card waiting now, read from the live conversation at the moment of asking. */
    val approvals: List<LiveCallApproval>
    /** Every tool call id in the conversation, in any state, so a card that came and went is still seen. */
    val toolIds: List<String>
    fun recent(count: Int): List<Pair<String, String>>
    /** The Bot's last reply with text, as its message id and text. */
    val latestReply: Pair<String, String>?
    /** Whether the "allow once" answer went out; false for a card no longer waiting. */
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
    /** The provider gave an error the call cannot go on after, or refused it time after time: the caller ends it. */
    var failed = false
        private set

    /** Moves on every change seen in the waiting cards, from the Bot's updates or from a live read. */
    private var revision = 0L
    private var seenCards: List<String>? = null
    /** The single card (its signature) waiting when the person began to speak, and the revision it was seen at. */
    private var captured: String? = null
    private var capturedAt = -1L
    /** The card the person's last spoken turn was heard with; good only while the revision stays [capturedAt]. */
    private var heard: String? = null
    private var awaitingResponse = false
    private var activeResponse: String? = null
    private val cancelled = mutableSetOf<String>()
    /** The person's spoken turns, counted; a response runs its tools only within the turn it was made in. */
    private var turn = 0L
    private var activeTurn = -1L
    /**
     * The turn the next response was asked in, and whether it answers words of the person the
     * provider confirmed. Set when a response is asked for, never when one arrives.
     */
    private var asked: Pair<Long, Boolean>? = null
    private var activeConfirmed = false
    /** Refusals in a row with no response begun between them. */
    private var refusals = 0
    /** A response the call asked for was refused: what it would have said is told once more. */
    private var retell = false
    private val held = mutableListOf<LiveCallEvent.ToolCall>()
    private val updates = ArrayDeque<String>()

    private val free get() = ready && !personSpeaking && !awaitingResponse && activeResponse == null && !endRequested

    fun handle(event: LiveCallEvent) {
        when (event) {
            LiveCallEvent.Ready -> { ready = true; flush() }
            LiveCallEvent.SpeechStarted -> {
                personSpeaking = true
                turn++
                // Speech that only started confirms nothing: a response still on its way answers the turn before.
                asked = null
                captured = liveApprovals().singleOrNull()?.signature
                capturedAt = revision
                heard = null
                lastActivity = now()
                silence()
                activeResponse?.takeIf { it !in cancelled }?.let { cancelled += it; send(LiveCallEvents.cancelResponse()) }
            }
            LiveCallEvent.SpeechStopped -> { personSpeaking = false; lastActivity = now() }
            LiveCallEvent.Committed -> {
                personSpeaking = false
                turn++
                liveApprovals()
                heard = captured?.takeIf { revision == capturedAt }
                captured = null
                // The provider answers a confirmed turn on its own: that response is asked for now.
                asked = turn to true
                awaitingResponse = true
                lastActivity = now()
            }
            is LiveCallEvent.ResponseCreated -> {
                // The one asked for last, and the person's only when asked in the turn still open now.
                activeConfirmed = asked?.let { (askedIn, confirmed) -> askedIn == turn && confirmed } == true
                asked = null
                activeResponse = event.id
                activeTurn = turn
                awaitingResponse = false
                refusals = 0
            }
            is LiveCallEvent.Audio -> if (event.responseId !in cancelled) { lastActivity = now(); play(event.pcm) }
            // A tool waits for its response to finish; see ResponseDone.
            is LiveCallEvent.ToolCall -> if (event.responseId == activeResponse) held += event
            is LiveCallEvent.ResponseDone -> {
                val current = activeResponse == event.id && activeTurn == turn && activeConfirmed
                if (activeResponse == event.id) activeResponse = null
                cancelled -= event.id
                val calls = held.filter { it.responseId == event.id }
                held.removeAll { it.responseId == event.id }
                var answered = false
                var read = false
                // Only a completed response to the person's words, still the current one of this turn, runs its tools.
                if (current && event.status == "completed") {
                    for (call in calls) {
                        val output = run(call.name, call.arguments) ?: continue
                        answered = true
                        if (call.name !in ACTING_TOOLS) read = true
                        send(LiveCallEvents.toolOutput(call.callId, output))
                    }
                }
                if (answered && !endRequested) {
                    // After anything read the voice may only speak: what was read is data, and only
                    // a new turn of the person leads to an act.
                    if (read) heard = null
                    asked = turn to !read
                    awaitingResponse = true
                    send(LiveCallEvents.createResponse(tools = !read))
                } else flush()
            }
            // A refused event of ours must not leave the call waiting for a response that never comes.
            LiveCallEvent.ProviderError -> {
                if (awaitingResponse) retell = true
                awaitingResponse = false
                asked = null
                if (++refusals >= MAX_REFUSALS) failed = true else flush()
            }
            LiveCallEvent.ProviderFatal -> failed = true
            LiveCallEvent.Other -> Unit
        }
    }

    /**
     * The cards waiting, or any tool call in the conversation, changed: what the person said before
     * no longer answers them. Every tool id counts, so a card that showed and was answered between
     * two looks still moves the revision.
     */
    fun cardsChanged(cards: List<String>, toolIds: List<String>) {
        // [cards] are the waiting cards' signatures, so a card replaced under the same id moves the revision too.
        val seen = cards + SEPARATOR + toolIds
        if (seen == seenCards) return
        seenCards = seen
        revision++
    }

    /** The cards waiting now, read from the live conversation; a change seen here moves the revision too. */
    private fun liveApprovals(): List<LiveCallApproval> =
        chat.approvals.also { approvals -> cardsChanged(approvals.map { it.signature }, chat.toolIds) }

    /** The Bot's news, sent as data once nobody is talking and no answer is being made. */
    fun botUpdate(text: String) { updates.addLast(text); flush() }

    fun silentFor(at: Long, playingUntil: Long): Long =
        if (personSpeaking || at < playingUntil) 0 else at - maxOf(lastActivity, playingUntil)

    private fun flush() {
        if (!free || failed || (updates.isEmpty() && !retell)) return
        while (updates.isNotEmpty()) send(LiveCallEvents.botUpdate(updates.removeFirst()))
        retell = false
        heard = null
        asked = turn to false
        awaitingResponse = true
        send(LiveCallEvents.createResponse(tools = false))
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
                val waiting = liveApprovals()
                val spoken = LiveCallApproval.spoken(waiting)
                put("state", if (spoken != null) "waiting_approval" else if (chat.working) "working" else "idle")
                if (spoken != null) putJsonObject("approval") {
                    val (approval, voiceCan) = spoken
                    put("card", approval.card)
                    put("what", approval.what)
                    put("voice_can_allow", voiceCan)
                    if (waiting.size > 1) put("waiting", waiting.size)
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
                val waiting = liveApprovals()
                val stillHeard = heard?.takeIf { revision == capturedAt }
                heard = null
                val answer = LiveCallApproval.answer(card, waiting, stillHeard)
                when (answer) {
                    LiveCallApproval.Answer.Allow -> buildJsonObject {
                        // Read once more right before allowing: the same id with another approval, tool or input was not heard.
                        val now = chat.approvals.singleOrNull()?.takeIf { it.card == card }
                        when {
                            now == null -> put("error", "no_such_card")
                            now.signature != stillHeard -> put("error", "not_asked")
                            chat.allowOnce(card) -> put("allowed", true)
                            else -> put("error", "no_such_card")
                        }
                    }
                    LiveCallApproval.Answer.AppOnly -> buildJsonObject { put("app_only", true) }
                    LiveCallApproval.Answer.NotAsked -> buildJsonObject { put("error", "not_asked") }
                    LiveCallApproval.Answer.NoSuchCard -> buildJsonObject { put("error", "no_such_card") }
                }
            }
            "end_call" -> { endRequested = true; null }
            else -> buildJsonObject { put("error", "unknown") }
        }
    }

    companion object {
        const val MAX_SEND_CHARS = 8000
        /** This many refusals in a row, with no response begun between them, end the call. */
        const val MAX_REFUSALS = 3
        /** The tools that act; every other one only reads, and what it read is never a reason to act. */
        private val ACTING_TOOLS = setOf("send_to_bot", "answer_approval", "end_call")
        /** Between the waiting card ids and the tool ids; no id holds this character. */
        private const val SEPARATOR = "\u0000"
    }
}
