//! `/compact` (MEP-1981): the server compacts the AI session behind a conversation. It is never sent
//! as a message, and only what the server confirms is said to be done.

use anyhow::{bail, Result};
use serde_json::Value;

use super::lang::tr;
use crate::{
    api::{Api, ApiError},
    cli::Ctx,
    render::clean,
};

pub const RUNNING: &str = "Compacting the conversation…";
pub const NOTHING: &str = "There is nothing to compact yet.";
pub const ALONE: &str = "Send /compact alone, without text or files.";
pub const PRIVATE: &str = "In incognito every message starts fresh, so there is nothing to compact.";
pub const UNCHANGED: &str = "Nothing changed. The conversation was not compacted.";
pub const ASK: &str = "Start a new AI session?";
pub const ASK_BODY: &str = "Mexerica found no way to compact this AI. A new session restarts its context with only the recent messages. Your messages stay in the chat, but the AI loses the older details, and this cannot be undone.";
pub const KEEP: &str = "Keep the current session";
pub const START: &str = "Start new session";
const GO_AHEAD: &str = "To go ahead, run `{command}`.";
const FAILED: &str = "Could not compact the conversation. Try again.";

#[derive(Debug, PartialEq)]
pub enum Typed {
    Alone,
    /// It starts with the command but carries more, which would be lost.
    Mixed,
}

pub fn typed(text: &str) -> Option<Typed> {
    let text = text.trim();
    let name = text.split_whitespace().next()?;
    if !name.eq_ignore_ascii_case("/compact") {
        return None;
    }
    Some(if name.len() == text.len() { Typed::Alone } else { Typed::Mixed })
}

/// The sentence for one session's result, and whether the command did its job.
fn sentence(result: &str) -> (&'static str, bool) {
    match result {
        "compacted" => ("Conversation compacted. Your messages are unchanged.", true),
        "renewed" => ("The AI started a new session with the recent messages. Older details left its memory.", true),
        "nothing" => (NOTHING, true),
        "busy" => ("The AI is busy or waiting for you. Try again when it finishes.", false),
        "offline" => ("The AI is offline. Try again when it is back.", false),
        "unconfirmed" => ("The AI did not confirm the compaction.", false),
        _ => (FAILED, false),
    }
}

/// One line per session, named when a group has more than one, and whether all did their job.
fn report(answer: &Value) -> (Vec<String>, bool) {
    let results = answer["results"].as_array().map(Vec::as_slice).unwrap_or_default();
    if results.is_empty() {
        return (vec![tr(FAILED, &[])], false);
    }
    let mut good = true;
    let lines = results
        .iter()
        .filter(|one| one["result"] != "confirm")
        .map(|one| {
            let (text, ok) = sentence(one["result"].as_str().unwrap_or_default());
            good &= ok;
            match one["title"].as_str().filter(|_| results.len() > 1) {
                Some(title) => format!("{}: {}", clean(title), tr(text, &[])),
                None => tr(text, &[]),
            }
        })
        .collect();
    (lines, good)
}

/// The sessions that restart only with the person's yes.
#[derive(Debug, Default, PartialEq)]
pub struct Renewal {
    /// The Bots, when a group has more than one.
    pub names: Vec<String>,
    /// What the server signed about the question, sent back as the yes.
    pub proof: Vec<String>,
}

fn renewal(answer: &Value) -> Option<Renewal> {
    let results = answer["results"].as_array()?;
    let asked: Vec<&Value> = results.iter().filter(|one| one["result"] == "confirm").collect();
    if asked.is_empty() {
        return None;
    }
    let texts = |key: &str| asked.iter().filter_map(|one| one[key].as_str()).map(String::from).collect::<Vec<_>>();
    Some(Renewal {
        names: if results.len() > 1 { texts("title").iter().map(|name| clean(name)).collect() } else { vec![] },
        proof: texts("renewal"),
    })
}

fn refusal(error: ApiError) -> String {
    let text = match error.code.as_deref() {
        Some("conversation_not_found") => NOTHING,
        Some("compaction_no_session") => "No AI answers in this chat.",
        Some("compaction_not_owner") => "Only the owner can compact this conversation.",
        // A server from before this route.
        Some("route_not_found") => "Update the server to compact conversations.",
        _ => return error.message,
    };
    tr(text, &[])
}

/// What to show for a compaction in the TUI, and what it must ask first.
pub async fn notice(api: &Api, team: &str, session: &str, renew: &[String]) -> (String, Option<Renewal>) {
    match api.compact(team, session, renew).await {
        Ok(answer) => (report(&answer).0.join("\n"), renewal(&answer)),
        Err(error) => (refusal(error), None),
    }
}

/// `mexerica compact --session ID`, and `exec "/compact"`. Exit status 1 when nothing was compacted.
/// Only `--new-session` lets it restart a session; without it the text says what that would do.
pub async fn command(ctx: &Ctx, session: Option<&str>, new_session: bool) -> Result<i32> {
    let Some(session) = session else {
        println!("{}", tr(NOTHING, &[]));
        return Ok(0);
    };
    if !ctx.json {
        eprintln!("{}", tr(RUNNING, &[]));
    }
    let team = ctx.team_id();
    let compact = |renew: Vec<String>| {
        let team = &team;
        async move { ctx.api.compact(team, session, &renew).await }
    };
    let mut answers = vec![match compact(vec![]).await {
        Ok(answer) => answer,
        Err(error) => bail!(refusal(error)),
    }];
    if let Some(asked) = renewal(&answers[0]).filter(|_| new_session) {
        answers[0]["results"].as_array_mut().into_iter().for_each(|all| all.retain(|one| one["result"] != "confirm"));
        match compact(asked.proof).await {
            Ok(answer) => answers.push(answer),
            Err(error) => bail!(refusal(error)),
        }
    }
    let results: Vec<Value> =
        answers.iter().filter_map(|answer| answer["results"].as_array()).flatten().cloned().collect();
    let answer = serde_json::json!({ "results": results });
    let (mut lines, good) = report(&answer);
    let asked = renewal(&answer);
    if let Some(asked) = &asked {
        lines.extend((!asked.names.is_empty()).then(|| asked.names.join(", ")));
        lines.push(tr(ASK_BODY, &[]));
        lines.push(tr(UNCHANGED, &[]));
        let command = format!("mexerica compact --session {session} --new-session");
        lines.push(tr(GO_AHEAD, &[("command", &command)]));
    }
    if ctx.json {
        println!("{answer}");
    } else {
        println!("{}", lines.join("\n"));
    }
    Ok(i32::from(!good || asked.is_some()))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{refusal, renewal, report, typed, Renewal, Typed, FAILED};
    use crate::api::ApiError;

    #[test]
    fn only_a_message_that_starts_with_the_command_is_one() {
        assert_eq!(typed(" /COMPACT \n"), Some(Typed::Alone));
        assert_eq!(typed("/compact keep the plan"), Some(Typed::Mixed));
        for text in ["", "/compacted", "use /compact here", "compact"] {
            assert_eq!(typed(text), None, "{text}");
        }
    }

    #[test]
    fn success_needs_the_servers_word() {
        for (result, good) in [
            ("compacted", true),
            ("renewed", true),
            ("nothing", true),
            ("busy", false),
            ("offline", false),
            ("failed", false),
            ("unconfirmed", false),
            ("later", false),
        ] {
            assert_eq!(report(&json!({ "results": [{ "result": result }] })).1, good, "{result}");
        }
        for unread in [json!(null), json!({}), json!({ "results": [] })] {
            assert!(!report(&unread).1);
        }
    }

    #[test]
    fn a_group_names_each_bot_and_fails_when_one_does() {
        let answer = json!({ "results": [
            { "title": "Ana", "result": "compacted" }, { "title": "Rui", "result": "offline" }
        ] });
        let (lines, good) = report(&answer);
        assert!(lines[0].starts_with("Ana: ") && lines[1].starts_with("Rui: "));
        assert!(!good);
    }

    #[test]
    fn a_new_session_is_asked_about_and_never_reported_as_done() {
        let answer = json!({ "results": [
            { "title": "Ana", "result": "compacted" },
            { "title": "Rui", "result": "confirm", "renewal": "signed" }
        ] });
        assert_eq!(renewal(&answer), Some(Renewal { names: vec!["Rui".into()], proof: vec!["signed".into()] }));
        assert_eq!(report(&answer).0.len(), 1);
        let one = json!({ "results": [{ "title": "Rui", "result": "confirm", "renewal": "signed" }] });
        assert_eq!(renewal(&one), Some(Renewal { names: vec![], proof: vec!["signed".into()] }));
        assert_eq!(renewal(&json!({ "results": [{ "result": "renewed" }] })), None);
    }

    #[test]
    fn each_refusal_has_its_own_sentence() {
        let said = |code: &str| refusal(ApiError { status: 404, code: Some(code.into()), message: FAILED.into() });
        let codes = ["conversation_not_found", "compaction_no_session", "compaction_not_owner", "route_not_found"];
        let all: std::collections::HashSet<String> = codes.iter().map(|code| said(code)).collect();
        assert_eq!(all.len(), 4);
        assert_eq!(said("other"), FAILED);
    }
}
