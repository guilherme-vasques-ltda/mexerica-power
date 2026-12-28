/// Delivery finishes when the tool returns a receipt. Work in the target
/// conversation can still be queued, running or waiting for a person.
enum ThreadProgress: Equatable, Sendable {
    case starting, sending, loading, pending, stopped, failed, job(BotJobState)

    static func delivery(_ part: ChatPart.ToolPart, live: Bool) -> Self {
        if part.state == .outputError { return .failed }
        if part.state == .outputDenied || part.approval?.approved == false || !live { return .stopped }
        return part.toolName == "create_thread" ? .starting : .sending
    }

    /// An idle runtime alone does not prove that the delegated work succeeded.
    static func target(_ job: BotJobState, last: ChatMessage?) -> Self {
        guard job == .finished else { return .job(job) }
        guard let last, !last.isUnreadable else { return .job(.unavailable) }
        if last.stoppedByUser == true { return .stopped }
        for case .turnInterrupted(let interruption) in last.parts {
            return interruption.reason == .cancelled || interruption.isCut ? .stopped : .failed
        }
        if last.role == .user { return .pending }
        guard last.role == .assistant, let tail = last.parts.last else { return .job(.unavailable) }
        if case .tool(let tool) = tail {
            switch tool.state {
            case .outputError: return .failed
            case .outputDenied: return .stopped
            case .outputAvailable: break
            default: return .pending
            }
        }
        return .job(.finished)
    }
}
