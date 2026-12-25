//! The commands a Bot's package brought (MEP-1935). The server turns one that starts a message into
//! what it asks for, so here it is offered and sent as typed.

use ratatui::style::{Color, Style};
use ratatui::text::{Line, Span};
use serde_json::Value;

use crate::api::{Api, Method};
use crate::render::{clean, dim};

/// The open conversation's package commands, as `/name` and description.
#[derive(Default)]
pub struct Commands {
    listed: Vec<(String, String)>,
    /// They could not be listed (an agent's token may not), so the server is left to tell.
    unread: bool,
}

impl Commands {
    /// Those of the Bot `detail` is, or is a topic of; none without a package and on an older server.
    pub async fn of(api: &Api, detail: &Value) -> Self {
        let Some(bot) = detail["botTopicOf"].as_str().or(detail["sessionId"].as_str()) else {
            return Self::default();
        };
        match api.call(Method::GET, &format!("/agent/mexerica-bot-packages/bots/{bot}"), &[], None).await {
            Ok(package) => Commands {
                listed: package["commands"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|c| Some((format!("/{}", clean(c["key"].as_str()?)), description(c))))
                    .collect(),
                unread: false,
            },
            Err(e) => Commands { listed: Vec::new(), unread: e.status != 404 },
        }
    }

    /// Whether `name` goes to the Bot. The CLI's own full names come first, its shortened ones last.
    pub fn takes(&self, name: &str, own: &[(&str, &str)]) -> bool {
        if own.iter().any(|(n, _)| *n == name) {
            return false;
        }
        self.listed.iter().any(|(n, _)| n.eq_ignore_ascii_case(name))
            || (self.unread && !own.iter().any(|(n, _)| n.starts_with(name)))
    }

    pub fn complete(&self, typed: &str) -> Option<String> {
        self.starting(typed).next().map(|(name, _)| format!("{name} "))
    }

    pub fn hints(&self, typed: &str) -> Vec<Line<'static>> {
        self.starting(typed)
            .map(|(name, help)| {
                Line::from(vec![
                    Span::styled(format!("  {name:<10} "), Style::default().fg(Color::Cyan)),
                    Span::styled(help.clone(), dim()),
                ])
            })
            .collect()
    }

    fn starting<'a>(&'a self, typed: &'a str) -> impl Iterator<Item = &'a (String, String)> {
        self.listed.iter().filter(move |(name, _)| typed.starts_with('/') && name.starts_with(typed))
    }
}

fn description(command: &Value) -> String {
    clean(command["description"].as_str().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;

    const OWN: [(&str, &str); 2] = [("/logout", ""), ("/new", "")];

    async fn answered(status: &str, body: &str, detail: Value) -> (Commands, String) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = Api::new(format!("http://{}", listener.local_addr().unwrap()), "token".into());
        let answer = format!(
            "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        );
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut seen = [0; 4096];
            let read = socket.read(&mut seen).await.unwrap();
            socket.write_all(answer.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&seen[..read]).into_owned()
        });
        (Commands::of(&api, &detail).await, server.await.unwrap())
    }

    #[tokio::test]
    async fn offers_the_commands_of_the_bot_a_topic_belongs_to() {
        let body = r#"{"commands":[{"key":"log","description":"Writes a \u001b[31mlog"},{"key":"reply"}]}"#;
        let (commands, request) = answered("200 OK", body, json!({ "sessionId": "topic", "botTopicOf": "bot" })).await;

        assert!(request.starts_with("GET /agent/mexerica-bot-packages/bots/bot "), "{request}");
        assert!(commands.takes("/log", &OWN), "a package's full name comes before a shortened one of the CLI");
        assert!(commands.takes("/reply", &OWN));
        assert!(!commands.takes("/logout", &OWN));
        assert!(!commands.takes("/other", &OWN));
        assert_eq!(commands.complete("/re").as_deref(), Some("/reply "));
        let shown: String = commands.hints("/l").iter().flat_map(|l| &l.spans).map(|s| s.content.as_ref()).collect();
        assert!(shown.contains("/log") && !shown.contains('\u{1b}'), "{shown}");
    }

    #[tokio::test]
    async fn without_a_package_nothing_changes_and_an_agent_token_leaves_it_to_the_server() {
        let bot = || json!({ "sessionId": "bot" });
        let (none, _) = answered("404 Not Found", r#"{"error":{"message":"Not found"}}"#, bot()).await;
        assert!(!none.takes("/reply", &OWN));

        let (refused, _) = answered("403 Forbidden", r#"{"error":{"message":"No"}}"#, bot()).await;
        assert!(refused.takes("/reply", &OWN));
        assert!(!refused.takes("/log", &OWN));
    }
}
