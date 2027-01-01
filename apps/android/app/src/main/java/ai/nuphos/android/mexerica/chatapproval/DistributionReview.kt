package ai.nuphos.android.mexerica.chatapproval

import ai.nuphos.android.model.ChatPart

/** MEP-3036. Only the display changes. The server still decides who can answer the card. */
internal val ChatPart.Tool.distributionReview: String?
    get() {
        if (state != ChatPart.Tool.State.ApprovalRequested || !toolCallId.startsWith("nuphos-")) return null
        val wait = approval?.id ?: return null
        if (wait != toolCallId && wait != "openab:$toolCallId") return null

        // The live frame carries the whole line in input. Reopening a protected card can
        // yield just the title, with vault_get or the title itself as its tool name.
        val line = input?.get("title")?.stringValue ?: title ?: command ?: return null
        if (command != null && command != line) return null
        if (toolName != "berga_delegate" && toolName != "vault_get" && toolName != line) return null
        return when (line.substringBefore('\n')) {
            "Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho.",
            "Review requests before sending. This only approves assigning the work." -> line
            else -> null
        }
    }
