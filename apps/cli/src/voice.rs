/// Voice needs a microphone and a speaker, so the CLI only points to the app.
pub const OPEN_THE_APP: &str = "Voice lives in the Mexerica app, on servers that offer it. Open Mexerica on your computer or phone and look for Settings > Voice.";

/// The providers a key can be saved for.
pub const PROVIDERS: [(&str, &str); 3] = [("openai", "OpenAI"), ("google", "Google"), ("xai", "Grok (xAI)")];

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
    api.voice_remove_key(id).await?;
    if json {
        println!("{}", serde_json::json!({ "removed": id }));
    } else {
        println!("Removed your {name} voice key.");
    }
    Ok(0)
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
    use super::{answer, key_line, OPEN_THE_APP};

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
