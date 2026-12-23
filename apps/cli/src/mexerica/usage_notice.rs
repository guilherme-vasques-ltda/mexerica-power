//! The day's one notice that the person's use is far above their normal (MEP-1775). The server
//! decides, words it in the terminal's language and hands it to one device only.

use std::time::Duration;

use ratatui::style::{Color, Style};
use ratatui::text::{Line, Span};
use serde_json::{json, Value};

use crate::api::{Api, Method};
use crate::mexerica::lang;
use crate::render::{clean, dim};

/// The server compares the day right after it stores the reply's use.
const SETTLE: Duration = Duration::from_secs(2);

/// What to write, taking the notice; nothing when there is none, or on a server without it.
pub async fn take(api: &Api, team: &str) -> Vec<Line<'static>> {
    tokio::time::sleep(SETTLE).await;
    let body = json!({ "language": lang::current().unwrap_or("en") });
    let path = format!("/teams/{team}/usage-spike/terminal");
    api.call(Method::POST, &path, &[], Some(&body)).await.map(|answer| lines(&answer["notice"])).unwrap_or_default()
}

fn lines(notice: &Value) -> Vec<Line<'static>> {
    let (Some(title), Some(body)) = (notice["title"].as_str(), notice["body"].as_str()) else {
        return Vec::new();
    };
    vec![
        Line::default(),
        Line::from(Span::styled(clean(title), Style::default().fg(Color::Yellow))),
        Line::from(Span::styled(clean(body), dim())),
    ]
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;

    async fn answered(status: &str, body: &str) -> (Vec<Line<'static>>, String) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = Api::new(format!("http://{}", listener.local_addr().unwrap()), "token".into());
        let answer = format!(
            "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        );
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut seen = Vec::new();
            let mut chunk = [0; 4096];
            while !String::from_utf8_lossy(&seen).contains("\"language\"") {
                let read = socket.read(&mut chunk).await.unwrap();
                assert_ne!(read, 0, "the request ended early");
                seen.extend_from_slice(&chunk[..read]);
            }
            socket.write_all(answer.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&seen).into_owned()
        });
        (take(&api, "t1").await, server.await.unwrap())
    }

    fn text(lines: &[Line]) -> String {
        lines.iter().flat_map(|line| &line.spans).map(|span| span.content.as_ref()).collect()
    }

    #[tokio::test]
    async fn writes_the_title_and_the_estimate_without_control_codes() {
        let (lines, request) =
            answered("200 OK", r#"{"notice":{"title":"4 times \u001b[31myour normal","body":"An estimate."}}"#).await;
        assert!(request.starts_with("POST /teams/t1/usage-spike/terminal "), "{request}");
        assert!(text(&lines).contains("An estimate."));
        assert!(!text(&lines).contains('\u{1b}'));
    }

    #[tokio::test]
    async fn says_nothing_without_a_notice_or_on_an_older_server() {
        assert!(answered("200 OK", r#"{"notice":null}"#).await.0.is_empty());
        assert!(answered("404 Not Found", r#"{"error":{"message":"Not found"}}"#).await.0.is_empty());
    }
}
