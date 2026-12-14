//! The vault devices this device checked itself (MEP-658, MEP-697). `vault set` wraps a new key
//! only for this device and the ones whose id and fingerprint the person compared here, at `vault
//! approve` or `vault confirm`; a device the server lists that nobody compared here, or a compared
//! key under another id, is left out. A compared device that leaves the vault is forgotten here.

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

/// What this device keeps: the fingerprints compared here, and per device the ones compared for it.
fn load(user: &str) -> Result<Value> {
    let Ok(text) = std::fs::read_to_string(trust_file(user)?) else { return Ok(json!({})) };
    Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({})))
}

fn strings(value: &Value) -> Vec<String> {
    value.as_array().into_iter().flatten().filter_map(|p| p.as_str().map(String::from)).collect()
}

/// The devices compared here, as `id\tfingerprint` pairs (`pair`).
pub(crate) fn trusted(user: &str) -> Result<HashSet<String>> {
    let saved = load(user)?;
    let bound = saved["bound"].as_object().cloned().unwrap_or_default();
    Ok(bound.iter().flat_map(|(id, prints)| strings(prints).into_iter().map(move |p| format!("{id}\t{p}"))).collect())
}

fn pair(device: &Value) -> Result<String> {
    Ok(format!("{}\t{}", device["id"].as_str().unwrap_or_default(), fingerprint(&public_key_of(device)?.to_bytes())))
}

/// Forgets the compared devices a complete list of this vault no longer has, and what they waited
/// for: removed on another device, they are not trusted if they come back. A list without this
/// device enrolled is not this vault's and changes nothing; an offline device is still listed.
pub(crate) fn forget_absent(user: &str, devices: &[Value], own_id: &str) -> Result<()> {
    if !devices.iter().any(|d| d["id"].as_str() == Some(own_id) && d["state"] == "enrolled") {
        return Ok(());
    }
    let present: HashSet<&str> = devices.iter().filter_map(|d| d["id"].as_str()).collect();
    let mut saved = load(user)?;
    let gone: Vec<String> = saved["bound"]
        .as_object()
        .map(|b| b.keys().filter(|id| id.as_str() != own_id && !present.contains(id.as_str())).cloned().collect())
        .unwrap_or_default();
    if gone.is_empty() {
        return Ok(());
    }
    let mut dropped = HashSet::new();
    if let Some(bound) = saved["bound"].as_object_mut() {
        for id in &gone {
            dropped.extend(strings(&bound.remove(id).unwrap_or_default()));
        }
    }
    let kept: HashSet<String> =
        saved["bound"].as_object().map(|b| b.values().flat_map(strings).collect()).unwrap_or_default();
    let prints = strings(&saved["trusted"]).into_iter().filter(|p| !dropped.contains(p) || kept.contains(p)).collect();
    save(user, saved, prints)
}

pub(crate) fn trust(user: &str, print: &str, device_id: &str) -> Result<()> {
    let mut saved = load(user)?;
    let mut prints = strings(&saved["trusted"]);
    prints.push(print.to_string());
    let mut compared = strings(&saved["bound"][device_id]);
    compared.push(print.to_string());
    saved["bound"][device_id] = json!(compared);
    save(user, saved, prints)
}

/// The fingerprint `vault devices` shows: this device's from the key it holds, never from the list
/// the server returns, so a swapped key cannot show a matching code on both screens.
pub(crate) fn shown_print(device: &Value, own: Option<&Device>) -> Result<String> {
    match own {
        Some(own) if device["id"].as_str() == Some(own.id.as_str()) => {
            Ok(fingerprint(&X25519HkdfSha256::sk_to_pk(&own.key).to_bytes()))
        }
        _ => Ok(fingerprint(&public_key_of(device)?.to_bytes())),
    }
}

/// Removing a device here takes back the trust in its key: listed again later, it is not trusted
/// until compared again. A device that is offline stays listed and keeps its trust.
pub(crate) fn untrust(user: &str, wanted: &str, devices: &[Value]) -> Result<()> {
    let mut saved = load(user)?;
    let mut gone: HashSet<String> = strings(&saved["bound"][wanted]).into_iter().collect();
    if let Some(public) = devices.iter().find(|d| d["id"].as_str() == Some(wanted)).and_then(|d| public_key_of(d).ok())
    {
        gone.insert(fingerprint(&public.to_bytes()));
    }
    if let Some(bound) = saved["bound"].as_object_mut() {
        bound.remove(wanted);
    }
    let prints = strings(&saved["trusted"]).into_iter().filter(|p| !gone.contains(p)).collect();
    save(user, saved, prints)
}

fn save(user: &str, mut saved: Value, mut prints: Vec<String>) -> Result<()> {
    prints.sort();
    prints.dedup();
    saved["trusted"] = json!(prints);
    config::write_private(&trust_file(user)?, saved.to_string().as_bytes())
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
        if is_own || trusted.contains(&pair(device)?) {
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
    trust(&ctx.me_id, &print, wanted)?;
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
        let print = pair(&phone).unwrap();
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

    #[test]
    fn this_device_shows_the_code_of_the_key_it_holds_not_the_listed_one() {
        let (listed_me, _) = listed("laptop");
        let (_, key) = listed("laptop");
        let own = Device { id: "laptop".into(), key };
        let local = fingerprint(&X25519HkdfSha256::sk_to_pk(&own.key).to_bytes());
        assert_eq!(shown_print(&listed_me, Some(&own)).unwrap(), local);
        assert_ne!(shown_print(&listed_me, None).unwrap(), local);
        let (phone, _) = listed("phone");
        assert_eq!(shown_print(&phone, Some(&own)).unwrap(), fingerprint(&public_key_of(&phone).unwrap().to_bytes()));
    }

    #[test]
    fn removing_a_device_drops_its_trust_and_keeps_the_others() {
        let user = format!("trust-test-{}", std::process::id());
        let (phone, _) = listed("phone");
        let (laptop, key) = listed("laptop");
        let (offline, _) = listed("tablet");
        let own = Device { id: "laptop".into(), key };
        let print = |d: &Value| fingerprint(&public_key_of(d).unwrap().to_bytes());
        trust(&user, &print(&phone), "phone").unwrap();
        trust(&user, &print(&offline), "tablet").unwrap();
        untrust(&user, "phone", &[laptop.clone(), phone.clone(), offline.clone()]).unwrap();
        // Listed again, same key: not trusted until compared again. The tablet was never removed.
        let (to, left) = split(vec![&laptop, &phone, &offline], &own, &trusted(&user).unwrap()).unwrap();
        let ids = |v: &Vec<&Value>| v.iter().map(|d| d["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!((ids(&to), ids(&left)), (vec!["laptop".to_string(), "tablet".into()], vec!["phone".to_string()]));
        let _ = std::fs::remove_file(trust_file(&user).unwrap());
    }

    #[test]
    fn a_removal_drops_the_key_compared_here_even_when_the_list_shows_another() {
        let user = format!("trust-bound-test-{}", std::process::id());
        let (phone, _) = listed("phone");
        let (swapped, _) = listed("phone");
        trust(&user, &fingerprint(&public_key_of(&phone).unwrap().to_bytes()), "phone").unwrap();
        untrust(&user, "phone", &[swapped]).unwrap();
        assert!(trusted(&user).unwrap().is_empty());
        let _ = std::fs::remove_file(trust_file(&user).unwrap());
    }

    fn trusted_with(device: &Value) -> HashSet<String> {
        HashSet::from([pair(device).unwrap()])
    }

    #[test]
    fn a_compared_key_under_another_id_is_not_trusted() {
        let (laptop, key) = listed("laptop");
        let (phone, _) = listed("phone");
        let own = Device { id: "laptop".into(), key };
        let mut again = phone.clone();
        again["id"] = json!("phone-again");
        let (to, left) = split(vec![&laptop, &again], &own, &trusted_with(&phone)).unwrap();
        assert_eq!((to.len(), left.len()), (1, 1));
    }

    #[test]
    fn a_device_gone_from_a_complete_list_is_forgotten_and_an_offline_one_is_not() {
        let user = format!("trust-absent-test-{}", std::process::id());
        let (laptop, key) = listed("laptop");
        let (phone, _) = listed("phone");
        let (tablet, _) = listed("tablet");
        let own = Device { id: "laptop".into(), key };
        let print = |d: &Value| fingerprint(&public_key_of(d).unwrap().to_bytes());
        trust(&user, &print(&phone), "phone").unwrap();
        trust(&user, &print(&tablet), "tablet").unwrap();
        // A list without this device proves nothing.
        forget_absent(&user, std::slice::from_ref(&tablet), "laptop").unwrap();
        assert_eq!(trusted(&user).unwrap().len(), 2);
        // The phone was removed elsewhere; the tablet is offline but still listed.
        forget_absent(&user, &[laptop.clone(), tablet.clone()], "laptop").unwrap();
        let (to, left) = split(vec![&laptop, &phone, &tablet], &own, &trusted(&user).unwrap()).unwrap();
        let ids = |v: &Vec<&Value>| v.iter().map(|d| d["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        assert_eq!((ids(&to), ids(&left)), (vec!["laptop".to_string(), "tablet".into()], vec!["phone".to_string()]));
        let _ = std::fs::remove_file(trust_file(&user).unwrap());
    }
}
