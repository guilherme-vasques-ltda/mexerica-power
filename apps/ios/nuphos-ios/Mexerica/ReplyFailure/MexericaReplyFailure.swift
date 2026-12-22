import Foundation

/// A Bot that could not reply, shown in its chat (MEP-430). The server announces it as
/// `channelReplyFailures` on `GET /agent/bots/capabilities` and sends it only to a read that asks
/// with `?replyFailures=include`; a server without the key, or an app that does not ask, gets
/// the timeline it always got.
enum MexericaReplyFailure {
    static let kind = "agent_reply_failed"
    static let ask = URLQueryItem(name: "replyFailures", value: "include")

    /// Only an exact `true`: a server before this has no such key.
    static func isOffered(_ capabilities: Data) -> Bool {
        let body = try? JSONSerialization.jsonObject(with: capabilities) as? [String: Any]
        return body?["channelReplyFailures"] as? Bool == true
    }

    /// The Bot's own chat gets the runtime's English error instead of a reason code. The one the app can name,
    /// the same Desktop and the server look for, reads in the person's language; any other is nil (MEP-511).
    static func noModelText(_ error: String?) -> String? {
        guard let error, error.range(of: "no model chosen: connect an ai or choose a model", options: .caseInsensitive) != nil
        else { return nil }
        return Reason.no_model.text
    }

    /// The reason code the server sends; a code this app does not know reads as `unknown`.
    enum Reason: String, Equatable, Sendable {
        case tools, offline, auth, usage, timeout, opencode_config, no_model, chat_model_incompatible, unknown

        init(code: String?) { self = code.flatMap(Self.init(rawValue:)) ?? .unknown }

        /// In the person's language: never the server's own English line.
        var text: String {
            switch self {
            case .tools: String(localized: "This model doesn’t accept tools. Choose another model.")
            case .offline: String(localized: "The Bot’s computer is off or not connected.")
            case .auth: String(localized: "The Bot’s key or provider was refused.")
            case .usage: String(localized: "The usage limit was reached.")
            case .timeout: String(localized: "The Bot took too long to reply.")
            case .opencode_config: String(localized: "Mexerica on this computer is out of date for this Bot. Update the app.")
            case .no_model: String(localized: "No model is chosen. Connect an AI or choose a model for this Bot, then send the message again.")
            case .chat_model_incompatible: String(localized: "This model does not support chat. Choose another model.")
            case .unknown: String(localized: "The Bot couldn’t reply.")
            }
        }
    }
}
