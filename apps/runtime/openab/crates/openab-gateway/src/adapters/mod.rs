// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#[allow(clippy::all, dead_code, unused)]
pub mod acp_schema;
pub mod acp_server;
#[cfg(feature = "feishu")]
pub mod feishu;
#[cfg(feature = "feishu")]
pub mod feishu_card;
#[cfg(feature = "googlechat")]
pub mod googlechat;
#[cfg(feature = "line")]
pub mod line;
#[cfg(feature = "lineworks")]
pub mod lineworks;
#[cfg(feature = "lineworks")]
pub mod lineworks_flex;
pub mod missed_output;
pub mod runtime_console;
pub mod runtime_console_ui;
pub mod runtime_credentials;
pub mod request_limit;
#[cfg(feature = "teams")]
pub mod teams;
#[cfg(feature = "telegram")]
pub mod telegram;
#[cfg(feature = "wecom")]
pub mod wecom;
pub mod session_snapshot;
pub mod session_owners;
pub mod session_requests;
pub mod session_operations;
pub mod undelivered_prompts;

/// Split text into chunks of at most `limit` bytes, breaking at newline or
/// space boundaries when possible. Safe for multi-byte UTF-8 (e.g. Chinese).
#[cfg(any(feature = "feishu", feature = "googlechat"))]
fn split_text(text: &str, limit: usize) -> Vec<&str> {
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < text.len() {
        if start + limit >= text.len() {
            chunks.push(&text[start..]);
            break;
        }
        // Find a char-safe boundary at or before start + limit
        let mut end = start + limit;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        // Try to break at a newline or space within the last 200 bytes.
        // search_start must also be on a char boundary to avoid panic.
        let mut search_start = if end > start + 200 { end - 200 } else { start };
        while search_start < end && !text.is_char_boundary(search_start) {
            search_start += 1;
        }
        let break_at = text[search_start..end]
            .rfind('\n')
            .or_else(|| text[search_start..end].rfind(' '))
            .map(|pos| search_start + pos + 1)
            .unwrap_or(end);
        chunks.push(&text[start..break_at]);
        start = break_at;
    }
    chunks
}

#[cfg(any(feature = "feishu", feature = "googlechat", feature = "lineworks"))]
const TOKEN_REFRESH_MARGIN_SECS: u64 = 300;

/// Token from `slot` while it is fresh, else the one `refresh` returns with its lifetime in seconds.
#[cfg(any(feature = "feishu", feature = "googlechat", feature = "lineworks"))]
async fn cached_token<E>(
    slot: &tokio::sync::RwLock<Option<(String, std::time::Instant, u64)>>,
    refresh: impl std::future::Future<Output = Result<(String, u64), E>>,
) -> Result<String, E> {
    let fresh = |cached: &Option<(String, std::time::Instant, u64)>| match cached {
        Some((token, at, ttl))
            if at.elapsed().as_secs() < ttl.saturating_sub(TOKEN_REFRESH_MARGIN_SECS) =>
        {
            Some(token.clone())
        }
        _ => None,
    };
    if let Some(token) = fresh(&*slot.read().await) {
        return Ok(token);
    }
    let mut guard = slot.write().await;
    // Another caller may have refreshed it while this one waited for the write lock.
    if let Some(token) = fresh(&guard) {
        return Ok(token);
    }
    let (token, ttl) = refresh.await?;
    *guard = Some((token.clone(), std::time::Instant::now(), ttl));
    Ok(token)
}
