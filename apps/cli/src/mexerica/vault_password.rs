//! The Vault password's cryptography (MEP-1017), byte for byte the server's client-contract.json
//! (apps/backend/src/mexerica/vault-password), which every app checks against the same vectors.
//! The password derives a key with Argon2id on this device; that key seals the Vault key's private
//! half with AES-256-GCM, bound to the person, the settings, the salt and the public half. The
//! server keeps the seal and can open nothing. The commands live in vault_password_flow.rs.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{anyhow, bail, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hpke::aead::AesGcm256;
use hpke::kdf::HkdfSha256;
use hpke::kem::X25519HkdfSha256;
use hpke::{Deserializable, Kem, OpModeR, OpModeS, Serializable};
use rand::rngs::SysRng;
use rand::TryRng;
use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

pub(crate) const MIN_PASSWORD_LENGTH: usize = 12;
const GENERATED_LENGTH: usize = 24;
const SEAL_LABEL: &str = "mexerica-vault-password-v1";
const ENDORSE_LABEL: &str = "mexerica-vault-endorse-v1";
const BASE32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ENTRY_KEY_INFO: &[u8] = b"mexerica-vault/v2 entry-key";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Kind {
    Password,
    Generated,
}

impl Kind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Kind::Password => "password",
            Kind::Generated => "generated",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Kdf {
    pub(crate) name: String,
    #[serde(rename = "memoryKiB")]
    pub(crate) memory_kib: u32,
    pub(crate) iterations: u32,
    pub(crate) parallelism: u32,
}

/// The settings this app seals with.
pub(crate) fn default_kdf() -> Kdf {
    Kdf { name: "argon2id".into(), memory_kib: 65_536, iterations: 3, parallelism: 1 }
}

/// What this app derives with at most: a server asking for more, or for less, is refused.
pub(crate) struct KdfLimits {
    pub(crate) min_memory_kib: u32,
    pub(crate) max_memory_kib: u32,
    pub(crate) min_iterations: u32,
    pub(crate) max_iterations: u32,
    pub(crate) max_parallelism: u32,
}

pub(crate) const KDF_LIMITS: KdfLimits = KdfLimits {
    min_memory_kib: 19_456,
    max_memory_kib: 262_144,
    min_iterations: 2,
    max_iterations: 10,
    max_parallelism: 4,
};

pub(crate) fn check_kdf(kdf: &Kdf) -> Result<()> {
    let l = &KDF_LIMITS;
    let ok = kdf.name == "argon2id"
        && (l.min_memory_kib..=l.max_memory_kib).contains(&kdf.memory_kib)
        && (l.min_iterations..=l.max_iterations).contains(&kdf.iterations)
        && (1..=l.max_parallelism).contains(&kdf.parallelism);
    if !ok {
        bail!("Vault password settings out of range");
    }
    Ok(())
}

/// The Vault key's private half. It has no Debug or Display, so it never reaches a log, and is
/// wiped when dropped.
pub(crate) struct VaultKey([u8; 32]);

impl VaultKey {
    pub(crate) fn from_bytes(bytes: [u8; 32]) -> Self {
        VaultKey(bytes)
    }

    pub(crate) fn generate() -> Result<Self> {
        let mut bytes = [0u8; 32];
        SysRng.try_fill_bytes(&mut bytes)?;
        Ok(VaultKey(bytes))
    }

    pub(crate) fn bytes(&self) -> [u8; 32] {
        self.0
    }

    pub(crate) fn public(&self) -> [u8; 32] {
        public_key_from_private(self.0)
    }

    pub(crate) fn public_b64(&self) -> String {
        B64.encode(self.public())
    }

    /// The Vault key as the item wraps take it.
    pub(crate) fn hpke(&self) -> Result<crate::vault::PrivateKey> {
        crate::vault::PrivateKey::from_bytes(&self.0).map_err(|_| anyhow!("the vault key is damaged"))
    }
}

impl Drop for VaultKey {
    fn drop(&mut self) {
        for byte in self.0.iter_mut() {
            // SAFETY: a plain write to a byte this value owns, kept from being optimized away.
            unsafe { std::ptr::write_volatile(byte, 0) };
        }
    }
}

pub(crate) fn public_key_from_private(private: [u8; 32]) -> [u8; 32] {
    x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(private)).to_bytes()
}

/// The password as typed in NFC, or a generated key in upper case with only its alphabet.
pub(crate) fn normalize_secret(kind: Kind, secret: &str) -> String {
    match kind {
        Kind::Password => secret.nfc().collect(),
        Kind::Generated => {
            secret.to_uppercase().chars().filter(|c| c.is_ascii() && BASE32.contains(&(*c as u8))).collect()
        }
    }
}

/// The length as the other apps count it: UTF-16 units.
pub(crate) fn text_length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Refuses a password too short or a generated key that is not whole, before anything is derived.
pub(crate) fn check_secret(kind: Kind, secret: &str) -> Result<(), &'static str> {
    let normalized = normalize_secret(kind, secret);
    match kind {
        Kind::Password if text_length(&normalized) < MIN_PASSWORD_LENGTH => Err("Use at least {count} characters."),
        Kind::Generated if normalized.len() != GENERATED_LENGTH => Err("This key is not complete."),
        _ => Ok(()),
    }
}

/// A key the app makes for the person: 24 characters, about 120 bits, in groups of four.
pub(crate) fn new_recovery_key(random: [u8; GENERATED_LENGTH]) -> String {
    let chars: Vec<char> = random.iter().map(|b| BASE32[(*b % 32) as usize] as char).collect();
    chars.chunks(4).map(|group| group.iter().collect::<String>()).collect::<Vec<_>>().join("-")
}

pub(crate) fn random_recovery_key() -> Result<String> {
    let mut random = [0u8; GENERATED_LENGTH];
    SysRng.try_fill_bytes(&mut random)?;
    Ok(new_recovery_key(random))
}

/// Argon2id over the normalized secret, with settings bounded by KDF_LIMITS first.
pub(crate) fn derive_key(kind: Kind, secret: &str, salt: &[u8], kdf: &Kdf) -> Result<[u8; 32]> {
    check_kdf(kdf)?;
    let params = argon2::Params::new(kdf.memory_kib, kdf.iterations, kdf.parallelism, Some(32))
        .map_err(|_| anyhow!("Vault password settings out of range"))?;
    let mut out = [0u8; 32];
    argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params)
        .hash_password_into(normalize_secret(kind, secret).as_bytes(), salt, &mut out)
        .map_err(|_| anyhow!("could not derive the vault password key"))?;
    Ok(out)
}

pub(crate) fn field(value: &[u8]) -> Vec<u8> {
    let mut out = (value.len() as u32).to_be_bytes().to_vec();
    out.extend_from_slice(value);
    out
}

/// What a seal is bound to: the person, the kind, the settings, the salt and the public half.
pub(crate) struct SealBinding<'a> {
    pub(crate) user_id: &'a str,
    pub(crate) kind: Kind,
    pub(crate) kdf: &'a Kdf,
    pub(crate) salt: &'a str,
    pub(crate) public_key: &'a str,
}

pub(crate) fn seal_aad(at: &SealBinding) -> Vec<u8> {
    let settings = format!("argon2id:m={},t={},p={}", at.kdf.memory_kib, at.kdf.iterations, at.kdf.parallelism);
    [
        field(SEAL_LABEL.as_bytes()),
        field(at.user_id.as_bytes()),
        field(at.kind.as_str().as_bytes()),
        field(settings.as_bytes()),
        field(at.salt.as_bytes()),
        field(at.public_key.as_bytes()),
    ]
    .concat()
}

pub(crate) fn seal_vault_key(derived: &[u8; 32], key: &VaultKey, at: &SealBinding, nonce: [u8; 12]) -> Result<String> {
    let sealed = Aes256Gcm::new_from_slice(derived)?
        .encrypt(&Nonce::from(nonce), Payload { msg: &key.bytes(), aad: &seal_aad(at) })
        .map_err(|_| anyhow!("could not seal the vault key"))?;
    Ok(B64.encode([nonce.as_slice(), &sealed].concat()))
}

pub(crate) fn random_nonce() -> Result<[u8; 12]> {
    let mut nonce = [0u8; 12];
    SysRng.try_fill_bytes(&mut nonce)?;
    Ok(nonce)
}

/// The Vault key's private half, or None when this secret does not open the seal.
pub(crate) fn open_vault_key(derived: &[u8; 32], sealed: &str, at: &SealBinding) -> Option<VaultKey> {
    let bytes = B64.decode(sealed).ok()?;
    if bytes.len() != 60 {
        return None;
    }
    let plain = Aes256Gcm::new_from_slice(derived)
        .ok()?
        .decrypt(&Nonce::try_from(&bytes[..12]).ok()?, Payload { msg: &bytes[12..], aad: &seal_aad(at) })
        .ok()?;
    let key = VaultKey::from_bytes(plain.as_slice().try_into().ok()?);
    // The seal is bound to its public half; the key inside must be that half's own.
    (key.public_b64() == at.public_key).then_some(key)
}

fn hkdf32(ikm: &[u8], info: &[u8]) -> [u8; 32] {
    struct Len;
    impl ring::hkdf::KeyType for Len {
        fn len(&self) -> usize {
            32
        }
    }
    let mut out = [0u8; 32];
    ring::hkdf::Salt::new(ring::hkdf::HKDF_SHA256, &[])
        .extract(ikm)
        .expand(&[info], Len)
        .and_then(|okm| okm.fill(&mut out))
        .expect("32 bytes is a valid HKDF-SHA256 length");
    out
}

fn endorse_key(key: &VaultKey) -> ring::hmac::Key {
    ring::hmac::Key::new(ring::hmac::HMAC_SHA256, &hkdf32(&key.bytes(), ENDORSE_LABEL.as_bytes()))
}

fn endorse_message(user_id: &str, device_id: &str, device_public_key: &str) -> Vec<u8> {
    [
        field(ENDORSE_LABEL.as_bytes()),
        field(user_id.as_bytes()),
        field(device_id.as_bytes()),
        field(device_public_key.as_bytes()),
    ]
    .concat()
}

/// A device endorsed with the Vault key: only a holder of that key makes or checks one.
pub(crate) fn endorsement_mac(key: &VaultKey, user_id: &str, device_id: &str, device_public_key: &str) -> String {
    B64.encode(ring::hmac::sign(&endorse_key(key), &endorse_message(user_id, device_id, device_public_key)).as_ref())
}

pub(crate) fn endorsement_matches(
    key: &VaultKey,
    mac: &str,
    user_id: &str,
    device_id: &str,
    device_public_key: &str,
) -> bool {
    let Ok(given) = B64.decode(mac) else { return false };
    ring::hmac::verify(&endorse_key(key), &endorse_message(user_id, device_id, device_public_key), &given).is_ok()
}

/// How strong a password looks, 0 to 4, as Desktop's meter counts it: length most, then variety;
/// a repeated or common pattern counts as weak.
pub(crate) fn password_strength(password: &str) -> u8 {
    let length = text_length(password);
    if length < MIN_PASSWORD_LENGTH {
        return 0;
    }
    let kinds = [
        password.chars().any(|c| c.is_ascii_lowercase()),
        password.chars().any(|c| c.is_ascii_uppercase()),
        password.chars().any(|c| c.is_ascii_digit()),
        password.chars().any(|c| !c.is_ascii_alphanumeric() && !c.is_whitespace()),
        password.chars().any(char::is_whitespace),
    ]
    .iter()
    .filter(|k| **k)
    .count();
    let lower = password.to_lowercase();
    let distinct = lower.chars().collect::<std::collections::HashSet<_>>().len();
    let common = ["1234", "abcd", "qwer", "asdf", "senha", "password", "mexerica", "0000", "1111", "aaaa"]
        .iter()
        .any(|p| lower.contains(p));
    let mut score = 1;
    if length >= 16 {
        score += 1;
    }
    if length >= 20 {
        score += 1;
    }
    if kinds >= 3 {
        score += 1;
    }
    if (distinct as f64) < length as f64 / 3.0 || common {
        score = score.min(1);
    }
    score.min(4)
}

pub(crate) const STRENGTH_LABELS: [&str; 5] = ["Too short", "Weak", "Fair", "Good", "Strong"];

/// The password may be used: long enough, and not weak.
pub(crate) fn strong_enough(password: &str) -> bool {
    password_strength(password) >= 2
}

// --- The typed entries' seal (MEP-561), as vault-entries/seal-vectors.json pins it. ---

pub(crate) fn entry_wrap_aad(user_id: &str, id: &str) -> Vec<u8> {
    [user_id.as_bytes(), b"\0", id.as_bytes()].concat()
}

pub(crate) fn wrap_entry_key(entry_key: &[u8], user_id: &str, id: &str, to: &[u8; 32]) -> Result<String> {
    let to = crate::vault::PublicKey::from_bytes(to).map_err(|_| anyhow!("an invalid public key"))?;
    let (encapped, sealed) = hpke::single_shot_seal::<AesGcm256, HkdfSha256, X25519HkdfSha256>(
        &OpModeS::Base,
        &to,
        ENTRY_KEY_INFO,
        entry_key,
        &entry_wrap_aad(user_id, id),
    )
    .map_err(|e| anyhow!("wrapping the entry key: {e}"))?;
    Ok(B64.encode([encapped.to_bytes().as_slice(), &sealed].concat()))
}

pub(crate) fn unwrap_entry_key(
    wrapped: &str,
    user_id: &str,
    id: &str,
    key: &crate::vault::PrivateKey,
) -> Result<Vec<u8>> {
    let bytes = B64.decode(wrapped)?;
    let split = <X25519HkdfSha256 as Kem>::EncappedKey::size();
    if bytes.len() <= split {
        bail!("the wrapped entry key is too short");
    }
    let encapped = <X25519HkdfSha256 as Kem>::EncappedKey::from_bytes(&bytes[..split])
        .map_err(|_| anyhow!("the wrapped entry key is damaged"))?;
    hpke::single_shot_open::<AesGcm256, HkdfSha256, X25519HkdfSha256>(
        &OpModeR::Base,
        key,
        &encapped,
        ENTRY_KEY_INFO,
        &bytes[split..],
        &entry_wrap_aad(user_id, id),
    )
    .map_err(|_| anyhow!("this device cannot open the entry key"))
}

fn part_aad(purpose: &str, user_id: &str, id: &str, revision: u64) -> Vec<u8> {
    ["mexerica-vault/v2", purpose, user_id, id, &revision.to_string()].join("\0").into_bytes()
}

pub(crate) fn seal_part(
    entry_key: &[u8],
    purpose: &str,
    (user_id, id): (&str, &str),
    revision: u64,
    plain: &[u8],
    nonce: [u8; 12],
) -> Result<String> {
    let subkey = hkdf32(entry_key, format!("mexerica-vault/v2 {purpose}").as_bytes());
    let sealed = Aes256Gcm::new_from_slice(&subkey)?
        .encrypt(&Nonce::from(nonce), Payload { msg: plain, aad: &part_aad(purpose, user_id, id, revision) })
        .map_err(|_| anyhow!("could not seal the entry"))?;
    Ok(B64.encode([nonce.as_slice(), &sealed].concat()))
}

pub(crate) fn open_part(
    entry_key: &[u8],
    purpose: &str,
    (user_id, id): (&str, &str),
    revision: u64,
    sealed: &str,
) -> Result<Vec<u8>> {
    let bytes = B64.decode(sealed)?;
    if bytes.len() < 12 + 16 {
        bail!("the entry is too short");
    }
    let subkey = hkdf32(entry_key, format!("mexerica-vault/v2 {purpose}").as_bytes());
    Aes256Gcm::new_from_slice(&subkey)?
        .decrypt(
            &Nonce::try_from(&bytes[..12])?,
            Payload { msg: &bytes[12..], aad: &part_aad(purpose, user_id, id, revision) },
        )
        .map_err(|_| anyhow!("the entry does not open"))
}
