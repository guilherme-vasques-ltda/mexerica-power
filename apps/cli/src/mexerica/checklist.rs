//! Renders GFM checklist items (`- [ ]` / `- [x]`) as `☐` / `☑` in the CLI terminal view.

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::Span;

/// Parses a bullet body like `[ ] Pending` or `[x] Done`, returning `(checked, label)`.
pub fn parse_task_bullet(rest: &str) -> Option<(bool, &str)> {
    if let Some(label) = rest.strip_prefix("[ ] ") {
        return Some((false, label));
    }
    if let Some(label) = rest.strip_prefix("[x] ").or_else(|| rest.strip_prefix("[X] ")) {
        return Some((true, label));
    }
    None
}

/// Builds the leading prefix span for a checklist item (`☐ ` or `☑ `).
pub fn task_prefix_span(indent: &str, checked: bool) -> Span<'static> {
    if checked {
        Span::styled(format!("{indent}☑ "), Style::default().fg(Color::Green).add_modifier(Modifier::BOLD))
    } else {
        Span::styled(format!("{indent}☐ "), Style::default().fg(Color::DarkGray))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_checked_and_unchecked_task_bullets() {
        assert_eq!(parse_task_bullet("[ ] Pending"), Some((false, "Pending")));
        assert_eq!(parse_task_bullet("[x] Done"), Some((true, "Done")));
        assert_eq!(parse_task_bullet("[X] Uppercase done"), Some((true, "Uppercase done")));
        assert_eq!(parse_task_bullet("Normal bullet"), None);
    }

    #[test]
    fn formats_checkbox_symbols() {
        assert_eq!(task_prefix_span("", false).content.as_ref(), "☐ ");
        assert_eq!(task_prefix_span("  ", true).content.as_ref(), "  ☑ ");
    }
}
