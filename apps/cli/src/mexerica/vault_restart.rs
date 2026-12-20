//! Starting the Vault again after losing every device in it (MEP-539), when the server announces
//! `vaultRestart: 1`: `mexerica vault restart`. The person reads what is lost, confirms who they
//! are again in this sign-in (password, a social sign-in in the browser, a mailed code, the second
//! factor), and this device's new key replaces the old one only once the server took it.

use std::io::{IsTerminal, Write};

use anyhow::{anyhow, bail, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::kem::X25519HkdfSha256;
use hpke::{Kem, Serializable};
use reqwest::Method;
use serde_json::{json, Value};

use crate::api::Api;
use crate::cli::Ctx;
use crate::vault::{forget_device, hostname, load_device, save_device, Device};

pub const METHODS: [&str; 4] = ["password", "google", "apple", "oidc"];

const WARNING: &str = "Starting your Vault again gives you a new, empty Vault on this device.
  - Your earlier items stay stored, but no device can open them any more.
  - Computers and Boxes that read your Vault lose access too.
  - Nothing comes back on its own: you share again what you need.";

/// The steps a challenge or an answer says are left.
pub(crate) fn steps(answer: &Value) -> Vec<String> {
    answer["steps"]
        .as_array()
        .map(|s| s.iter().filter_map(|v| v.as_str().map(String::from)).collect())
        .unwrap_or_default()
}

/// What the person is asked for one step.
pub(crate) fn prompt(step: &str) -> &'static str {
    match step {
        "password" => "Password: ",
        "email_code" => "Your sign-in was not recent. Code from the email we sent you: ",
        "mfa" => "Code from your authenticator app (or a recovery code): ",
        _ => "Finish signing in in your browser, then press Enter: ",
    }
}

/// The field a step's answer goes in, or none for a social sign-in, which is asked again empty.
pub(crate) fn answer_field(step: &str) -> Option<&'static str> {
    match step {
        "password" => Some("password"),
        "email_code" => Some("emailCode"),
        "mfa" => Some("mfaCode"),
        _ => None,
    }
}

/// What a finished restart tells the person: never that the whole account signed out.
pub(crate) fn summary(done: &Value) -> String {
    let generation = done["generation"].as_u64().unwrap_or_default();
    let ended = done["sessionsEnded"].as_u64().unwrap_or_default();
    let sessions = match ended {
        0 => "No other session was signed out.".to_string(),
        1 => "1 other session was signed out.".to_string(),
        n => format!("{n} other sessions were signed out."),
    };
    format!("Your Vault was started again on this device (generation {generation}). {sessions} You are still signed in here.")
}

/// Where the key a restart is about to give this device waits, apart from the Vault key.
fn pending_slot(user: &str) -> String {
    format!("{user}-restart")
}

/// Whether the server answered and refused: then it made nothing for the key; with no answer it may have.
pub(crate) fn refused(err: &anyhow::Error) -> bool {
    err.downcast_ref::<crate::api::ApiError>().is_some_and(|e| e.status != 0 && e.code.is_some())
}

/// The device the server made for `public`, among the listed ones: by that exact key only.
pub(crate) fn made_for<'a>(devices: &'a [Value], public: &str) -> Option<&'a str> {
    devices
        .iter()
        .find(|d| d["state"] == "enrolled" && d["publicKey"].as_str() == Some(public))
        .and_then(|d| d["id"].as_str())
}

/// A restart whose answer was lost finishes here, with the key this device kept for it.
async fn recover(ctx: &Ctx) -> Result<bool> {
    let Some(kept) = load_device(&pending_slot(&ctx.me_id))? else { return Ok(false) };
    let public = B64.encode(X25519HkdfSha256::sk_to_pk(&kept.key).to_bytes());
    let devices = ctx.api.vault_devices().await?;
    let Some(id) = made_for(&devices, &public).map(String::from) else { return Ok(false) };
    forget_device(&ctx.me_id)?;
    super::vault_password_flow::forget_kept(&ctx.me_id)?;
    save_device(&ctx.me_id, &Device { id, key: kept.key })?;
    forget_device(&pending_slot(&ctx.me_id))?;
    Ok(true)
}

async fn announced(api: &Api) -> bool {
    api.call(Method::GET, "/mexerica-vault/capabilities", &[], None)
        .await
        .map(|caps| caps["vaultRestart"] == 1)
        .unwrap_or(false)
}

pub(crate) fn read_line(prompt: &str, hidden: bool) -> Result<String> {
    eprint!("{prompt}");
    std::io::stderr().flush()?;
    if !hidden {
        let mut line = String::new();
        std::io::stdin().read_line(&mut line)?;
        return Ok(line.trim().to_string());
    }
    use crossterm::event::{read, Event, KeyCode, KeyEventKind, KeyModifiers};
    crossterm::terminal::enable_raw_mode()?;
    let mut text = String::new();
    let outcome = loop {
        match read() {
            Ok(Event::Key(key)) if key.kind == KeyEventKind::Press => match key.code {
                KeyCode::Enter => break Ok(()),
                KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => break Err(anyhow!("cancelled")),
                KeyCode::Char(c) => text.push(c),
                KeyCode::Backspace => {
                    text.pop();
                }
                _ => {}
            },
            Ok(_) => {}
            Err(e) => break Err(e.into()),
        }
    };
    crossterm::terminal::disable_raw_mode()?;
    eprintln!();
    outcome.map(|_| text)
}

/// `mexerica vault restart --method M`: from a terminal only, in the person's own sign-in.
pub async fn restart(ctx: &Ctx, method: &str, keep_other_sessions: bool, yes: bool) -> Result<()> {
    if !METHODS.contains(&method) {
        bail!("choose one of: {}", METHODS.join(", "));
    }
    if !announced(&ctx.api).await {
        bail!("This server does not offer starting the Vault again.");
    }
    if recover(ctx).await? {
        println!("Your earlier restart finished: this device is in your new Vault.");
        return Ok(());
    }
    if !std::io::stdin().is_terminal() {
        bail!("Start your Vault again from a terminal.");
    }
    eprintln!("{WARNING}");
    if !keep_other_sessions {
        eprintln!(
            "  - Every other session of this account will be signed out (pass --keep-other-sessions to keep them)."
        );
    }
    if !yes && !matches!(read_line("Type 'restart' to go on: ", false)?.as_str(), "restart") {
        bail!("not started");
    }
    let api = &ctx.api;
    let started = api.call(Method::POST, "/vault/restart/challenge", &[], Some(&json!({ "method": method }))).await?;
    let challenge =
        started["challengeId"].as_str().ok_or_else(|| anyhow!("the server sent an unexpected challenge"))?.to_string();
    if let Some(url) = started["browserUrl"].as_str() {
        // The link carries a one-time start for this sign-in: it opens in the browser, never printed.
        if open::that(url).is_err() {
            bail!("Could not open your browser. Run this where a browser can open, or use --method password.");
        }
        eprintln!("Your browser opened to sign in again.");
    }
    let mut left = steps(&started);
    let mut receipt = None;
    for _ in 0..8 {
        let Some(step) = left.first().cloned() else { break };
        if step == "email_code" {
            api.call(
                Method::POST,
                "/vault/restart/challenge/email-code",
                &[],
                Some(&json!({ "challengeId": challenge })),
            )
            .await?;
        }
        let mut body = json!({ "challengeId": challenge });
        let typed = read_line(prompt(&step), step != "social")?;
        if let Some(field) = answer_field(&step) {
            body[field] = json!(typed);
        }
        let answered = api.call(Method::POST, "/vault/restart/challenge/answer", &[], Some(&body)).await?;
        receipt = answered["receipt"].as_str().map(String::from);
        left = steps(&answered);
    }
    let Some(receipt) = receipt else { bail!("Not confirmed. Run `mexerica vault restart` to try again.") };
    let (key, public) = X25519HkdfSha256::gen_keypair();
    let slot = pending_slot(&ctx.me_id);
    // Kept apart first: a lost answer is found again by this key, and the current one stays.
    save_device(&slot, &Device { id: "pending".into(), key: key.clone() })?;
    let sent = api
        .call(
            Method::POST,
            "/vault/restart",
            &[],
            Some(&json!({
                "receipt": receipt,
                "device": { "name": hostname(), "publicKey": B64.encode(public.to_bytes()) },
                "endOtherSessions": !keep_other_sessions,
            })),
        )
        .await
        .map_err(anyhow::Error::from);
    let done = match sent {
        Ok(done) => done,
        Err(err) => {
            if refused(&err) {
                forget_device(&slot)?;
            } else {
                eprintln!("No answer from Mexerica. Run `mexerica vault restart` again to finish.");
            }
            return Err(err);
        }
    };
    let id = done["device"]["id"].as_str().ok_or_else(|| anyhow!("Mexerica did not return a device id"))?.to_string();
    // Only now: the server holds the new device, and the earlier one is retired.
    forget_device(&ctx.me_id)?;
    super::vault_password_flow::forget_kept(&ctx.me_id)?;
    save_device(&ctx.me_id, &Device { id, key })?;
    forget_device(&slot)?;
    if ctx.json {
        ctx.print_json(&done);
    } else {
        println!("{}", summary(&done));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn contract() -> Value {
        let text = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../backend/src/mexerica/vault-restart/client-contract.json"
        ))
        .unwrap();
        serde_json::from_str(&text).unwrap()
    }

    #[test]
    fn the_contract_examples_read_as_steps_and_a_summary() {
        let c = contract();
        let ex = &c["examples"];
        assert_eq!(steps(&ex["challengePassword"]), vec!["password"]);
        assert_eq!(steps(&ex["challengeSocial"]), vec!["social"]);
        assert!(ex["challengeSocial"]["browserUrl"].as_str().is_some());
        assert_eq!(steps(&ex["answerPending"]), vec!["mfa"]);
        assert!(steps(&ex["answerDone"]).is_empty());
        assert!(ex["answerDone"]["receipt"].as_str().is_some());
        assert_eq!(
            summary(&ex["restart"]),
            "Your Vault was started again on this device (generation 1). 2 other sessions were signed out. You are still signed in here."
        );
        assert!(ex["restart"]["device"]["id"].as_str().is_some());
        assert_eq!(c["capability"]["vaultRestart"], 1);
    }

    #[test]
    fn every_step_and_method_the_contract_names_is_handled() {
        let c = contract();
        let methods: Vec<&str> = c["methods"].as_array().unwrap().iter().map(|m| m.as_str().unwrap()).collect();
        assert_eq!(methods, METHODS);
        for step in c["steps"].as_array().unwrap() {
            let step = step.as_str().unwrap();
            assert!(!prompt(step).is_empty());
            assert_eq!(answer_field(step).is_none(), step == "social");
        }
    }

    #[test]
    fn the_box_refusal_is_a_code_the_contract_names() {
        let c = contract();
        let refusal = &c["examples"]["refusedBoxReader"]["error"];
        assert_eq!(refusal["code"], "vault_restart_box_reader");
        assert!(c["errors"].as_array().unwrap().iter().any(|e| e == "vault_restart_box_reader"));
        assert!(refusal["message"].as_str().unwrap().contains("Box"));
    }

    #[test]
    fn a_lost_answer_is_found_again_by_the_exact_key_only() {
        let devices = vec![
            json!({ "id": "a", "publicKey": "a2V5LWE=", "state": "enrolled" }),
            json!({ "id": "p", "publicKey": "a2V5LXA=", "state": "pending" }),
            json!({ "id": "b", "publicKey": "a2V5LWI=", "state": "enrolled" }),
        ];
        assert_eq!(made_for(&devices, "a2V5LWI="), Some("b"));
        assert_eq!(made_for(&devices, "a2V5LXA="), None);
        assert_eq!(made_for(&devices, "bm9uZQ=="), None);
        assert_eq!(pending_slot("u1"), "u1-restart");
    }

    #[test]
    fn only_an_answered_refusal_drops_the_kept_key() {
        let api = |status: u16, code: Option<&str>| {
            anyhow::Error::from(crate::api::ApiError { status, code: code.map(String::from), message: "x".into() })
        };
        assert!(refused(&api(409, Some("vault_restart_box_reader"))));
        assert!(!refused(&api(0, None)));
        assert!(!refused(&api(502, None)));
        assert!(!refused(&anyhow!("timed out")));
    }

    #[test]
    fn the_summary_never_says_the_whole_account_signed_out() {
        assert!(summary(&json!({ "generation": 2, "sessionsEnded": 0 })).contains("No other session was signed out."));
        assert!(summary(&json!({ "generation": 2, "sessionsEnded": 1 })).contains("1 other session was signed out."));
        assert!(summary(&json!({ "generation": 2, "sessionsEnded": 3 })).contains("still signed in here"));
    }
}
