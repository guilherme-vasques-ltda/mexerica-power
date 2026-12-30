package ai.nuphos.android.mexerica.offline

import ai.nuphos.android.model.ChatMessage

/** Only the original request or its own stored answer can retire a retry id. */
internal object ResendReceipt {
    fun matches(stream: String?, incoming: String, pending: String?, retry: String?): Boolean =
        stream == incoming && pending != null && pending == retry

    fun hasReply(messages: List<ChatMessage>, id: String): Boolean {
        val index = messages.indexOfFirst { it.id == id && it.role == ChatMessage.Role.User }
        if (index < 0) return false
        for (next in index + 1 until messages.size) {
            val message = messages[next]
            if (message.role == ChatMessage.Role.User) break
            if (message.role == ChatMessage.Role.Assistant && message.hasRenderableContent) return true
        }
        return false
    }
}
