//! One Vault read for the trusted Linux host. The worker never inherits this channel.
use std::io::Read;
use std::os::linux::net::SocketAddrExt;
use std::os::unix::net::{SocketAddr, UnixStream};
use std::time::Duration;

use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::api::{Api, Method};
use crate::{agent, secret, vault};

const ITEM: &str = "mexerica-engine";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    owner: String,
    device: String,
    server: String,
    socket: String,
    box_dir: Option<std::path::PathBuf>,
    challenge: String,
    access: Option<Access>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Access {
    team: String,
    chat: String,
    instance_id: String,
    token: String,
    revision: String,
    issue: bool,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Connection {
    Card {
        model: String,
        protocol: String,
        #[serde(rename = "baseUrl")]
        base_url: String,
        #[serde(rename = "apiKey")]
        key: String,
    },
    Managed {
        model: String,
    },
}

fn id(value: &str) -> bool {
    !value.is_empty() && value.len() <= 128 && value.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c))
}

fn https(value: &str) -> Result<()> {
    let url = url::Url::parse(value)?;
    ensure!(
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.has_host(),
        "invalid address"
    );
    Ok(())
}

fn credential(request: &Request, saved: &Value) -> Result<String> {
    ensure!(id(&request.owner) && id(&request.device), "invalid identity");
    https(&request.server)?;
    let value = saved["credential"].as_str().filter(|s| !s.is_empty()).context("computer disconnected")?;
    let role_matches = if request.box_dir.is_some() {
        saved["box"] == true && saved["engineHost"] == true && value.starts_with("mxe_")
    } else {
        saved.get("box").is_none() && saved.get("engineHost").is_none() && !value.starts_with("mxe_")
    };
    ensure!(
        saved["userId"] == request.owner
            && saved["deviceId"] == request.device
            && saved["apiUrl"] == request.server
            && role_matches,
        "different computer"
    );
    Ok(value.to_owned())
}

fn current(request: &Request) -> Result<String> {
    let file = agent::agent_home()?.join("device-credential.json");
    credential(request, &serde_json::from_slice(&std::fs::read(file)?)?)
}

async fn authorized(api: &Api, request: &Request, access: &Access) -> Result<()> {
    let uuid = access.instance_id.strip_prefix("engine-").context("unknown profile")?;
    ensure!(uuid::Uuid::parse_str(uuid)?.to_string() == uuid && id(&access.team) && id(&access.chat), "bad scope");
    let path = format!("/agent-sessions/{}/teams/{}/mcp-tools", access.chat, access.team);
    let runtime = format!("local_{}_{}_mexerica-engine_{}", request.owner, request.device, access.instance_id);
    let payload = json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
        "params":{"name":"engine_authorize","arguments":{"runtimeId":runtime}}});
    let reply = api.call(Method::POST, &path, &[], Some(&payload)).await?;
    ensure!(
        reply["id"] == 1
            && reply["jsonrpc"] == "2.0"
            && reply.get("error").is_none()
            && reply["result"].get("isError").is_none()
            && reply["result"]["structuredContent"] == json!({"authorized":true}),
        "turn unavailable"
    );
    Ok(())
}

fn response(found: &Value, device: vault::Device, access: Option<&Access>) -> Result<Value> {
    let ciphertext = found["item"]["ciphertext"].as_str().context("missing ciphertext")?;
    let revision = format!("{:x}", Sha256::digest(ciphertext.as_bytes()));
    if let Some(turn) = access {
        ensure!(turn.revision == revision, "changed connection");
    }
    let bytes = vault::open_computer_item(found, ITEM, device.key)?;
    let connection: Connection = serde_json::from_slice(&bytes)?;
    let model = match &connection {
        Connection::Managed { model } | Connection::Card { model, .. } => model,
    };
    ensure!(!model.is_empty() && model.len() <= 200 && !model.contains(char::is_control), "invalid model");
    match connection {
        Connection::Managed { model } => Ok(json!({"kind":"managed","model":model,"revision":revision})),
        Connection::Card { model, protocol, base_url, key } => {
            https(&base_url)?;
            ensure!(matches!(protocol.as_str(), "openai-chat" | "anthropic-messages"), "unsupported protocol");
            ensure!(!key.is_empty() && key.len() <= 4096 && key.bytes().all(|b| b.is_ascii_graphic()), "invalid key");
            ensure!(!base_url.contains(&key) && !model.contains(&key), "invalid metadata");
            let mut answer =
                json!({"kind":"card","model":model,"protocol":protocol,"baseUrl":base_url,"revision":revision});
            if access.is_some_and(|turn| turn.issue) {
                answer["key"] = Value::String(key);
            }
            Ok(answer)
        }
    }
}

async fn read(request: &Request) -> Result<Value> {
    // Never use the CLI's file-backed alternative on a headless server.
    ensure!(secret::enabled(), "Secret Service required");
    let computer = current(request)?;
    let device = vault::secure_device(&request.owner)?.context("not enrolled")?;
    if let Some(access) = &request.access {
        let api = Api::new(request.server.clone(), access.token.clone()).pinned(&[])?;
        authorized(&api, request, access).await?;
    }
    let api = Api::new(request.server.clone(), computer.clone()).pinned(&[])?;
    let found = api.vault_computer_item(ITEM, &request.owner).await?;
    ensure!(current(request)? == computer, "device changed");
    response(&found, device, request.access.as_ref())
}

fn channel(request: &Request) -> Result<UnixStream> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    ensure!(request.socket.len() == 64 && request.socket.bytes().all(|b| b.is_ascii_hexdigit()), "invalid channel");
    let Some(dir) = &request.box_dir else {
        let address = SocketAddr::from_abstract_name(format!("mexerica-{}", request.socket))?;
        return Ok(UnixStream::connect_addr(&address)?);
    };
    let owner = std::fs::metadata("/proc/self")?.uid();
    let folder = std::fs::symlink_metadata(dir)?;
    ensure!(
        owner != 0
            && dir.canonicalize()? == *dir
            && folder.is_dir()
            && folder.uid() == owner
            && folder.mode() & 0o777 == 0o700,
        "invalid private directory"
    );
    let path = dir.join(&request.socket);
    let file = std::fs::symlink_metadata(&path)?;
    ensure!(
        file.file_type().is_socket() && file.uid() == owner && file.mode() & 0o777 == 0o600,
        "invalid private channel"
    );
    Ok(UnixStream::connect(path)?)
}

pub async fn exchange() -> Result<()> {
    let mut input = Vec::new();
    std::io::stdin().take(65537).read_to_end(&mut input)?;
    ensure!(input.len() <= 65536, "request too large");
    let request: Request = serde_json::from_slice(&input)?;
    ensure!(
        request.challenge.len() == 64 && request.challenge.bytes().all(|b| b.is_ascii_hexdigit()),
        "invalid request"
    );
    let socket = channel(&request)?;
    let status = std::fs::read_to_string("/proc/self/status")?;
    let pid: i32 = status.lines().find_map(|s| s.strip_prefix("PPid:")).context("missing parent")?.trim().parse()?;
    socket.set_nonblocking(true)?;
    let mut socket = tokio::net::UnixStream::from_std(socket)?;
    ensure!(pid > 1 && socket.peer_cred()?.pid() == Some(pid), "invalid parent");
    let value = tokio::time::timeout(Duration::from_secs(8), read(&request)).await??;
    let reply = json!({"challenge": request.challenge, "offer": value});
    tokio::io::AsyncWriteExt::write_all(&mut socket, &serde_json::to_vec(&reply)?).await?;
    Ok(())
}

#[cfg(test)]
#[path = "vps_tests.rs"]
mod tests;
