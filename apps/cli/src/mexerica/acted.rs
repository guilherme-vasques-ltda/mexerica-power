//! What a Bot or Berga changed without asking because it can be undone (MEP-1707), read from the
//! result of the tool that did it, as the app does. The terminal only says what changed: it never
//! announces `actionUndo`, so a turn sent from here keeps asking first.

use serde_json::Value;

use crate::mexerica::lang::tr;
use crate::transcript::{tool_name, tool_state};

const MAX_TEXT: usize = 12_000;

/// The object in `value`, whether it came as one or as JSON text.
fn object(value: &Value) -> Option<Value> {
    let read = match value.as_str() {
        Some(text) if text.len() < MAX_TEXT => serde_json::from_str(text).ok()?,
        Some(_) => return None,
        None => value.clone(),
    };
    read.is_object().then_some(read)
}

/// The tool's own payload, whether it arrived structured, as its one text block or bare.
fn payload(output: &Value) -> Option<Value> {
    let outer = object(output)?;
    if let Some(structured) = object(&outer["structuredContent"]) {
        return Some(structured);
    }
    let text = match outer["content"].as_array().map(Vec::as_slice) {
        Some([block]) if block["type"] == "text" => object(&block["text"]),
        _ => None,
    };
    text.or(Some(outer))
}

fn clip(text: &str) -> String {
    match text.chars().count() {
        0 => "—".to_string(),
        1..=60 => text.to_string(),
        _ => format!("{}…", text.chars().take(59).collect::<String>()),
    }
}

/// Each value that was replaced: its field, what it was and what it is.
fn changes(value: &Value) -> Vec<(&str, String, String)> {
    let rows = value.as_array().map(Vec::as_slice).unwrap_or_default();
    rows.iter()
        .take(10)
        .filter_map(|row| Some((row["field"].as_str()?, clip(row["from"].as_str()?), clip(row["to"].as_str()?))))
        .collect()
}

fn described((field, from, to): &(&str, String, String)) -> String {
    let name = match *field {
        "name" => "Name",
        "relation" | "category" => "Category",
        "contact" => "Contact",
        "notes" => "Notes",
        "title" => "Title",
        "body" => "Text",
        "face" => "Face",
        "priority" => "Priority",
        "due" => "Date",
        _ => return format!("{from} → {to}"),
    };
    let value = |raw: &str| match (*field, raw) {
        ("priority", "none") => tr("No priority", &[]),
        ("priority", "low") => tr("Low", &[]),
        ("priority", "normal") => tr("Normal", &[]),
        ("priority", "high") => tr("High", &[]),
        _ => raw.to_string(),
    };
    format!("{}: {} → {}", tr(name, &[]), value(from), value(to))
}

/// What a finished call did, in one line; `None` for one that asked, failed or did nothing.
pub fn line(part: &Value) -> Option<String> {
    if tool_state(part) != "output-available" {
        return None;
    }
    let name = tool_name(part);
    let name = name.rsplit("__").next()?.rsplit(": ").next()?;
    let saved = match name {
        "personal_person_create" => Some("Contact added: {name}"),
        "personal_person_update" => Some("Contact updated: {name}"),
        "personal_note_create" => Some("Note saved: {title}"),
        "personal_note_update" => Some("Note updated: {title}"),
        "personal_task_update" => Some("Task updated: {title}"),
        "rename_conversation" | "mexerica_settings_propose" => None,
        _ => return None,
    };
    let payload = payload(&part["output"])?;
    let Some(said) = saved else {
        let acted = object(&payload["acted"])?;
        acted["id"].as_str()?;
        let changes = changes(&acted["changes"]);
        let (_, from, to) = changes.first()?;
        return match acted["kind"].as_str()? {
            "rename" => Some(tr("Conversation renamed: {from} → {to}", &[("from", from), ("to", to)])),
            "bot_face" => {
                let name = acted["title"].as_str().unwrap_or_default();
                Some(tr("New face for {name}: {from} → {to}", &[("name", name), ("from", from), ("to", to)]))
            }
            _ => None,
        };
    };
    let item =
        object(&payload["created"]).or_else(|| object(&payload["updated"])).or_else(|| object(&payload["edited"]))?;
    object(&item["acted"])?["id"].as_str()?;
    let title = item["title"].as_str().map(str::trim).filter(|title| !title.is_empty())?;
    let mut out = vec![tr(said, &[("name", title), ("title", title)])];
    out.extend(changes(&item["changes"]).iter().map(described));
    Some(out.join(" · "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mexerica::lang::tr_in;
    use serde_json::json;

    fn part(name: &str, output: Value) -> Value {
        json!({ "type": "dynamic-tool", "toolName": name, "state": "output-available", "output": output })
    }

    fn contact() -> Value {
        json!({ "updated": {
            "title": " Ana Souza ",
            "changes": [{ "field": "contact", "from": "1111", "to": "2222" }],
            "acted": { "id": "a1", "teamId": "t1" },
        } })
    }

    fn renamed() -> Value {
        json!({ "ok": true, "acted": {
            "id": "a1", "teamId": "t1", "kind": "rename", "title": "Trip",
            "changes": [{ "field": "name", "from": "New chat", "to": "Trip" }],
        } })
    }

    #[test]
    fn a_saved_contact_is_read_from_every_shape_the_result_arrives_in() {
        let expected = format!(
            "{} · {}: 1111 → 2222",
            tr("Contact updated: {name}", &[("name", "Ana Souza")]),
            tr("Contact", &[])
        );
        for output in [
            contact(),
            json!(contact().to_string()),
            json!({ "structuredContent": contact() }),
            json!({ "content": [{ "type": "text", "text": contact().to_string() }] }),
        ] {
            assert_eq!(line(&part("mcp__nuphos-tools__personal_person_update", output)).as_deref(), Some(&*expected));
        }
    }

    #[test]
    fn a_new_name_and_a_new_face_are_one_line_each() {
        let name = tr("Conversation renamed: {from} → {to}", &[("from", "New chat"), ("to", "Trip")]);
        assert_eq!(line(&part("rename_conversation", renamed())), Some(name));
        let mut face = renamed();
        face["acted"]["kind"] = json!("bot_face");
        let said = tr("New face for {name}: {from} → {to}", &[("name", "Trip"), ("from", "New chat"), ("to", "Trip")]);
        assert_eq!(line(&part("mexerica_settings_propose", face)), Some(said));
    }

    #[test]
    fn an_edited_task_says_what_changed() {
        let edited = json!({ "edited": {
            "title": "Rent",
            "changes": [{ "field": "priority", "from": "none", "to": "high" }],
            "acted": { "id": "a1", "teamId": "t1" },
        } });
        let expected = format!(
            "{} · {}: {} → {}",
            tr("Task updated: {title}", &[("title", "Rent")]),
            tr("Priority", &[]),
            tr("No priority", &[]),
            tr("High", &[])
        );
        assert_eq!(line(&part("nuphos_tool: personal_task_update", edited)), Some(expected));
    }

    #[test]
    fn what_asked_failed_or_is_not_on_record_stays_a_plain_step() {
        let mut failed = part("rename_conversation", renamed());
        failed["state"] = json!("output-error");
        assert_eq!(line(&failed), None);
        assert_eq!(line(&part("other_rename_conversation_x", renamed())), None);
        assert_eq!(line(&part("rename_conversation", json!({ "ok": true }))), None);
        assert_eq!(line(&part("personal_note_update", json!({ "updated": { "title": "Shopping" } }))), None);
        assert_eq!(line(&part("personal_note_update", json!({ "proposed": contact()["updated"] }))), None);
    }

    #[test]
    fn the_terminal_shows_the_line_in_place_of_the_call() {
        let lines = crate::render::tool(&part("rename_conversation", renamed()));
        assert_eq!(lines.len(), 1);
        let text: String = lines[0].spans.iter().map(|span| span.content.as_ref()).collect();
        assert!(text.starts_with("✓ ") && text.contains("New chat → Trip"));
    }

    #[test]
    fn every_sentence_is_translated() {
        for text in [
            "Conversation renamed: {from} → {to}",
            "New face for {name}: {from} → {to}",
            "Contact added: {name}",
            "Contact updated: {name}",
            "Note saved: {title}",
            "Note updated: {title}",
            "Task updated: {title}",
            "No priority",
        ] {
            assert_ne!(tr_in(Some("pt-BR"), text, &[]), text);
        }
    }
}
