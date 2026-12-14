use super::SessionState;
use crate::acp::protocol::{ConfigOption, JsonRpcMessage};
use serde_json::{json, Value};

pub(super) fn clear(snapshot: &mut Value) {
    if let Some(state) = snapshot.as_object_mut() {
        state.remove("contextUsage");
    }
}

// ACP usage_update reports the current window. Turn totals, prices and metadata
// have other meanings and are never carried in the meter.
fn reading(update: &Value, options: &[ConfigOption]) -> Option<Value> {
    let used = update["used"].as_u64()?;
    let size = update["size"].as_u64()?;
    if size == 0 || used > size || size > 9_007_199_254_740_991 {
        return None;
    }
    let option = options
        .iter()
        .find(|item| item.id == "model" || item.category.as_deref() == Some("model"))?;
    let model = option.current_value.as_str();
    if model.trim().is_empty() || model.len() > 500 {
        return None;
    }
    Some(json!({"model": model, "usedTokens": used, "limitTokens": size}))
}

impl SessionState {
    pub(crate) fn clear_context(&self) {
        self.change(clear);
    }

    pub(crate) fn observe_context(
        &self,
        frame: &JsonRpcMessage,
        session_id: &str,
        options: &[ConfigOption],
    ) {
        let Some(params) = &frame.params else { return };
        if frame.method.as_deref() != Some("session/update")
            || params["sessionId"].as_str() != Some(session_id)
        {
            return;
        }
        let update = &params["update"];
        match update["sessionUpdate"].as_str() {
            Some("config_option_update") => self.clear_context(),
            Some("usage_update") => self.change(|snapshot| {
                clear(snapshot);
                if snapshot["operation"] == "prompt" {
                    if let Some(usage) = reading(update, options) {
                        snapshot["contextUsage"] = usage;
                    }
                }
            }),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acp::protocol::parse_config_options;

    fn model() -> Vec<ConfigOption> {
        parse_config_options(&json!({"configOptions":[{
            "id":"model", "name":"Model", "type":"enum", "currentValue":"selected", "options":[]
        }]}))
    }

    fn frame(update: Value) -> JsonRpcMessage {
        serde_json::from_value(json!({
            "method":"session/update", "params":{"sessionId":"inner", "update":update}
        }))
        .unwrap()
    }

    #[test]
    fn last_window_of_the_prompt_is_scoped_and_contains_no_cost_or_metadata() {
        let state = SessionState::default();
        let update = frame(json!({
            "sessionUpdate":"usage_update", "used":42, "size":1000,
            "cost":{"amount":1}, "_meta":{"private":true}, "model":"other"
        }));
        state.observe_context(&update, "inner", &model());
        assert!(state.snapshot()["contextUsage"].is_null());
        state.operation("prompt");
        state.observe_context(&update, "other", &model());
        state.observe_context(&update, "inner", &[]);
        assert!(state.snapshot()["contextUsage"].is_null());
        state.observe_context(
            &frame(json!({"sessionUpdate":"usage_update","used":700,"size":1000})),
            "inner",
            &model(),
        );
        state.observe_context(&update, "inner", &model());
        state.observe_context(
            &frame(json!({"sessionUpdate":"turn_usage","usage":{"totalTokens":9999}})),
            "inner",
            &model(),
        );
        state.operation("none");
        assert_eq!(
            state.snapshot()["contextUsage"],
            json!({
                "model":"selected", "usedTokens":42, "limitTokens":1000
            })
        );
        state.operation("prompt");
        assert!(state.snapshot()["contextUsage"].is_null());
    }

    #[test]
    fn invalid_measurements_and_state_transitions_discard_the_previous_window() {
        let state = SessionState::default();
        let valid = frame(json!({"sessionUpdate":"usage_update","used":9,"size":20}));
        for update in [
            json!({"sessionUpdate":"usage_update","used":-1,"size":20}),
            json!({"sessionUpdate":"usage_update","used":9,"size":0}),
            json!({"sessionUpdate":"usage_update","used":21,"size":20}),
            json!({"sessionUpdate":"usage_update","used":"9","size":20}),
            json!({"sessionUpdate":"usage_update","used":9,"size":9007199254740992_u64}),
            json!({"sessionUpdate":"config_option_update"}),
        ] {
            state.operation("prompt");
            state.observe_context(&valid, "inner", &model());
            assert!(state.snapshot()["contextUsage"].is_object());
            state.observe_context(&frame(update), "inner", &model());
            assert!(state.snapshot()["contextUsage"].is_null());
        }
        for action in ["cancel", "lost", "resume", "configure"] {
            state.operation("prompt");
            state.observe_context(&valid, "inner", &model());
            match action {
                "cancel" => state.operation("cancelling"),
                "lost" => state.set("interrupted"),
                "resume" => state.initialized(),
                _ => state.clear_context(),
            }
            assert!(state.snapshot()["contextUsage"].is_null());
        }
    }
}
