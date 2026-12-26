package ai.nuphos.android.mexerica.nextprompt

import androidx.compose.foundation.text.input.TextFieldBuffer
import androidx.compose.ui.text.TextRange
import kotlinx.serialization.Serializable

@Serializable
data class NextPromptCapability(
    val version: Int = 0,
    val generationEnabled: Boolean = false,
    val canManageGeneration: Boolean = false,
    val shared: Boolean = false,
    val suggestionId: String? = null,
) {
    val mayChangeGeneration get() = version == 1 && canManageGeneration
}

data class NextPromptOffer(val scope: String, val id: String, val text: String)

object NextPrompt {
    fun offer(
        scope: String, legacyId: String?, text: String?, capability: NextPromptCapability?,
        dismissed: NextPromptOffer? = null, shown: Boolean = true,
    ): NextPromptOffer? {
        if (!shown || capability?.generationEnabled == false || text == null || text.length > 2000) return null
        val value = text.trim().takeIf { it.isNotEmpty() } ?: return null
        val id = capability?.suggestionId ?: legacyId ?: value
        return NextPromptOffer(scope, id, value).takeUnless { it == dismissed }
    }

    fun canInsert(text: CharSequence, attachments: Int, blocked: Boolean, composing: Boolean) =
        text.isEmpty() && attachments == 0 && !blocked && !composing
}

/** Soft keyboards commit a space without sending a key event. Edit the same buffer, never submit. */
internal fun TextFieldBuffer.acceptSpace(
    shown: NextPromptOffer?,
    current: () -> NextPromptOffer?,
): NextPromptOffer? {
    if (shown == null || originalText.isNotEmpty() || length != 1 || asCharSequence()[0] != ' ' ||
        selection != TextRange(1) || current() != shown) return null
    replace(0, length, shown.text)
    selection = TextRange(length)
    return shown
}
