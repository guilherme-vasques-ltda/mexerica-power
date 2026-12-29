//! The warning under a call that read text from outside which may carry an order for the Bot. The
//! server decides; the CLI only shows it, in Desktop's order and words. It never blocks anything,
//! nor says a text is safe. An older server never sends the field and nothing is shown.

use ratatui::style::{Color, Style};
use ratatui::text::{Line, Span};
use serde_json::Value;

use super::lang::{current, tr_in};
use crate::render::dim;

const REASONS: [(&str, &str); 6] = [
    ("override", "Asks the Agent to ignore its instructions or to hide something from you"),
    ("fake_role", "Tries to give the Agent another role"),
    ("secret_request", "Asks for passwords, keys or the Agent's private instructions"),
    ("fake_markup", "Imitates internal messages of the app"),
    ("hidden_text", "Has text that people cannot see"),
    ("model_check", "An AI you turned on read it as an order"),
];

/// Reasons this version does not know are left out.
fn reasons(part: &Value) -> impl Iterator<Item = &'static str> + '_ {
    let sent = part["outsideSignals"].as_array().map(Vec::as_slice).unwrap_or_default();
    REASONS.iter().filter(|(raw, _)| sent.iter().any(|s| s == raw)).map(|(_, text)| *text)
}

pub fn flagged(part: &Value) -> bool {
    reasons(part).next().is_some()
}

/// The warning, its reasons and what to do about it; empty for a call without one.
pub fn texts(part: &Value, lang: Option<&str>) -> Vec<String> {
    if !flagged(part) {
        return Vec::new();
    }
    let mut out = vec![format!("  ⚠ {}", tr_in(lang, "Something the Agent read may carry a hidden order.", &[]))];
    out.extend(reasons(part).map(|text| format!("    • {}", tr_in(lang, text, &[]))));
    out.push(format!(
        "    {}",
        tr_in(lang, "The Agent has already read this text. Check before you approve anything based on it.", &[])
    ));
    out
}

pub fn lines(part: &Value) -> Vec<Line<'static>> {
    texts(part, current())
        .into_iter()
        .enumerate()
        .map(|(i, text)| {
            Line::from(Span::styled(text, if i == 0 { Style::default().fg(Color::Yellow) } else { dim() }))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mexerica::lang::LANGS;
    use serde_json::json;

    #[test]
    fn a_flagged_call_says_why_and_what_to_do() {
        let part = json!({ "outsideSignals": ["model_check", "override", "from_a_newer_server"] });
        assert_eq!(
            texts(&part, None),
            [
                "  ⚠ Something the Agent read may carry a hidden order.",
                "    • Asks the Agent to ignore its instructions or to hide something from you",
                "    • An AI you turned on read it as an order",
                "    The Agent has already read this text. Check before you approve anything based on it.",
            ]
        );
        for lang in LANGS {
            for (shown, english) in texts(&part, Some(lang)).iter().zip(texts(&part, None)) {
                assert_ne!(*shown, english, "{lang}");
            }
        }
    }

    #[test]
    fn nothing_is_shown_without_a_reason_this_version_knows() {
        for sent in [json!(null), json!([]), json!(["from_a_newer_server"]), json!("override"), json!([1])] {
            let part = json!({ "outsideSignals": sent });
            assert!(!flagged(&part) && texts(&part, None).is_empty() && lines(&part).is_empty());
        }
    }

    #[test]
    fn the_warning_reaches_the_call_from_a_result_and_from_a_failure() {
        for kind in ["tool-output-available", "tool-output-error"] {
            let mut message = crate::transcript::assistant_message();
            let frame =
                json!({ "type": kind, "toolCallId": "c1", "errorText": "x", "outsideSignals": ["hidden_text"] });
            crate::transcript::apply(&mut message, &frame);
            assert!(flagged(&message["parts"][0]), "{kind}");
            let shown: String = crate::render::tool(&message["parts"][0])
                .iter()
                .flat_map(|l| l.spans.clone())
                .map(|s| s.content)
                .collect();
            assert!(shown.contains('⚠'), "{kind}: {shown}");
        }
    }
}
