//! Renders `@mexerica/chat-ui` blocks (`render_ui` tool parts and `mexerica-ui` fences) as
//! readable terminal Markdown: column-aligned tables, localized callout prefixes, and clean text
//! fallbacks with no raw JSON or internal tool names.

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use serde_json::Value;
use unicode_width::UnicodeWidthStr;

use crate::mexerica::lang::tr_in;
use crate::render::{dim, Markdown};
use crate::transcript::tool_state;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Align {
    Left,
    Center,
    Right,
}

/// Whether `name` identifies the `render_ui` catalog tool (direct or namespaced).
pub fn is_render_ui(name: &str) -> bool {
    name == "render_ui" || name.ends_with("__render_ui")
}

/// Whether an opening fence line (`trimmed` starting with `run` copies of `mark`) is `mexerica-ui`.
pub fn is_ui_fence_open(trimmed: &str, mark: char, run: usize) -> bool {
    let Some(rest) = trimmed.get(run * mark.len_utf8()..) else { return false };
    rest.trim().eq_ignore_ascii_case("mexerica-ui")
}

/// Whether a line looks like part of a Markdown pipe table.
pub fn is_table_line(raw: &str) -> bool {
    let t = raw.trim();
    t.starts_with('|') && t.len() >= 3 && t.matches('|').count() >= 2
}

/// Extracts the Markdown fallback from a validated or raw block JSON value.
/// Prefers the server-populated `fallback` field; synthesizes clean Markdown for the 4 Phase 1
/// block types when absent; falls back to a localized notice for invalid/unknown payloads.
pub fn extract_block_fallback_in(value: &Value, lang: Option<&str>) -> String {
    if let Some(fb) = value.get("fallback").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        return fb.to_string();
    }
    if let Some(rendered) = synthesize_block_markdown(value) {
        return rendered;
    }
    tr_in(lang, "Visual block unavailable in the terminal.", &[])
}

pub fn extract_block_fallback(value: &Value) -> String {
    extract_block_fallback_in(value, crate::mexerica::lang::current())
}

fn synthesize_block_markdown(value: &Value) -> Option<String> {
    let block_type = value.get("type").and_then(Value::as_str)?;
    let props = value.get("props")?.as_object()?;
    match block_type {
        "info-card" => synthesize_info_card(props),
        "callout" => synthesize_callout(props),
        "data-table" => synthesize_data_table(props),
        "sources" => synthesize_sources(props),
        _ => None,
    }
}

fn synthesize_info_card(props: &serde_json::Map<String, Value>) -> Option<String> {
    let title = props.get("title")?.as_str()?.trim();
    if title.is_empty() {
        return None;
    }
    let stats = props.get("stats")?.as_array()?;
    let mut sections = Vec::new();
    let heading = match props.get("subtitle").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        Some(sub) => format!("**{title}**\n{sub}"),
        None => format!("**{title}**"),
    };
    sections.push(heading);

    let mut stat_lines = Vec::new();
    for stat in stats {
        let Some(label) = stat.get("label").and_then(Value::as_str) else { continue };
        let val = match stat.get("value") {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            _ => continue,
        };
        let with_unit = match stat.get("unit").and_then(Value::as_str).filter(|u| !u.is_empty()) {
            Some(u) => format!("{val} {u}"),
            None => val,
        };
        let line = match stat.get("delta").and_then(Value::as_object) {
            Some(delta) => {
                let arrow = match delta.get("direction").and_then(Value::as_str) {
                    Some("up") => "▲",
                    Some("down") => "▼",
                    _ => "→",
                };
                let dv = delta.get("value").and_then(Value::as_str).unwrap_or_default();
                format!("- {label}: {with_unit} ({arrow} {dv})")
            }
            None => format!("- {label}: {with_unit}"),
        };
        stat_lines.push(line);
    }
    if !stat_lines.is_empty() {
        sections.push(stat_lines.join("\n"));
    }
    let mut meta = Vec::new();
    if let Some(src) = props.get("source").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        meta.push(src);
    }
    if let Some(as_of) = props.get("asOf").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        meta.push(as_of);
    }
    if !meta.is_empty() {
        sections.push(format!("*{}*", meta.join(" · ")));
    }
    Some(sections.join("\n\n"))
}

fn synthesize_callout(props: &serde_json::Map<String, Value>) -> Option<String> {
    let tone = props.get("tone")?.as_str()?;
    let body = props.get("body")?.as_str()?.trim();
    if body.is_empty() {
        return None;
    }
    let marker = match tone {
        "note" => "NOTE",
        "tip" | "success" => "TIP",
        "important" => "IMPORTANT",
        "warning" => "WARNING",
        "caution" => "CAUTION",
        _ => "NOTE",
    };
    let title = props.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    let mut lines = vec![match title {
        Some(t) => format!("> [!{marker}] {t}"),
        None => format!("> [!{marker}]"),
    }];
    for line in body.lines() {
        if line.is_empty() {
            lines.push(">".to_string());
        } else {
            lines.push(format!("> {line}"));
        }
    }
    if let Some(link) = props.get("link").and_then(Value::as_object) {
        if let (Some(label), Some(url)) =
            (link.get("label").and_then(Value::as_str), link.get("url").and_then(Value::as_str))
        {
            lines.push(format!("> {label} ({url})"));
        }
    }
    Some(lines.join("\n"))
}

fn synthesize_data_table(props: &serde_json::Map<String, Value>) -> Option<String> {
    let cols = props.get("columns")?.as_array()?;
    let rows = props.get("rows")?.as_array()?;
    if cols.is_empty() {
        return None;
    }
    let mut sections = Vec::new();
    if let Some(title) = props.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        sections.push(format!("**{title}**"));
    }
    let mut col_defs: Vec<(&str, &str, &str)> = Vec::new();
    for col in cols {
        let Some(key) = col.get("key").and_then(Value::as_str) else { continue };
        let label = col.get("label").and_then(Value::as_str).unwrap_or(key);
        let align =
            col.get("align").and_then(Value::as_str).unwrap_or_else(|| match col.get("type").and_then(Value::as_str) {
                Some("number" | "currency" | "percent") => "right",
                _ => "left",
            });
        col_defs.push((key, label, align));
    }
    if col_defs.is_empty() {
        return None;
    }
    let header = format!("| {} |", col_defs.iter().map(|(_, l, _)| *l).collect::<Vec<_>>().join(" | "));
    let sep = format!(
        "| {} |",
        col_defs
            .iter()
            .map(|(_, _, a)| match *a {
                "right" => "---:",
                "center" => ":---:",
                _ => "---",
            })
            .collect::<Vec<_>>()
            .join(" | ")
    );
    let mut table_lines = vec![header, sep];
    for row in rows.iter().take(20) {
        let cells: Vec<String> = col_defs.iter().map(|(key, _, _)| format_cell(row.get(*key))).collect();
        table_lines.push(format!("| {} |", cells.join(" | ")));
    }
    sections.push(table_lines.join("\n"));
    if let Some(caption) = props.get("caption").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
        sections.push(format!("*{caption}*"));
    }
    Some(sections.join("\n\n"))
}

fn format_cell(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => "—".to_string(),
        Some(Value::String(s)) => s.replace('|', "\\|"),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Object(o)) => o.get("label").and_then(Value::as_str).unwrap_or("—").replace('|', "\\|"),
        Some(other) => other.to_string().replace('|', "\\|"),
    }
}

fn synthesize_sources(props: &serde_json::Map<String, Value>) -> Option<String> {
    let items = props.get("items")?.as_array()?;
    if items.is_empty() {
        return None;
    }
    let title =
        props.get("title").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("Sources");
    let mut list = Vec::new();
    for item in items {
        let id = item.get("id").and_then(Value::as_i64).unwrap_or(0);
        let item_title = item.get("title").and_then(Value::as_str).unwrap_or_default();
        if let Some(url) = item.get("url").and_then(Value::as_str) {
            list.push(format!("- [{id}] {item_title} ({url})"));
        } else if let Some(file) = item.get("fileRef").and_then(Value::as_object) {
            let name = file.get("name").and_then(Value::as_str).unwrap_or_default();
            match file.get("page").and_then(Value::as_i64) {
                Some(p) => list.push(format!("- [{id}] {item_title} — {name} (p. {p})")),
                None => list.push(format!("- [{id}] {item_title} — {name}")),
            }
        } else {
            list.push(format!("- [{id}] {item_title}"));
        }
    }
    Some(format!("{title}:\n\n{}", list.join("\n")))
}

/// Renders a Markdown string through the CLI renderer (supporting callouts, checklists, and
/// column-aligned tables).
pub fn render_markdown_lines(markdown: &str) -> Vec<Line<'static>> {
    let mut md = Markdown::default();
    let mut out = Vec::new();
    for line in markdown.lines() {
        out.extend(md.push_line(line));
    }
    out.extend(md.finish());
    out
}

/// Renders the raw body of a `mexerica-ui` fence as styled terminal lines.
pub fn render_ui_fence_body(body: &str) -> Vec<Line<'static>> {
    let fallback = match serde_json::from_str::<Value>(body) {
        Ok(value) => extract_block_fallback(&value),
        Err(_) => tr_in(crate::mexerica::lang::current(), "Visual block unavailable in the terminal.", &[]),
    };
    render_markdown_lines(&fallback)
}

/// Renders a `render_ui` tool part as readable terminal Markdown (never raw JSON or tool name).
pub fn render_ui_tool_part(part: &Value) -> Vec<Line<'static>> {
    let state = tool_state(part);
    match state {
        "output-available" => {
            let payload = if !part["output"].is_null() { &part["output"] } else { &part["input"] };
            render_markdown_lines(&extract_block_fallback(payload))
        }
        "output-error" => {
            if let Some(fb) =
                part["input"].get("fallback").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
            {
                return render_markdown_lines(fb);
            }
            let msg = tr_in(crate::mexerica::lang::current(), "Visual block unavailable in the terminal.", &[]);
            vec![Line::from(Span::styled(msg, dim()))]
        }
        _ => {
            let label = tr_in(crate::mexerica::lang::current(), "Showing a visual block", &[]);
            vec![Line::from(vec![
                Span::styled("• ", Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD)),
                Span::styled(label, dim()),
            ])]
        }
    }
}

fn split_pipe_row(line: &str) -> Vec<String> {
    let trimmed = line.trim().trim_start_matches('|').trim_end_matches('|');
    let mut cells = Vec::new();
    let mut current = String::new();
    let mut escaped = false;
    for ch in trimmed.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '|' {
            cells.push(current.trim().to_string());
            current.clear();
        } else {
            current.push(ch);
        }
    }
    cells.push(current.trim().to_string());
    cells
}

fn parse_separator(line: &str) -> Option<Vec<Align>> {
    let cells = split_pipe_row(line);
    if cells.is_empty() {
        return None;
    }
    let mut aligns = Vec::with_capacity(cells.len());
    for cell in cells {
        let c = cell.trim();
        let left = c.starts_with(':');
        let right = c.ends_with(':');
        let core = c.trim_start_matches(':').trim_end_matches(':');
        if core.len() < 3 || !core.chars().all(|x| x == '-') {
            return None;
        }
        aligns.push(match (left, right) {
            (true, true) => Align::Center,
            (false, true) => Align::Right,
            _ => Align::Left,
        });
    }
    Some(aligns)
}

fn pad_cell(text: &str, width: usize, align: Align) -> String {
    let w = UnicodeWidthStr::width(text);
    if w >= width {
        return text.to_string();
    }
    let pad = width - w;
    match align {
        Align::Left => format!("{text}{}", " ".repeat(pad)),
        Align::Right => format!("{}{text}", " ".repeat(pad)),
        Align::Center => {
            let left = pad / 2;
            let right = pad - left;
            format!("{}{text}{}", " ".repeat(left), " ".repeat(right))
        }
    }
}

/// Renders buffered Markdown pipe-table lines into aligned columns. If the buffer is not a valid
/// pipe table (missing header separator), falls back to rendering each line as plain text.
pub fn render_table_lines(rows: &[String]) -> Option<Vec<Line<'static>>> {
    if rows.len() < 2 {
        return None;
    }
    let aligns = parse_separator(&rows[1])?;
    let header = split_pipe_row(&rows[0]);
    let data: Vec<Vec<String>> = rows[2..].iter().map(|r| split_pipe_row(r)).collect();
    let cols = header.len().max(aligns.len()).max(data.iter().map(Vec::len).max().unwrap_or(0));
    if cols == 0 {
        return None;
    }
    let mut widths = vec![0usize; cols];
    for (i, cell) in header.iter().enumerate() {
        widths[i] = widths[i].max(UnicodeWidthStr::width(cell.as_str()));
    }
    for row in &data {
        for (i, cell) in row.iter().enumerate() {
            widths[i] = widths[i].max(UnicodeWidthStr::width(cell.as_str()));
        }
    }

    let mut out = Vec::with_capacity(data.len() + 2);
    let sep_span = || Span::styled(" │ ", dim());

    // Header row (bold).
    let mut header_spans = Vec::new();
    for i in 0..cols {
        if i > 0 {
            header_spans.push(sep_span());
        }
        let cell = header.get(i).map(String::as_str).unwrap_or("");
        let align = aligns.get(i).copied().unwrap_or(Align::Left);
        header_spans
            .push(Span::styled(pad_cell(cell, widths[i], align), Style::default().add_modifier(Modifier::BOLD)));
    }
    out.push(Line::from(header_spans));

    // Rule row.
    let rule = widths.iter().map(|&w| "─".repeat(w.max(1))).collect::<Vec<_>>().join("─┼─");
    out.push(Line::from(Span::styled(rule, dim())));

    // Body rows.
    for row in data {
        let mut spans = Vec::new();
        for i in 0..cols {
            if i > 0 {
                spans.push(sep_span());
            }
            let cell = row.get(i).map(String::as_str).unwrap_or("");
            let align = aligns.get(i).copied().unwrap_or(Align::Left);
            spans.push(Span::raw(pad_cell(cell, widths[i], align)));
        }
        out.push(Line::from(spans));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn lines_text(lines: &[Line<'_>]) -> String {
        lines
            .iter()
            .map(|l| l.spans.iter().map(|s| s.content.as_ref()).collect::<String>())
            .collect::<Vec<_>>()
            .join("\n")
    }

    #[test]
    fn renders_all_four_phase1_blocks_cleanly_without_raw_json() {
        let info_card = json!({
            "type": "tool-render_ui",
            "toolName": "render_ui",
            "state": "output-available",
            "output": {
                "v": 1,
                "type": "info-card",
                "props": {
                    "title": "Pedidos da semana",
                    "stats": [
                        { "label": "Pedidos", "value": 1240, "delta": { "value": "12%", "direction": "up" } },
                        { "label": "Ticket médio", "value": "R$ 185" }
                    ],
                    "source": "ERP Vendas"
                },
                "fallback": "**Pedidos da semana**\n\n- Pedidos: 1240 (▲ 12%)\n- Ticket médio: R$ 185\n\n*ERP Vendas*"
            }
        });
        let info_out = lines_text(&crate::render::tool(&info_card));
        assert!(info_out.contains("Pedidos da semana"));
        assert!(info_out.contains("• Pedidos: 1240 (▲ 12%)"));
        assert!(!info_out.contains("render_ui"));
        assert!(!info_out.contains("\"props\""));

        let callout = json!({
            "v": 1,
            "type": "callout",
            "props": { "tone": "warning", "title": "Manutenção", "body": "Janela às 03h00." },
            "fallback": "> [!WARNING] Manutenção\n> Janela às 03h00."
        });
        let callout_out = lines_text(&render_ui_fence_body(&callout.to_string()));
        assert!(callout_out.contains("Manutenção"));
        assert!(callout_out.contains("Janela às 03h00."));
        assert!(!callout_out.contains("[!WARNING]"));

        let table = json!({
            "v": 1,
            "type": "data-table",
            "props": {
                "title": "Vendas por região",
                "columns": [
                    { "key": "regiao", "label": "Região", "type": "text" },
                    { "key": "total", "label": "Total", "type": "number" }
                ],
                "rows": [
                    { "regiao": "Sul", "total": 420 },
                    { "regiao": "Sudeste", "total": 1280 }
                ]
            },
            "fallback": "**Vendas por região**\n\n| Região | Total |\n| --- | ---: |\n| Sul | 420 |\n| Sudeste | 1280 |"
        });
        let table_out = lines_text(&render_ui_fence_body(&table.to_string()));
        assert!(table_out.contains("Vendas por região"));
        assert!(table_out.contains("Região  │ Total"));
        assert!(table_out.contains("────────┼──────"));
        assert!(table_out.contains("Sul     │   420"));
        assert!(table_out.contains("Sudeste │  1280"));

        let sources = json!({
            "v": 1,
            "type": "sources",
            "props": {
                "title": "Fontes",
                "items": [
                    { "id": 1, "title": "Relatório Q4", "url": "https://docs.example.com/q4" }
                ]
            },
            "fallback": "Fontes:\n\n- [1] Relatório Q4 — docs.example.com (https://docs.example.com/q4)"
        });
        let sources_out = lines_text(&render_ui_fence_body(&sources.to_string()));
        assert!(sources_out.contains("Fontes:"));
        assert!(sources_out.contains("• [1] Relatório Q4"));
        assert!(!sources_out.contains("mexerica-ui"));
    }

    #[test]
    fn markdown_handles_mexerica_ui_fence_and_never_leaks_invalid_json() {
        let mut md = Markdown::default();
        let mut out = Vec::new();
        for line in [
            "Resumo:",
            "```mexerica-ui",
            r#"{"v":1,"type":"info-card","props":{"title":"KPI","stats":[{"label":"Ativos","value":42}]}}"#,
            "```",
            "```mexerica-ui",
            "{broken json",
            "```",
        ] {
            out.extend(md.push_line(line));
        }
        out.extend(md.finish());
        let text = lines_text(&out);
        assert!(text.contains("Resumo:"));
        assert!(text.contains("KPI"));
        assert!(text.contains("• Ativos: 42"));
        assert!(!text.contains("mexerica-ui"));
        assert!(!text.contains("{broken json"));
    }

    #[test]
    fn streaming_render_ui_hides_raw_tool_name() {
        let part = json!({ "type": "tool-render_ui", "toolName": "render_ui", "state": "input-streaming" });
        let text = lines_text(&crate::render::tool(&part));
        assert!(!text.contains("render_ui"));
        assert!(!text.trim().is_empty());
    }
}
