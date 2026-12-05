/// Voice needs a microphone and a speaker, so the CLI only points to the app.
pub const OPEN_THE_APP: &str = "Voice lives in the Mexerica app, on servers that offer it. Open Mexerica on your computer or phone and look for Settings > Voice.";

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
    use super::{answer, OPEN_THE_APP};

    #[test]
    fn points_to_the_app_by_its_brand() {
        assert!(OPEN_THE_APP.contains("Mexerica app"));
        assert!(!OPEN_THE_APP.contains("Nuphos"));
    }

    #[test]
    fn json_output_is_json() {
        let value: serde_json::Value = serde_json::from_str(&answer(true)).unwrap();
        assert_eq!(value["voice"], "app");
        assert_eq!(value["message"], OPEN_THE_APP);
        assert_eq!(answer(false), OPEN_THE_APP);
    }
}
