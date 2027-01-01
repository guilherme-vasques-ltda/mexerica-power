use crate::acp::protocol::JsonRpcMessage;

/// Whether the agent only says what it offers or how full its context is. Several say so as soon
/// as a session opens, and that is no turn: one in progress holds the agent for minutes, and a
/// message in between would reach it without a connector or a setting changed since.
pub(crate) fn is_quiet_update(message: &JsonRpcMessage) -> bool {
    message.method.as_deref() == Some("session/update")
        && matches!(
            message
                .params
                .as_ref()
                .and_then(|params| params.pointer("/update/sessionUpdate"))
                .and_then(|kind| kind.as_str()),
            Some(
                "available_commands_update"
                    | "config_option_update"
                    | "current_mode_update"
                    | "usage_update"
            )
        )
}
