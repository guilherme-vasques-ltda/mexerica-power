package ai.nuphos.android.mexerica.outsidesignals

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import ai.nuphos.android.model.ChatRow

/** Why a text from outside looks like it carries an order for the Bot; the server decides, in Desktop's order and words. */
enum class OutsideSignal(val raw: String, val reason: Int) {
    Override("override", R.string.mexerica_outside_signal_override),
    FakeRole("fake_role", R.string.mexerica_outside_signal_fake_role),
    SecretRequest("secret_request", R.string.mexerica_outside_signal_secret_request),
    FakeMarkup("fake_markup", R.string.mexerica_outside_signal_fake_markup),
    HiddenText("hidden_text", R.string.mexerica_outside_signal_hidden_text),
    ModelCheck("model_check", R.string.mexerica_outside_signal_model_check);

    companion object {
        /** Empty when absent, malformed or only holding reasons this app does not know. */
        fun read(value: JsonValue?): List<OutsideSignal> {
            val sent = value?.arrayValue?.mapNotNull { it.stringValue }.orEmpty()
            return entries.filter { it.raw in sent }
        }

        fun json(signals: List<OutsideSignal>): JsonValue = JsonValue.Arr(signals.map { JsonValue.Str(it.raw) })
    }
}

/** One line per reply, right after the activity that holds the first call that read something suspicious. */
internal fun withOutsideSignals(rows: List<ChatRow>, message: ChatMessage): List<ChatRow> {
    val flagged = message.parts.filterIsInstance<ChatPart.Tool>().filter { it.outsideSignals.isNotEmpty() }
    if (flagged.isEmpty()) return rows
    val after = rows.indexOfFirst { it.holds(flagged.first().toolCallId) } + 1
    return rows.take(after) + ChatRow.OutsideSignals("outside-signals.${message.id}", flagged) + rows.drop(after)
}

private fun ChatRow.holds(toolCallId: String): Boolean = when (this) {
    is ChatRow.Tool -> part.toolCallId == toolCallId
    is ChatRow.ToolRun -> rows.any { it.holds(toolCallId) }
    is ChatRow.Work -> rows.any { it.holds(toolCallId) }
    else -> false
}
