//! A Bot asking to check a plan's progress (MEP-775). The server takes the 7-day answer only from the
//! app, so the CLI allows once and says where the other choice is.

use serde_json::Value;

use super::lang::{current, tr_in};
use crate::transcript::tool_name;

pub const ONLY_ONCE: &str = "Here you can allow this only once. In the app, this same request may also offer 7 days.";

fn hint_in(part: &Value, lang: Option<&str>) -> Option<String> {
    let name = tool_name(part);
    (name == "plugin_status" || name.ends_with("__plugin_status")).then(|| tr_in(lang, ONLY_ONCE, &[]))
}

/// The line under a plan-progress request; None for any other call.
pub fn hint(part: &Value) -> Option<String> {
    hint_in(part, current())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::mexerica::lang::LANGS;

    #[test]
    fn only_a_plan_progress_request_says_where_the_seven_days_are() {
        for name in ["plugin_status", "mcp__nuphos__plugin_status"] {
            assert_eq!(hint_in(&json!({ "toolName": name }), None).as_deref(), Some(ONLY_ONCE));
        }
        assert!(hint_in(&json!({ "type": "tool-plugin_status" }), None).is_some());
        for name in ["Bash", "plugin_status_all", "my_plugin_status", "plugin_plan"] {
            assert_eq!(hint_in(&json!({ "toolName": name }), None), None, "{name}");
        }
    }

    #[test]
    fn it_speaks_every_language_and_names_the_seven_days() {
        for lang in LANGS {
            let text = hint_in(&json!({ "toolName": "plugin_status" }), Some(lang)).unwrap();
            assert_ne!(text, ONLY_ONCE, "{lang}");
            assert!(text.contains('7'), "{lang}");
        }
    }

    #[test]
    fn the_request_on_screen_carries_the_line() {
        let shown = |name: &str| {
            crate::render::approval(&json!({ "toolName": name, "input": { "planId": "p1" } }))
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join("\n")
        };
        let hint = hint(&json!({ "toolName": "plugin_status" })).unwrap();
        assert!(shown("plugin_status").ends_with(&hint));
        assert!(!shown("Bash").contains(&hint));
    }
}
