package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.ChatMessage
import ai.nuphos.android.model.ChatPart
import androidx.annotation.StringRes

/**
 * What the server says about a live call, for the app to show and nothing else: none of it gives or
 * takes a permission. Only the server writes these fields; the app reads them and never sends them.
 * A server that does not send them, or sends a shape this app does not know, changes nothing.
 */
enum class VoiceMark(@param:StringRes val label: Int) {
    /** A request the person said in a call. */
    Spoken(R.string.mexerica_voice_mark_spoken),
    /** Work another conversation handed on, or a task's report: not the person's own words. */
    Delegated(R.string.mexerica_voice_mark_delegated);

    companion object {
        /** The mark on a message's metadata. Only a whole one counts; its provider and proof are never shown. */
        fun parse(metadata: JsonValue?): VoiceMark? {
            val mark = metadata?.get("voice") ?: return null
            val provider = mark["provider"]?.stringValue ?: return null
            if (mark["proven"]?.boolValue == null) return null
            return if (provider == "delegated") Delegated else Spoken
        }

        /** The mark of the message a transcript row shows: a sent message, or one that steered a reply. */
        fun of(rowId: String, messageId: String, messages: List<ChatMessage>): VoiceMark? {
            if (!rowId.startsWith(STEERING)) return parse(messages.firstOrNull { it.id == messageId && it.role == ChatMessage.Role.User }?.metadata)
            val id = rowId.removePrefix(STEERING)
            return messages.asSequence().flatMap { it.parts }.filterIsInstance<ChatPart.Data>()
                .firstOrNull { it.name == "steering" && it.data["id"]?.stringValue == id }
                ?.let { parse(it.data["metadata"]) }
        }

        private const val STEERING = "steering."
    }
}

/**
 * Why Full Access has no effect while its switch is on. Only [resume] says that typing brings it back;
 * [waiting] says work still runs there, so typing does not lift it yet.
 */
data class VoiceSuspension(val waiting: Boolean, val resume: Resume? = null) {
    enum class Resume { Type }

    /** Without a way back the server named and this app knows, the line promises none. */
    @get:StringRes val notice: Int
        get() = when {
            resume != Resume.Type -> R.string.mexerica_voice_suspended
            waiting -> R.string.mexerica_voice_suspended_type_waiting
            else -> R.string.mexerica_voice_suspended_type
        }

    companion object {
        /**
         * Whether the selector draws the switch as on. A suspended one answers `bypass: false`, so it is
         * drawn on with its notice beside it, to be turned off for real. For drawing only: what is in
         * effect, and all that is ever sent or copied, is `bypass` alone.
         */
        fun shownOn(answer: JsonValue?): Boolean = answer?.get("bypass")?.boolValue == true || parse(answer) != null

        /** From the answer of `GET agent/auto-mode/bypass`. Absent or held by something unknown: nothing to say. */
        fun parse(answer: JsonValue?): VoiceSuspension? {
            val suspended = answer?.get("suspended") ?: return null
            if (suspended["by"]?.stringValue != "voice") return null
            val waiting = suspended["waiting"]
            // A `waiting` of another shape cannot tell the two lines apart, so no way back is promised.
            val resume = Resume.Type.takeIf { suspended["resume"]?.stringValue == "type" && (waiting == null || waiting is JsonValue.Bool) }
            return VoiceSuspension(waiting?.boolValue ?: false, resume)
        }
    }
}

/** A said request the server closed without running it, told by the code on its `turn-interrupted` part. */
object VoiceNotRun {
    /** The line to show in place of the usual one; null for any other code, or none, which keeps the usual line. */
    @StringRes fun text(part: JsonValue): Int? =
        R.string.mexerica_voice_not_run.takeIf { part["code"]?.stringValue == "voice_engine_closed" }
}
