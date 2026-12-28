//! The Vault password in the CLI (MEP-1017), when the server announces `vaultPassword: 1`: `mexerica vault
//! password status | create | unlock | sync`. A device in the Vault creates it: it makes the Vault
//! key, seals its private half under the password and wraps for it what it reads. A new device
//! types it and joins the Vault with no other device; a device already in it types it once, so it
//! trusts the key as the person's and not the server's. Without the capability, approval by another
//! device stays the only way, exactly as before. The Vault key is kept beside this device's key.

use std::cell::Cell;
use std::collections::HashSet;
use std::io::IsTerminal;

use anyhow::{anyhow, bail, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::kem::X25519HkdfSha256;
use hpke::{Deserializable, Kem, Serializable};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::lang::tr;
use super::vault_approval::proof_answer;
use super::vault_password::{
    check_secret, default_kdf, derive_key, endorsement_mac, normalize_secret, open_vault_key, password_strength,
    random_nonce, random_recovery_key, seal_vault_key, strong_enough, Kdf, Kind, SealBinding, VaultKey,
    MIN_PASSWORD_LENGTH, STRENGTH_LABELS,
};
use super::vault_password_sync::{rewrap, some_unread, sync_wraps, trust_endorsed, Synced};
use crate::api::{Api, ApiError};
use crate::cli::Ctx;
use crate::vault::{fingerprint, forget_device, load_device, save_device, Device, PrivateKey};

const BASE: &str = "/mexerica-vault/password";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Endorsement {
    pub(crate) device_id: String,
    pub(crate) mac: String,
}

/// The server's record: the seal, its settings and the endorsements, never the key.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Record {
    pub(crate) id: String,
    pub(crate) kind: Kind,
    pub(crate) kdf: Kdf,
    pub(crate) salt: String,
    pub(crate) public_key: String,
    pub(crate) sealed: String,
    #[serde(default)]
    pub(crate) endorsements: Vec<Endorsement>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Wrap {
    pub(crate) target: String,
    #[serde(rename = "ref")]
    pub(crate) reference: String,
    pub(crate) revision: String,
    pub(crate) wrapped: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct ListedWrap {
    #[serde(flatten)]
    pub(crate) wrap: Wrap,
    #[serde(default)]
    pub(crate) stale: bool,
}

/// One wrap at the revision it was read at.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct WrapRef {
    pub(crate) target: String,
    #[serde(rename = "ref")]
    pub(crate) reference: String,
    pub(crate) revision: String,
}

/// The old Vault key's wraps, as they go with a new one; `unopened` are the ones the old key does not open.
#[derive(Debug, Default)]
pub(crate) struct OldWraps {
    pub(crate) wraps: Vec<Wrap>,
    pub(crate) unopened: Vec<WrapRef>,
}

/// The Vault key kept on this device, with the public half it was kept for.
pub(crate) struct Kept {
    pub(crate) public_key: String,
    pub(crate) key: VaultKey,
}

/// What the Vault password reads and writes, here and on the server; tests run it in memory.
pub(crate) trait Host {
    fn user_id(&self) -> &str;
    fn own(&self) -> Result<Option<Device>>;
    fn load_key(&self) -> Result<Option<Kept>>;
    fn save_key(&self, public_key: &str, key: &VaultKey) -> Result<()>;
    fn forget_key(&self) -> Result<()>;
    fn trusted(&self) -> Result<HashSet<String>>;
    fn trust(&self, print: &str, device_id: &str) -> Result<()>;
    async fn available(&self) -> bool;
    /// Whether the server takes the old wraps in the same write as a new Vault key.
    async fn takes_wraps(&self) -> bool;
    async fn devices(&self) -> Result<Vec<Value>>;
    async fn record(&self) -> Result<Option<Record>>;
    async fn put(&self, write: &Value) -> Result<Record>;
    async fn endorse(&self, public_key: &str, device_id: &str, mac: &str) -> Result<()>;
    async fn challenge(&self, device_id: &str) -> Result<Value>;
    async fn enroll(&self, challenge_id: &str, answer: &str, endorsement: &str) -> Result<()>;
    async fn wraps(&self) -> Result<Vec<ListedWrap>>;
    async fn put_wraps(&self, public_key: &str, wraps: &[Wrap]) -> Result<()>;
    async fn items(&self) -> Result<Vec<Value>>;
    async fn item(&self, name: &str) -> Result<Value>;
    async fn put_item(&self, name: &str, body: &Value) -> Result<Value>;
    async fn entries(&self) -> Result<Vec<Value>>;
    async fn entry(&self, id: &str) -> Result<Value>;
    async fn put_entry(&self, id: &str, body: &Value) -> Result<()>;
}

fn fail(text: &str) -> anyhow::Error {
    anyhow!(tr(text, &[]))
}

pub(crate) fn mismatch() -> anyhow::Error {
    fail("The vault sent a key that does not match this computer. Nothing was changed.")
}

fn add_first() -> anyhow::Error {
    fail("Add this computer to your vault first: run `mexerica vault enroll`.")
}

/// This device as it holds itself: its id, its key and the public half derived from that key.
fn own<H: Host>(h: &H) -> Result<(Device, String)> {
    let device = h.own()?.ok_or_else(add_first)?;
    let public = B64.encode(X25519HkdfSha256::sk_to_pk(&device.key).to_bytes());
    Ok((device, public))
}

/// The server's entry for this device, only when it lists the public key this device holds. A
/// list naming one id twice is refused whole.
pub(crate) fn listed_self<'a>(listed: &'a [Value], own_id: &str, own_public: &str) -> Result<Option<&'a Value>> {
    let ids: HashSet<&str> = listed.iter().map(|d| d["id"].as_str().unwrap_or_default()).collect();
    if ids.len() != listed.len() {
        return Err(mismatch());
    }
    let me = listed.iter().find(|d| d["id"].as_str() == Some(own_id));
    if me.is_some_and(|d| d["publicKey"].as_str() != Some(own_public)) {
        return Err(mismatch());
    }
    Ok(me)
}

/// The Vault key kept here, only when its private half yields the record's public key.
fn held<H: Host>(h: &H, record: Option<&Record>) -> Result<Option<VaultKey>> {
    let Some(record) = record else { return Ok(None) };
    let Some(kept) = h.load_key()? else { return Ok(None) };
    if kept.public_key != record.public_key || kept.key.public_b64() != record.public_key {
        return Ok(None);
    }
    Ok(Some(kept.key))
}

fn binding<'a>(user_id: &'a str, record: &'a Record) -> SealBinding<'a> {
    SealBinding { user_id, kind: record.kind, kdf: &record.kdf, salt: &record.salt, public_key: &record.public_key }
}

/// Trusts the devices the Vault key endorses and keeps its reach whole. None when this device is
/// not enrolled; when the server no longer lists it, the kept Vault key is erased.
pub(crate) async fn sync_now<H: Host>(h: &H, record: &Record, key: &VaultKey) -> Result<Option<Synced>> {
    if key.public_b64() != record.public_key {
        return Err(mismatch());
    }
    let (device, public) = own(h)?;
    let listed = h.devices().await?;
    let Some(me) = listed_self(&listed, &device.id, &public)? else {
        h.forget_key()?;
        return Ok(None);
    };
    if me["state"] != "enrolled" {
        return Ok(None);
    }
    trust_endorsed(h, record, key, &device.id, &listed).await?;
    Ok(Some(sync_wraps(h, &device, key, &record.public_key, h.wraps().await?).await?))
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Status {
    pub(crate) available: bool,
    pub(crate) set: bool,
    pub(crate) kind: Option<Kind>,
    pub(crate) unlocked_here: bool,
}

pub(crate) async fn status<H: Host>(h: &H) -> Result<(Status, Option<(Record, VaultKey)>)> {
    if !h.available().await {
        return Ok((Status { available: false, set: false, kind: None, unlocked_here: false }, None));
    }
    let record = h.record().await?;
    let key = held(h, record.as_ref())?;
    let status = Status {
        available: true,
        set: record.is_some(),
        kind: record.as_ref().map(|r| r.kind),
        unlocked_here: key.is_some(),
    };
    Ok((status, record.zip(key)))
}

/// What a new Vault key takes over from `old`, so nothing only the old one opens is left behind, read here
/// or not. A server that takes no wraps with the key drops the old ones: there a pass runs first, and no
/// new key is made while the old one opens something not read here.
async fn old_wraps<H: Host>(h: &H, record: &Record, old: &VaultKey, new: &VaultKey) -> Result<Option<OldWraps>> {
    if h.takes_wraps().await {
        return Ok(Some(rewrap(&h.wraps().await?, h.user_id(), old, new)?));
    }
    sync_now(h, record, old).await?;
    let live: Vec<ListedWrap> = h.wraps().await?.into_iter().filter(|one| !one.stale).collect();
    let open = rewrap(&live, h.user_id(), old, new)?.wraps;
    if !open.is_empty() && some_unread(h, &own(h)?.0.id, &open).await? {
        return Err(fail(
            "Some items in your vault have not reached this computer yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them.",
        ));
    }
    Ok(None)
}

/// Creates the password, or changes it from a device that holds the Vault key. `fresh` makes a new
/// Vault key: someone who saw the old password and its seal no longer opens anything new, and
/// the new password opens all the old one did.
/// Returns whether a password was there before.
///
/// When it fails, `maybe_saved` says whether the server may hold the new password all the same.
pub(crate) async fn create<H: Host>(
    h: &H,
    kind: Kind,
    secret: &str,
    fresh: bool,
    maybe_saved: &Cell<bool>,
) -> Result<bool> {
    if let Err(text) = check_secret(kind, secret) {
        bail!(tr(text, &[("count", &MIN_PASSWORD_LENGTH.to_string())]));
    }
    let user = h.user_id().to_string();
    let (device, public) = own(h)?;
    let record = h.record().await?;
    let kept = held(h, record.as_ref())?;
    if record.is_some() && kept.is_none() {
        return Err(fail("Type the current vault password on this computer first."));
    }
    let (key, old) = match kept {
        Some(kept) if !fresh => (kept, None),
        kept => (VaultKey::generate()?, kept),
    };
    let public_key = key.public_b64();
    let kdf = default_kdf();
    let mut salt = [0u8; 16];
    rand::TryRng::try_fill_bytes(&mut rand::rngs::SysRng, &mut salt)?;
    let salt = B64.encode(salt);
    let derived = derive_key(kind, secret, &B64.decode(&salt)?, &kdf)?;
    let at = SealBinding { user_id: &user, kind, kdf: &kdf, salt: &salt, public_key: &public_key };
    let sealed = seal_vault_key(&derived, &key, &at, random_nonce()?)?;
    let listed = h.devices().await?;
    if listed_self(&listed, &device.id, &public)?.map(|me| me["state"] != "enrolled").unwrap_or(true) {
        return Err(add_first());
    }
    let trusted = h.trusted()?;
    let mut endorsed = vec![(device.id.clone(), public.clone())];
    for one in &listed {
        let id = one["id"].as_str().unwrap_or_default();
        let Some(their) = one["publicKey"].as_str() else { continue };
        let Ok(bytes) = B64.decode(their) else { continue };
        if id != device.id
            && one["state"] == "enrolled"
            && one["computer"] != true
            && trusted.contains(&format!("{id}\t{}", fingerprint(&bytes)))
        {
            endorsed.push((id.to_string(), their.to_string()));
        }
    }
    let endorsements: Vec<Value> = endorsed
        .iter()
        .map(|(id, their)| json!({ "deviceId": id, "mac": endorsement_mac(&key, &user, id, their) }))
        .collect();
    let mut write = json!({
        "kind": kind,
        "kdf": kdf,
        "salt": salt,
        "publicKey": public_key,
        "sealed": sealed,
        "previous": record.as_ref().map(|r| r.id.clone()),
        "endorsements": endorsements,
    });
    if let (Some(record), Some(old)) = (&record, &old) {
        // Sent only to a server that takes them: an older one refuses a field it does not know.
        if let Some(taken) = old_wraps(h, record, old, &key).await? {
            write["wraps"] = json!(taken.wraps);
            write["unopened"] = json!(taken.unopened);
        }
    }
    let stored = save(h, &write, &public_key, &sealed, maybe_saved).await?;
    maybe_saved.set(true);
    if stored.public_key != public_key {
        return Err(mismatch());
    }
    h.save_key(&public_key, &key)?;
    sync_now(h, &stored, &key).await?;
    Ok(record.is_some())
}

/// Writes the record. When the write fails, the server is asked what it holds: a record with this
/// very seal is this write, whose answer was lost, so it stands. Anything else is the failure it
/// was, and `maybe_saved` tells when the server could not be asked.
async fn save<H: Host>(
    h: &H,
    write: &Value,
    public_key: &str,
    sealed: &str,
    maybe_saved: &Cell<bool>,
) -> Result<Record> {
    let error = match h.put(write).await {
        Ok(stored) => return Ok(stored),
        Err(error) => error,
    };
    match h.record().await {
        Ok(Some(now)) if now.sealed == sealed && now.public_key == public_key => Ok(now),
        read => {
            maybe_saved.set(read.is_err());
            Err(error)
        }
    }
}

/// The answer to a challenge from the server, made with `private` for `device_id`.
pub(crate) fn challenge_answer(private: [u8; 32], challenge: &Value, user: &str, device_id: &str) -> Result<String> {
    let text = |k: &str| challenge[k].as_str().unwrap_or_default().to_string();
    let bad = || anyhow!("the server sent an unexpected challenge");
    let ephemeral: [u8; 32] = B64.decode(text("ephemeral"))?.try_into().map_err(|_| bad())?;
    let nonce = B64.decode(text("nonce"))?;
    if text("challengeId").is_empty() {
        return Err(bad());
    }
    Ok(proof_answer(private, ephemeral, user, &text("challengeId"), device_id, &nonce))
}

/// Types the password on this device. Waiting for approval, it joins the Vault with no other
/// device; already in it, it trusts the Vault key from now on and wraps for it.
pub(crate) async fn unlock<H: Host>(h: &H, secret: &str) -> Result<()> {
    let user = h.user_id().to_string();
    let (device, public) = own(h)?;
    let record = h.record().await?.ok_or_else(|| fail("This vault has no password yet."))?;
    let derived = derive_key(record.kind, secret, &B64.decode(&record.salt)?, &record.kdf)?;
    let key = open_vault_key(&derived, &record.sealed, &binding(&user, &record))
        .ok_or_else(|| fail("This is not the vault password."))?;
    if key.public_b64() != record.public_key {
        return Err(mismatch());
    }
    let listed = h.devices().await?;
    let me = listed_self(&listed, &device.id, &public)?.ok_or_else(add_first)?;
    let endorsement = endorsement_mac(&key, &user, &device.id, &public);
    if me["state"] == "pending" {
        let challenge = h.challenge(&device.id).await?;
        let answer = challenge_answer(key.bytes(), &challenge, &user, &device.id)?;
        h.enroll(challenge["challengeId"].as_str().unwrap_or_default(), &answer, &endorsement).await?;
    } else {
        h.endorse(&record.public_key, &device.id, &endorsement).await?;
    }
    h.save_key(&record.public_key, &key)?;
    sync_now(h, &record, &key).await?;
    Ok(())
}

pub(crate) async fn sync<H: Host>(h: &H) -> Result<Option<Synced>> {
    let record = h.record().await?;
    match (held(h, record.as_ref())?, record) {
        (Some(key), Some(record)) => sync_now(h, &record, &key).await,
        _ => Ok(None),
    }
}

// --- The server and this device's store, as the CLI reaches them. ---

fn slot(user: &str) -> String {
    format!("{user}-vault-password")
}

/// Erases the Vault key kept here: when this device leaves the vault or is forgotten.
pub(crate) fn forget_kept(user: &str) -> Result<()> {
    forget_device(&slot(user))
}

/// Runs `act`; when the server wants this sign-in tied to a device in the Vault, proves this one
/// and runs it exactly once more.
pub(crate) async fn as_holder<F, Fut, P, PFut>(act: F, prove: P) -> Result<Value>
where
    F: Fn() -> Fut,
    Fut: std::future::Future<Output = Result<Value, ApiError>>,
    P: FnOnce() -> PFut,
    PFut: std::future::Future<Output = Result<()>>,
{
    match act().await {
        Err(error) if error.code.as_deref() == Some("vault_password_holder_required") => {
            prove().await?;
            Ok(act().await?)
        }
        other => Ok(other?),
    }
}

pub(crate) struct Live<'a> {
    pub(crate) ctx: &'a Ctx,
}

impl Live<'_> {
    fn api(&self) -> &Api {
        &self.ctx.api
    }

    async fn offers(&self, capability: &str) -> bool {
        self.api()
            .call(Method::GET, "/mexerica-vault/capabilities", &[], None)
            .await
            .map(|caps| caps[capability] == 1)
            .unwrap_or(false)
    }

    async fn prove_holder(&self) -> Result<()> {
        let (device, _) = own(self)?;
        let challenge = self
            .api()
            .call(Method::POST, &format!("{BASE}/holder/challenge"), &[], Some(&json!({ "deviceId": device.id })))
            .await?;
        let private: [u8; 32] = device.key.to_bytes().as_slice().try_into()?;
        let answer = challenge_answer(private, &challenge, self.user_id(), &device.id)?;
        let body = json!({ "challengeId": challenge["challengeId"], "answer": answer });
        self.api().call(Method::POST, &format!("{BASE}/holder/proof"), &[], Some(&body)).await?;
        Ok(())
    }

    async fn holder(&self, method: Method, path: &str, body: &Value) -> Result<Value> {
        as_holder(|| self.api().call(method.clone(), path, &[], Some(body)), || self.prove_holder()).await
    }
}

impl Host for Live<'_> {
    fn user_id(&self) -> &str {
        &self.ctx.me_id
    }

    fn own(&self) -> Result<Option<Device>> {
        load_device(&self.ctx.me_id)
    }

    fn load_key(&self) -> Result<Option<Kept>> {
        let Some(kept) = load_device(&slot(&self.ctx.me_id))? else { return Ok(None) };
        let bytes: [u8; 32] = kept.key.to_bytes().as_slice().try_into()?;
        Ok(Some(Kept { public_key: kept.id, key: VaultKey::from_bytes(bytes) }))
    }

    fn save_key(&self, public_key: &str, key: &VaultKey) -> Result<()> {
        let key = PrivateKey::from_bytes(&key.bytes()).map_err(|_| anyhow!("the vault key is damaged"))?;
        save_device(&slot(&self.ctx.me_id), &Device { id: public_key.to_string(), key })
    }

    fn forget_key(&self) -> Result<()> {
        forget_kept(&self.ctx.me_id)
    }

    fn trusted(&self) -> Result<HashSet<String>> {
        super::vault_trust::trusted(&self.ctx.me_id)
    }

    fn trust(&self, print: &str, device_id: &str) -> Result<()> {
        super::vault_trust::trust(&self.ctx.me_id, print, device_id)
    }

    async fn available(&self) -> bool {
        self.offers("vaultPassword").await
    }

    async fn takes_wraps(&self) -> bool {
        self.offers("vaultPasswordWraps").await
    }

    async fn devices(&self) -> Result<Vec<Value>> {
        Ok(self.api().vault_devices().await?)
    }

    async fn record(&self) -> Result<Option<Record>> {
        let found = self.api().call(Method::GET, BASE, &[], None).await?;
        Ok(serde_json::from_value(found["password"].clone())?)
    }

    async fn put(&self, write: &Value) -> Result<Record> {
        let stored = self.holder(Method::PUT, BASE, write).await?;
        Ok(serde_json::from_value(stored["password"].clone())?)
    }

    async fn endorse(&self, public_key: &str, device_id: &str, mac: &str) -> Result<()> {
        let body = json!({ "publicKey": public_key, "deviceId": device_id, "mac": mac });
        self.holder(Method::POST, &format!("{BASE}/endorsements"), &body).await.map(|_| ())
    }

    async fn challenge(&self, device_id: &str) -> Result<Value> {
        let body = json!({ "deviceId": device_id });
        Ok(self.api().call(Method::POST, &format!("{BASE}/challenge"), &[], Some(&body)).await?)
    }

    async fn enroll(&self, challenge_id: &str, answer: &str, endorsement: &str) -> Result<()> {
        let body = json!({ "challengeId": challenge_id, "answer": answer, "endorsement": endorsement });
        self.api().call(Method::POST, &format!("{BASE}/enroll"), &[], Some(&body)).await?;
        Ok(())
    }

    async fn wraps(&self) -> Result<Vec<ListedWrap>> {
        let found = self.api().call(Method::GET, &format!("{BASE}/wraps"), &[], None).await?;
        // An answer that does not read is an error, never an empty list: a new Vault key takes these over.
        Ok(serde_json::from_value(found["wraps"].clone())?)
    }

    async fn put_wraps(&self, public_key: &str, wraps: &[Wrap]) -> Result<()> {
        for chunk in wraps.chunks(200) {
            let body = json!({ "publicKey": public_key, "wraps": chunk });
            self.holder(Method::PUT, &format!("{BASE}/wraps"), &body).await?;
        }
        Ok(())
    }

    async fn items(&self) -> Result<Vec<Value>> {
        Ok(self.api().vault_items().await?)
    }

    async fn item(&self, name: &str) -> Result<Value> {
        Ok(self.api().vault_item(name).await?)
    }

    async fn put_item(&self, name: &str, body: &Value) -> Result<Value> {
        Ok(self.api().call(Method::PUT, &format!("/vault/items/{name}"), &[], Some(body)).await?["item"].take())
    }

    async fn entries(&self) -> Result<Vec<Value>> {
        let found = self.api().call(Method::GET, "/mexerica-vault/entries", &[], None).await?;
        Ok(found["entries"].as_array().cloned().unwrap_or_default())
    }

    async fn entry(&self, id: &str) -> Result<Value> {
        Ok(self.api().call(Method::GET, &format!("/mexerica-vault/entries/{id}"), &[], None).await?["entry"].take())
    }

    async fn put_entry(&self, id: &str, body: &Value) -> Result<()> {
        self.api().call(Method::PUT, &format!("/mexerica-vault/entries/{id}"), &[], Some(body)).await?;
        Ok(())
    }
}

// --- The commands. ---

#[derive(clap::Subcommand)]
pub enum PasswordCommand {
    /// Whether your vault has a password and whether this device opened it.
    Status,
    /// Create or change the vault password, on a device already in your vault.
    Create {
        /// Use a generated key instead (more secure); it is printed once.
        #[arg(long)]
        generated: bool,
        /// Someone may have seen my old password: make a new vault key too.
        #[arg(long)]
        fresh: bool,
    },
    /// Type the vault password on this device: a new device joins your vault with it.
    Unlock,
    /// Bring this device and the vault password up to date.
    Sync,
}

pub async fn run(ctx: &Ctx, command: PasswordCommand) -> Result<()> {
    let live = Live { ctx };
    match command {
        PasswordCommand::Status => status_command(&live).await,
        PasswordCommand::Create { generated, fresh } => create_command(&live, generated, fresh).await,
        PasswordCommand::Unlock => unlock_command(&live).await,
        PasswordCommand::Sync => sync_command(&live).await,
    }
}

async fn offered(live: &Live<'_>) -> Result<()> {
    if !live.available().await {
        return Err(fail(
            "This server does not offer a vault password. Approve this device from a device already in your vault.",
        ));
    }
    Ok(())
}

fn say(text: &str, vars: &[(&str, &str)]) {
    println!("{}", tr(text, vars));
}

fn read_secret(label: &str) -> Result<String> {
    super::vault_restart::read_line(&format!("{}: ", tr(label, &[])), std::io::stdin().is_terminal())
}

async fn status_command(live: &Live<'_>) -> Result<()> {
    let (status, held) = status(live).await?;
    // Opening the vault keeps it in sync; a failure here waits for the next time.
    if let Some((record, key)) = &held {
        let _ = sync_now(live, record, key).await;
    }
    if live.ctx.json {
        live.ctx.print_json(&json!({
            "available": status.available,
            "set": status.set,
            "kind": status.kind,
            "unlockedHere": status.unlocked_here,
        }));
        return Ok(());
    }
    if !status.available {
        say(
            "This server does not offer a vault password. Approve this device from a device already in your vault.",
            &[],
        );
    } else if !status.set {
        say("Your vault has no password yet. Create one with `mexerica vault password create`.", &[]);
    } else if status.unlocked_here {
        say("Vault password is on.", &[]);
    } else {
        say("Type the vault password once on this computer.", &[]);
        say("Run `mexerica vault password unlock`.", &[]);
    }
    Ok(())
}

fn show_key(secret: &str) {
    eprintln!("{}", tr("Your vault key. Save it in a password manager or write it down:", &[]));
    println!("{secret}");
    eprintln!("{}", tr("It is shown only this once.", &[]));
}

async fn create_command(live: &Live<'_>, generated: bool, fresh: bool) -> Result<()> {
    offered(live).await?;
    let (kind, secret) = if generated {
        (Kind::Generated, random_recovery_key()?)
    } else {
        let count = MIN_PASSWORD_LENGTH.to_string();
        let example = tr("coffee on the porch at seven", &[]);
        eprintln!(
            "{}",
            tr(
                "Use at least {count} characters. A phrase is easy to remember, for example: {example}",
                &[("count", &count), ("example", &example)]
            )
        );
        let first = read_secret("Vault password")?;
        if let Err(text) = check_secret(Kind::Password, &first) {
            bail!(tr(text, &[("count", &count)]));
        }
        let strength = password_strength(&normalize_secret(Kind::Password, &first));
        eprintln!("{}", tr("Strength: {status}", &[("status", &tr(STRENGTH_LABELS[strength as usize], &[]))]));
        if !strong_enough(&normalize_secret(Kind::Password, &first)) {
            return Err(fail("This password is easy to guess. Use a longer phrase."));
        }
        if read_secret("Type it again")? != first {
            return Err(fail("The two passwords are not the same."));
        }
        (Kind::Password, first)
    };
    let maybe_saved = Cell::new(false);
    let made = create(live, kind, &secret, fresh, &maybe_saved).await;
    let changed = match made {
        Ok(changed) => changed,
        Err(error) => {
            // The server may hold it, and nobody but this command has seen the key.
            if generated && maybe_saved.get() {
                if live.ctx.json {
                    live.ctx.print_json(&json!({ "changed": null, "kind": kind, "key": secret }));
                } else {
                    show_key(&secret);
                }
            }
            return Err(error);
        }
    };
    if live.ctx.json {
        let mut out = json!({ "changed": changed, "kind": kind });
        if generated {
            out["key"] = json!(secret);
        }
        live.ctx.print_json(&out);
        return Ok(());
    }
    if generated {
        show_key(&secret);
    }
    say(if changed { "Vault password changed." } else { "Vault password created." }, &[]);
    Ok(())
}

async fn unlock_command(live: &Live<'_>) -> Result<()> {
    offered(live).await?;
    let secret = read_secret("Vault password")?;
    unlock(live, &secret).await?;
    if live.ctx.json {
        live.ctx.print_json(&json!({ "unlockedHere": true }));
    } else {
        say("Vault password accepted.", &[]);
    }
    Ok(())
}

async fn sync_command(live: &Live<'_>) -> Result<()> {
    offered(live).await?;
    let synced = sync(live).await?;
    if live.ctx.json {
        live.ctx.print_json(
            &json!({ "synced": synced.is_some(), "conflict": synced.as_ref().is_some_and(|s| s.conflict) }),
        );
        return Ok(());
    }
    match synced {
        None => say("Type the vault password once on this computer.", &[]),
        Some(s) if s.conflict => say("Something changed meanwhile. The rest is done on the next sync.", &[]),
        Some(_) => say("Your vault is up to date.", &[]),
    }
    Ok(())
}

/// While a new device waits for approval and the vault has a password, the password comes first;
/// approval by another device follows under "Other ways".
pub(crate) async fn offer_on_pending(ctx: &Ctx, device: &Value) {
    if ctx.json || device["state"] != "pending" {
        return;
    }
    let live = Live { ctx };
    if !live.available().await || !matches!(live.record().await, Ok(Some(_))) {
        return;
    }
    say("Type your vault password to use the vault on this computer.", &[]);
    println!("  mexerica vault password unlock");
    println!("{}:", tr("Other ways", &[]));
}

#[cfg(test)]
#[path = "vault_password_tests.rs"]
mod tests;
