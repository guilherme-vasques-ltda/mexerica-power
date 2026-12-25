//! Keeps the Vault key's reach whole on a device that holds it (MEP-1017). It trusts the devices
//! the Vault key endorses, takes into this device the items and entries it reads only through the
//! Vault key, and wraps for the Vault key what this device reads and the Vault key does not yet
//! reach. The same item or entry key is wrapped again; nothing is decrypted beyond its key, except
//! an entry taken into this device, which is sealed again at its next revision.

use std::collections::{HashMap, HashSet};

use anyhow::Result;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::kem::X25519HkdfSha256;
use hpke::{Deserializable, Kem, Serializable};
use serde_json::{json, Value};

use super::vault_password::{
    endorsement_matches, open_part, random_nonce, seal_part, unwrap_entry_key, wrap_entry_key, VaultKey,
};
use super::vault_password_flow::{Host, ListedWrap, OldWraps, Record, Wrap, WrapRef};
use crate::api::ApiError;
use crate::vault::{fingerprint, unwrap, wrap, Device, PublicKey};

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Synced {
    /// The server refused the wraps because something changed: the next sync takes them again.
    pub(crate) conflict: bool,
}

/// Trusts here each enrolled device the Vault key endorses: the server cannot forge one. The MAC
/// is checked with the id and key the device list gives, never with the record's own id; this
/// device and computers are skipped.
pub(crate) async fn trust_endorsed<H: Host>(
    h: &H,
    record: &Record,
    key: &VaultKey,
    own_id: &str,
    listed: &[Value],
) -> Result<()> {
    let trusted = h.trusted()?;
    for one in &record.endorsements {
        let Some(device) =
            listed.iter().find(|d| d["id"].as_str() == Some(one.device_id.as_str()) && d["state"] == "enrolled")
        else {
            continue;
        };
        let id = device["id"].as_str().unwrap_or_default();
        let public = device["publicKey"].as_str().unwrap_or_default();
        if id == own_id || device["computer"] == true {
            continue;
        }
        let Ok(bytes) = B64.decode(public) else { continue };
        let print = fingerprint(&bytes);
        if trusted.contains(&format!("{id}\t{print}")) {
            continue;
        }
        if !endorsement_matches(key, &one.mac, h.user_id(), id, public) {
            continue;
        }
        h.trust(&print, id)?;
    }
    Ok(())
}

/// The backend's item name rule, so a name never changes the URL path.
fn plain_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && name.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f' | '-'))
}

fn keys_of(value: &Value) -> Vec<Value> {
    value["keys"].as_array().cloned().unwrap_or_default()
}

fn own_wrapped<'a>(keys: &'a [Value], own_id: &str) -> Option<&'a str> {
    keys.iter().find(|k| k["deviceId"].as_str() == Some(own_id)).and_then(|k| k["wrapped"].as_str())
}

struct Pass<'a, H: Host> {
    h: &'a H,
    own: &'a Device,
    vault: &'a VaultKey,
    known: HashMap<String, ListedWrap>,
}

impl<H: Host> Pass<'_, H> {
    fn held(&self, key: &str) -> Option<&ListedWrap> {
        self.known.get(key).filter(|w| !w.stale)
    }

    async fn items(&self) -> Result<Vec<Wrap>> {
        let mut out = Vec::new();
        let vault_public = PublicKey::from_bytes(&self.vault.public())?;
        let vault_private = self.vault.hpke()?;
        let own_public = X25519HkdfSha256::sk_to_pk(&self.own.key);
        for summary in self.h.items().await? {
            let name = summary["name"].as_str().unwrap_or_default();
            if !plain_name(name) {
                continue;
            }
            let held = self.held(&format!("item:{name}"));
            let mine = summary["deviceIds"]
                .as_array()
                .is_some_and(|ids| ids.iter().any(|d| d.as_str() == Some(self.own.id.as_str())));
            let fresh = held.is_some_and(|w| Some(w.wrap.revision.as_str()) == summary["updatedAt"].as_str());
            if (mine && fresh) || (!mine && held.is_none()) {
                continue;
            }
            let taken: Result<Wrap> = async {
                let item = self.h.item(name).await?;
                let keys = keys_of(&item);
                let mut revision = item["updatedAt"].as_str().unwrap_or_default().to_string();
                let item_key = match own_wrapped(&keys, &self.own.id) {
                    Some(wrapped) => unwrap(wrapped, name, &self.own.key)?,
                    None => {
                        let held = held.ok_or_else(|| anyhow::anyhow!("not held"))?;
                        let item_key = unwrap(&held.wrap.wrapped, name, &vault_private)?;
                        let mut keys = keys.clone();
                        keys.push(json!({ "deviceId": self.own.id, "wrapped": wrap(&item_key, name, &own_public)? }));
                        let body =
                            json!({ "ciphertext": item["ciphertext"], "keys": keys, "updatedAt": item["updatedAt"] });
                        let saved = self.h.put_item(name, &body).await?;
                        revision = saved["updatedAt"].as_str().unwrap_or_default().to_string();
                        item_key
                    }
                };
                Ok(Wrap {
                    target: "item".into(),
                    reference: name.to_string(),
                    revision,
                    wrapped: wrap(&item_key, name, &vault_public)?,
                })
            }
            .await;
            // Changed or unreadable meanwhile: the next pass takes it again.
            if let Ok(one) = taken {
                out.push(one);
            }
        }
        Ok(out)
    }

    async fn entries(&self) -> Result<Vec<Wrap>> {
        let mut out = Vec::new();
        let user = self.h.user_id().to_string();
        let vault_private = self.vault.hpke()?;
        let own_public = X25519HkdfSha256::sk_to_pk(&self.own.key).to_bytes();
        let own_public: [u8; 32] = own_public.as_slice().try_into()?;
        let listed = self.h.entries().await.unwrap_or_default();
        for summary in listed {
            // One a departed device held waits for a new key, never this same one again.
            if summary["rekey"] == true {
                continue;
            }
            let id = summary["id"].as_str().unwrap_or_default().to_string();
            if !plain_id(&id) {
                continue;
            }
            let Some(revision) = summary["revision"].as_u64() else { continue };
            let held = self.held(&format!("entry:{id}"));
            let keys = keys_of(&summary);
            let own_key = own_wrapped(&keys, &self.own.id);
            let fresh = held.is_some_and(|w| w.wrap.revision == revision.to_string());
            if if own_key.is_some() { fresh } else { held.is_none() } {
                continue;
            }
            let bound = (user.as_str(), id.as_str());
            let taken: Result<Wrap> = async {
                if let Some(wrapped) = own_key {
                    let key = unwrap_entry_key(wrapped, &user, &id, &self.own.key)?;
                    return Ok(Wrap {
                        target: "entry".into(),
                        reference: id.clone(),
                        revision: revision.to_string(),
                        wrapped: wrap_entry_key(&key, &user, &id, &self.vault.public())?,
                    });
                }
                let held = held.ok_or_else(|| anyhow::anyhow!("not held"))?;
                let entry = self.h.entry(&id).await?;
                let at = entry["revision"].as_u64().ok_or_else(|| anyhow::anyhow!("no revision"))?;
                let key = unwrap_entry_key(&held.wrap.wrapped, &user, &id, &vault_private)?;
                let next = at + 1;
                let reseal = |purpose: &str| -> Result<String> {
                    let sealed = entry[purpose].as_str().unwrap_or_default();
                    seal_part(
                        &key,
                        purpose,
                        bound,
                        next,
                        &open_part(&key, purpose, bound, at, sealed)?,
                        random_nonce()?,
                    )
                };
                let body = open_part(&key, "body", bound, at, entry["body"].as_str().unwrap_or_default())?;
                let file = serde_json::from_slice::<Value>(&body)
                    .ok()
                    .and_then(|b| b["file"]["object"].as_str().map(String::from));
                let mut all = keys_of(&entry);
                all.push(json!({ "deviceId": self.own.id, "wrapped": wrap_entry_key(&key, &user, &id, &own_public)? }));
                self.h
                    .put_entry(
                        &id,
                        &json!({
                            "summary": reseal("summary")?,
                            "body": reseal("body")?,
                            "keys": all,
                            "revision": at,
                            "files": file.map(|f| vec![f]).unwrap_or_default(),
                        }),
                    )
                    .await?;
                Ok(Wrap {
                    target: "entry".into(),
                    reference: id.clone(),
                    revision: next.to_string(),
                    wrapped: wrap_entry_key(&key, &user, &id, &self.vault.public())?,
                })
            }
            .await;
            // Changed or unreadable meanwhile: the next pass takes it again.
            if let Ok(one) = taken {
                out.push(one);
            }
        }
        Ok(out)
    }
}

/// What a new Vault key takes over from the old one: each wrap the old key opens, wrapped again for the
/// new one at the revision it had, so a stale one stays stale; and the ones it does not open, which reach
/// nothing under any key.
pub(crate) fn rewrap(known: &[ListedWrap], user: &str, old: &VaultKey, new: &VaultKey) -> Result<OldWraps> {
    let old_private = old.hpke()?;
    let new_public = PublicKey::from_bytes(&new.public())?;
    let mut out = OldWraps::default();
    for ListedWrap { wrap: one, .. } in known {
        let name = &one.reference;
        let wrapped = if one.target == "item" {
            unwrap(&one.wrapped, name, &old_private).ok().map(|key| wrap(&key, name, &new_public))
        } else {
            unwrap_entry_key(&one.wrapped, user, name, &old_private)
                .ok()
                .map(|key| wrap_entry_key(&key, user, name, &new.public()))
        };
        match wrapped {
            Some(wrapped) => out.wraps.push(Wrap { wrapped: wrapped?, ..one.clone() }),
            None => out.unopened.push(WrapRef {
                target: one.target.clone(),
                reference: name.clone(),
                revision: one.revision.clone(),
            }),
        }
    }
    Ok(out)
}

/// Whether this device does not read some item or entry of `wraps`, or cannot tell.
pub(crate) async fn some_unread<H: Host>(h: &H, own_id: &str, wraps: &[Wrap]) -> Result<bool> {
    let mut read = HashSet::new();
    for one in h.items().await? {
        if one["deviceIds"].as_array().is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(own_id))) {
            read.insert(format!("item:{}", one["name"].as_str().unwrap_or_default()));
        }
    }
    for one in h.entries().await.unwrap_or_default() {
        if own_wrapped(&keys_of(&one), own_id).is_some() {
            read.insert(format!("entry:{}", one["id"].as_str().unwrap_or_default()));
        }
    }
    Ok(wraps.iter().any(|one| !read.contains(&format!("{}:{}", one.target, one.reference))))
}

/// One pass: takes into this device what only the Vault key reaches, then wraps for the Vault key
/// what it does not yet reach. A refused write of the wraps stops here and waits for the next sync.
pub(crate) async fn sync_wraps<H: Host>(
    h: &H,
    own: &Device,
    vault: &VaultKey,
    public_key: &str,
    known: Vec<ListedWrap>,
) -> Result<Synced> {
    let known = known.into_iter().map(|w| (format!("{}:{}", w.wrap.target, w.wrap.reference), w)).collect();
    let pass = Pass { h, own, vault, known };
    let mut wraps = pass.items().await?;
    wraps.extend(pass.entries().await?);
    if !wraps.is_empty() {
        if let Err(error) = h.put_wraps(public_key, &wraps).await {
            if error.downcast_ref::<ApiError>().is_some_and(|e| e.status == 409) {
                return Ok(Synced { conflict: true });
            }
            return Err(error);
        }
    }
    Ok(Synced::default())
}
