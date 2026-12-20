//! Chat blocks (`render_ui` calls and `mexerica-ui` fences) as text in the CLI: the terminal
//! draws no block, so it shows the Markdown fallback the server stores with each one, and never
//! the block's JSON.

use serde_json::Value;
use unicode_width::UnicodeWidthStr;

use crate::transcript::tool_name;

const FENCE_INFO: &str = "mexerica-ui";

fn is_render_ui(name: &str) -> bool {
    name == "render_ui" || name.ends_with("__render_ui")
}

fn fallback_of(value: &Value) -> String {
    value["fallback"].as_str().map(str::trim).unwrap_or_default().to_string()
}

/// A `render_ui` part's text once it has its result; `None` for any other part.
pub fn part_text(part: &Value) -> Option<String> {
    if !is_render_ui(tool_name(part)) {
        return None;
    }
    Some(with_columns(&fallback_of(&part["output"])))
}

/// The text of a `mexerica-ui` fence's body.
pub fn fence_text(body: &str) -> String {
    serde_json::from_str::<Value>(body).map(|value| with_columns(&fallback_of(&value))).unwrap_or_default()
}

fn cells(row: &str) -> Vec<String> {
    let row = row.trim().trim_start_matches('|').trim_end_matches('|');
    row.split('|').map(|cell| cell.trim().replace("\\|", "|")).collect()
}

fn is_rule(row: &[String]) -> bool {
    row.iter().all(|cell| !cell.is_empty() && cell.chars().all(|c| matches!(c, '-' | ':')))
}

/// A block's Markdown with its tables set in aligned columns, as a terminal reads them.
pub fn with_columns(text: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut table: Vec<Vec<String>> = Vec::new();
    let flush = |table: &mut Vec<Vec<String>>, out: &mut Vec<String>| {
        let widths: Vec<usize> = (0..table.iter().map(Vec::len).max().unwrap_or(0))
            .map(|i| table.iter().filter_map(|row| row.get(i)).map(|c| c.width()).max().unwrap_or(0))
            .collect();
        for row in table.drain(..) {
            let line: Vec<String> = row
                .iter()
                .enumerate()
                .map(|(i, cell)| format!("{cell}{}", " ".repeat(widths[i] - cell.width())))
                .collect();
            out.push(line.join("  ").trim_end().to_string());
        }
    };
    for line in text.lines() {
        if line.trim_start().starts_with('|') {
            let row = cells(line);
            if !is_rule(&row) {
                table.push(row);
            }
            continue;
        }
        flush(&mut table, &mut out);
        out.push(line.to_string());
    }
    flush(&mut table, &mut out);
    out.join("\n")
}

/// The fence a line opens when it starts a `mexerica-ui` block: its character and length.
pub fn opens_fence(raw: &str) -> Option<(char, usize)> {
    let trimmed = raw.trim();
    let mark = trimmed.chars().next().filter(|c| matches!(c, '`' | '~'))?;
    let run = trimmed.chars().take_while(|&c| c == mark).count();
    (run >= 3 && trimmed[run..].trim() == FENCE_INFO).then_some((mark, run))
}

/// Whether a line closes the fence that `opens_fence` returned.
pub fn closes_fence(raw: &str, (mark, run): (char, usize)) -> bool {
    let trimmed = raw.trim();
    trimmed.chars().take_while(|&c| c == mark).count() >= run && trimmed.trim_start_matches(mark).is_empty()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::render::Markdown;

    fn shown(text: &str) -> Vec<String> {
        let mut markdown = Markdown::default();
        text.lines()
            .flat_map(|l| markdown.lines(l))
            .map(|line| line.spans.iter().map(|s| s.content.to_string()).collect())
            .collect()
    }

    #[test]
    fn a_fence_shows_its_fallback_not_its_json() {
        let block = json!({
            "v": 1,
            "type": "info-card",
            "props": { "title": "Pedidos da semana", "stats": [{ "label": "Pedidos", "value": 1240 }] },
            "fallback": "**Pedidos da semana**\n\n- Pedidos: 1240"
        });
        let lines = shown(&format!("Resumo:\n\n```mexerica-ui\n{block}\n```\nFim."));
        assert_eq!(lines, ["Resumo:", "", "Pedidos da semana", "", "• Pedidos: 1240", "Fim."]);
    }

    #[test]
    fn a_fence_without_a_fallback_or_still_open_shows_nothing() {
        assert_eq!(shown("A\n~~~~mexerica-ui\n{not json\n~~~~\nB"), ["A", "B"]);
        assert_eq!(shown("A\n```mexerica-ui\n{\"v\":1"), ["A"]);
    }

    #[test]
    fn a_table_is_set_in_columns() {
        let table = "**Pedidos atrasados**\n\n| Pedido | Cliente | Dias |\n| --- | --- | ---: |\n| 1001 | Loja Exemplo | 2 |\n| 1002 | Mercado Fictício | 4 |";
        assert_eq!(
            with_columns(table),
            "**Pedidos atrasados**\n\nPedido  Cliente           Dias\n1001    Loja Exemplo      2\n1002    Mercado Fictício  4"
        );
    }

    #[test]
    fn other_fences_stay_code() {
        let lines = shown("```json\n{}\n```");
        assert_eq!(lines, ["  {}"]);
    }

    #[test]
    fn a_render_ui_part_reads_its_fallback() {
        let part = json!({ "type": "tool-render_ui", "output": { "fallback": "> [!TIP]\n> Dica" } });
        assert_eq!(part_text(&part).as_deref(), Some("> [!TIP]\n> Dica"));
        let failed = json!({ "toolName": "mcp__tools__render_ui", "state": "output-error" });
        assert_eq!(part_text(&failed).as_deref(), Some(""));
        assert_eq!(part_text(&json!({ "toolName": "render_chart" })), None);
    }
}
