//! Formats `render_chart` pie and donut payloads as descending text lists in the CLI.

use serde_json::Value;

/// Formats a `render_chart` `pie` or `donut` payload as:
/// `<title>\n- <label> — <value> (<pct>%)` sorted descending by value.
pub fn format_pie_chart_output(part: &Value) -> Option<String> {
    let payload = if part["output"]["xKey"].is_string() {
        &part["output"]
    } else if part["input"]["xKey"].is_string() {
        &part["input"]
    } else {
        return None;
    };
    let chart_type = payload["type"].as_str()?;
    if chart_type != "pie" && chart_type != "donut" {
        return None;
    }
    let title = payload["title"].as_str().unwrap_or_default();
    let x_key = payload["xKey"].as_str()?;
    let series_key = payload["series"].as_array()?.first()?["key"].as_str()?;
    let rows = payload["data"].as_array()?;

    let mut items: Vec<(String, f64)> = rows
        .iter()
        .filter_map(|row| {
            let value = row[series_key].as_f64()?;
            if !value.is_finite() || value < 0.0 {
                return None;
            }
            let label = match &row[x_key] {
                Value::String(s) => s.trim().to_string(),
                Value::Number(n) => n.to_string(),
                _ => String::new(),
            };
            Some((if label.is_empty() { "—".to_string() } else { label }, value))
        })
        .collect();

    let total: f64 = items.iter().map(|(_, v)| *v).sum();
    if total <= 0.0 {
        return None;
    }
    items.sort_by(|a, b| b.1.total_cmp(&a.1));

    let mut lines = Vec::with_capacity(items.len() + 1);
    if !title.is_empty() {
        lines.push(title.to_string());
    }
    for (label, value) in items {
        let pct = ((value / total) * 100.0).round() as i64;
        let val_str = if (value - value.round()).abs() < 1e-6 {
            format!("{}", value.round() as i64)
        } else {
            format!("{value:.2}")
        };
        lines.push(format!("- {label} — {val_str} ({pct}%)"));
    }
    Some(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn formats_pie_and_donut_descending_with_percentages() {
        let part = json!({
            "toolName": "render_chart",
            "output": {
                "type": "pie",
                "title": "Leads by channel",
                "xKey": "channel",
                "series": [{"key": "leads"}],
                "data": [
                    {"channel": "Direct", "leads": 15},
                    {"channel": "Organic", "leads": 60},
                    {"channel": "Referral", "leads": 25}
                ]
            }
        });
        assert_eq!(
            format_pie_chart_output(&part).as_deref(),
            Some("Leads by channel\n- Organic — 60 (60%)\n- Referral — 25 (25%)\n- Direct — 15 (15%)")
        );
    }

    #[test]
    fn ignores_non_pie_charts() {
        let part = json!({
            "output": { "type": "bar", "title": "Bar", "xKey": "x", "series": [{"key": "y"}], "data": [{"x": "A", "y": 1}] }
        });
        assert_eq!(format_pie_chart_output(&part), None);
    }
}
