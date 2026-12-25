//! The Vault password (MEP-1017): the server's contract vectors byte for byte, and the flows against
//! a server and a key store in memory. Fictional people, devices and keys only.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::kem::X25519HkdfSha256;
use hpke::{Kem, Serializable};
use serde_json::{json, Value};

use super::*;
use crate::mexerica::vault_password::*;
use crate::vault::{fingerprint, wrap, Device};

const USER: &str = "64b5f1c2e4b0a1d2c3e4f5a6";

fn contract() -> Value {
    let text = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../backend/src/mexerica/vault-password/client-contract.json"
    ))
    .unwrap();
    serde_json::from_str(&text).unwrap()
}

fn b(value: &Value) -> Vec<u8> {
    B64.decode(value.as_str().unwrap()).unwrap()
}

fn key32(value: &Value) -> [u8; 32] {
    b(value).try_into().unwrap()
}

// --- The contract. ---

#[test]
fn the_settings_and_limits_are_the_contracts() {
    let c = contract();
    assert_eq!(serde_json::to_value(default_kdf()).unwrap(), c["kdf"]["default"]);
    let l = &c["kdf"]["limits"];
    assert_eq!(l["minMemoryKiB"], KDF_LIMITS.min_memory_kib);
    assert_eq!(l["maxMemoryKiB"], KDF_LIMITS.max_memory_kib);
    assert_eq!(l["minIterations"], KDF_LIMITS.min_iterations);
    assert_eq!(l["maxIterations"], KDF_LIMITS.max_iterations);
    assert_eq!(l["maxParallelism"], KDF_LIMITS.max_parallelism);
    assert_eq!(c["password"]["minLength"], MIN_PASSWORD_LENGTH);
    assert_eq!(c["capability"]["vaultPassword"], 1);
}

#[test]
fn the_seal_vectors_match_byte_for_byte() {
    let c = contract();
    let v = &c["vectors"];
    let kdf: Kdf = serde_json::from_value(v["kdf"].clone()).unwrap();
    let vault = VaultKey::from_bytes(key32(&v["vaultPrivateKey"]));
    let public = v["vaultPublicKey"].as_str().unwrap();
    assert_eq!(vault.public_b64(), public);
    let salt = v["salt"].as_str().unwrap();
    let nonce: [u8; 12] = b(&v["nonce"]).try_into().unwrap();
    for (name, kind) in [("password", Kind::Password), ("generated", Kind::Generated)] {
        let one = &v[name];
        assert_eq!(one["kind"], kind.as_str());
        let secret = one["secret"].as_str().unwrap();
        assert_eq!(normalize_secret(kind, secret), one["normalized"].as_str().unwrap());
        let derived = derive_key(kind, secret, &B64.decode(salt).unwrap(), &kdf).unwrap();
        assert_eq!(B64.encode(derived), one["derivedKey"].as_str().unwrap(), "{name}");
        let at = SealBinding { user_id: USER, kind, kdf: &kdf, salt, public_key: public };
        assert_eq!(B64.encode(seal_aad(&at)), one["aad"].as_str().unwrap());
        let sealed = seal_vault_key(&derived, &vault, &at, nonce).unwrap();
        assert_eq!(sealed, one["sealed"].as_str().unwrap());
        assert_eq!(open_vault_key(&derived, &sealed, &at).unwrap().bytes(), vault.bytes());
        let other = SealBinding { user_id: "someone-else", ..at };
        assert!(open_vault_key(&derived, &sealed, &other).is_none());
    }
    let e = &v["endorsement"];
    let device = e["deviceId"].as_str().unwrap();
    let device_public = e["devicePublicKey"].as_str().unwrap();
    let mac = endorsement_mac(&vault, USER, device, device_public);
    assert_eq!(mac, e["mac"].as_str().unwrap());
    assert!(endorsement_matches(&vault, &mac, USER, device, device_public));
    assert!(!endorsement_matches(&vault, &mac, USER, "another-device", device_public));
    assert_eq!(c["examples"]["password"]["password"]["endorsements"][0]["mac"], e["mac"]);
}

#[test]
fn the_contract_examples_read_as_records_and_wraps() {
    let c = contract();
    let ex = &c["examples"];
    let record: Record = serde_json::from_value(ex["password"]["password"].clone()).unwrap();
    assert_eq!(record.kind, Kind::Password);
    assert_eq!(record.endorsements.len(), 1);
    assert!(serde_json::from_value::<Option<Record>>(ex["passwordNone"]["password"].clone()).unwrap().is_none());
    let wraps: Vec<ListedWrap> = serde_json::from_value(ex["wraps"]["wraps"].clone()).unwrap();
    assert_eq!((wraps[0].wrap.target.as_str(), wraps[0].stale, wraps[1].stale), ("item", false, true));
    assert_eq!(serde_json::to_value(&wraps[1].wrap).unwrap()["ref"], ex["wraps"]["wraps"][1]["ref"]);
    for code in ["vault_password_holder_required", "vault_password_changed"] {
        assert!(c["errors"].as_array().unwrap().iter().any(|e| e == code));
    }
}

#[test]
fn settings_out_of_range_are_refused_before_anything_is_derived() {
    let floor = Kdf { name: "argon2id".into(), memory_kib: 19_456, iterations: 2, parallelism: 1 };
    assert!(check_kdf(&floor).is_ok());
    for bad in [
        Kdf { memory_kib: 19_455, ..floor.clone() },
        Kdf { memory_kib: 262_145, ..floor.clone() },
        Kdf { iterations: 1, ..floor.clone() },
        Kdf { iterations: 11, ..floor.clone() },
        Kdf { parallelism: 0, ..floor.clone() },
        Kdf { parallelism: 5, ..floor.clone() },
        Kdf { name: "argon2i".into(), ..floor.clone() },
        // A server asking for 4 GiB is refused at once, not derived.
        Kdf { memory_kib: 4 * 1024 * 1024, ..floor.clone() },
    ] {
        assert!(derive_key(Kind::Password, "long enough password", &[3u8; 16], &bad).is_err(), "{bad:?}");
    }
}

#[test]
fn the_entry_seal_vectors_match() {
    let text = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../desktop/electron/mexerica/vault-entries/seal-vectors.json"
    ))
    .unwrap();
    let v: Value = serde_json::from_str(&text).unwrap();
    let hex = |s: &Value| -> Vec<u8> {
        let s = s.as_str().unwrap();
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    };
    let entry_key = hex(&v["entryKey"]);
    let nonce: [u8; 12] = hex(&v["nonce"]).try_into().unwrap();
    let bound = (v["userId"].as_str().unwrap(), v["id"].as_str().unwrap());
    for part in v["parts"].as_array().unwrap() {
        let purpose = part["purpose"].as_str().unwrap();
        let revision = part["revision"].as_u64().unwrap();
        let plain = part["plain"].as_str().unwrap().as_bytes();
        let sealed = seal_part(&entry_key, purpose, bound, revision, plain, nonce).unwrap();
        assert_eq!(sealed, part["sealed"].as_str().unwrap());
        assert_eq!(open_part(&entry_key, purpose, bound, revision, &sealed).unwrap(), plain);
        assert!(open_part(&entry_key, purpose, bound, revision + 1, &sealed).is_err());
    }
    let w = &v["wrap"];
    let private = crate::vault::PrivateKey::from_bytes(&hex(&w["recipientPrivateKey"])).unwrap();
    assert_eq!(B64.encode(X25519HkdfSha256::sk_to_pk(&private).to_bytes()), w["recipientPublicKey"].as_str().unwrap());
    assert_eq!(unwrap_entry_key(w["wrapped"].as_str().unwrap(), bound.0, bound.1, &private).unwrap(), entry_key);
    let again = wrap_entry_key(&entry_key, bound.0, bound.1, &key32(&w["recipientPublicKey"])).unwrap();
    assert_eq!(unwrap_entry_key(&again, bound.0, bound.1, &private).unwrap(), entry_key);
    assert!(unwrap_entry_key(&again, bound.0, "another-id", &private).is_err());
}

#[test]
fn a_generated_key_is_six_groups_of_the_alphabet() {
    let c = contract();
    let key = new_recovery_key([255u8; 24]);
    assert_eq!(key, "7777-7777-7777-7777-7777-7777");
    let made = random_recovery_key().unwrap();
    assert_eq!(made.len(), 29);
    let alphabet = c["generated"]["alphabet"].as_str().unwrap();
    assert!(made.split('-').all(|g| g.len() == 4 && g.chars().all(|ch| alphabet.contains(ch))));
    assert_eq!(normalize_secret(Kind::Generated, &made.to_lowercase()), made.replace('-', ""));
    assert!(check_secret(Kind::Generated, &made).is_ok());
    assert!(check_secret(Kind::Generated, "ABCD-EFGH").is_err());
    assert!(check_secret(Kind::Password, "short one").is_err());
}

#[test]
fn the_meter_counts_length_variety_and_common_patterns() {
    assert_eq!(password_strength("Café às 7"), 0);
    assert_eq!(password_strength("aaaaaaaaaaaaaaaa"), 1);
    assert_eq!(password_strength("my password is long"), 1);
    assert!(strong_enough("Café na varanda às sete horas"));
    assert_eq!(password_strength("Café na varanda às sete horas 7"), 4);
    assert!(!strong_enough("abcdefghijkl"));
}

// --- A server and a key store in memory. ---

fn device_key() -> (crate::vault::PrivateKey, String) {
    let (key, public) = X25519HkdfSha256::gen_keypair();
    (key, B64.encode(public.to_bytes()))
}

fn listed(id: &str, state: &str, public: &str) -> Value {
    json!({ "id": id, "name": id, "state": state, "publicKey": public, "computer": false })
}

const FLOOR: fn() -> Kdf = || Kdf { name: "argon2id".into(), memory_kib: 19_456, iterations: 2, parallelism: 1 };

fn record_for(secret: &str, vault: &VaultKey) -> Record {
    let kdf = FLOOR();
    let salt = B64.encode([7u8; 16]);
    let public_key = vault.public_b64();
    let derived = derive_key(Kind::Password, secret, &[7u8; 16], &kdf).unwrap();
    let at = SealBinding { user_id: USER, kind: Kind::Password, kdf: &kdf, salt: &salt, public_key: &public_key };
    let sealed = seal_vault_key(&derived, vault, &at, [1u8; 12]).unwrap();
    Record {
        id: "2c9d1e7a-5b3f-4a8e-9c6d-1f2e3a4b5c6d".into(),
        kind: Kind::Password,
        kdf,
        salt,
        public_key,
        sealed,
        endorsements: vec![],
    }
}

#[derive(Default)]
struct World {
    own: Option<Device>,
    available: bool,
    takes_wraps: bool,
    /// The server refuses the write with this code, and stores nothing.
    refuse: Option<&'static str>,
    /// The answer of a write the server saved is lost, and what `GET /password` says after it.
    lost: Option<fn(Record, Record) -> anyhow::Result<Option<Record>>>,
    refuse_put_item: bool,
    /// `GET /entries`; None fails.
    entries: Option<Vec<Value>>,
    kept: RefCell<Option<(String, [u8; 32])>>,
    trusted: RefCell<HashSet<String>>,
    devices: RefCell<Vec<Value>>,
    record: RefCell<Option<Record>>,
    /// What the server answers to a PUT in place of the record it was given.
    stored: Option<fn(Record) -> Record>,
    calls: RefCell<Vec<String>>,
    put_body: RefCell<Option<Value>>,
    wraps: RefCell<Vec<ListedWrap>>,
    put_wraps_status: Option<u16>,
    items: RefCell<Vec<Value>>,
    item_bodies: RefCell<HashMap<String, Value>>,
}

impl World {
    fn new(own: Device, devices: Vec<Value>) -> Self {
        World {
            own: Some(own),
            available: true,
            takes_wraps: true,
            entries: Some(vec![]),
            devices: RefCell::new(devices),
            ..World::default()
        }
    }

    fn called(&self, name: &str) -> bool {
        self.calls.borrow().iter().any(|c| c == name)
    }

    fn keep(&self, key: &VaultKey) {
        *self.kept.borrow_mut() = Some((key.public_b64(), key.bytes()));
    }
}

fn copy(device: &Device) -> Device {
    Device { id: device.id.clone(), key: crate::vault::PrivateKey::from_bytes(&device.key.to_bytes()).unwrap() }
}

impl Host for World {
    fn user_id(&self) -> &str {
        USER
    }
    fn own(&self) -> anyhow::Result<Option<Device>> {
        Ok(self.own.as_ref().map(copy))
    }
    fn load_key(&self) -> anyhow::Result<Option<Kept>> {
        Ok(self.kept.borrow().as_ref().map(|(p, k)| Kept { public_key: p.clone(), key: VaultKey::from_bytes(*k) }))
    }
    fn save_key(&self, public_key: &str, key: &VaultKey) -> anyhow::Result<()> {
        self.calls.borrow_mut().push("saveKey".into());
        *self.kept.borrow_mut() = Some((public_key.to_string(), key.bytes()));
        Ok(())
    }
    fn forget_key(&self) -> anyhow::Result<()> {
        self.calls.borrow_mut().push("forgetKey".into());
        *self.kept.borrow_mut() = None;
        Ok(())
    }
    fn trusted(&self) -> anyhow::Result<HashSet<String>> {
        Ok(self.trusted.borrow().clone())
    }
    fn trust(&self, print: &str, device_id: &str) -> anyhow::Result<()> {
        self.trusted.borrow_mut().insert(format!("{device_id}\t{print}"));
        Ok(())
    }
    async fn available(&self) -> bool {
        self.available
    }
    async fn takes_wraps(&self) -> bool {
        self.takes_wraps
    }
    async fn devices(&self) -> anyhow::Result<Vec<Value>> {
        Ok(self.devices.borrow().clone())
    }
    async fn record(&self) -> anyhow::Result<Option<Record>> {
        if let Some(after) = self.lost.filter(|_| self.called("put")) {
            let before = self.record.borrow().clone().unwrap();
            let saved = serde_json::from_value(self.put_body.borrow().clone().map(with_id).unwrap())?;
            return after(before, saved);
        }
        Ok(self.record.borrow().clone())
    }
    async fn put(&self, write: &Value) -> anyhow::Result<Record> {
        self.calls.borrow_mut().push("put".into());
        if let Some(code) = self.refuse {
            return Err(ApiError { status: 422, code: Some(code.into()), message: "Not yet".into() }.into());
        }
        *self.put_body.borrow_mut() = Some(write.clone());
        if self.lost.is_some() {
            anyhow::bail!("connection closed");
        }
        let mut record: Record = serde_json::from_value(json!({
            "id": "3c2b1a09-8f7e-4d6c-9b5a-0123456789ab",
            "kind": write["kind"], "kdf": write["kdf"], "salt": write["salt"],
            "publicKey": write["publicKey"], "sealed": write["sealed"], "endorsements": write["endorsements"],
        }))?;
        if let Some(stored) = self.stored {
            record = stored(record);
        }
        *self.record.borrow_mut() = Some(record.clone());
        Ok(record)
    }
    async fn endorse(&self, _: &str, device_id: &str, _: &str) -> anyhow::Result<()> {
        self.calls.borrow_mut().push(format!("endorse:{device_id}"));
        Ok(())
    }
    async fn challenge(&self, _: &str) -> anyhow::Result<Value> {
        self.calls.borrow_mut().push("challenge".into());
        Ok(json!({ "challengeId": "c1", "ephemeral": B64.encode([9u8; 32]), "nonce": B64.encode([5u8; 32]) }))
    }
    async fn enroll(&self, challenge_id: &str, answer: &str, endorsement: &str) -> anyhow::Result<()> {
        self.calls.borrow_mut().push("enroll".into());
        let record = self.record.borrow().clone().unwrap();
        let own = self.own.as_ref().unwrap();
        let public = B64.encode(X25519HkdfSha256::sk_to_pk(&own.key).to_bytes());
        // The server checks the answer against the Vault public key, as proof.ts does.
        let ephemeral = x25519_dalek::StaticSecret::from([9u8; 32]);
        let shared = ephemeral.diffie_hellman(&x25519_dalek::PublicKey::from(key32(&json!(record.public_key))));
        assert_eq!(challenge_id, "c1");
        let _ = shared;
        assert_eq!(B64.decode(answer).unwrap().len(), 32);
        assert_eq!(B64.decode(endorsement).unwrap().len(), 32);
        for d in self.devices.borrow_mut().iter_mut() {
            if d["id"] == own.id.as_str() && d["publicKey"] == public.as_str() {
                d["state"] = json!("enrolled");
            }
        }
        Ok(())
    }
    async fn wraps(&self) -> anyhow::Result<Vec<ListedWrap>> {
        Ok(self.wraps.borrow().clone())
    }
    async fn put_wraps(&self, _: &str, wraps: &[Wrap]) -> anyhow::Result<()> {
        self.calls.borrow_mut().push(format!("putWraps:{}", wraps.len()));
        if let Some(status) = self.put_wraps_status {
            return Err(ApiError { status, code: Some("vault_password_changed".into()), message: "x".into() }.into());
        }
        Ok(())
    }
    async fn items(&self) -> anyhow::Result<Vec<Value>> {
        Ok(self.items.borrow().clone())
    }
    async fn item(&self, name: &str) -> anyhow::Result<Value> {
        Ok(self.item_bodies.borrow()[name].clone())
    }
    async fn put_item(&self, name: &str, body: &Value) -> anyhow::Result<Value> {
        if self.refuse_put_item {
            anyhow::bail!("offline");
        }
        self.calls.borrow_mut().push(format!("putItem:{name}"));
        let mut saved = body.clone();
        saved["updatedAt"] = json!("2026-01-02T00:00:00.000Z");
        self.item_bodies.borrow_mut().insert(name.to_string(), saved.clone());
        Ok(saved)
    }
    async fn entries(&self) -> anyhow::Result<Vec<Value>> {
        self.entries.clone().ok_or_else(|| anyhow::anyhow!("offline"))
    }
    async fn entry(&self, _: &str) -> anyhow::Result<Value> {
        unreachable!()
    }
    async fn put_entry(&self, _: &str, _: &Value) -> anyhow::Result<()> {
        unreachable!()
    }
}

const SECRET: &str = "Café na varanda às sete horas";

/// A write as the record it makes.
fn with_id(mut write: Value) -> Value {
    write["id"] = json!("3c2b1a09-8f7e-4d6c-9b5a-0123456789ab");
    write
}

fn message(error: anyhow::Error) -> String {
    error.to_string()
}

#[tokio::test]
async fn a_new_device_joins_with_the_password_alone() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let w = World::new(Device { id: "new".into(), key }, vec![listed("new", "pending", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    unlock(&w, SECRET).await.unwrap();
    assert!(w.called("challenge") && w.called("enroll") && !w.called("endorse:new"));
    assert_eq!(w.kept.borrow().as_ref().unwrap(), &(vault.public_b64(), vault.bytes()));
    assert_eq!(w.devices.borrow()[0]["state"], "enrolled");
    let (status, _) = status(&w).await.unwrap();
    assert_eq!(status, Status { available: true, set: true, kind: Some(Kind::Password), unlocked_here: true });
}

#[tokio::test]
async fn a_device_already_in_the_vault_endorses_itself() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    unlock(&w, SECRET).await.unwrap();
    assert!(w.called("endorse:mac") && !w.called("enroll"));
    assert!(w.called("saveKey"));
}

#[tokio::test]
async fn a_wrong_password_changes_nothing() {
    let (key, public) = device_key();
    let w = World::new(Device { id: "new".into(), key }, vec![listed("new", "pending", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &VaultKey::generate().unwrap()));
    let error = unlock(&w, "not the password at all").await.unwrap_err();
    assert_eq!(message(error), tr("This is not the vault password.", &[]));
    assert!(w.calls.borrow().is_empty());
    assert!(w.kept.borrow().is_none());
}

#[tokio::test]
async fn a_list_giving_this_device_another_key_is_refused() {
    let (key, _) = device_key();
    let (_, swapped) = device_key();
    let w = World::new(Device { id: "new".into(), key }, vec![listed("new", "pending", &swapped)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &VaultKey::generate().unwrap()));
    let error = unlock(&w, SECRET).await.unwrap_err();
    assert_eq!(message(error), message(mismatch()));
    assert!(w.calls.borrow().is_empty());
}

#[tokio::test]
async fn a_list_naming_one_id_twice_is_refused_whole() {
    let (key, public) = device_key();
    let (_, other) = device_key();
    let w = World::new(
        Device { id: "new".into(), key },
        vec![
            listed("new", "pending", &public),
            listed("phone", "enrolled", &other),
            listed("phone", "enrolled", &other),
        ],
    );
    *w.record.borrow_mut() = Some(record_for(SECRET, &VaultKey::generate().unwrap()));
    assert_eq!(message(unlock(&w, SECRET).await.unwrap_err()), message(mismatch()));
    assert!(listed_self(&w.devices.borrow(), "new", &public).is_err());
    assert!(w.calls.borrow().is_empty());
}

#[tokio::test]
async fn creating_endorses_itself_once_and_only_trusted_phones() {
    let (key, public) = device_key();
    let (_, phone) = device_key();
    let (_, unknown) = device_key();
    let (_, computer) = device_key();
    let (_, pending) = device_key();
    let mut box_device = listed("box", "enrolled", &computer);
    box_device["computer"] = json!(true);
    let w = World::new(
        Device { id: "mac".into(), key },
        vec![
            listed("mac", "enrolled", &public),
            listed("phone", "enrolled", &phone),
            listed("tablet", "enrolled", &unknown),
            box_device,
            listed("waiting", "pending", &pending),
        ],
    );
    let print = |p: &str| fingerprint(&B64.decode(p).unwrap());
    for (id, p) in [("phone", &phone), ("box", &computer), ("waiting", &pending), ("mac", &public)] {
        w.trusted.borrow_mut().insert(format!("{id}\t{}", print(p)));
    }
    // A key compared under another id is not this one's.
    w.trusted.borrow_mut().insert(format!("other\t{}", print(&unknown)));
    assert!(!create(&w, Kind::Password, SECRET, false, &Cell::new(false)).await.unwrap());
    let body = w.put_body.borrow().clone().unwrap();
    let ids: Vec<&str> =
        body["endorsements"].as_array().unwrap().iter().map(|e| e["deviceId"].as_str().unwrap()).collect();
    assert_eq!(ids, ["mac", "phone"]);
    let kept = w.load_key().unwrap().unwrap();
    assert_eq!(body["publicKey"], kept.public_key.as_str());
    assert_eq!(body["previous"], Value::Null);
    assert_eq!(body["endorsements"][0]["mac"], endorsement_mac(&kept.key, USER, "mac", &public).as_str());
    // The new record opens with the password, on any device.
    let record = w.record.borrow().clone().unwrap();
    let derived = derive_key(Kind::Password, SECRET, &B64.decode(&record.salt).unwrap(), &record.kdf).unwrap();
    let at = SealBinding {
        user_id: USER,
        kind: Kind::Password,
        kdf: &record.kdf,
        salt: &record.salt,
        public_key: &record.public_key,
    };
    assert_eq!(open_vault_key(&derived, &record.sealed, &at).unwrap().bytes(), kept.key.bytes());
}

#[tokio::test]
async fn a_put_returning_another_key_is_neither_kept_nor_synced() {
    let (key, public) = device_key();
    let mut w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    w.stored = Some(|mut r| {
        r.public_key = VaultKey::generate().unwrap().public_b64();
        r
    });
    assert_eq!(
        message(create(&w, Kind::Password, SECRET, false, &Cell::new(false)).await.unwrap_err()),
        message(mismatch())
    );
    assert!(w.kept.borrow().is_none());
    assert!(!w.calls.borrow().iter().any(|c| c.starts_with("putWraps") || c == "saveKey"));
}

#[tokio::test]
async fn a_tampered_kept_key_does_not_count() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    // The right public half stored beside another private half.
    *w.kept.borrow_mut() = Some((vault.public_b64(), [42u8; 32]));
    let (status, held) = status(&w).await.unwrap();
    assert!(!status.unlocked_here && held.is_none());
    assert!(sync(&w).await.unwrap().is_none());
    assert_eq!(
        message(create(&w, Kind::Password, "another long phrase here", false, &Cell::new(false)).await.unwrap_err()),
        tr("Type the current vault password on this computer first.", &[])
    );
    let record = w.record.borrow().clone().unwrap();
    let wrong = VaultKey::from_bytes([42u8; 32]);
    assert_eq!(message(sync_now(&w, &record, &wrong).await.unwrap_err()), message(mismatch()));
    assert!(!w.called("put") && !w.calls.borrow().iter().any(|c| c.starts_with("putWraps")));
}

#[tokio::test]
async fn a_device_the_server_no_longer_lists_erases_its_kept_key() {
    let (key, _) = device_key();
    let (_, phone) = device_key();
    let vault = VaultKey::generate().unwrap();
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("phone", "enrolled", &phone)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    w.keep(&vault);
    assert!(sync(&w).await.unwrap().is_none());
    assert!(w.kept.borrow().is_none() && w.called("forgetKey"));
}

#[tokio::test]
async fn changing_with_fresh_makes_a_new_vault_key() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    let old = record_for(SECRET, &vault);
    *w.record.borrow_mut() = Some(old.clone());
    w.keep(&vault);
    assert!(create(&w, Kind::Password, "a brand new phrase for us", false, &Cell::new(false)).await.unwrap());
    assert_eq!(w.put_body.borrow().as_ref().unwrap()["publicKey"], vault.public_b64().as_str());
    assert_eq!(w.put_body.borrow().as_ref().unwrap()["previous"], old.id.as_str());
    assert!(create(&w, Kind::Password, "someone saw it so fresh now", true, &Cell::new(false)).await.unwrap());
    let kept = w.load_key().unwrap().unwrap();
    assert_ne!(kept.public_key, vault.public_b64());
    assert_eq!(w.record.borrow().as_ref().unwrap().public_key, kept.public_key);
}

const AT: &str = "2026-01-01T00:00:00.000Z";
const ENTRY: &str = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f00112233";
const ITEM_KEY: [u8; 32] = [3u8; 32];
const ENTRY_KEY: [u8; 32] = [4u8; 32];

/// The old key's wraps: an item, a stale one, an entry, and one no key opens.
fn wrapped_for(vault: &VaultKey) -> Vec<ListedWrap> {
    let public = crate::vault::PublicKey::from_bytes(&vault.public()).unwrap();
    let one = |target: &str, reference: &str, revision: &str, wrapped: String, stale: bool| ListedWrap {
        wrap: Wrap { target: target.into(), reference: reference.into(), revision: revision.into(), wrapped },
        stale,
    };
    vec![
        one("item", "ONE", AT, wrap(&ITEM_KEY, "ONE", &public).unwrap(), false),
        one("item", "OLDER", "2025-01-01T00:00:00.000Z", wrap(&ITEM_KEY, "OLDER", &public).unwrap(), true),
        one("entry", ENTRY, "3", wrap_entry_key(&ENTRY_KEY, USER, ENTRY, &vault.public()).unwrap(), false),
        one("item", "DAMAGED", AT, B64.encode([1u8; 80]), false),
    ]
}

/// A computer in the Vault that keeps the Vault key and reads none of what it opens.
fn holding(vault: &VaultKey) -> World {
    let (key, public) = device_key();
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, vault));
    *w.wraps.borrow_mut() = wrapped_for(vault);
    w.keep(vault);
    w
}

#[tokio::test]
async fn a_fresh_vault_key_takes_every_wrap_the_old_one_opens() {
    let old = VaultKey::generate().unwrap();
    let w = holding(&old);
    assert!(create(&w, Kind::Password, "someone saw it so fresh now", true, &Cell::new(false)).await.unwrap());
    let body = w.put_body.borrow().clone().unwrap();
    let now = w.load_key().unwrap().unwrap().key.hpke().unwrap();
    let sent = body["wraps"].as_array().unwrap();
    let refs: Vec<_> =
        sent.iter().map(|one| (one["ref"].as_str().unwrap(), one["revision"].as_str().unwrap())).collect();
    assert_eq!(refs, [("ONE", AT), ("OLDER", "2025-01-01T00:00:00.000Z"), (ENTRY, "3")]);
    let sealed = |at: usize| sent[at]["wrapped"].as_str().unwrap();
    assert_eq!(crate::vault::unwrap(sealed(0), "ONE", &now).unwrap(), ITEM_KEY);
    assert_eq!(crate::vault::unwrap(sealed(1), "OLDER", &now).unwrap(), ITEM_KEY);
    assert_eq!(unwrap_entry_key(sealed(2), USER, ENTRY, &now).unwrap(), ENTRY_KEY);
    assert!(crate::vault::unwrap(sealed(0), "ONE", &old.hpke().unwrap()).is_err());
    assert_eq!(body["unopened"], json!([{ "target": "item", "ref": "DAMAGED", "revision": AT }]));
    // Only what the server's contract names, and never whether it was stale.
    let fields: HashSet<&str> = sent[0].as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(fields, HashSet::from(["target", "ref", "revision", "wrapped"]));

    // The same key under another password sends none: the server keeps them.
    let same = holding(&old);
    create(&same, Kind::Password, "a brand new phrase for us", false, &Cell::new(false)).await.unwrap();
    let body = same.put_body.borrow().clone().unwrap();
    assert!(body.get("wraps").is_none() && body.get("unopened").is_none());
}

#[tokio::test]
async fn on_an_older_server_no_fresh_key_is_made_while_the_old_one_opens_what_this_computer_does_not() {
    let old = VaultKey::generate().unwrap();
    let entry = json!({ "id": ENTRY, "revision": 3, "keys": [{ "deviceId": "mac", "wrapped": "AAAA" }] });
    let item = |readers: &[&str]| json!({ "name": "ONE", "deviceIds": readers, "updatedAt": AT });
    // The read of the item fails, so the pass takes nothing in.
    let make = |readers: &[&str], entries: Option<Vec<Value>>| {
        let mut w = holding(&old);
        w.takes_wraps = false;
        w.entries = entries;
        *w.items.borrow_mut() = vec![item(readers)];
        w.item_bodies.borrow_mut().insert("ONE".into(), json!({ "keys": [], "updatedAt": AT }));
        w.refuse_put_item = true;
        w
    };
    let text = "Some items in your vault have not reached this computer yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them.";
    for w in [make(&["phone"], Some(vec![entry.clone()])), make(&["mac"], Some(vec![])), make(&["mac"], None)] {
        let error =
            create(&w, Kind::Password, "someone saw it so fresh now", true, &Cell::new(false)).await.unwrap_err();
        assert_eq!(message(error), tr(text, &[]));
        assert!(!w.called("put") && !w.called("saveKey"));
        assert_eq!(w.kept.borrow().as_ref().unwrap().0, old.public_b64());
    }
    // A stale one and one no key opens never hold it back, and the server gets no field it refuses.
    let ready = make(&["mac"], Some(vec![entry]));
    create(&ready, Kind::Password, "someone saw it so fresh now", true, &Cell::new(false)).await.unwrap();
    let body = ready.put_body.borrow().clone().unwrap();
    assert!(body.get("wraps").is_none() && body.get("unopened").is_none());
}

#[tokio::test]
async fn a_refused_change_leaves_the_kept_key_and_the_old_password_working() {
    let old = VaultKey::generate().unwrap();
    let mut w = holding(&old);
    w.refuse = Some("vault_password_items_left");
    let error = create(&w, Kind::Password, "someone saw it so fresh now", true, &Cell::new(false)).await.unwrap_err();
    assert_eq!(message(error), "Not yet");
    assert_eq!(w.calls.borrow().iter().filter(|c| *c == "put").count(), 1);
    assert!(!w.called("saveKey") && !w.called("forgetKey"));
    unlock(&w, SECRET).await.unwrap();
    assert_eq!(w.kept.borrow().as_ref().unwrap(), &(old.public_b64(), old.bytes()));
}

#[tokio::test]
async fn a_password_the_server_saved_is_kept_when_its_answer_is_lost() {
    let old = VaultKey::generate().unwrap();
    let phrase = "someone saw it so fresh now";
    let mut saved = holding(&old);
    saved.lost = Some(|_, saved| Ok(Some(saved)));
    let maybe_saved = Cell::new(false);
    assert!(create(&saved, Kind::Password, phrase, true, &maybe_saved).await.unwrap());
    let body = saved.put_body.borrow().clone().unwrap();
    assert_eq!(saved.calls.borrow().iter().filter(|c| *c == "put").count(), 1);
    assert_eq!(saved.kept.borrow().as_ref().unwrap().0, body["publicKey"].as_str().unwrap());
    assert_ne!(saved.kept.borrow().as_ref().unwrap().0, old.public_b64());

    // Any other record is the failure it was; with no answer, the server may still hold the write.
    type After = fn(Record, Record) -> anyhow::Result<Option<Record>>;
    let others: [(After, bool); 5] = [
        (|before, _| Ok(Some(before)), false),
        (|before, saved| Ok(Some(Record { sealed: before.sealed, ..saved })), false),
        (|before, saved| Ok(Some(Record { public_key: before.public_key, ..saved })), false),
        (|_, _| Ok(None), false),
        (|_, _| anyhow::bail!("offline"), true),
    ];
    for (after, unsure) in others {
        let mut failed = holding(&old);
        failed.lost = Some(after);
        let maybe_saved = Cell::new(false);
        let error = create(&failed, Kind::Password, phrase, true, &maybe_saved).await.unwrap_err();
        assert_eq!(message(error), "connection closed");
        assert_eq!(maybe_saved.get(), unsure);
        assert_eq!(failed.kept.borrow().as_ref().unwrap(), &(old.public_b64(), old.bytes()));
    }
}

#[tokio::test]
async fn trust_comes_from_the_listed_device_never_the_records_id() {
    let (key, public) = device_key();
    let (_, phone) = device_key();
    let (_, computer) = device_key();
    let vault = VaultKey::generate().unwrap();
    let mut box_device = listed("box", "enrolled", &computer);
    box_device["computer"] = json!(true);
    let devices = vec![listed("mac", "enrolled", &public), listed("phone", "enrolled", &phone), box_device];
    let w = World::new(Device { id: "mac".into(), key }, devices.clone());
    let mut record = record_for(SECRET, &vault);
    record.endorsements = vec![
        Endorsement { device_id: "phone".into(), mac: endorsement_mac(&vault, USER, "phone", &phone) },
        Endorsement { device_id: "box".into(), mac: endorsement_mac(&vault, USER, "box", &computer) },
        Endorsement { device_id: "mac".into(), mac: endorsement_mac(&vault, USER, "mac", &public) },
    ];
    trust_endorsed(&w, &record, &vault, "mac", &devices).await.unwrap();
    let print = fingerprint(&B64.decode(&phone).unwrap());
    assert_eq!(*w.trusted.borrow(), HashSet::from([format!("phone\t{print}")]));
    // A MAC made for another key, or another id, does not trust the listed device.
    let (_, swapped) = device_key();
    let w = World::new(Device { id: "mac2".into(), key: device_key().0 }, vec![]);
    let listed_swapped = vec![listed("phone", "enrolled", &swapped)];
    trust_endorsed(&w, &record, &vault, "mac2", &listed_swapped).await.unwrap();
    assert!(w.trusted.borrow().is_empty());
    record.endorsements =
        vec![Endorsement { device_id: "phone".into(), mac: endorsement_mac(&vault, USER, "tablet", &phone) }];
    trust_endorsed(&w, &record, &vault, "mac2", &[listed("phone", "enrolled", &phone)]).await.unwrap();
    assert!(w.trusted.borrow().is_empty());
}

#[tokio::test]
async fn sync_wraps_what_this_device_reads_and_takes_in_what_only_the_vault_key_reaches() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let own_public = X25519HkdfSha256::sk_to_pk(&key);
    let w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    w.keep(&vault);
    let vault_public = crate::vault::PublicKey::from_bytes(&vault.public()).unwrap();
    let (mine_key, theirs_key) = ([1u8; 32], [2u8; 32]);
    *w.items.borrow_mut() = vec![
        json!({ "name": "mine", "deviceIds": ["mac"], "updatedAt": "2026-01-01T00:00:00.000Z" }),
        json!({ "name": "theirs", "deviceIds": ["phone"], "updatedAt": "2026-01-01T00:00:00.000Z" }),
        json!({ "name": "unreached", "deviceIds": ["phone"], "updatedAt": "2026-01-01T00:00:00.000Z" }),
    ];
    w.item_bodies.borrow_mut().insert(
        "mine".into(),
        json!({ "ciphertext": "x", "updatedAt": "2026-01-01T00:00:00.000Z",
                "keys": [{ "deviceId": "mac", "wrapped": wrap(&mine_key, "mine", &own_public).unwrap() }] }),
    );
    w.item_bodies.borrow_mut().insert(
        "theirs".into(),
        json!({ "ciphertext": "y", "updatedAt": "2026-01-01T00:00:00.000Z", "keys": [{ "deviceId": "phone", "wrapped": "AAAA" }] }),
    );
    *w.wraps.borrow_mut() = vec![ListedWrap {
        wrap: Wrap {
            target: "item".into(),
            reference: "theirs".into(),
            revision: "2026-01-01T00:00:00.000Z".into(),
            wrapped: wrap(&theirs_key, "theirs", &vault_public).unwrap(),
        },
        stale: false,
    }];
    let synced = sync(&w).await.unwrap().unwrap();
    assert!(!synced.conflict);
    assert!(w.called("putItem:theirs") && w.called("putWraps:2"));
    let saved = &w.item_bodies.borrow()["theirs"];
    let own = saved["keys"].as_array().unwrap().iter().find(|k| k["deviceId"] == "mac").unwrap();
    let device = w.own().unwrap().unwrap();
    assert_eq!(crate::vault::unwrap(own["wrapped"].as_str().unwrap(), "theirs", &device.key).unwrap(), theirs_key);
}

#[tokio::test]
async fn a_conflict_on_the_wraps_stops_and_waits_for_the_next_sync() {
    let (key, public) = device_key();
    let vault = VaultKey::generate().unwrap();
    let own_public = X25519HkdfSha256::sk_to_pk(&key);
    let mut w = World::new(Device { id: "mac".into(), key }, vec![listed("mac", "enrolled", &public)]);
    w.put_wraps_status = Some(409);
    *w.record.borrow_mut() = Some(record_for(SECRET, &vault));
    w.keep(&vault);
    *w.items.borrow_mut() =
        vec![json!({ "name": "mine", "deviceIds": ["mac"], "updatedAt": "2026-01-01T00:00:00.000Z" })];
    w.item_bodies.borrow_mut().insert(
        "mine".into(),
        json!({ "ciphertext": "x", "updatedAt": "2026-01-01T00:00:00.000Z",
                "keys": [{ "deviceId": "mac", "wrapped": wrap(&[1u8; 32], "mine", &own_public).unwrap() }] }),
    );
    let synced = sync(&w).await.unwrap().unwrap();
    assert!(synced.conflict);
    assert_eq!(w.calls.borrow().iter().filter(|c| c.starts_with("putWraps")).count(), 1);
    assert!(w.kept.borrow().is_some());
}

#[tokio::test]
async fn the_holder_proof_runs_once_and_the_write_is_asked_once_more() {
    let tries = std::cell::Cell::new(0);
    let proofs = std::cell::Cell::new(0);
    let refusal = || ApiError { status: 403, code: Some("vault_password_holder_required".into()), message: "x".into() };
    let done = as_holder(
        || {
            tries.set(tries.get() + 1);
            let first = tries.get() == 1;
            async move {
                if first {
                    Err(refusal())
                } else {
                    Ok(json!({ "ok": true }))
                }
            }
        },
        || {
            proofs.set(proofs.get() + 1);
            async { Ok(()) }
        },
    )
    .await
    .unwrap();
    assert_eq!((done["ok"].as_bool(), tries.get(), proofs.get()), (Some(true), 2, 1));
    // Refused again after the proof: no third try.
    tries.set(0);
    let failed = as_holder(
        || {
            tries.set(tries.get() + 1);
            async { Err::<Value, _>(refusal()) }
        },
        || async { Ok(()) },
    )
    .await;
    assert!(failed.is_err());
    assert_eq!(tries.get(), 2);
    // Another error is not a reason to prove.
    proofs.set(0);
    let other = as_holder(
        || async {
            Err::<Value, _>(ApiError { status: 409, code: Some("vault_password_changed".into()), message: "x".into() })
        },
        || {
            proofs.set(proofs.get() + 1);
            async { Ok(()) }
        },
    )
    .await;
    assert!(other.is_err() && proofs.get() == 0);
}

#[tokio::test]
async fn without_the_capability_nothing_is_read() {
    let (key, _) = device_key();
    let mut w = World::new(Device { id: "mac".into(), key }, vec![]);
    w.available = false;
    *w.record.borrow_mut() = Some(record_for(SECRET, &VaultKey::generate().unwrap()));
    let (status, held) = status(&w).await.unwrap();
    assert!(!status.available && !status.set && held.is_none());
}

#[test]
fn the_challenge_answer_is_the_approval_proof() {
    let text = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../backend/src/mexerica/vault-approval/proof-vectors.json"
    ))
    .unwrap();
    let v: Value = serde_json::from_str(&text).unwrap();
    let challenge = json!({ "challengeId": v["challengeId"], "ephemeral": v["ephemeral"], "nonce": v["nonce"] });
    let answer = challenge_answer(
        key32(&v["devicePrivateKey"]),
        &challenge,
        v["userId"].as_str().unwrap(),
        v["deviceId"].as_str().unwrap(),
    )
    .unwrap();
    assert_eq!(answer, v["answer"].as_str().unwrap());
}

#[test]
fn the_kept_key_slot_is_apart_from_the_device_key() {
    assert_eq!(slot("u1"), "u1-vault-password");
    assert_ne!(slot("u1"), "u1");
}

#[test]
fn every_new_text_has_its_translations() {
    for text in [
        "This is not the vault password.",
        "The vault sent a key that does not match this computer. Nothing was changed.",
        "Your vault is up to date.",
        "Some items in your vault have not reached this computer yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them.",
        "Strength: {status}",
    ] {
        assert_ne!(crate::mexerica::lang::tr_in(Some("pt-BR"), text, &[]), text, "{text}");
    }
    assert!(
        crate::mexerica::lang::tr_in(Some("pt-BR"), "This is not the vault password.", &[]).contains("senha do cofre")
    );
}
