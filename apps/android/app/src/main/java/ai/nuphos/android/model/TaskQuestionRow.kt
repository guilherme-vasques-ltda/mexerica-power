package ai.nuphos.android.model

import ai.nuphos.android.session.BotQuestion

/** A Task's open question, at the end of its transcript. It comes from the pending listing, so it leaves once answered anywhere. */
data class TaskQuestionRow(val question: BotQuestion) : ChatRow() {
    override val id = "question.${question.id}"
}

/** These rows with [open] ahead of the end marker, less a secret, an integration and a plan: those have their own card at the call. */
internal fun List<ChatRow>.withTaskQuestions(open: List<BotQuestion>): List<ChatRow> {
    val asked = open.filter { it.request.secretName == null && it.request.planId == null && it.request.category != "integration" }
    return if (asked.isEmpty()) this else filter { it != ChatRow.Bottom } + asked.map(::TaskQuestionRow) + ChatRow.Bottom
}
