package ai.nuphos.android.mexerica.voice

import ai.nuphos.android.model.InputRequest

internal fun canDictateAnswer(request: InputRequest): Boolean = with(request) {
    (category == null || category == "preference") && secretName == null && secretDestination == null &&
        fields == null && credentials == null && providers == null && planId == null && desktop == null &&
        mexericaConnect == null && mexericaSettings == null
}

/** Keep the original field through a retry. Only a successful transcription consumes it. */
internal class AnswerTarget {
    var index: Int? = null
        private set
    private var append: ((String) -> Unit)? = null

    fun select(field: Int, write: (String) -> Unit) {
        index = field
        append = write
    }

    fun write(text: String): Boolean {
        val write = append ?: return false
        if (text.isBlank()) return false
        clear()
        write(text)
        return true
    }

    fun clear() { index = null; append = null }
}
