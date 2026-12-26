//! Parses the redirect URL pasted back at the end of the `gmail-native` login.

use anyhow::{anyhow, Result};
use url::Url;

/// Parse a paste-back callback URL into its `(code, state)` pair. The CSRF
/// `state` echo is checked by the caller, so this only extracts the two values
/// and surfaces an `error=` response. Tolerates extra query params (vendor
/// tracking, `iss`, etc.).
pub fn parse_redirect_params(redirect_url: &str) -> Result<(String, String)> {
    let url = Url::parse(redirect_url).map_err(|e| anyhow!("invalid redirect URL: {e}"))?;
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            _ => {}
        }
    }
    if let Some(err) = error {
        return Err(anyhow!("authorize endpoint returned error: {err}"));
    }
    let code = code.ok_or_else(|| anyhow!("callback missing code"))?;
    let state = state.ok_or_else(|| anyhow!("callback missing state"))?;
    Ok((code, state))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_redirect_params_extracts_code_and_state() {
        let url = "http://localhost:53692/callback?code=abc123&state=xyz";
        let (code, state) = parse_redirect_params(url).unwrap();
        assert_eq!(code, "abc123");
        assert_eq!(state, "xyz");
    }

    #[test]
    fn parse_redirect_params_tolerates_extra_query_params() {
        let url = "http://localhost:53692/cb?iss=https%3A%2F%2Fauth&state=s&code=c&tracking=1";
        let (code, state) = parse_redirect_params(url).unwrap();
        assert_eq!(code, "c");
        assert_eq!(state, "s");
    }

    #[test]
    fn parse_redirect_params_rejects_missing_state() {
        let url = "http://localhost:53692/cb?code=c";
        let err = parse_redirect_params(url).unwrap_err().to_string();
        assert!(err.contains("missing state"), "got: {err}");
    }

    #[test]
    fn parse_redirect_params_rejects_missing_code() {
        let url = "http://localhost:53692/cb?state=x";
        let err = parse_redirect_params(url).unwrap_err().to_string();
        assert!(err.contains("missing code"), "got: {err}");
    }

    #[test]
    fn parse_redirect_params_surfaces_authorize_error() {
        let url = "http://localhost:53692/cb?error=access_denied&state=x";
        let err = parse_redirect_params(url).unwrap_err().to_string();
        assert!(err.contains("access_denied"), "got: {err}");
    }

    #[test]
    fn parse_redirect_params_rejects_unparseable_url() {
        let url = "not a url";
        let err = parse_redirect_params(url).unwrap_err().to_string();
        assert!(err.contains("invalid redirect URL"), "got: {err}");
    }
}
