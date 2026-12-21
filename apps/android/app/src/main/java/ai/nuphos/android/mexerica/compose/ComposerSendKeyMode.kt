package ai.nuphos.android.mexerica.compose

enum class ComposerSendKeyMode(val stored: String) {
    EnterToSend("enter-to-send"),
    EnterForNewline("enter-for-newline");

    companion object {
        fun read(raw: String?): ComposerSendKeyMode =
            entries.firstOrNull { it.stored == raw } ?: EnterToSend
    }

    val queueOnly: Boolean get() = this == EnterForNewline

    fun sends(returnKey: Boolean, shift: Boolean, hardware: Boolean, composing: Boolean,
              ctrl: Boolean = false, alt: Boolean = false, meta: Boolean = false): Boolean =
        returnKey && hardware && !shift && !composing &&
            (this == EnterToSend || (ctrl && !alt && !meta))
}
