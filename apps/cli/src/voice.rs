/// Voice needs a microphone and a speaker, so the CLI only points to the app.
pub const OPEN_THE_APP: &str = "Voice lives in the Mexerica app, on servers that offer it. Open Mexerica on your computer or phone and look for Settings > Voice.";

/// The providers a key can be saved for.
pub const PROVIDERS: [(&str, &str); 3] = [("openai", "OpenAI"), ("google", "Google"), ("xai", "Grok (xAI)")];

/// The hidden order check runs on the same Google key, so the server turns it off when that key goes.
pub const CHECK_OFF: &str = "The hidden order check is now off: it needs a Google key. To use it again, save a key and turn the check on in the Mexerica app.";

/// One saved key as a line: provider, last four and whether it still works. Never the key.
pub fn key_line(key: &serde_json::Value) -> Option<String> {
    let provider = key["provider"].as_str()?;
    let name = PROVIDERS.iter().find(|(id, _)| *id == provider)?.1;
    let last4: String = key["last4"].as_str()?.chars().filter(|c| c.is_ascii_alphanumeric()).take(4).collect();
    let state = if key["status"].as_str() == Some("ok") { "" } else { " (stopped working)" };
    Some(format!("{name}: key ending in {last4}{state}"))
}

/// Lists the saved voice keys; works with voice off or AI sharing withdrawn.
pub async fn keys(api: &crate::api::Api, json: bool) -> anyhow::Result<i32> {
    let answer = api.voice_keys().await?;
    let keys = answer["keys"].as_array().ok_or_else(|| anyhow::anyhow!("unexpected voice keys answer"))?;
    let lines: Vec<String> = keys.iter().filter_map(key_line).collect();
    if json {
        let list: Vec<serde_json::Value> = keys
            .iter()
            .filter(|key| key_line(key).is_some())
            .map(|key| serde_json::json!({ "provider": key["provider"], "last4": key["last4"], "status": key["status"] }))
            .collect();
        println!("{}", serde_json::json!({ "keys": list }));
    } else if lines.is_empty() {
        println!("No voice keys saved.");
    } else {
        lines.iter().for_each(|line| println!("{line}"));
    }
    Ok(0)
}

/// Removes the saved key for one provider; works with voice off or AI sharing withdrawn.
pub async fn remove(api: &crate::api::Api, provider: &str, json: bool) -> anyhow::Result<i32> {
    let Some((id, name)) = PROVIDERS.iter().find(|(id, _)| *id == provider) else {
        anyhow::bail!("unknown voice provider; use openai, google or xai");
    };
    let check_stops = *id == "google" && uses_google_key(api).await;
    api.voice_remove_key(id).await?;
    println!("{}", removed_text(id, name, check_stops, json));
    Ok(0)
}

/// Whether removing the Google key turns the hidden order check off. A server without the check
/// answers 404; any other failure counts as on, because without this key the check is off either way.
async fn uses_google_key(api: &crate::api::Api) -> bool {
    match api.outside_check().await {
        Ok(state) => state["enabled"] == true,
        Err(error) => error.status != 404,
    }
}

fn removed_text(id: &str, name: &str, check_stops: bool, json: bool) -> String {
    match (json, check_stops) {
        (true, true) => serde_json::json!({ "removed": id, "hiddenOrderCheck": "off" }).to_string(),
        (true, false) => serde_json::json!({ "removed": id }).to_string(),
        (false, true) => format!("Removed your {name} voice key.\n{}", crate::mexerica::lang::tr(CHECK_OFF, &[])),
        (false, false) => format!("Removed your {name} voice key."),
    }
}

/// The pointer as plain text, or as JSON for `--json`.
pub fn answer(json: bool) -> String {
    if json {
        serde_json::json!({ "voice": "app", "message": OPEN_THE_APP }).to_string()
    } else {
        OPEN_THE_APP.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::{answer, key_line, removed_text, uses_google_key, CHECK_OFF, OPEN_THE_APP};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn asked(status: &str, body: &str) -> (bool, String) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api = crate::api::Api::new(format!("http://{}", listener.local_addr().unwrap()), "token".into());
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
        (uses_google_key(&api).await, server.await.unwrap())
    }

    #[tokio::test]
    async fn removing_the_google_key_warns_only_where_the_check_was_on() {
        let (on, request) = asked("200 OK", r#"{"enabled":true,"keys":[]}"#).await;
        assert!(request.starts_with("GET /mexerica-outside-check "), "{request}");
        assert!(on);
        assert!(!asked("200 OK", r#"{"enabled":false,"keys":[]}"#).await.0);
        assert!(!asked("404 Not Found", r#"{"error":{"code":"not_found"}}"#).await.0, "a server without the check");
        assert!(asked("503 Service Unavailable", "{}").await.0, "an unread state is never silent");
    }

    #[test]
    fn the_removal_says_the_hidden_order_check_went_off() {
        assert!(removed_text("google", "Google", true, false).starts_with("Removed your Google voice key.\n"));
        assert_eq!(removed_text("google", "Google", false, false), "Removed your Google voice key.");
        assert_eq!(removed_text("google", "Google", true, true), r#"{"hiddenOrderCheck":"off","removed":"google"}"#);
        assert_eq!(removed_text("openai", "OpenAI", false, true), r#"{"removed":"openai"}"#);
        assert_ne!(crate::mexerica::lang::tr_in(Some("pt-BR"), CHECK_OFF, &[]), CHECK_OFF);
    }

    #[test]
    fn points_to_the_app_by_its_brand() {
        assert!(OPEN_THE_APP.contains("Mexerica app"));
        assert!(!OPEN_THE_APP.contains("Nuphos"));
    }

    #[test]
    fn a_saved_key_shows_its_provider_and_last_four_only() {
        let key = serde_json::json!({ "provider": "openai", "last4": "WXYZ", "status": "ok", "checkedAt": "2026-12-05T12:00:00Z" });
        assert_eq!(key_line(&key).as_deref(), Some("OpenAI: key ending in WXYZ"));
        let broken = serde_json::json!({ "provider": "xai", "last4": "AB\u{1b}[2J", "status": "invalid" });
        assert_eq!(key_line(&broken).as_deref(), Some("Grok (xAI): key ending in AB2J (stopped working)"));
        assert_eq!(key_line(&serde_json::json!({ "provider": "elevenlabs", "last4": "WXYZ", "status": "ok" })), None);
    }

    #[test]
    fn json_output_is_json() {
        let value: serde_json::Value = serde_json::from_str(&answer(true)).unwrap();
        assert_eq!(value["voice"], "app");
        assert_eq!(value["message"], OPEN_THE_APP);
        assert_eq!(answer(false), OPEN_THE_APP);
    }
}
