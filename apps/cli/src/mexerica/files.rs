//! `mexerica files`: a Bot's files (MEP-180), only on a server that announces them. An old
//! server answers 404 or `{}` to the capabilities and the command says it is not available.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Result};
use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::io::AsyncWriteExt;

use crate::api::{Api, Method};
use crate::render::clean;

/// The folders a Bot keeps, in the order a person reads them.
pub const BOT_FOLDERS: [(&str, &str); 6] = [
    ("recebidos", "Received"),
    ("gerados", "Generated"),
    ("whatsapp", "WhatsApp"),
    ("conversas", "Conversations"),
    ("backups", "Backups"),
    ("exportacoes", "Exports"),
];

pub const NOT_AVAILABLE: &str = "Bot files are not available on this server.";

#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Capabilities {
    pub bot_storage: bool,
    pub quota: bool,
}

/// Each key counts only when exactly true, so `{}` or anything else turns the files off.
pub fn parse_capabilities(answer: &Value) -> Capabilities {
    let bot_storage = answer["botStorage"] == true;
    Capabilities { bot_storage, quota: bot_storage && answer["botStorageQuota"] == true }
}

/// What the server offers; a 404, a refusal or no answer at all means nothing.
pub async fn capabilities(api: &Api) -> Capabilities {
    match api.call(Method::GET, "/agent/mexerica-storage/capabilities", &[], None).await {
        Ok(answer) => parse_capabilities(&answer),
        Err(_) => Capabilities::default(),
    }
}

/// An id goes into a path, so only a plain one is accepted.
pub fn safe_id(id: &str) -> Result<&str> {
    let ok =
        !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if ok {
        Ok(id)
    } else {
        bail!("'{}' is not a file id", clean(id))
    }
}

fn base(session: &str) -> Result<String> {
    Ok(format!("/agent/bots/{}/mexerica-storage", safe_id(session)?))
}

/// Sizes in powers of 1000, like the quota: 380 MB, 1 GB, 1.5 GB.
pub fn format_size(bytes: f64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes.max(0.0);
    let mut unit = 0;
    while value >= 1000.0 && unit < UNITS.len() - 1 {
        value /= 1000.0;
        unit += 1;
    }
    if unit == 0 || value >= 10.0 || (value.fract() * 10.0).round() == 0.0 {
        format!("{} {}", value.round(), UNITS[unit])
    } else {
        format!("{:.1} {}", value, UNITS[unit])
    }
}

/// "38% used · 380 MB of 1 GB · 620 MB free", with a warning from 90%; None without a limit.
pub fn quota_lines(quota: &Value) -> Option<Vec<String>> {
    let bytes = quota["bytes"].as_f64()?;
    let limit = quota["limitBytes"].as_f64().filter(|l| *l > 0.0)?;
    let free = quota["freeBytes"].as_f64().unwrap_or(limit - bytes).max(0.0);
    let percent = ((bytes / limit) * 100.0).round().min(100.0);
    let mut lines = vec![format!(
        "{percent}% used · {} of {} · {} free",
        format_size(bytes),
        format_size(limit),
        format_size(free)
    )];
    if free <= 0.0 {
        lines.push("No space left. The Bot cannot keep new files until you free some up.".into());
    } else if percent >= 90.0 {
        lines.push("Almost out of space. Delete files or empty the trash to free some up.".into());
    }
    Some(lines)
}

fn folder_label(folder: &str) -> String {
    let (root, rest) = folder.split_once('/').unwrap_or((folder, ""));
    let label = BOT_FOLDERS.iter().find(|(id, _)| *id == root).map_or(root, |(_, label)| label);
    if rest.is_empty() {
        clean(label)
    } else {
        clean(&format!("{label}/{rest}"))
    }
}

/// One file as a line: name, size, date and the id other commands take.
pub fn file_line(file: &Value) -> Option<String> {
    let name = file["name"].as_str()?;
    let id = file["id"].as_str()?;
    let size = format_size(file["size"].as_f64()?);
    let date = file["createdAt"].as_str().and_then(|d| d.get(..10)).unwrap_or("");
    let mut line = format!("{}  {size}  {date}  {}", clean(name), clean(id));
    if let Some(purge) = file["purgeAfter"].as_str().and_then(|d| d.get(..10)) {
        line.push_str(&format!(
            "  (from {}, deleted for good on {purge})",
            folder_label(file["folder"].as_str().unwrap_or(""))
        ));
    }
    if file["state"].as_str().is_some_and(|s| s != "ready") {
        line.push_str("  (not available)");
    }
    Some(line)
}

/// What a Bot's space holds, by folder and trash.
pub fn usage_lines(usage: &Value) -> Vec<String> {
    let mut lines = vec![format!("Bot files: {}", format_size(usage["bytes"].as_f64().unwrap_or(0.0)))];
    for (id, label) in BOT_FOLDERS {
        let folder = &usage["folders"][id];
        lines.push(format!(
            "  {label}: {} ({} files)",
            format_size(folder["bytes"].as_f64().unwrap_or(0.0)),
            folder["files"].as_u64().unwrap_or(0)
        ));
    }
    let trash = &usage["trash"];
    lines.push(format!(
        "  Trash: {} ({} files)",
        format_size(trash["bytes"].as_f64().unwrap_or(0.0)),
        trash["files"].as_u64().unwrap_or(0)
    ));
    lines
}

/// The name a download is saved under: one segment, without separators or control characters.
pub fn saved_name(name: &str) -> String {
    let clean: String =
        name.chars()
            .map(|c| {
                if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() {
                    '_'
                } else {
                    c
                }
            })
            .collect();
    let clean = clean.trim().trim_start_matches('.').chars().take(200).collect::<String>();
    if clean.is_empty() {
        "file".into()
    } else {
        clean
    }
}

/// Only a web link from the answer is followed, never a file or app link.
pub fn download_url(answer: &Value) -> Result<url::Url> {
    let url = answer["url"].as_str().and_then(|u| url::Url::parse(u).ok());
    match url {
        Some(url) if matches!(url.scheme(), "https" | "http") => Ok(url),
        _ => bail!("the server answered without a download link"),
    }
}

pub enum Op {
    List { folder: Option<String> },
    Usage,
    Download { file: String, out: Option<PathBuf> },
    Trash { file: Option<String> },
    Restore { file: String },
}

/// One Bot's space: its session and team, and the signed-in client.
pub struct Space<'a> {
    pub api: &'a Api,
    pub team: &'a str,
    pub session: &'a str,
    pub json: bool,
}

impl Space<'_> {
    async fn call(&self, method: Method, rest: &str, query: &[(&str, &str)], body: Option<&Value>) -> Result<Value> {
        let mut all = vec![("teamId", self.team)];
        all.extend_from_slice(query);
        Ok(self.api.call(method, &format!("{}/{rest}", base(self.session)?), &all, body).await?)
    }

    fn print_files(&self, answer: &Value, empty: &str) {
        if self.json {
            println!("{answer}");
            return;
        }
        let folders = answer["folders"].as_array().cloned().unwrap_or_default();
        let files = answer["files"].as_array().cloned().unwrap_or_default();
        for folder in folders.iter().filter_map(Value::as_str) {
            println!("{}/", clean(folder));
        }
        let lines: Vec<String> = files.iter().filter_map(file_line).collect();
        if lines.is_empty() && folders.is_empty() {
            println!("{empty}");
        }
        for line in lines {
            println!("{line}");
        }
    }

    /// A file by id, or by its exact name in one of the Bot's folders or its trash.
    async fn find(&self, wanted: &str) -> Result<Value> {
        let mut matches = Vec::new();
        let mut lists = Vec::new();
        for (folder, _) in BOT_FOLDERS {
            lists.push(self.call(Method::GET, "files", &[("folder", folder)], None).await?);
        }
        lists.push(self.call(Method::GET, "files", &[("trash", "true")], None).await?);
        for list in &lists {
            for file in list["files"].as_array().into_iter().flatten() {
                if file["id"] == wanted || file["name"] == wanted {
                    matches.push(file.clone());
                }
            }
        }
        match matches.len() {
            1 => Ok(matches.remove(0)),
            0 if safe_id(wanted).is_ok() => Ok(json!({ "id": wanted, "name": wanted })),
            0 => bail!("No file named '{}'; `mexerica files list BOT` shows them.", clean(wanted)),
            _ => bail!("More than one file is named '{}'; use its id.", clean(wanted)),
        }
    }

    pub async fn run(&self, op: Op, capabilities: Capabilities) -> Result<i32> {
        match op {
            Op::List { folder } => {
                let folder = folder.unwrap_or_else(|| "recebidos".into());
                let answer = self.call(Method::GET, "files", &[("folder", &folder)], None).await?;
                self.print_files(&answer, "Nothing in this folder.");
            }
            Op::Usage => {
                let usage = self.call(Method::GET, "usage", &[], None).await?;
                let quota = if capabilities.quota {
                    self.api.call(Method::GET, "/agent/mexerica-storage/usage", &[], None).await.ok()
                } else {
                    None
                };
                if self.json {
                    println!("{}", json!({ "bot": usage, "quota": quota }));
                } else {
                    for line in quota.as_ref().and_then(quota_lines).into_iter().flatten() {
                        println!("{line}");
                    }
                    for line in usage_lines(&usage) {
                        println!("{line}");
                    }
                }
            }
            Op::Trash { file: None } => {
                let answer = self.call(Method::GET, "files", &[("trash", "true")], None).await?;
                self.print_files(&answer, "The trash is empty.");
            }
            Op::Trash { file: Some(file) } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                self.call(Method::POST, &format!("files/{id}/trash"), &[], None).await?;
                self.done(&format!("Moved {} to the trash.", clean(file["name"].as_str().unwrap_or(id))));
            }
            Op::Restore { file } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                self.call(Method::POST, &format!("files/{id}/restore"), &[], None).await?;
                self.done(&format!("Restored {}.", clean(file["name"].as_str().unwrap_or(id))));
            }
            Op::Download { file, out } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                let link = download_url(&self.call(Method::GET, &format!("files/{id}/download"), &[], None).await?)?;
                let path = out.unwrap_or_else(|| PathBuf::from(saved_name(file["name"].as_str().unwrap_or(id))));
                let bytes = save(link, &path).await?;
                self.done(&format!("Saved {} ({}).", path.display(), format_size(bytes as f64)));
            }
        }
        Ok(0)
    }

    fn done(&self, message: &str) {
        if self.json {
            println!("{}", json!({ "ok": true }));
        } else {
            println!("{message}");
        }
    }
}

/// `mexerica files ...`: asks the server first, then finds BOT among the person's own Bots.
pub async fn command(ctx: &crate::cli::Ctx, bot: &str, op: Op) -> Result<i32> {
    let caps = capabilities(&ctx.api).await;
    if !caps.bot_storage {
        if ctx.json {
            println!("{}", json!({ "available": false }));
        } else {
            eprintln!("mexerica: {NOT_AVAILABLE}");
        }
        return Ok(1);
    }
    let team = ctx.team["id"].as_str().unwrap_or_default();
    let (bots, _) = ctx.api.bots(team).await?;
    let found = crate::bots::find_bot(&bots, bot)?;
    let session = found["sessionId"].as_str().ok_or_else(|| anyhow!("this Bot has no id"))?;
    Space { api: &ctx.api, team, session, json: ctx.json }.run(op, caps).await
}

/// Fetches the bytes without the sign-in and writes them to a new file, never over one.
async fn save(link: url::Url, path: &Path) -> Result<u64> {
    let response = reqwest::Client::new().get(link).send().await?;
    if !response.status().is_success() {
        bail!("could not download the file (status {})", response.status().as_u16());
    }
    let mut out = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .await
        .map_err(|e| anyhow!("could not create {}: {e}", path.display()))?;
    let mut stream = response.bytes_stream();
    let mut written = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        out.write_all(&chunk).await?;
        written += chunk.len() as u64;
    }
    out.flush().await?;
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A one-route-per-connection HTTP server that answers every request from `route`.
    async fn fake_server(route: fn(&str) -> (u16, String)) -> (String, tokio::sync::mpsc::UnboundedReceiver<String>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (seen, rx) = tokio::sync::mpsc::unbounded_channel();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = vec![0u8; 8192];
                let read = socket.read(&mut buffer).await.unwrap_or(0);
                let head = String::from_utf8_lossy(&buffer[..read]).to_string();
                let line = head.lines().next().unwrap_or("").to_string();
                let target = line.split(' ').take(2).collect::<Vec<_>>().join(" ");
                let _ = seen.send(target.clone());
                let (status, body) = route(&target);
                let reply = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(reply.as_bytes()).await;
            }
        });
        (base, rx)
    }

    fn drain(rx: &mut tokio::sync::mpsc::UnboundedReceiver<String>) -> Vec<String> {
        let mut all = Vec::new();
        while let Ok(item) = rx.try_recv() {
            all.push(item);
        }
        all
    }

    #[tokio::test]
    async fn an_old_server_without_the_route_has_no_files() {
        let (base, mut seen) =
            fake_server(|_| (404, r#"{"error":{"code":"not_found","message":"Not found"}}"#.into())).await;
        let api = Api::new(base, "token".into());
        assert_eq!(capabilities(&api).await, Capabilities::default());
        assert_eq!(drain(&mut seen), vec!["GET /agent/mexerica-storage/capabilities"]);
    }

    #[tokio::test]
    async fn a_server_with_the_files_off_answers_an_empty_object() {
        let (base, _) = fake_server(|_| (200, "{}".into())).await;
        assert_eq!(capabilities(&Api::new(base, "token".into())).await, Capabilities::default());
    }

    #[tokio::test]
    async fn an_unreachable_server_has_no_files() {
        let api = Api::new("http://127.0.0.1:9".into(), "token".into());
        assert_eq!(capabilities(&api).await, Capabilities::default());
    }

    #[tokio::test]
    async fn lists_usage_and_trash_go_to_the_bot_routes_of_the_team() {
        let (base, mut seen) = fake_server(|target| {
            let body = if target.contains("/capabilities") {
                r#"{"botStorage":true}"#
            } else if target.contains("/usage") {
                r#"{"bytes":3000,"folders":{"recebidos":{"bytes":2000,"files":1}},"trash":{"bytes":1000,"files":1}}"#
            } else if target.contains("/trash") || target.contains("trash=true") {
                r#"{"files":[],"folders":[],"canWrite":true}"#
            } else if !target.contains("folder=recebidos") {
                r#"{"files":[],"folders":[],"canWrite":true}"#
            } else {
                r#"{"files":[{"id":"f1","folder":"recebidos","name":"nota.pdf","size":2000,"state":"ready","createdAt":"2026-12-01T10:00:00.000Z"}],"folders":[],"canWrite":true}"#
            };
            (200, body.into())
        })
        .await;
        let api = Api::new(base, "token".into());
        let caps = capabilities(&api).await;
        assert_eq!(caps, Capabilities { bot_storage: true, quota: false });
        let space = Space { api: &api, team: "team1", session: "bot1", json: true };
        space.run(Op::List { folder: None }, caps).await.unwrap();
        space.run(Op::Usage, caps).await.unwrap();
        space.run(Op::Trash { file: None }, caps).await.unwrap();
        space.run(Op::Trash { file: Some("nota.pdf".into()) }, caps).await.unwrap();
        let seen = drain(&mut seen);
        let base = "/agent/bots/bot1/mexerica-storage";
        assert_eq!(seen[0], "GET /agent/mexerica-storage/capabilities");
        assert_eq!(seen[1], format!("GET {base}/files?teamId=team1&folder=recebidos"));
        assert_eq!(seen[2], format!("GET {base}/usage?teamId=team1"));
        assert!(!seen.iter().any(|s| s == "GET /agent/mexerica-storage/usage"), "no quota without the capability");
        assert_eq!(seen[3], format!("GET {base}/files?teamId=team1&trash=true"));
        assert_eq!(seen.last().unwrap(), &format!("POST {base}/files/f1/trash?teamId=team1"));
    }

    #[test]
    fn the_quota_bar_reads_like_the_app() {
        let lines = quota_lines(&json!({ "bytes": 380e6, "limitBytes": 1e9, "freeBytes": 620e6 })).unwrap();
        assert_eq!(lines, vec!["38% used · 380 MB of 1 GB · 620 MB free"]);
        let near = quota_lines(&json!({ "bytes": 950e6, "limitBytes": 1e9, "freeBytes": 50e6 })).unwrap();
        assert!(near[1].starts_with("Almost out of space"));
        assert_eq!(quota_lines(&json!({ "bytes": 5, "limitBytes": null, "freeBytes": null })), None);
        assert_eq!(format_size(1.5e9), "1.5 GB");
        assert_eq!(format_size(512.0), "512 B");
    }

    #[test]
    fn capabilities_count_only_when_exactly_true() {
        assert_eq!(parse_capabilities(&json!({ "botStorageQuota": true })), Capabilities::default());
        assert_eq!(
            parse_capabilities(&json!({ "botStorage": true, "botStorageQuota": true })),
            Capabilities { bot_storage: true, quota: true }
        );
        assert_eq!(parse_capabilities(&json!({ "botStorage": "yes" })), Capabilities::default());
    }

    #[test]
    fn ids_names_and_links_stay_safe() {
        assert!(safe_id("../teams/x").is_err());
        assert!(safe_id("a/b").is_err());
        assert_eq!(saved_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(saved_name(".hidden"), "hidden");
        assert!(download_url(&json!({ "url": "file:///etc/passwd" })).is_err());
        assert!(download_url(&json!({ "url": "https://files.example/o/abc" })).is_ok());
    }
}
