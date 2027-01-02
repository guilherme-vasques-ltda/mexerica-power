//! `mexerica machine`: a computer in the operator's stock, before it belongs to any team. It
//! enrolls with a one-time code, keeps its own key and then only reports what it measures.
//! Reporting alone signs in to nothing or takes work. Binding is a separate operation.

use std::io::Read as _;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{anyhow, bail, ensure, Context, Result};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine as _;
use clap::Subcommand;
use ring::signature::{Ed25519KeyPair, KeyPair as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mexerica::hex;

#[path = "stock_binding.rs"]
mod binding;

const DEFAULT_DIR: &str = "/var/lib/mexerica-machine";
const PROTOCOL: u32 = 1;
const DOMAIN: &str = "mexerica-machine-signal:v1\n";
const PATH: &str = "/cloud-machines";
/// The service does not start again after this exit: the identity is over.
const REVOKED: i32 = 78;

#[derive(Subcommand, Debug)]
pub enum MachineCommand {
    /// Enroll this computer with the one-time code read from standard input.
    Enroll {
        #[arg(long, value_name = "URL")]
        server: String,
    },
    /// Report this computer's health until the service is stopped.
    Run,
    /// Keep this version's signed runtime in a folder, and say where it is.
    Runtime {
        #[arg(value_name = "FOLDER")]
        folder: PathBuf,
    },
    #[command(hide = true)]
    Bind,
}

#[derive(Serialize, Deserialize)]
struct Identity {
    server: String,
    key: String,
    enrolled: bool,
}

pub async fn command(command: &MachineCommand) -> Result<i32> {
    let dir = std::env::var_os("MEXERICA_MACHINE_DIR").map_or_else(|| PathBuf::from(DEFAULT_DIR), PathBuf::from);
    match command {
        MachineCommand::Enroll { server } => {
            let mut code = String::new();
            std::io::BufRead::read_line(&mut std::io::stdin().lock().take(200), &mut code)?;
            enroll(&dir, server, code.trim()).await?;
            Ok(0)
        }
        MachineCommand::Run => run(&dir).await,
        MachineCommand::Runtime { folder } => {
            println!("{}", crate::agent::fetch(folder).await?.0.display());
            Ok(0)
        }
        MachineCommand::Bind => {
            binding::bind(&dir).await?;
            Ok(0)
        }
    }
}

/// HTTPS only, except to this same computer, which tests use.
fn base(server: &str) -> Result<String> {
    let url = url::Url::parse(server).context("the server address is not a URL")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost"));
    ensure!(url.scheme() == "https" || (url.scheme() == "http" && local), "the server address must use HTTPS");
    ensure!(url.username().is_empty() && url.password().is_none(), "the server address must not carry a sign-in");
    Ok(format!("{}{PATH}", server.trim_end_matches('/')))
}

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("mexerica-machine/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

fn pair(identity: &Identity) -> Result<Ed25519KeyPair> {
    let pkcs8 = STANDARD.decode(&identity.key).context("the saved key is not readable")?;
    Ed25519KeyPair::from_pkcs8(&pkcs8).map_err(|_| anyhow!("the saved key is not valid"))
}

fn public_key(pair: &Ed25519KeyPair) -> String {
    URL_SAFE_NO_PAD.encode(pair.public_key().as_ref())
}

fn load(dir: &Path) -> Option<Identity> {
    serde_json::from_slice(&std::fs::read(dir.join("identity.json")).ok()?).ok()
}

/// Replaced whole and readable only by the service's user.
fn save(dir: &Path, identity: &Identity) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    let file = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(file.as_file(), identity)?;
    file.as_file().sync_all()?;
    file.persist(dir.join("identity.json"))?;
    Ok(())
}

async fn enroll(dir: &Path, server: &str, code: &str) -> Result<()> {
    ensure!(!code.is_empty(), "no enrollment code given");
    let url = base(server)?;
    // A key whose enrollment got no answer is offered again; a finished one is never reused.
    let identity = match load(dir).filter(|saved| !saved.enrolled && saved.server == url) {
        Some(saved) => saved,
        None => {
            let pkcs8 = Ed25519KeyPair::generate_pkcs8(&ring::rand::SystemRandom::new())
                .map_err(|_| anyhow!("could not create a key"))?;
            Identity { server: url.clone(), key: STANDARD.encode(pkcs8.as_ref()), enrolled: false }
        }
    };
    save(dir, &identity)?;
    let public = public_key(&pair(&identity)?);
    let response = client()?
        .post(format!("{url}/enroll"))
        .json(&json!({ "code": code, "publicKey": public }))
        .send()
        .await
        .context("could not reach the server")?;
    if !response.status().is_success() {
        bail!("the server refused this code ({}): it is wrong, used or expired", response.status().as_u16());
    }
    let answer: Value = response.json().await?;
    let confirmation = hex(&Sha256::digest(public.as_bytes())[..6]);
    ensure!(answer["confirmation"] == confirmation, "the server confirmed another key; do not use this enrollment");
    save(dir, &Identity { enrolled: true, ..identity })?;
    println!("Enrolled as generation {}. Confirmation: {confirmation}", answer["generation"]);
    println!("Check that the same confirmation shows in the management area before verifying this computer.");
    Ok(())
}

fn os_field(release: &str, name: &str) -> String {
    let value = release.lines().find_map(|line| line.strip_prefix(name)?.strip_prefix('='));
    value.unwrap_or_default().trim_matches('"').chars().take(32).collect()
}

fn memory_bytes(meminfo: &str) -> u64 {
    let line = meminfo.lines().find_map(|line| line.strip_prefix("MemTotal:"));
    line.and_then(|rest| rest.split_whitespace().next()?.parse::<u64>().ok()).unwrap_or(0) * 1024
}

/// The "Available" column of `df -Pk`, in bytes.
fn free_bytes(df: &str) -> u64 {
    let line = df.lines().nth(1);
    line.and_then(|line| line.split_whitespace().nth(3)?.parse::<u64>().ok()).unwrap_or(0) * 1024
}

/// What this computer measures now. The server decides what it means.
fn facts(dir: &Path) -> Value {
    let release = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    let meminfo = std::fs::read_to_string("/proc/meminfo").unwrap_or_default();
    let df = std::process::Command::new("df").arg("-Pk").arg(dir).output();
    let sent_at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |since| since.as_millis() as u64);
    json!({
        "protocol": PROTOCOL,
        "agentVersion": env!("CARGO_PKG_VERSION"),
        "sentAt": sent_at,
        "os": { "id": os_field(&release, "ID"), "version": os_field(&release, "VERSION_ID") },
        "arch": std::env::consts::ARCH,
        "vcpus": std::thread::available_parallelism().map_or(0, |count| count.get()),
        "memoryBytes": memory_bytes(&meminfo),
        "diskFreeBytes": df.map_or(0, |out| free_bytes(&String::from_utf8_lossy(&out.stdout))),
        "rebootRequired": Path::new("/var/run/reboot-required").exists(),
    })
}

fn signature(pair: &Ed25519KeyPair, body: &str) -> String {
    URL_SAFE_NO_PAD.encode(pair.sign(format!("{DOMAIN}{body}").as_bytes()).as_ref())
}

/// A lost signal needs no handling here: the server stops offering a computer it does not hear.
async fn run(dir: &Path) -> Result<i32> {
    let Some(identity) = load(dir).filter(|identity| identity.enrolled) else {
        eprintln!("This computer is not enrolled.");
        return Ok(REVOKED);
    };
    let pair = pair(&identity)?;
    let (public, client) = (public_key(&pair), client()?);
    let mut said = String::new();
    let mut joined = binding::joined(dir);
    loop {
        let body = facts(dir).to_string();
        let sent = client
            .post(format!("{}/signal", identity.server))
            .header("content-type", "application/json")
            .header("x-mexerica-machine-key", &public)
            .header("x-mexerica-signature", signature(&pair, &body))
            .body(body)
            .send()
            .await;
        let mut wait = 30;
        let state = match sent {
            Ok(response) if response.status() == reqwest::StatusCode::UNAUTHORIZED => {
                eprintln!("The server no longer accepts this identity. Enroll this computer again.");
                return Ok(REVOKED);
            }
            Ok(response) if response.status().is_success() => {
                let answer: Value = response.json().await.unwrap_or_default();
                wait = answer["intervalSeconds"].as_u64().unwrap_or(wait).clamp(1, 60);
                if answer["healthy"] == true {
                    // Refused until a team has this computer, so it is asked again with each report.
                    if !joined && binding::bind(dir).await.is_ok() {
                        joined = true;
                        println!("This computer joined its team.");
                    }
                    "healthy".to_string()
                } else {
                    format!("not ready: {}", crate::render::clean(&answer["problems"].to_string()))
                }
            }
            Ok(response) => format!("report refused ({})", response.status().as_u16()),
            Err(_) => "the server could not be reached".to_string(),
        };
        if state != said {
            println!("Machine {state}.");
            said = state;
        }
        tokio::time::sleep(Duration::from_secs(wait)).await;
    }
}

#[cfg(test)]
#[path = "stock_machine_tests.rs"]
mod tests;
