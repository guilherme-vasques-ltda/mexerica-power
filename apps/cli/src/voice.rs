/// Voice needs a microphone and a speaker, so the CLI only points to the app.
pub const OPEN_THE_APP: &str = "Voice lives in the Mexerica app. Open Mexerica on your computer or phone and go to Settings > Voice.";

#[cfg(test)]
mod tests {
    use super::OPEN_THE_APP;

    #[test]
    fn points_to_the_app_by_its_brand() {
        assert!(OPEN_THE_APP.contains("Mexerica app"));
        assert!(!OPEN_THE_APP.contains("Nuphos"));
    }
}
