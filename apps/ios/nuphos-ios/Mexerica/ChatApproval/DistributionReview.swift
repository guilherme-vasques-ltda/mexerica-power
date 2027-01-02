extension ChatPart.ToolPart {
    /// MEP-3036. Only the display changes. The server still decides who can answer the card.
    var distributionReview: String? {
        guard state == .approvalRequested, toolCallId.hasPrefix("nuphos-"),
              let wait = approval?.id, wait == toolCallId || wait == "openab:\(toolCallId)" else { return nil }

        // The live frame carries the whole line in input. Reopening a protected card can
        // yield just the title, with vault_get or the title itself as its tool name.
        let rawCommand = input?["command"]?.stringValue
        guard let line = input?["title"]?.stringValue ?? title ?? rawCommand,
              rawCommand == nil || rawCommand == line,
              toolName == "berga_delegate" || toolName == "vault_get" || toolName == line else { return nil }
        switch line.prefix(while: { $0 != "\n" }) {
        case "Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho.",
             "Review requests before sending. This only approves assigning the work.":
            return line
        default:
            return nil
        }
    }
}
