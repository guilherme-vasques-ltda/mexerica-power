//! `mexerica transcription`: transcription of a Bot's received audio and video (MEP-191), only on
//! a server that announces it. An old server answers 404 or `{}` and the command says it is not
//! available. The provider's name appears only where the person's own key is set.

use std::io::{IsTerminal, Read, Write};

use anyhow::{anyhow, bail, Result};
use clap::Subcommand;
use serde_json::{json, Value};

use crate::api::{Api, ApiError, Method};
use crate::mexerica::lang;
use crate::render::clean;

const BASE: &str = "/agent/mexerica-transcription";
const PROVIDER: &str = "mamute";
/// The AI data sharing notice the apps show; saving or testing a key needs it accepted, like voice.
const AI_CONSENT_VERSION: &str = "2026-11-23";
/// A pasted key is short; anything longer is not one.
const MAX_KEY_BYTES: u64 = 4096;

pub const NOT_AVAILABLE: &str = "Audio and video transcription is not available on this server.";
pub const PRIVACY: &str =
    "Mamute keeps the audio and the text for 7 days and then deletes them on its own; they cannot be deleted sooner.";

#[derive(Subcommand)]
pub enum TranscriptionCommand {
    /// What this server offers, your minutes this month and your own key.
    Status,
    /// Your own transcription key: set (read from stdin, never echoed), test or remove.
    Key {
        #[command(subcommand)]
        command: KeyCommand,
    },
}

#[derive(Subcommand)]
pub enum KeyCommand {
    /// Save your own key; it is read from stdin without echo and never shown again.
    Set,
    /// Ask the provider whether your saved key still works.
    Test,
    /// Remove your saved key.
    Remove,
}

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Offer {
    pub personal_key: bool,
    pub managed: bool,
    pub overage: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Usage {
    pub month: String,
    pub used_minutes: u64,
    pub reserved_minutes: u64,
    pub limit_minutes: u64,
    pub quota_exceeded: bool,
}

/// Version 1 only, and only when something can pay for a transcription; `{}` or anything else is none.
pub fn parse_offer(answer: &Value) -> Option<Offer> {
    let offer = &answer["transcription"];
    if offer["version"] != 1
        || !offer["media"].is_array()
        || !offer["contacts"].is_array()
        || !offer["defaults"].is_object()
    {
        return None;
    }
    let found = Offer {
        personal_key: offer["personalKey"] == true,
        managed: offer["managed"] == true,
        overage: offer["overage"] == true,
    };
    (found.personal_key || found.managed).then_some(found)
}

/// `{}` is no managed service (None); a usage that cannot be read is an error, never "nothing used".
pub fn read_usage(answer: &Value, language: Option<&str>) -> Result<Option<Usage>> {
    if answer.get("usage").is_none() && answer.is_object() {
        return Ok(None);
    }
    parse_usage(answer).map(Some).ok_or_else(|| unreadable(language))
}

fn unreadable(language: Option<&str>) -> anyhow::Error {
    anyhow!(lang::tr_in(language, "Something went wrong. Try again.", &[]))
}

pub fn parse_usage(answer: &Value) -> Option<Usage> {
    let usage = &answer["usage"];
    Some(Usage {
        month: usage["month"].as_str()?.to_string(),
        used_minutes: usage["usedMinutes"].as_u64()?,
        reserved_minutes: usage["reservedMinutes"].as_u64()?,
        limit_minutes: usage["limitMinutes"].as_u64()?,
        quota_exceeded: usage["code"] == "transcription_quota_exceeded",
    })
}

/// What the server offers; a 404, a refusal or no answer at all means nothing.
pub async fn offer(api: &Api) -> Option<Offer> {
    api.call(Method::GET, &format!("{BASE}/capabilities"), &[], None).await.ok().as_ref().and_then(parse_offer)
}

/// 90 minutes read as "1 h 30 min", 120 as "2 h", in `language`.
pub fn duration(minutes: u64, language: Option<&str>) -> String {
    let (hours, rest) = ((minutes / 60).to_string(), (minutes % 60).to_string());
    let vars = [("hours", hours.as_str()), ("minutes", rest.as_str())];
    match (minutes / 60, minutes % 60) {
        (0, _) => lang::tr_in(language, "{minutes} min", &vars),
        (_, 0) => lang::tr_in(language, "{hours} h", &vars),
        _ => lang::tr_in(language, "{hours} h {minutes} min", &vars),
    }
}

/// "1 h 30 min of 2 h used this month", and the notice once the free minutes are used up.
pub fn usage_lines(usage: &Usage, overage: bool, language: Option<&str>) -> Vec<String> {
    let used = duration(usage.used_minutes, language);
    let limit = duration(usage.limit_minutes, language);
    let mut lines =
        vec![lang::tr_in(language, "{used} of {limit} used this month", &[("used", &used), ("limit", &limit)])];
    if usage.quota_exceeded {
        let text = if overage {
            "You used your {limit} of free transcription this month. Use your own key or buy more."
        } else {
            "You used your {limit} of free transcription this month. Use your own key."
        };
        lines.push(lang::tr_in(language, text, &[("limit", &limit)]));
    }
    lines
}

/// The saved key as the server shows it: only its last four characters and whether it works. A
/// valid list without it is None; a broken answer is an error, never shown as "no key".
pub fn saved_key(keys: &Value, language: Option<&str>) -> Result<Option<(String, bool)>> {
    let list = keys["keys"].as_array().ok_or_else(|| unreadable(language))?;
    match list.iter().find(|key| key["provider"] == PROVIDER) {
        None => Ok(None),
        Some(key) => key_view(key).map(Some).ok_or_else(|| unreadable(language)),
    }
}

fn key_view(key: &Value) -> Option<(String, bool)> {
    let last4 = key["last4"].as_str().filter(|last4| last4.chars().count() <= 4)?;
    let last4: String = last4.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    Some((last4, key["status"].as_str()? == "ok"))
}

pub fn key_line(key: Option<&(String, bool)>, language: Option<&str>) -> String {
    match key {
        None => lang::tr_in(language, "Your own key: none saved.", &[]),
        Some((last4, true)) => lang::tr_in(language, "Your own key: ending in {last4}.", &[("last4", last4)]),
        Some((last4, false)) => {
            lang::tr_in(language, "Your own key: ending in {last4}, stopped working.", &[("last4", last4)])
        }
    }
}

/// A refusal in `language`, from the server's code only; never a route, a code or the provider's text.
pub fn refusal(error: &ApiError, language: Option<&str>) -> String {
    let text = match error.code.as_deref() {
        Some("transcription_key_invalid") => "The provider did not accept this key.",
        Some("transcription_key_malformed") => "This does not look like an API key.",
        Some("transcription_key_missing") => "No key saved.",
        Some("transcription_key_changed") => "The key changed meanwhile. Try again.",
        Some("transcription_key_checks_limited") => "Too many key checks. Try again later.",
        Some("transcription_provider_limited") => {
            "The provider is limiting requests. Wait a few minutes and try again."
        }
        Some("transcription_provider_unreachable") => "Could not reach the transcription provider. Try again.",
        Some("ai_consent_required") => "Accept the AI data sharing notice in the Mexerica app first.",
        _ if error.status == 0 => "Could not reach Mexerica. Try again.",
        _ => "Something went wrong. Try again.",
    };
    lang::tr_in(language, text, &[])
}

/// A key goes only to an HTTPS server or to this device, the same rule as the apps; elsewhere it would travel in the clear.
pub fn origin_is_safe(origin: &str) -> bool {
    use std::net::{Ipv4Addr, Ipv6Addr};
    use url::Host;
    let Ok(url) = url::Url::parse(origin) else { return false };
    url.scheme() == "https"
        || (url.scheme() == "http"
            && match url.host() {
                Some(Host::Domain(host)) => host == "localhost",
                Some(Host::Ipv4(ip)) => ip == Ipv4Addr::LOCALHOST,
                Some(Host::Ipv6(ip)) => ip == Ipv6Addr::LOCALHOST,
                None => false,
            })
}

fn require_safe_origin(api: &Api, language: Option<&str>) -> Result<()> {
    if origin_is_safe(api.base()) {
        Ok(())
    } else {
        bail!(lang::tr_in(
            language,
            "Your own key goes only to a server with HTTPS. This server uses plain HTTP, so the key is not sent.",
            &[]
        ))
    }
}

/// The client for the key calls: no redirect is followed, and saving or testing sends the AI notice version.
fn key_client(api: &Api, consent: bool, language: Option<&str>) -> Result<Api> {
    let headers: &[(&'static str, &str)] =
        if consent { &[("x-nuphos-ai-consent-version", AI_CONSENT_VERSION)] } else { &[] };
    api.pinned(headers).map_err(|e| anyhow!(refusal(&e, language)))
}

pub async fn command(api: &Api, command: &TranscriptionCommand, json: bool) -> Result<i32> {
    let language = lang::current();
    let fail = |error: ApiError| anyhow!(refusal(&error, language));
    match command {
        TranscriptionCommand::Status => status(api, json, language).await,
        TranscriptionCommand::Key { command: KeyCommand::Set } => {
            require_safe_origin(api, language)?;
            if !offer(api).await.is_some_and(|offer| offer.personal_key) {
                return not_available(json, language);
            }
            if !json {
                eprintln!("{}", lang::tr_in(language, PRIVACY, &[]));
            }
            let key = read_key(language)?;
            let saved = key_client(api, true, language)?
                .call(Method::PUT, &format!("{BASE}/keys/{PROVIDER}"), &[], Some(&json!({ "key": key })))
                .await
                .map_err(fail)?;
            print_key(&saved, json, language, "Saved your key ending in {last4}.")
        }
        TranscriptionCommand::Key { command: KeyCommand::Test } => {
            let tested = key_client(api, true, language)?
                .call(Method::POST, &format!("{BASE}/keys/{PROVIDER}/test"), &[], None)
                .await
                .map_err(fail)?;
            print_key(&tested, json, language, "The key ending in {last4} works.")
        }
        TranscriptionCommand::Key { command: KeyCommand::Remove } => {
            key_client(api, false, language)?.remove(&format!("{BASE}/keys/{PROVIDER}")).await.map_err(fail)?;
            if json {
                println!("{}", json!({ "removed": true }));
            } else {
                println!("{}", lang::tr_in(language, "Removed your key.", &[]));
            }
            Ok(0)
        }
    }
}

fn not_available(json: bool, language: Option<&str>) -> Result<i32> {
    if json {
        println!("{}", json!({ "available": false }));
    } else {
        eprintln!("mexerica: {}", lang::tr_in(language, NOT_AVAILABLE, &[]));
    }
    Ok(1)
}

fn print_key(answer: &Value, json: bool, language: Option<&str>, works: &str) -> Result<i32> {
    let (last4, ok) = key_view(&answer["key"])
        .ok_or_else(|| anyhow!(lang::tr_in(language, "Something went wrong. Try again.", &[])))?;
    if json {
        println!("{}", json!({ "key": { "last4": last4, "status": if ok { "ok" } else { "invalid" } } }));
    } else if ok {
        println!("{}", lang::tr_in(language, works, &[("last4", &last4)]));
    } else {
        println!("{}", lang::tr_in(language, "The provider did not accept this key.", &[]));
    }
    Ok(if ok { 0 } else { 1 })
}

async fn status(api: &Api, json: bool, language: Option<&str>) -> Result<i32> {
    let Some(offer) = offer(api).await else { return not_available(json, language) };
    let usage = if offer.managed {
        let answer = api
            .call(Method::GET, &format!("{BASE}/usage"), &[], None)
            .await
            .map_err(|e| anyhow!(refusal(&e, language)))?;
        read_usage(&answer, language)?
    } else {
        None
    };
    let key = if offer.personal_key {
        Some(
            api.call(Method::GET, &format!("{BASE}/keys"), &[], None)
                .await
                .map_err(|e| anyhow!(refusal(&e, language)))?,
        )
    } else {
        None
    };
    let saved = match &key {
        Some(keys) => saved_key(keys, language)?,
        None => None,
    };
    if json {
        let usage = usage.as_ref().map(|u| {
            json!({ "month": u.month, "usedMinutes": u.used_minutes, "reservedMinutes": u.reserved_minutes,
                "limitMinutes": u.limit_minutes, "quotaExceeded": u.quota_exceeded })
        });
        let key =
            saved.as_ref().map(|(last4, ok)| json!({ "last4": last4, "status": if *ok { "ok" } else { "invalid" } }));
        println!(
            "{}",
            json!({ "available": true, "personalKey": offer.personal_key, "managed": offer.managed,
                "overage": offer.overage, "usage": usage, "key": key })
        );
        return Ok(0);
    }
    println!("{}", lang::tr_in(language, "Audio and video transcription", &[]));
    if let Some(usage) = &usage {
        usage_lines(usage, offer.overage, language).iter().for_each(|line| println!("{}", clean(line)));
    }
    if offer.personal_key {
        println!("{}", key_line(saved.as_ref(), language));
        println!("{}", lang::tr_in(language, PRIVACY, &[]));
    }
    Ok(0)
}

/// The key from stdin: typed without echo at a terminal, or piped in.
fn read_key(language: Option<&str>) -> Result<String> {
    let key = if std::io::stdin().is_terminal() {
        eprint!("{} ", lang::tr_in(language, "Paste your Mamute key and press Enter:", &[]));
        std::io::stderr().flush()?;
        crossterm::terminal::enable_raw_mode()?;
        let typed = read_hidden();
        let _ = crossterm::terminal::disable_raw_mode();
        eprintln!();
        typed?
    } else {
        let mut text = String::new();
        std::io::stdin().take(MAX_KEY_BYTES + 1).read_to_string(&mut text)?;
        text
    };
    let key = key.trim().to_string();
    if key.is_empty() || key.len() as u64 > MAX_KEY_BYTES {
        bail!(lang::tr_in(language, "No key was read.", &[]));
    }
    Ok(key)
}

fn read_hidden() -> Result<String> {
    use crossterm::event::{read, Event, KeyCode, KeyEventKind, KeyModifiers};
    let mut typed = String::new();
    loop {
        let Event::Key(key) = read()? else { continue };
        if key.kind != KeyEventKind::Press {
            continue;
        }
        match key.code {
            KeyCode::Enter => return Ok(typed),
            KeyCode::Backspace => {
                typed.pop();
            }
            KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => bail!(lang::tr("Cancelled.", &[])),
            KeyCode::Char(c) => typed.push(c),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FULL: &str = r#"{"transcription":{"version":1,"media":["audio","video"],"contacts":["marked","all"],
        "defaults":{"audio":false,"video":false,"contacts":"marked"},"personalKey":true,"managed":true,"overage":true}}"#;

    #[test]
    fn an_older_server_or_transcription_off_offers_nothing() {
        for answer in [json!({}), Value::Null, json!({ "transcription": { "version": 2 } })] {
            assert_eq!(parse_offer(&answer), None, "{answer}");
        }
        let mut nothing_to_pay: Value = serde_json::from_str(FULL).unwrap();
        nothing_to_pay["transcription"]
            .as_object_mut()
            .unwrap()
            .retain(|k, _| !["personalKey", "managed", "overage"].contains(&k.as_str()));
        assert_eq!(parse_offer(&nothing_to_pay), None);
    }

    #[test]
    fn the_whole_offer_is_read() {
        let offer = parse_offer(&serde_json::from_str(FULL).unwrap());
        assert_eq!(offer, Some(Offer { personal_key: true, managed: true, overage: true }));
        let own: Value = json!({ "transcription": { "version": 1, "media": ["audio"], "contacts": ["marked"],
            "defaults": { "audio": false, "video": false, "contacts": "marked" }, "personalKey": true } });
        assert_eq!(parse_offer(&own), Some(Offer { personal_key: true, managed: false, overage: false }));
    }

    #[test]
    fn the_month_reads_in_hours_and_minutes_with_the_quota_notice() {
        assert_eq!(parse_usage(&json!({})), None);
        let usage = parse_usage(&json!({ "usage": { "month": "2026-12", "usedMinutes": 90, "reservedMinutes": 0,
            "limitMinutes": 120 } }))
        .unwrap();
        assert_eq!(usage_lines(&usage, true, Some("pt-BR")), ["1 h 30 min de 2 h usados este mês"]);
        let full = Usage { used_minutes: 120, quota_exceeded: true, ..usage };
        assert_eq!(
            usage_lines(&full, false, Some("pt-BR"))[1],
            "Você usou as 2 h de transcrição grátis deste mês. Use a sua chave própria."
        );
        assert_eq!(
            usage_lines(&full, true, Some("pt-BR"))[1],
            "Você usou as 2 h de transcrição grátis deste mês. Use a sua chave própria ou contrate mais."
        );
        assert_eq!(duration(5, None), "5 min");
    }

    #[test]
    fn a_saved_key_shows_only_its_last_four() {
        let keys =
            json!({ "keys": [{ "provider": "mamute", "last4": "A\u{1b}B2", "status": "invalid", "checkedAt": "x" }] });
        assert_eq!(saved_key(&keys, None).unwrap(), Some(("AB2".to_string(), false)));
        assert_eq!(
            key_line(saved_key(&keys, None).unwrap().as_ref(), None),
            "Your own key: ending in AB2, stopped working."
        );
        let longer = json!({ "keys": [{ "provider": "mamute", "last4": "sk-12345", "status": "ok" }] });
        assert!(saved_key(&longer, None).is_err());
        assert_eq!(saved_key(&json!({ "keys": [] }), None).unwrap(), None);
    }

    #[test]
    fn a_broken_answer_is_an_error_never_no_key_or_no_usage() {
        for broken in [json!({}), json!({ "keys": "x" }), json!({ "keys": [{ "provider": "mamute" }] })] {
            assert_eq!(saved_key(&broken, Some("pt-BR")).unwrap_err().to_string(), "Algo deu errado. Tente de novo.");
        }
        assert_eq!(read_usage(&json!({}), None).unwrap(), None);
        assert!(read_usage(&json!({ "usage": { "month": "2026-12" } }), None).is_err());
        assert!(read_usage(&Value::Null, None).is_err());
    }

    #[test]
    fn a_key_goes_only_to_https_or_this_device() {
        for safe in ["https://mexerica.example", "http://localhost:8787", "http://127.0.0.1:3000", "http://[::1]:80"] {
            assert!(origin_is_safe(safe), "{safe}");
        }
        for unsafe_origin in
            ["http://mexerica.example", "http://192.168.0.2", "http://localhost.example", "ftp://x", "x"]
        {
            assert!(!origin_is_safe(unsafe_origin), "{unsafe_origin}");
        }
    }

    #[tokio::test]
    async fn a_plain_http_server_is_refused_before_the_key_is_asked() {
        let api = Api::new("http://192.0.2.1".into(), "token".into());
        let command = TranscriptionCommand::Key { command: KeyCommand::Set };
        let error = super::command(&api, &command, true).await.unwrap_err().to_string();
        assert_eq!(
            error,
            "Your own key goes only to a server with HTTPS. This server uses plain HTTP, so the key is not sent."
        );
    }

    /// A server that answers every request with `status` and `location`, and hands back each request head.
    async fn redirecting_server(status: u16) -> (String, tokio::sync::mpsc::UnboundedReceiver<String>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let location = format!("{base}/elsewhere");
        let (seen, rx) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = vec![0u8; 8192];
                let read = socket.read(&mut buffer).await.unwrap_or(0);
                let _ = seen.send(String::from_utf8_lossy(&buffer[..read]).to_lowercase());
                let body = r#"{"key":{"provider":"mamute","last4":"AB12","status":"ok"}}"#;
                let reply = format!(
                    "HTTP/1.1 {status} X\r\nlocation: {location}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(reply.as_bytes()).await;
            }
        });
        (base, rx)
    }

    #[tokio::test]
    async fn the_key_calls_follow_no_redirect() {
        let (base, mut seen) = redirecting_server(307).await;
        let api = Api::new(base, "token".into());
        for consent in [true, false] {
            let client = key_client(&api, consent, None).unwrap();
            assert!(client
                .call(Method::PUT, &format!("{BASE}/keys/{PROVIDER}"), &[], Some(&json!({ "key": "k" })))
                .await
                .is_err());
            assert!(client.call(Method::POST, &format!("{BASE}/keys/{PROVIDER}/test"), &[], None).await.is_err());
            assert!(client.remove(&format!("{BASE}/keys/{PROVIDER}")).await.is_err());
        }
        let mut heads = Vec::new();
        while let Ok(head) = seen.try_recv() {
            heads.push(head);
        }
        assert_eq!(heads.len(), 6);
        assert!(heads.iter().all(|head| !head.contains(" /elsewhere ")));
    }

    #[tokio::test]
    async fn saving_and_testing_send_the_ai_notice_and_removing_does_not() {
        let (base, mut seen) = redirecting_server(200).await;
        let api = Api::new(base, "token".into());
        let test = TranscriptionCommand::Key { command: KeyCommand::Test };
        assert_eq!(super::command(&api, &test, true).await.unwrap(), 0);
        key_client(&api, true, None)
            .unwrap()
            .call(Method::PUT, &format!("{BASE}/keys/{PROVIDER}"), &[], Some(&json!({ "key": "k" })))
            .await
            .unwrap();
        assert!(key_client(&api, false, None).unwrap().remove(&format!("{BASE}/keys/{PROVIDER}")).await.is_err());
        let notice = format!("x-nuphos-ai-consent-version: {AI_CONSENT_VERSION}");
        let heads: Vec<String> = std::iter::from_fn(|| seen.try_recv().ok()).collect();
        assert_eq!(heads.len(), 3);
        assert!(heads[0].starts_with("post ") && heads[0].contains(&notice), "{}", heads[0]);
        assert!(heads[1].starts_with("put ") && heads[1].contains(&notice), "{}", heads[1]);
        assert!(heads[2].starts_with("delete ") && !heads[2].contains("x-nuphos-ai-consent-version"), "{}", heads[2]);
    }

    #[test]
    fn refusals_never_show_a_code() {
        let error = |code: &str, status| ApiError { status, code: Some(code.into()), message: code.into() };
        assert_eq!(
            refusal(&error("transcription_key_invalid", 422), Some("pt-BR")),
            "O provedor não aceitou esta chave."
        );
        assert_eq!(refusal(&error("something_new", 500), None), "Something went wrong. Try again.");
    }
}
