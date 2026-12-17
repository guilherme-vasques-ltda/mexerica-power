use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use anyhow::{anyhow, ensure, Result};
use clap::Subcommand;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};

use super::{agent_archive, platform, MIN_NODE, VERSION};

const IMAGE: &str = "/opt/mexerica-box";
const CLI: &str = "/opt/mexerica-box/mexerica";
const NODE: &str = "/usr/bin/node";
const HOST: &str = "/var/lib/mexerica-engine";
const WORK: &str = "/srv/mexerica-box/mexerica-work";
const RUN: &str = "/run/mexerica-host";
const PROOF: &str = "/run/mexerica-host/engine.sock";
const BUS: &str = "/run/mexerica-host/bus";
const ADDRESS: &str = "unix:path=/run/mexerica-host/bus";
const JOIN: &str = "/srv/mexerica-box/mexerica-work/.mexerica-box-join.sock";
const LIMIT: usize = 4096;
const LOCAL_TIMEOUT: Duration = Duration::from_secs(5);
const PATH: &str = "/usr/bin:/bin";
const HOST_MODE: &str = "--box-host-only";
const WORK_MODE: &str = "--box-worker";
const WORK_JOIN_MODE: &str = "--box-worker-join-stdin";

#[derive(Subcommand)]
pub(crate) enum Local {
    Host,
    Worker,
    Enroll,
    Activate,
    Verify { runtime: PathBuf },
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Enrollment {
    user_id: String,
    device_id: String,
    team_id: String,
    api_url: String,
    credential: String,
    installation_id: String,
    join: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct HostCredential {
    r#box: bool,
    engine_host: bool,
    user_id: String,
    device_id: String,
    api_url: String,
    credential: String,
    installation_id: String,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "operation", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Enroll { credential: HostCredential },
    Activate,
}

fn id_token(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && value.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn secret(value: &str, prefix: &str) -> bool {
    value.strip_prefix(prefix).is_some_and(|body| body.len() == 43 && id_token(body, 43))
}

fn origin(value: &str) -> bool {
    url::Url::parse(value).is_ok_and(|url| url.scheme() == "https" && url.origin().ascii_serialization() == value)
}

impl HostCredential {
    fn check(&self, api: &str) -> Result<()> {
        ensure!(
            self.r#box
                && self.engine_host
                && self.api_url == api
                && id_token(&self.user_id, 128)
                && id_token(&self.device_id, 128)
                && id_token(&self.installation_id, 128)
                && secret(&self.credential, "mxe_")
        );
        Ok(())
    }
}

impl Enrollment {
    fn split(self, api: &str) -> Result<(HostCredential, String)> {
        let Self { user_id, device_id, team_id, api_url, credential, installation_id, join } = self;
        ensure!(id_token(&team_id, 128) && secret(&join, "nbj_"));
        let credential =
            HostCredential { r#box: true, engine_host: true, user_id, device_id, api_url, credential, installation_id };
        credential.check(api)?;
        Ok((credential, join))
    }
}

fn root_path(path: &Path) -> Result<()> {
    ensure!(path.is_absolute() && fs::canonicalize(path)? == path);
    for entry in path.ancestors() {
        let info = entry.symlink_metadata()?;
        ensure!(info.uid() == 0 && info.mode() & 0o6022 == 0 && !info.is_symlink());
    }
    Ok(())
}

fn root_file(path: &Path) -> Result<()> {
    root_path(path)?;
    let info = path.symlink_metadata()?;
    ensure!(info.is_file() && info.nlink() == 1);
    Ok(())
}

fn image_tree(path: &Path) -> Result<()> {
    let info = path.symlink_metadata()?;
    ensure!(info.uid() == 0 && info.mode() & 0o6022 == 0);
    if info.is_dir() {
        for entry in path.read_dir()? {
            image_tree(&entry?.path())?;
        }
    } else {
        ensure!(info.is_file() && info.nlink() == 1);
    }
    Ok(())
}

fn verify(runtime: &Path, scratch: &Path) -> Result<()> {
    let platform = platform()?;
    let asset = format!("nuphos-agent-{platform}.tar.gz");
    let key = crate::update::release_key();
    root_path(runtime)?;
    image_tree(runtime)?;
    let package = agent_archive::Package { dir: runtime, asset: &asset, key: &key };
    ensure!(package.cached_in(Some(scratch))? == Some(true));
    let host = limit_read(File::open(runtime.join("host.mjs"))?, 64 * 1024 * 1024)?;
    ensure!(supports_box(&host));
    Ok(())
}

fn supports_box(host: &[u8]) -> bool {
    [HOST_MODE, WORK_JOIN_MODE].into_iter().all(|mode| host.windows(mode.len()).any(|part| part == mode.as_bytes()))
}

fn limit_read(reader: impl Read, max: usize) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    reader.take((max + 1) as u64).read_to_end(&mut data)?;
    ensure!(data.len() <= max);
    Ok(data)
}

async fn read_message(stream: &mut UnixStream) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    tokio::time::timeout(LOCAL_TIMEOUT, stream.take((LIMIT + 1) as u64).read_to_end(&mut data)).await??;
    ensure!(data.len() <= LIMIT);
    Ok(data)
}

fn api_at(image: &Path) -> Result<String> {
    let path = image.join("api-origin");
    root_file(&path)?;
    let raw = String::from_utf8(limit_read(File::open(path)?, 512)?)?;
    let value = raw.strip_suffix('\n').unwrap_or(&raw);
    ensure!(origin(value));
    Ok(value.into())
}

fn api() -> Result<String> {
    api_at(Path::new(IMAGE))
}

fn uid() -> Result<u32> {
    Ok(fs::metadata("/proc/self")?.uid())
}

fn private_dir(path: &str) -> Result<u32> {
    let path = Path::new(path);
    let info = path.symlink_metadata()?;
    ensure!(info.is_dir() && info.uid() != 0 && info.mode() & 0o7777 == 0o700);
    root_path(path.parent().ok_or_else(|| anyhow!("missing parent"))?)?;
    Ok(info.uid())
}

fn home(host: bool) -> &'static str {
    if host {
        HOST
    } else {
        WORK
    }
}

fn state(host: bool) -> PathBuf {
    Path::new(home(host)).join(".mexerica-agent")
}

fn credentials(host: bool) -> PathBuf {
    state(host).join("device-credential.json")
}

fn service(host: bool) -> Result<u32> {
    let uid = uid()?;
    ensure!(uid == private_dir(home(host))?);
    if host {
        ensure!(uid == private_dir(RUN)?);
        let bus = Path::new(BUS).symlink_metadata()?;
        ensure!(bus.file_type().is_socket() && bus.uid() == uid);
    }
    let dir = state(host);
    match fs::create_dir(&dir) {
        Ok(()) => (),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => (),
        Err(error) => return Err(error.into()),
    }
    let info = dir.symlink_metadata()?;
    ensure!(info.is_dir() && info.uid() == uid && info.mode() & 0o7777 == 0o700);
    Ok(uid)
}

fn environment(command: &mut Command, host: bool, api: &str) {
    command
        .env_clear()
        .env("PATH", PATH)
        .env("LANG", "C")
        .env("TMPDIR", "/tmp")
        .env("HOME", home(host))
        .env("MEXERICA_AGENT_HOME", state(host))
        .env("NUPHOS_AGENT_HOME", state(host))
        .env("NUPHOS_API_URL", api)
        .current_dir(home(host));
    if host {
        command.env("XDG_RUNTIME_DIR", RUN).env("DBUS_SESSION_BUS_ADDRESS", ADDRESS);
    }
}

fn cli() -> Result<Command> {
    root_file(Path::new(CLI))?;
    ensure!(std::env::current_exe()? == Path::new(CLI));
    Ok(Command::new(CLI))
}

pub(crate) fn run_agent(host: bool, join: Option<&str>) -> Result<()> {
    ensure!(join.is_none() || (!host && join == Some("-")));
    service(host)?;
    cli()?;
    root_file(Path::new(NODE))?;
    let node = Command::new(NODE).env_clear().arg("--version").output()?;
    let version = std::str::from_utf8(&node.stdout)?.trim().strip_prefix('v').unwrap_or("");
    ensure!(
        node.status.success()
            && version.split('.').next().and_then(|v| v.parse::<u64>().ok()).is_some_and(|v| v >= MIN_NODE)
    );
    let api = api()?;
    let runtime = Path::new(IMAGE).join("runtime").join(agent_archive::cache_dir(platform()?, VERSION));
    verify(&runtime, &state(host))?;
    let mut command = Command::new(NODE);
    environment(&mut command, host, &api);
    command.arg(runtime.join("host.mjs")).arg(CLI).arg("--verified-linux-engine").env("NUPHOS_CLI_VERSION", VERSION);
    command.arg(if host {
        HOST_MODE
    } else if join.is_some() {
        WORK_JOIN_MODE
    } else {
        WORK_MODE
    });
    if join.is_none() {
        command.stdin(Stdio::null());
    }
    Err(command.exec().into())
}

fn listen(path: &str, uid: u32) -> Result<UnixListener> {
    let file = Path::new(path);
    match file.symlink_metadata() {
        Ok(info) => {
            ensure!(info.file_type().is_socket() && info.uid() == uid);
            ensure!(
                matches!(std::os::unix::net::UnixStream::connect(path), Err(error) if error.kind() == io::ErrorKind::ConnectionRefused)
            );
            fs::remove_file(file)?;
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => (),
        Err(error) => return Err(error.into()),
    }
    let socket = UnixListener::bind(path)?;
    let info = file.symlink_metadata()?;
    ensure!(info.file_type().is_socket() && info.uid() == uid && info.mode() & 0o7777 == 0o700);
    fs::set_permissions(file, std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    Ok(socket)
}

async fn request(path: &str, owner: u32, data: &[u8]) -> Result<Vec<u8>> {
    let socket = Path::new(path).symlink_metadata()?;
    ensure!(socket.file_type().is_socket() && socket.uid() == owner && socket.mode() & 0o7777 == 0o600);
    let mut stream = tokio::time::timeout(LOCAL_TIMEOUT, UnixStream::connect(path)).await??;
    ensure!(stream.peer_cred()?.uid() == owner);
    tokio::time::timeout(LOCAL_TIMEOUT, async {
        stream.write_all(data).await?;
        stream.shutdown().await
    })
    .await??;
    read_message(&mut stream).await
}

async fn wait_worker() -> Result<u32> {
    let owner = private_dir(WORK)?;
    tokio::time::timeout(LOCAL_TIMEOUT, async {
        loop {
            match Path::new(JOIN).symlink_metadata() {
                Ok(info) if info.file_type().is_socket() && info.uid() == owner => {
                    if info.mode() & 0o7777 == 0o600 {
                        return Ok(owner);
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                _ => return Err(anyhow!("invalid worker socket")),
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await?
}

fn publish(credential: &HostCredential, api: &str) -> Result<String> {
    credential.check(api)?;
    let path = credentials(true);
    ensure!(matches!(path.symlink_metadata(), Err(error) if error.kind() == io::ErrorKind::NotFound));
    let key = crate::vault::box_public_key(&credential.user_id)?;
    let mut file = tempfile::NamedTempFile::new_in(state(true))?;
    serde_json::to_writer(&mut file, credential)?;
    file.as_file().sync_all()?;
    file.persist_noclobber(path)?;
    Ok(key)
}

fn launch(host: bool, api: &str) -> Result<Command> {
    let mut command = cli()?;
    environment(&mut command, host, api);
    command
        .args(["agent", if host { "--box-host" } else { "--box-worker" }])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    Ok(command)
}

async fn serve_host() -> Result<()> {
    ensure!(std::env::var("DBUS_SESSION_BUS_ADDRESS")?.as_str() == ADDRESS);
    ensure!(std::env::var("HOME")?.as_str() == HOST);
    ensure!(std::env::var("XDG_RUNTIME_DIR")?.as_str() == RUN);
    let uid = service(true)?;
    let api = api()?;
    let listener = listen(PROOF, uid)?;
    let mut child: Option<Child> = None;
    loop {
        if let Some(process) = child.as_mut() {
            ensure!(process.try_wait()?.is_none());
        }
        let Ok(result) = tokio::time::timeout(Duration::from_secs(1), listener.accept()).await else {
            continue;
        };
        let (mut stream, _) = result?;
        if stream.peer_cred()?.uid() != 0 {
            continue;
        }
        let result: Result<Vec<u8>> = async {
            let body = read_message(&mut stream).await?;
            match serde_json::from_slice(&body)? {
                Request::Enroll { credential } => Ok(publish(&credential, &api)?.into_bytes()),
                Request::Activate => {
                    if child.is_none() {
                        let path = credentials(true);
                        let info = path.symlink_metadata()?;
                        ensure!(
                            info.is_file() && info.nlink() == 1 && info.uid() == uid && info.mode() & 0o7777 == 0o600
                        );
                        let credential: HostCredential =
                            serde_json::from_slice(&limit_read(File::open(path)?, LIMIT)?)?;
                        credential.check(&api)?;
                        child = Some(launch(true, &api)?.spawn()?);
                    }
                    Ok(b"ok".to_vec())
                }
            }
        }
        .await;
        if let Ok(response) = result {
            let _ = tokio::time::timeout(LOCAL_TIMEOUT, stream.write_all(&response)).await;
        }
    }
}

async fn serve_worker() -> Result<()> {
    let uid = service(false)?;
    let api = api()?;
    let mut command = launch(false, &api)?;
    match credentials(false).symlink_metadata() {
        Ok(info) => {
            ensure!(info.is_file() && info.nlink() == 1 && info.uid() == uid && info.mode() & 0o7777 == 0o600);
            return Err(command.exec().into());
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => (),
        Err(error) => return Err(error.into()),
    }
    let listener = listen(JOIN, uid)?;
    loop {
        let (mut stream, _) = listener.accept().await?;
        if stream.peer_cred()?.uid() != 0 {
            continue;
        }
        let Ok(data) = read_message(&mut stream).await else { continue };
        let Ok(token) = std::str::from_utf8(&data) else { continue };
        if !secret(token, "nbj_") {
            continue;
        }
        let mut child = command.args(["--join", "-"]).stdin(Stdio::piped()).spawn()?;
        let mut input = child.stdin.take().ok_or_else(|| anyhow!("missing join pipe"))?;
        input.write_all(&data)?;
        input.write_all(b"\n")?;
        drop(input);
        fs::remove_file(JOIN)?;
        stream.write_all(b"ok").await?;
        drop(stream);
        ensure!(child.wait()?.success());
        return Ok(());
    }
}

async fn enroll() -> Result<()> {
    ensure!(uid()? == 0);
    let api = api()?;
    let enrollment: Enrollment = serde_json::from_slice(&limit_read(io::stdin().lock(), LIMIT)?)?;
    let (credential, join) = enrollment.split(&api)?;
    let worker = wait_worker().await?;
    let host = private_dir(HOST)?;
    ensure!(worker != host);
    let msg = serde_json::to_vec(&Request::Enroll { credential })?;
    let public = request(PROOF, host, &msg).await?;
    use base64::Engine as _;
    let b64 = base64::engine::general_purpose::STANDARD;
    let decoded = b64.decode(&public)?;
    ensure!(decoded.len() == 32 && b64.encode(decoded).as_bytes() == public);
    let ready = request(JOIN, worker, join.as_bytes()).await?;
    ensure!(ready == b"ok");
    println!("{}", std::str::from_utf8(&public)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn fixture(api_url: &str) -> Enrollment {
        Enrollment {
            user_id: "fixture-user".into(),
            device_id: "fixture-device".into(),
            team_id: "fixture-team".into(),
            installation_id: "fixture-installation".into(),
            api_url: api_url.into(),
            join: format!("nbj_{}", "A".repeat(43)),
            credential: format!("mxe_{}", "B".repeat(43)),
        }
    }

    #[test]
    fn enrollment_splits_the_host_credential_from_the_worker_join() {
        let api = "https://fixture.invalid";
        let (credential, join) = fixture(api).split(api).unwrap();
        let host = serde_json::to_value(&credential).unwrap();
        assert_eq!(host.as_object().unwrap().len(), 7);
        assert_eq!(host["box"], true);
        assert_eq!(host["engineHost"], true);
        assert_eq!(host["apiUrl"], api);
        assert!(host.get("join").is_none());
        assert!(host.get("teamId").is_none());
        assert!(secret(&join, "nbj_"));
        assert_eq!(serde_json::to_string(&Request::Activate).unwrap(), r#"{"operation":"activate"}"#);
    }

    #[test]
    fn rejects_extra_fields_invalid_bindings_and_oversized_input() {
        let api = "https://fixture.invalid";
        assert!(fixture(api).split("https://other.invalid").is_err());
        let mut packet = fixture(api);
        packet.join.push('\n');
        assert!(packet.split(api).is_err());
        let mut packet = serde_json::to_value(fixture(api)).unwrap();
        packet["extra"] = true.into();
        assert!(serde_json::from_value::<Enrollment>(packet).is_err());
        assert!(limit_read(&vec![0; LIMIT + 1][..], LIMIT).is_err());
        assert!(origin(api));
        for denied in ["http://fixture.invalid", "https://user@fixture.invalid", "https://fixture.invalid/"] {
            assert!(!origin(denied));
        }
    }

    #[test]
    fn an_engine_bundle_without_both_box_modes_is_unavailable() {
        assert!(!supports_box(b"older engine binary"));
        assert!(!supports_box(HOST_MODE.as_bytes()));
        assert!(!supports_box(WORK_JOIN_MODE.as_bytes()));
        assert!(supports_box(format!("{HOST_MODE} {WORK_JOIN_MODE}").as_bytes()));
    }

    #[tokio::test]
    async fn refuses_wrong_socket_mode_and_peer_owner_before_sending() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sock");
        let endpoint = path.to_str().unwrap();
        let listener = UnixListener::bind(&path).unwrap();
        let uid = uid().unwrap();
        fs::set_permissions(&path, PermissionsExt::from_mode(0o666)).unwrap();
        assert!(request(endpoint, uid, b"fixture").await.is_err());
        fs::set_permissions(&path, PermissionsExt::from_mode(0o600)).unwrap();
        assert!(request(endpoint, uid.wrapping_add(1), b"fixture").await.is_err());
        let peer = async {
            let (mut stream, _) = listener.accept().await.unwrap();
            assert_eq!(read_message(&mut stream).await.unwrap(), b"fixture");
            stream.write_all(b"ok").await.unwrap();
        };
        let (response, _) = tokio::join!(request(endpoint, uid, b"fixture"), peer);
        assert_eq!(response.unwrap(), b"ok");
    }
}

pub(crate) async fn dispatch(command: &Local) -> Result<()> {
    match command {
        Local::Host => serve_host().await,
        Local::Worker => serve_worker().await,
        Local::Enroll => enroll().await,
        Local::Activate => {
            ensure!(uid()? == 0);
            let data = serde_json::to_vec(&Request::Activate)?;
            ensure!(request(PROOF, private_dir(HOST)?, &data).await? == b"ok");
            Ok(())
        }
        Local::Verify { runtime } => {
            api_at(runtime.parent().and_then(Path::parent).ok_or_else(|| anyhow!("missing image path"))?)?;
            verify(runtime, Path::new("/tmp"))
        }
    }
}
