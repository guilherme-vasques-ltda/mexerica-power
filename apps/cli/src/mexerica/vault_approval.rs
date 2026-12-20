//! Approving and removing a Vault device when the server asks for another enrolled device
//! (MEP-539, `vaultApproval: 2`): a session not yet tied to this device proves it holds its key once
//! and asks again. A server that does not announce it is asked exactly as before. Removing says
//! which session ended.

use anyhow::Result;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::Serializable;
use reqwest::Method;
use serde_json::{json, Value};

use crate::api::{Api, ApiError};
use crate::vault::Device;

const LABEL: &str = "mexerica-vault-proof-v1";

fn field(bytes: &[u8]) -> Vec<u8> {
    let mut out = (bytes.len() as u32).to_be_bytes().to_vec();
    out.extend_from_slice(bytes);
    out
}

/// The answer to a challenge: HMAC-SHA256 keyed by X25519 between this device and the challenge.
pub(crate) fn proof_answer(
    private: [u8; 32],
    ephemeral: [u8; 32],
    user: &str,
    challenge: &str,
    device: &str,
    nonce: &[u8],
) -> String {
    let shared = x25519_dalek::StaticSecret::from(private).diffie_hellman(&x25519_dalek::PublicKey::from(ephemeral));
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, shared.as_bytes());
    let message = [
        field(LABEL.as_bytes()),
        field(user.as_bytes()),
        field(challenge.as_bytes()),
        field(device.as_bytes()),
        field(nonce),
    ]
    .concat();
    B64.encode(ring::hmac::sign(&key, &message).as_ref())
}

async fn announced(api: &Api) -> bool {
    api.call(Method::GET, "/mexerica-vault/capabilities", &[], None)
        .await
        .map(|caps| caps["vaultApproval"] == 2)
        .unwrap_or(false)
}

async fn prove(api: &Api, user: &str, device: &Device) -> Result<()> {
    let path = format!("/vault/devices/{}/challenge", device.id);
    let challenge = api.call(Method::POST, &path, &[], None).await?;
    let text = |k: &str| challenge[k].as_str().unwrap_or_default().to_string();
    let to_key = |k: &str| -> Result<[u8; 32]> {
        B64.decode(text(k))?.try_into().map_err(|_| anyhow::anyhow!("the server sent an unexpected challenge"))
    };
    let private: [u8; 32] = device.key.to_bytes().as_slice().try_into()?;
    let answer = proof_answer(
        private,
        to_key("ephemeral")?,
        user,
        &text("challengeId"),
        &device.id,
        &B64.decode(text("nonce"))?,
    );
    api.call(
        Method::POST,
        "/vault/devices/proof",
        &[],
        Some(&json!({ "challengeId": text("challengeId"), "answer": answer })),
    )
    .await?;
    Ok(())
}

/// Runs `act`; when the server wants another enrolled device, proves this one and runs it again.
pub(crate) async fn with_proof<F, Fut>(api: &Api, user: &str, device: Option<&Device>, act: F) -> Result<Value>
where
    F: Fn() -> Fut,
    Fut: std::future::Future<Output = Result<Value, ApiError>>,
{
    match act().await {
        Err(error) if error.code.as_deref() == Some("vault_approver_required") => match device {
            Some(device) if announced(api).await => {
                prove(api, user, device).await?;
                Ok(act().await?)
            }
            _ => Err(error.into()),
        },
        other => Ok(other?),
    }
}

/// What to print once a device left: which session ended, honestly. None when the server is silent.
pub(crate) fn removal_message(answer: &Value, this_device: bool, name: &str) -> Option<String> {
    if this_device {
        return Some("This device left the Vault. You are still signed in to this account.".into());
    }
    match answer["sessionEnded"].as_bool() {
        Some(true) => Some(format!("{name} left the Vault and its session was ended. If it was signed in another way, end those sessions in Signed-in devices.")),
        Some(false) => Some(format!("{name} left the Vault, but its session was not ended. If it was lost or stolen, end its session in Signed-in devices.")),
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_proof_answer_matches_the_server_vector() {
        let text = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../backend/src/mexerica/vault-approval/proof-vectors.json"
        ))
        .unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        let s = |k: &str| v[k].as_str().unwrap().to_string();
        let key = |k: &str| -> [u8; 32] { B64.decode(s(k)).unwrap().try_into().unwrap() };
        let answer = proof_answer(
            key("devicePrivateKey"),
            key("ephemeral"),
            &s("userId"),
            &s("challengeId"),
            &s("deviceId"),
            &B64.decode(s("nonce")).unwrap(),
        );
        assert_eq!(answer, s("answer"));
    }

    #[test]
    fn the_removal_says_which_session_ended() {
        assert!(removal_message(&json!({}), true, "Mac").unwrap().contains("still signed in"));
        assert!(removal_message(&json!({ "sessionEnded": true }), false, "Phone")
            .unwrap()
            .contains("session was ended"));
        assert!(removal_message(&json!({ "sessionEnded": false }), false, "Phone").unwrap().contains("not ended"));
        assert_eq!(removal_message(&Value::Null, false, "Phone"), None);
    }
}
