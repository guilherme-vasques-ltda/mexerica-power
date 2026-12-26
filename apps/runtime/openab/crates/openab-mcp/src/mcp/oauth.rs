//! OAuth provider catalog (ADR §6.2).

/// Static description of a single built-in OAuth provider. Config validation
/// exempts these pinned endpoints from the custom-provider URL checks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProviderSpec {
    pub name: &'static str,
    pub authorize_url: &'static str,
    pub token_url: &'static str,
    pub callback: &'static str,
    pub default_scopes: &'static [&'static str],
}

/// Anthropic MCP (claude.ai). Scope list from ADR §6.2 — `org:create_api_key`
/// is the broadest grant; consumers should narrow via per-server overrides.
pub const ANTHROPIC_MCP: ProviderSpec = ProviderSpec {
    name: "anthropic-mcp",
    authorize_url: "https://claude.ai/oauth/authorize",
    token_url: "https://platform.claude.com/v1/oauth/token",
    callback: "http://localhost:53692/callback",
    default_scopes: &[
        "org:create_api_key",
        "user:profile",
        "user:inference",
        "user:sessions:claude_code",
        "user:mcp_servers",
        "user:file_upload",
    ],
};

const BUILTINS: &[ProviderSpec] = &[ANTHROPIC_MCP];

/// Look up a built-in `ProviderSpec` by config name. Returns `None` for
/// custom providers (§6.3) and for unknown names.
pub fn builtin(name: &str) -> Option<ProviderSpec> {
    BUILTINS.iter().copied().find(|spec| spec.name == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anthropic_mcp_spec_matches_adr_table() {
        let spec = builtin("anthropic-mcp").expect("anthropic-mcp is built-in");
        assert_eq!(spec.authorize_url, "https://claude.ai/oauth/authorize");
        assert_eq!(spec.token_url, "https://platform.claude.com/v1/oauth/token");
        assert_eq!(spec.callback, "http://localhost:53692/callback");
        assert!(spec.default_scopes.contains(&"user:mcp_servers"));
    }

    #[test]
    fn unknown_provider_returns_none() {
        assert!(builtin("does-not-exist").is_none());
        assert!(builtin("").is_none());
    }
}
