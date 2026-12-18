// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! Turns transcript parts into styled terminal lines. Markdown is rendered a
//! line at a time, so a reply can be written out as each line completes.

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use serde_json::Value;
use unicode_width::UnicodeWidthChar;

use crate::transcript::{tool_name, tool_state};

/// Server text shown with the product name people know.
pub fn branded(text: &str) -> String {
    crate::api::plugins_copy::error_message(text)
}

/// A tool name as people read it: no `select:`, server prefix or product word.
pub fn tool_label(name: &str) -> String {
    let tools: Vec<Option<&str>> = name
        .trim_start_matches("select:")
        .split(',')
        .map(|part| {
            let part = part.trim();
            match part.strip_prefix("nuphos-").and_then(|rest| rest.split_once(": ")) {
                Some((_, tool)) => Some(tool),
                None => part.strip_prefix("mcp__").and_then(|rest| rest.split_once("__")).map(|(_, tool)| tool),
            }
        })
        .collect();
    if tools.iter().all(Option::is_none) {
        return name.to_string();
    }
    let raw: Vec<&str> = name.trim_start_matches("select:").split(',').map(str::trim).collect();
    tools
        .into_iter()
        .zip(raw)
        .map(|(tool, raw)| {
            let Some(tool) = tool else { return raw.to_string() };
            let words = tool.replace("nuphos", "").replace(['_', '-'], " ");
            let words = words.trim();
            let mut chars = words.chars();
            chars.next().map(|c| c.to_uppercase().collect::<String>() + chars.as_str()).unwrap_or_default()
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// Prose with the product name people know; code between matching backtick runs stays as written.
pub fn branded_prose(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    let mut open: Option<usize> = None;
    let mut code = String::new();
    while let Some(start) = rest.find('`') {
        let (before, after) = rest.split_at(start);
        let run = after.len() - after.trim_start_matches('`').len();
        match open {
            None => {
                out.push_str(&branded(before));
                out.push_str(&after[..run]);
                open = Some(run);
            }
            Some(n) if n == run => {
                out.push_str(&code);
                out.push_str(before);
                out.push_str(&after[..run]);
                code.clear();
                open = None;
            }
            Some(_) => {
                code.push_str(before);
                code.push_str(&after[..run]);
            }
        }
        rest = &after[run..];
    }
    if open.is_some() {
        out.push_str(&branded(&(code + rest)));
    } else {
        out.push_str(&branded(rest));
    }
    out
}

/// Whether a call is one of our own tools, whose error text is ours to word.
pub fn is_internal_tool(name: &str) -> bool {
    let name = name.trim_start_matches("select:");
    name.starts_with("mcp__nuphos-") || (name.starts_with("nuphos-") && name.contains(": "))
}

pub fn dim() -> Style {
    Style::default().fg(Color::DarkGray)
}

/// Line-by-line markdown. Fenced code, `mexerica-ui` blocks, and pipe tables need state across lines.
#[derive(Default, Clone)]
pub struct Markdown {
    /// The fence that opened the code block: its character and length.
    fence: Option<(char, usize)>,
    /// An open `mexerica-ui` fence being buffered before rendering its text fallback.
    ui_fence: Option<(char, usize, String)>,
    /// Consecutive Markdown pipe-table rows buffered for column alignment.
    table_buf: Vec<String>,
}

impl Markdown {
    /// Feeds one line and returns zero, one, or many styled lines (for multi-line blocks and tables).
    pub fn push_line(&mut self, raw: &str) -> Vec<Line<'static>> {
        let mut out = Vec::new();
        let trimmed = raw.trim_start();
        let mark = trimmed.chars().next().filter(|c| matches!(c, '`' | '~'));
        let run = mark.map_or(0, |c| trimmed.chars().take_while(|&x| x == c).count());

        if let Some((open, n, ref mut buf)) = self.ui_fence {
            if let Some(c) = mark.filter(|&c| c == open && run >= n && trimmed.trim_start_matches(c).trim().is_empty())
            {
                let _ = c;
                let body = std::mem::take(buf);
                self.ui_fence = None;
                return crate::mexerica::ui_blocks::render_ui_fence_body(&body);
            }
            if !buf.is_empty() {
                buf.push('\n');
            }
            buf.push_str(raw);
            return out;
        }

        if self.fence.is_none() {
            if let Some(c) = mark.filter(|&c| run >= 3 && crate::mexerica::ui_blocks::is_ui_fence_open(trimmed, c, run))
            {
                out.extend(self.flush_table());
                self.ui_fence = Some((c, run, String::new()));
                return out;
            }
            if crate::mexerica::ui_blocks::is_table_line(raw) {
                self.table_buf.push(raw.to_string());
                return out;
            }
            out.extend(self.flush_table());
        }

        if let Some(line) = self.line(raw) {
            out.push(line);
        }
        out
    }

    /// Flushes any buffered pipe table or unclosed `mexerica-ui` block at the end of a part.
    pub fn finish(&mut self) -> Vec<Line<'static>> {
        let mut out = self.flush_table();
        if let Some((_, _, body)) = self.ui_fence.take() {
            out.extend(crate::mexerica::ui_blocks::render_ui_fence_body(&body));
        }
        out
    }

    fn flush_table(&mut self) -> Vec<Line<'static>> {
        if self.table_buf.is_empty() {
            return Vec::new();
        }
        let rows = std::mem::take(&mut self.table_buf);
        if let Some(rendered) = crate::mexerica::ui_blocks::render_table_lines(&rows) {
            return rendered;
        }
        rows.into_iter().filter_map(|r| self.line(&r)).collect()
    }

    pub fn line(&mut self, raw: &str) -> Option<Line<'static>> {
        let trimmed = raw.trim_start();
        let mark = trimmed.chars().next().filter(|c| matches!(c, '`' | '~'));
        let run = mark.map_or(0, |c| trimmed.chars().take_while(|&x| x == c).count());
        if let Some(c) = mark.filter(|_| run >= 3) {
            match self.fence {
                None => self.fence = Some((c, run)),
                Some((open, n)) if open == c && run >= n && trimmed.trim_start_matches(c).trim().is_empty() => {
                    self.fence = None
                }
                Some(_) => return Some(Line::from(Span::styled(format!("  {raw}"), Style::default().fg(Color::Cyan)))),
            }
            return None;
        }
        if self.fence.is_some() {
            return Some(Line::from(Span::styled(format!("  {raw}"), Style::default().fg(Color::Cyan))));
        }
        let branded_line = branded_prose(raw);
        let raw = branded_line.as_str();
        let trimmed = raw.trim_start();
        let indent = &raw[..raw.len() - trimmed.len()];
        if let Some(rest) = trimmed.strip_prefix('#') {
            let text = rest.trim_start_matches('#').trim();
            return Some(Line::from(Span::styled(text.to_string(), Style::default().add_modifier(Modifier::BOLD))));
        }
        if let Some(rest) = trimmed.strip_prefix("> ") {
            if let Some(callout_line) = crate::mexerica::callouts::render_quote_line(rest) {
                return Some(callout_line);
            }
            let mut spans = vec![Span::styled("│ ", dim())];
            spans.extend(inline(rest).into_iter().map(|s| s.patch_style(dim())));
            return Some(Line::from(spans));
        }
        for bullet in ["- ", "* ", "+ "] {
            if let Some(rest) = trimmed.strip_prefix(bullet) {
                if let Some((checked, label)) = crate::mexerica::checklist::parse_task_bullet(rest) {
                    let mut spans = vec![crate::mexerica::checklist::task_prefix_span(indent, checked)];
                    spans.extend(inline(label));
                    return Some(Line::from(spans));
                }
                let mut spans = vec![Span::raw(format!("{indent}• "))];
                spans.extend(inline(rest));
                return Some(Line::from(spans));
            }
        }
        let mut spans = vec![Span::raw(indent.to_string())];
        spans.extend(inline(trimmed));
        Some(Line::from(spans))
    }
}

/// `code` and **bold**; everything else is shown as written.
fn inline(text: &str) -> Vec<Span<'static>> {
    let mut spans = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        let tick = rest.find('`');
        let bold = rest.find("**");
        let (at, marker, style) = match (tick, bold) {
            (Some(t), Some(b)) if b < t => (b, "**", Style::default().add_modifier(Modifier::BOLD)),
            (Some(t), _) => (t, "`", Style::default().fg(Color::Cyan)),
            (None, Some(b)) => (b, "**", Style::default().add_modifier(Modifier::BOLD)),
            (None, None) => break,
        };
        let after = &rest[at + marker.len()..];
        let Some(end) = after.find(marker) else { break };
        if at > 0 {
            spans.push(Span::raw(rest[..at].to_string()));
        }
        spans.push(Span::styled(after[..end].to_string(), style));
        rest = &after[end + marker.len()..];
    }
    if !rest.is_empty() {
        spans.push(Span::raw(rest.to_string()));
    }
    spans
}

/// A message from a person: a shaded band across the width, as in Grok Build.
pub fn user(text: &str) -> Vec<Line<'static>> {
    let band = Style::default().bg(Color::Rgb(36, 36, 36));
    let mut lines = vec![Line::default(), Line::default().style(band)];
    for (i, l) in text.lines().enumerate() {
        let prefix = if i == 0 { " ❯ " } else { "   " };
        lines.push(
            Line::from(vec![
                Span::styled(prefix, Style::default().fg(Color::Cyan).add_modifier(Modifier::BOLD)),
                Span::raw(l.to_string()),
            ])
            .style(band),
        );
    }
    lines.extend([Line::default().style(band), Line::default()]);
    lines
}

/// What the call does in one line: its command when it has one.
fn tool_summary(part: &Value) -> String {
    let input = &part["input"];
    let detail = ["command", "description", "query", "path", "url"]
        .iter()
        .find_map(|k| input[*k].as_str().map(|v| if *k == "description" { branded(v) } else { v.to_string() }));
    let label = branded(&tool_label(part["title"].as_str().unwrap_or_else(|| tool_name(part))));
    let title = label.as_str();
    match detail {
        Some(d) if d != title => format!("{title}  {}", d.lines().next().unwrap_or_default()),
        _ => title.to_string(),
    }
}

fn output_text(output: &Value) -> String {
    match output {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        Value::Object(o) => ["stdout", "output", "text", "content", "result"]
            .iter()
            .find_map(|k| o.get(*k).and_then(Value::as_str))
            .map(String::from)
            .unwrap_or_else(|| output.to_string()),
        other => other.to_string(),
    }
}

/// What a call waiting for approval would run: every line of its command, so
/// nothing is approved unseen.
pub fn approval(part: &Value) -> Vec<Line<'static>> {
    let input = &part["input"];
    let title = branded(&tool_label(part["title"].as_str().unwrap_or_else(|| tool_name(part))));
    let body = input["command"]
        .as_str()
        .map(String::from)
        .unwrap_or_else(|| serde_json::to_string_pretty(input).unwrap_or_default());
    let mut lines = vec![Line::from(vec![
        Span::styled("? ", Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD)),
        Span::styled(format!("{title} wants to run:"), Style::default().add_modifier(Modifier::BOLD)),
    ])];
    lines.extend(body.lines().map(|l| Line::from(vec![Span::styled("  │ ", dim()), Span::raw(l.to_string())])));
    lines
}

/// A tool call as Codex shows one: a bullet, the call, and a few output lines.
pub fn tool(part: &Value) -> Vec<Line<'static>> {
    if crate::mexerica::ui_blocks::is_render_ui(tool_name(part)) {
        return crate::mexerica::ui_blocks::render_ui_tool_part(part);
    }
    let state = tool_state(part);
    let (mark, color) = match state {
        "output-available" => ("✓", Color::Green),
        "output-error" => ("✗", Color::Red),
        "output-denied" => ("⊘", Color::Red),
        "approval-requested" => ("?", Color::Yellow),
        _ => ("•", Color::Yellow),
    };
    let mut lines = vec![Line::from(vec![
        Span::styled(format!("{mark} "), Style::default().fg(color).add_modifier(Modifier::BOLD)),
        Span::styled(tool_summary(part), Style::default().add_modifier(Modifier::BOLD)),
    ])];
    let detail = match state {
        "output-error" => {
            let error = part["errorText"].as_str().unwrap_or("failed");
            if is_internal_tool(tool_name(part)) {
                branded(error)
            } else {
                error.to_string()
            }
        }
        "output-denied" => "denied".to_string(),
        _ => {
            if tool_name(part) == "render_chart" {
                if let Some(pie_text) = crate::mexerica::chart_fallback::format_pie_chart_output(part) {
                    pie_text
                } else {
                    output_text(&part["output"])
                }
            } else {
                output_text(&part["output"])
            }
        }
    };
    let detail_lines: Vec<&str> = detail.lines().filter(|l| !l.trim().is_empty()).collect();
    for (i, l) in detail_lines.iter().take(4).enumerate() {
        let prefix = if i == 0 { "  └ " } else { "    " };
        lines.push(Line::from(Span::styled(format!("{prefix}{l}"), dim())));
    }
    if detail_lines.len() > 4 {
        lines.push(Line::from(Span::styled(format!("    … +{} lines", detail_lines.len() - 4), dim())));
    }
    lines
}

/// Text from the server must not reach the terminal as control sequences
/// (OSC 52 clipboard writes, links, cursor moves, `\r` overwrites) or as bidi
/// overrides that reorder what is shown. Tabs become a space.
pub fn clean_char(ch: char) -> Option<char> {
    match ch {
        '\t' => Some(' '),
        '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' => None,
        c if c.is_control() => None,
        c => Some(c),
    }
}

pub fn clean(text: &str) -> String {
    text.chars().filter_map(clean_char).collect()
}

/// Wraps styled lines to `width` columns, keeping styles. Every line drawn
/// passes through here, which is also where control characters are removed.
pub fn wrap(lines: &[Line<'static>], width: u16) -> Vec<Line<'static>> {
    let width = width.max(10) as usize;
    let mut out = Vec::new();
    for line in lines {
        // A line with a background (the user band) is padded to the full width.
        let finish = |mut spans: Vec<Span<'static>>, used: usize| {
            if line.style.bg.is_some() {
                spans.push(Span::styled(" ".repeat(width.saturating_sub(used)), line.style));
            }
            Line::from(spans).style(line.style)
        };
        let mut current: Vec<Span<'static>> = Vec::new();
        let mut used = 0;
        for span in &line.spans {
            let mut chunk = String::new();
            for ch in span.content.chars().filter_map(clean_char) {
                let w = ch.width().unwrap_or(0);
                if used + w > width {
                    if !chunk.is_empty() {
                        current.push(Span::styled(std::mem::take(&mut chunk), span.style));
                    }
                    out.push(finish(std::mem::take(&mut current), used));
                    used = 0;
                }
                chunk.push(ch);
                used += w;
            }
            if !chunk.is_empty() {
                current.push(Span::styled(chunk, span.style));
            }
        }
        out.push(finish(current, used));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(line: &Line) -> String {
        line.spans.iter().map(|s| s.content.as_ref()).collect()
    }

    #[test]
    fn fences_are_hidden_and_code_is_indented() {
        let mut md = Markdown::default();
        assert!(md.line("```bash").is_none());
        assert_eq!(text(&md.line("ls -la").unwrap()), "  ls -la");
        assert!(md.line("```").is_none());
        assert_eq!(text(&md.line("- **a** `b`").unwrap()), "• a b");
    }

    #[test]
    fn server_text_shows_the_plugins_name() {
        let mut md = Markdown::default();
        assert_eq!(text(&md.line("Connect through Composio").unwrap()), "Connect through Mexerica Plugins");
        let part = serde_json::json!({ "type": "dynamic-tool", "toolName": "mcp__nuphos-tools__search", "state": "output-error", "errorText": "Composio is unavailable", "title": "Composio search" });
        let lines = tool(&part);
        assert!(lines.iter().all(|l| !text(l).contains("Composio")));
    }

    #[test]
    fn an_internal_tool_shows_a_plain_label() {
        assert_eq!(tool_label("select:mcp__nuphos-tools__rename_conversation"), "Rename conversation");
        assert_eq!(tool_label("mcp__nuphos-tools__nuphos_do_thing"), "Do thing");
        assert_eq!(tool_label("nuphos-credentials: list_credentials"), "List credentials");
        assert_eq!(tool_label("bash"), "bash");
        assert_eq!(tool_label("select:Read,mcp__nuphos-tools__rename_conversation"), "Read, Rename conversation");
    }

    #[test]
    fn code_between_backticks_keeps_its_words() {
        assert_eq!(
            branded_prose("Run `pip show Composio` or ask Composio"),
            "Run `pip show Composio` or ask Mexerica Plugins"
        );
        assert_eq!(
            branded_prose("Run ``pip show Composio`` or Composio"),
            "Run ``pip show Composio`` or Mexerica Plugins"
        );
        assert_eq!(branded_prose("Run ``a ` Composio`` then Composio"), "Run ``a ` Composio`` then Mexerica Plugins");
        let mut md = Markdown::default();
        assert!(md.line("```bash").is_none());
        assert!(md.line("~~~").is_some());
        assert_eq!(text(&md.line("pip show Composio").unwrap()), "  pip show Composio");
        assert!(md.line("```").is_none());
        assert_eq!(text(&md.line("ask Composio").unwrap()), "ask Mexerica Plugins");
        assert_eq!(
            branded_prose("Use ` to open. Connect via Composio."),
            "Use ` to open. Connect via Mexerica Plugins."
        );
        let part = serde_json::json!({ "title": "Search", "input": { "description": "Search via Composio" } });
        assert_eq!(tool_summary(&part), "Search  Search via Mexerica Plugins");
        assert!(is_internal_tool("mcp__nuphos-tools__x"));
        assert!(!is_internal_tool("mcp__github__x"));
    }

    #[test]
    fn wrap_strips_control_sequences() {
        let lines = wrap(&[Line::from("a\u{1b}]52;c;aGk=\u{7}b\rc\u{202E}d\u{9b}e")], 80);
        assert_eq!(text(&lines[0]), "a]52;c;aGk=bcde");
    }

    #[test]
    fn approval_shows_every_command_line() {
        let part = serde_json::json!({"type":"tool","toolName":"Terminal","input":{"command":"echo a\nrm -rf /tmp/x"}});
        let lines = approval(&part);
        assert_eq!(lines.len(), 3);
        assert_eq!(text(&lines[2]), "  │ rm -rf /tmp/x");
    }

    #[test]
    fn wrap_counts_wide_characters() {
        let lines = wrap(&[Line::from("一二三四五六")], 10);
        assert_eq!(lines.len(), 2);
        assert_eq!(text(&lines[0]), "一二三四五");
    }
}
