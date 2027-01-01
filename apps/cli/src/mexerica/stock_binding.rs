use super::{base, client, load, pair, public_key, PATH};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs::OpenOptions;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const DOMAIN: &str = "mexerica-machine-binding:v1\n";

#[derive(Deserialize)]
struct Claim {
    token: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Joined {
    device_id: String,
    user_id: String,
    credential: String,
    #[serde(rename = "box")]
    is_box: bool,
    #[serde(default)]
    api_url: String,
}

fn credential(dir: &Path) -> PathBuf {
    dir.join("runtime/device-credential.json")
}

/// Whether this install already has its place in a team.
pub(super) fn joined(dir: &Path) -> bool {
    credential(dir).is_file()
}

pub(super) async fn bind(dir: &Path) -> Result<()> {
    let identity = load(dir).filter(|i| i.enrolled).context("This computer is not enrolled")?;
    let api = identity.server.strip_suffix(PATH).context("Unknown enrollment endpoint")?;
    ensure!(base(api)? == identity.server, "Invalid enrollment endpoint");
    let home = dir.join("runtime");
    let file = credential(dir);
    std::fs::create_dir_all(&home)?;
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .mode(0o600)
        .open(home.join("binding.lock"))?;
    lock.try_lock().context("Could not lock this computer's binding")?;
    ensure!(!file.try_exists()?, "This install has already joined");
    let keys = pair(&identity)?;
    let sent_at = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
    let body = json!({ "sentAt": sent_at }).to_string();
    let signature = keys.sign(format!("{DOMAIN}{body}").as_bytes());
    let http = client()?;
    let claim: Claim = http
        .post(format!("{}/binding", identity.server))
        .header("content-type", "application/json")
        .header("x-mexerica-machine-key", public_key(&keys))
        .header("x-mexerica-signature", URL_SAFE_NO_PAD.encode(signature.as_ref()))
        .body(body)
        .send()
        .await
        .map_err(reqwest::Error::without_url)?
        .error_for_status()
        .map_err(reqwest::Error::without_url)?
        .json()
        .await
        .map_err(reqwest::Error::without_url)?;
    let mut joined: Joined = http
        .post(format!("{api}/auth/devices/join"))
        .json(&json!({ "token": claim.token, "label": "Cloud computer", "platform": "linux" }))
        .send()
        .await
        .map_err(reqwest::Error::without_url)?
        .error_for_status()
        .map_err(reqwest::Error::without_url)?
        .json()
        .await
        .map_err(reqwest::Error::without_url)?;
    ensure!(joined.is_box && !joined.credential.is_empty(), "The computer did not join as a Box");
    joined.api_url = api.to_owned();
    let tmp = tempfile::NamedTempFile::new_in(home)?;
    serde_json::to_writer(tmp.as_file(), &joined)?;
    tmp.as_file().sync_all()?;
    tmp.persist_noclobber(file)?;
    Ok(())
}
