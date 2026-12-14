//! The vault devices this device checked itself (MEP-658). `vault set` wraps a new key only for
//! this device and the ones whose fingerprint the person compared here, at `vault approve` or
//! `vault confirm`; a device the server lists that nobody compared here is left out.

use std::collections::HashSet;
use std::io::{IsTerminal, Write};

use anyhow::{anyhow, bail, Result};
use hpke::kem::X25519HkdfSha256;
use hpke::{Kem, Serializable};
use serde_json::{json, Value};

use crate::cli::Ctx;
use crate::config;
use crate::render::clean;
use crate::vault::{enrolled_device, fingerprint, public_key_of, Device};

fn trust_file(user: &str) -> Result<std::path::PathBuf> {
    if user.is_empty() || !user.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        bail!("Mexerica returned an unexpected user id");
    }
    config::checked_path(&config::session_path().with_file_name(format!("vault-trust-{user}.json")))
}

/// Fingerprints the person compared on this device.
pub(crate) fn trusted(user: &str) -> Result<HashSet<String>> {
    let Ok(text) = std::fs::read_to_string(trust_file(user)?) else { return Ok(HashSet::new()) };
    let saved: Value = serde_json::from_str(&text).unwrap_or_default();
    Ok(saved["trusted"].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(String::from)).collect())
}

pub(crate) fn trust(user: &str, print: &str) -> Result<()> {
    let mut prints: Vec<String> = trusted(user)?.into_iter().collect();
    if !prints.iter().any(|p| p == print) {
        prints.push(print.to_string());
    }
    prints.sort();
    config::write_private(&trust_file(user)?, json!({ "trusted": prints }).to_string().as_bytes())
}

/// Splits `listed` into the devices a new key may be wrapped for and the ones left out. A list
/// giving this device a key it does not hold is refused: wrapping for it would lose the item.
pub(crate) fn split<'a>(
    listed: Vec<&'a Value>,
    own: &Device,
    trusted: &HashSet<String>,
) -> Result<(Vec<&'a Value>, Vec<&'a Value>)> {
    let mine = fingerprint(&X25519HkdfSha256::sk_to_pk(&own.key).to_bytes());
    let mut to = Vec::new();
    let mut left = Vec::new();
    for device in listed {
        let print = fingerprint(&public_key_of(device)?.to_bytes());
        let is_own = device["id"].as_str() == Some(own.id.as_str());
        if is_own && print != mine {
            bail!("Mexerica lists this device with a key it does not hold");
        }
        if is_own || trusted.contains(&print) {
            to.push(device);
        } else {
            left.push(device);
        }
    }
    Ok((to, left))
}

/// `vault confirm DEVICE`: after the person checks that the device shows the same fingerprint,
/// new keys saved here go to it too.
pub async fn confirm(ctx: &Ctx, wanted: &str, yes: bool) -> Result<()> {
    enrolled_device(ctx)?;
    let devices = ctx.api.vault_devices().await?;
    let target = devices
        .iter()
        .find(|d| d["id"].as_str() == Some(wanted) && d["state"] == "enrolled")
        .ok_or_else(|| anyhow!("no enrolled device {} in your vault", clean(wanted)))?;
    let print = fingerprint(&public_key_of(target)?.to_bytes());
    if !yes {
        if !std::io::stdin().is_terminal() {
            bail!("confirm the fingerprint from a terminal, or pass --yes");
        }
        eprint!(
            "Does {} show the fingerprint {print}? Confirm only if it matches. [y/N] ",
            clean(target["name"].as_str().unwrap_or_default())
        );
        std::io::stderr().flush()?;
        let mut answer = String::new();
        std::io::stdin().read_line(&mut answer)?;
        if !matches!(answer.trim(), "y" | "Y" | "yes") {
            bail!("not confirmed");
        }
    }
    trust(&ctx.me_id, &print)?;
    if !ctx.json {
        println!("Confirmed {}. Items you save here from now on go to it too.", clean(wanted));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use base64::engine::general_purpose::STANDARD as B64;
    use base64::Engine;
    use hpke::kem::X25519HkdfSha256;
    use hpke::{Kem, Serializable};
    use rand::rngs::OsRng;
    use serde_json::json;

    use super::*;

    fn listed(id: &str) -> (Value, <X25519HkdfSha256 as Kem>::PrivateKey) {
        let (key, public) = X25519HkdfSha256::gen_keypair(&mut OsRng);
        (json!({ "id": id, "state": "enrolled", "publicKey": B64.encode(public.to_bytes()) }), key)
    }

    #[test]
    fn a_new_key_goes_only_to_this_device_and_the_ones_confirmed_here() {
        let (laptop, key) = listed("laptop");
        let (phone, _) = listed("phone");
        let (extra, _) = listed("extra");
        let own = Device { id: "laptop".into(), key };
        let print = fingerprint(&public_key_of(&phone).unwrap().to_bytes());
        let ids = |v: &Vec<&Value>| v.iter().map(|d| d["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();

        let (to, left) = split(vec![&laptop, &phone, &extra], &own, &HashSet::new()).unwrap();
        assert_eq!((ids(&to), ids(&left)), (vec!["laptop".into()], vec!["phone".to_string(), "extra".into()]));

        let (to, left) = split(vec![&laptop, &phone, &extra], &own, &HashSet::from([print])).unwrap();
        assert_eq!((ids(&to), ids(&left)), (vec!["laptop".to_string(), "phone".into()], vec!["extra".to_string()]));

        // The list gives the phone another key: what was compared no longer matches.
        let (swapped, _) = listed("phone");
        let (to, _) = split(vec![&laptop, &swapped], &own, &trusted_with(&phone)).unwrap();
        assert_eq!(ids(&to), ["laptop"]);
    }

    #[test]
    fn a_list_giving_this_device_a_key_it_does_not_hold_is_refused() {
        let (laptop, _) = listed("laptop");
        let (_, key) = listed("laptop");
        let own = Device { id: "laptop".into(), key };
        assert!(split(vec![&laptop], &own, &HashSet::new()).is_err());
    }

    fn trusted_with(device: &Value) -> HashSet<String> {
        HashSet::from([fingerprint(&public_key_of(device).unwrap().to_bytes())])
    }
}
