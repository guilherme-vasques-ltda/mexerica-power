//! `mexerica files`: a Bot's files (MEP-180), only on a server that announces them. An old
//! server answers 404 or `{}` to the capabilities and the command says it is not available.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Result};
use futures_util::StreamExt;
use serde_json::{json, Value};
use tokio::io::AsyncWriteExt;

use crate::api::{Api, Method};
use crate::mexerica::lang;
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
        bail!(lang::tr("{id} is not a file id.", &[("id", &clean(id))]))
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

/// "38% used · 380 MB of 1 GB · 620 MB free" in `language`, with a warning from 90%. A zero limit
/// is a real one with no space at all; None only without a limit (null).
pub fn quota_lines(quota: &Value, language: Option<&str>) -> Option<Vec<String>> {
    let bytes = quota["bytes"].as_f64()?;
    let limit = quota["limitBytes"].as_f64().filter(|l| *l >= 0.0)?;
    if limit == 0.0 {
        return Some(vec![lang::tr_in(
            language,
            "No space for files on this account. The Bot cannot keep new files.",
            &[],
        )]);
    }
    let free = quota["freeBytes"].as_f64().unwrap_or(limit - bytes).max(0.0);
    let percent = ((bytes / limit) * 100.0).round().min(100.0);
    let mut lines = vec![lang::tr_in(
        language,
        "{percent}% used · {used} of {limit} · {free} free",
        &[
            ("percent", &percent.to_string()),
            ("used", &format_size(bytes)),
            ("limit", &format_size(limit)),
            ("free", &format_size(free)),
        ],
    )];
    if free <= 0.0 {
        lines.push(lang::tr_in(language, "No space left. The Bot cannot keep new files until you free some up.", &[]));
    } else if percent >= 90.0 {
        lines.push(lang::tr_in(language, "Almost out of space. Delete files or empty the trash to free some up.", &[]));
    }
    Some(lines)
}

/// The day of an ISO 8601 date from the server ("2026-12-01T10:00:00.000Z"), or None when the
/// text is not one: nothing else from the answer reaches the terminal.
pub fn iso_day(raw: &str) -> Option<&str> {
    let bytes = raw.as_bytes();
    if raw.len() < 10 || raw.len() > 40 {
        return None;
    }
    let digits = |range: std::ops::Range<usize>| bytes[range].iter().all(u8::is_ascii_digit);
    if !(digits(0..4) && bytes[4] == b'-' && digits(5..7) && bytes[7] == b'-' && digits(8..10)) {
        return None;
    }
    let month: u32 = raw[5..7].parse().ok()?;
    let day: u32 = raw[8..10].parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let time = &raw[10..];
    let time_ok = time.is_empty()
        || (time.starts_with('T')
            && time.len() >= 6
            && time[1..].bytes().all(|b| b.is_ascii_digit() || matches!(b, b':' | b'.' | b'Z' | b'+' | b'-')));
    time_ok.then(|| &raw[..10])
}

fn folder_label(folder: &str, language: Option<&str>) -> String {
    let (root, rest) = folder.split_once('/').unwrap_or((folder, ""));
    let label = BOT_FOLDERS
        .iter()
        .find(|(id, _)| *id == root)
        .map_or_else(|| root.to_string(), |(_, label)| lang::tr_in(language, label, &[]));
    if rest.is_empty() {
        clean(&label)
    } else {
        clean(&format!("{label}/{rest}"))
    }
}

fn file_count(count: u64, language: Option<&str>) -> String {
    if count == 1 {
        lang::tr_in(language, "1 file", &[])
    } else {
        lang::tr_in(language, "{count} files", &[("count", &count.to_string())])
    }
}

/// One file as a line in `language`: name, size, date and the id other commands take.
pub fn file_line(file: &Value, language: Option<&str>) -> Option<String> {
    let name = file["name"].as_str()?;
    let id = file["id"].as_str()?;
    let size = format_size(file["size"].as_f64()?);
    let date = file["createdAt"].as_str().and_then(iso_day).unwrap_or("");
    let mut line = format!("{}  {size}  {date}  {}", clean(name), clean(id));
    if let Some(purge) = file["purgeAfter"].as_str().and_then(iso_day) {
        line.push_str(&format!(
            "  ({} · {})",
            folder_label(file["folder"].as_str().unwrap_or(""), language),
            lang::tr_in(language, "Deleted for good on {date}", &[("date", purge)])
        ));
    }
    if file["state"].as_str().is_some_and(|s| s != "ready") {
        line.push_str(&format!("  ({})", lang::tr_in(language, "Not available", &[])));
    }
    Some(line)
}

/// What a Bot's space holds, by folder and trash, in `language`.
pub fn usage_lines(usage: &Value, language: Option<&str>) -> Vec<String> {
    let total = format_size(usage["bytes"].as_f64().unwrap_or(0.0));
    let mut lines = vec![lang::tr_in(language, "Bot files: {size}", &[("size", &total)])];
    let count = |value: &Value| {
        format!(
            "{} ({})",
            format_size(value["bytes"].as_f64().unwrap_or(0.0)),
            file_count(value["files"].as_u64().unwrap_or(0), language)
        )
    };
    for (id, label) in BOT_FOLDERS {
        lines.push(format!("  {}: {}", lang::tr_in(language, label, &[]), count(&usage["folders"][id])));
    }
    lines.push(format!("  {}: {}", lang::tr_in(language, "Trash", &[]), count(&usage["trash"])));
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

fn on_server(url: &url::Url, server: &url::Url) -> bool {
    let prefix = server.path().trim_end_matches('/');
    let Some(rest) = url.path().strip_prefix(prefix).and_then(|r| r.strip_prefix("/mexerica-storage/objects/")) else {
        return false;
    };
    url.query().is_none()
        && !rest.is_empty()
        && rest.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

/// Where a download may come from: the server hands every download out through its own ticket
/// route, so only the app's server (origin and path prefix) at /mexerica-storage/objects/<ticket>,
/// without a query, fragment or credentials, is fetched. Anything else in the answer is refused.
pub fn download_url(answer: &Value, server: &str, language: Option<&str>) -> Result<url::Url> {
    let refused = || anyhow!(lang::tr_in(language, "The server answered without a download link.", &[]));
    let url = answer["url"].as_str().and_then(|u| url::Url::parse(u).ok()).ok_or_else(refused)?;
    let server = url::Url::parse(server).map_err(|_| refused())?;
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return Err(refused());
    }
    if url.origin() == server.origin() && on_server(&url, &server) {
        Ok(url)
    } else {
        Err(refused())
    }
}

pub enum Op {
    List { folder: Option<String> },
    Usage,
    Download { file: String, out: Option<PathBuf> },
    Trash { file: Option<String> },
    Restore { file: String },
    Upload { path: PathBuf, folder: Option<String> },
}

/// One Bot's space: its session and team, and the signed-in client.
pub struct Space<'a> {
    pub api: &'a Api,
    /// The app's server, the only origin a ticket link may point to.
    pub server: &'a str,
    /// The language everything printed is in: the terminal's, or one a test picks.
    pub language: Option<&'a str>,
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
        let language = self.language;
        let lines: Vec<String> = files.iter().filter_map(|file| file_line(file, language)).collect();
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
            0 => bail!(lang::tr_in(
                self.language,
                "No file named {name}; `mexerica files list BOT` shows them.",
                &[("name", &clean(wanted))]
            )),
            _ => bail!(lang::tr_in(
                self.language,
                "More than one file is named {name}; use its id.",
                &[("name", &clean(wanted))]
            )),
        }
    }

    pub async fn run(&self, op: Op, capabilities: Capabilities) -> Result<i32> {
        match op {
            Op::List { folder } => {
                let folder = folder.unwrap_or_else(|| "recebidos".into());
                let answer = self.call(Method::GET, "files", &[("folder", &folder)], None).await?;
                self.print_files(&answer, &lang::tr_in(self.language, "Nothing in this folder.", &[]));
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
                    for line in quota.as_ref().and_then(|q| quota_lines(q, self.language)).into_iter().flatten() {
                        println!("{line}");
                    }
                    for line in usage_lines(&usage, self.language) {
                        println!("{line}");
                    }
                }
            }
            Op::Trash { file: None } => {
                let answer = self.call(Method::GET, "files", &[("trash", "true")], None).await?;
                self.print_files(&answer, &lang::tr_in(self.language, "The trash is empty.", &[]));
            }
            Op::Trash { file: Some(file) } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                self.call(Method::POST, &format!("files/{id}/trash"), &[], None).await?;
                let name = clean(file["name"].as_str().unwrap_or(id));
                self.done(&lang::tr_in(self.language, "Moved {name} to the trash.", &[("name", &name)]));
            }
            Op::Restore { file } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                self.call(Method::POST, &format!("files/{id}/restore"), &[], None).await?;
                let name = clean(file["name"].as_str().unwrap_or(id));
                self.done(&lang::tr_in(self.language, "Restored {name}.", &[("name", &name)]));
            }
            Op::Upload { path, folder } => {
                use crate::mexerica::files_upload as upload;
                let folder = folder.unwrap_or_else(|| "recebidos".into());
                let (name, size) = upload::local_file(&path, self.language).await?;
                let kind = upload::content_type(&path);
                let body = upload::slot_body(&folder, &name, size, kind);
                let answer = self.call(Method::POST, "files", &[], Some(&body)).await?;
                let link = upload::upload_link(&answer, self.server, self.language)?;
                upload::send(link, &path, size, kind, self.language).await?;
                let saved = clean(answer["file"]["name"].as_str().unwrap_or(&name));
                self.done(&lang::tr_in(
                    self.language,
                    "Uploaded {name} to {folder}.",
                    &[("name", &saved), ("folder", &clean(&folder))],
                ));
            }
            Op::Download { file, out } => {
                let file = self.find(&file).await?;
                let id = safe_id(file["id"].as_str().unwrap_or_default())?;
                let answer = self.call(Method::GET, &format!("files/{id}/download"), &[], None).await?;
                let link = download_url(&answer, self.server, self.language)?;
                let path = out.unwrap_or_else(|| PathBuf::from(saved_name(file["name"].as_str().unwrap_or(id))));
                let bytes = save(link, &path, self.language).await?;
                self.done(&saved_message(&path, bytes, self.language));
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
            eprintln!("mexerica: {}", lang::tr(NOT_AVAILABLE, &[]));
        }
        return Ok(1);
    }
    let team = ctx.team["id"].as_str().unwrap_or_default();
    let (bots, _) = ctx.api.bots(team).await?;
    let found = crate::bots::find_bot(&bots, bot)?;
    let session = found["sessionId"].as_str().ok_or_else(|| anyhow!(lang::tr("This Bot has no id.", &[])))?;
    let server = crate::config::api_url();
    Space { api: &ctx.api, server: &server, language: lang::current(), team, session, json: ctx.json }
        .run(op, caps)
        .await
}

/// What a finished download says, in `language`.
pub fn saved_message(path: &Path, bytes: u64, language: Option<&str>) -> String {
    lang::tr_in(
        language,
        "Saved {path} ({size}).",
        &[("path", &path.display().to_string()), ("size", &format_size(bytes as f64))],
    )
}

/// A network failure in `language`, without the link: the ticket in it never reaches a message.
fn transport(error: reqwest::Error, language: Option<&str>) -> anyhow::Error {
    let error = error.without_url().to_string();
    anyhow!(lang::tr_in(language, "Could not download the file. Try again. Details: {error}", &[("error", &error)]))
}

/// Fetches the bytes without the sign-in and without following a redirect, into a temporary file
/// beside `path`. Only a complete download is published, never over an existing file; a failed
/// one leaves nothing behind. Every failure is told in `language`.
pub async fn save(link: url::Url, path: &Path, language: Option<&str>) -> Result<u64> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| transport(e, language))?;
    let response = client.get(link).send().await.map_err(|e| transport(e, language))?;
    if !response.status().is_success() {
        let status = response.status().as_u16().to_string();
        bail!(lang::tr_in(
            language,
            "Could not download the file. Try again. (error {status})",
            &[("status", &status)]
        ));
    }
    if tokio::fs::try_exists(path).await.unwrap_or(false) {
        bail!(lang::tr_in(language, "{path} already exists.", &[("path", &path.display().to_string())]));
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let temporary = path.with_file_name(format!(".{name}.{}.partial", uuid::Uuid::new_v4()));
    let result = write_then_publish(response, &temporary, path, language).await;
    let _ = tokio::fs::remove_file(&temporary).await;
    result
}

async fn write_then_publish(
    response: reqwest::Response,
    temporary: &Path,
    path: &Path,
    language: Option<&str>,
) -> Result<u64> {
    let at = |text: &str, file: &Path, error: &dyn std::fmt::Display| {
        anyhow!(lang::tr_in(language, text, &[("path", &file.display().to_string()), ("error", &error.to_string())]))
    };
    let mut options = tokio::fs::OpenOptions::new();
    options.write(true).create_new(true);
    // Private from the first byte: the published name is a hard link, so it keeps this mode.
    #[cfg(unix)]
    options.mode(0o600);
    let mut out = options
        .open(temporary)
        .await
        .map_err(|e| at("Could not create {path}. Check the folder and try again. Details: {error}", temporary, &e))?;
    let mut stream = response.bytes_stream();
    let mut written = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| transport(e, language))?;
        out.write_all(&chunk)
            .await
            .map_err(|e| at("Could not save {path}. Check the folder and try again. Details: {error}", path, &e))?;
        written += chunk.len() as u64;
    }
    out.flush()
        .await
        .map_err(|e| at("Could not save {path}. Check the folder and try again. Details: {error}", path, &e))?;
    out.sync_all()
        .await
        .map_err(|e| at("Could not save {path}. Check the folder and try again. Details: {error}", path, &e))?;
    drop(out);
    // A hard link publishes the whole file at once and fails if the name was taken meanwhile.
    tokio::fs::hard_link(temporary, path)
        .await
        .map_err(|e| at("Could not save {path}. Check the folder and try again. Details: {error}", path, &e))?;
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
        let space = Space {
            api: &api,
            server: "http://unused.invalid",
            language: None,
            team: "team1",
            session: "bot1",
            json: true,
        };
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
        let lines = quota_lines(&json!({ "bytes": 380e6, "limitBytes": 1e9, "freeBytes": 620e6 }), None).unwrap();
        assert_eq!(lines, vec!["38% used · 380 MB of 1 GB · 620 MB free"]);
        let near = quota_lines(&json!({ "bytes": 950e6, "limitBytes": 1e9, "freeBytes": 50e6 }), None).unwrap();
        assert!(near[1].starts_with("Almost out of space"));
        assert_eq!(quota_lines(&json!({ "bytes": 5, "limitBytes": null, "freeBytes": null }), None), None);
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
        let server = "https://app.example";
        assert!(download_url(&json!({ "url": "file:///etc/passwd" }), server, None).is_err());
        assert!(download_url(&json!({ "url": "https://files.example/o/abc" }), server, None).is_err());
        assert!(
            download_url(&json!({ "url": "https://app.example/mexerica-storage/objects/abc" }), server, None).is_ok()
        );
    }

    #[test]
    fn downloads_come_only_from_the_server_ticket_route() {
        let server = "http://127.0.0.1:4000/api/";
        let link = |url: &str| download_url(&json!({ "url": url }), server, None).ok().map(String::from);
        let ticket = "http://127.0.0.1:4000/api/mexerica-storage/objects/eyJv.c2ln_-";
        assert_eq!(link(ticket).as_deref(), Some(ticket));
        for refused in [
            "https://bucket.example/space/f1?X-Amz-Signature=abc",
            "https://files.example/mexerica-storage/objects/abc",
            "http://127.0.0.1:4000/api/mexerica-storage/objects/abc#x",
            "http://127.0.0.1:4000/api/mexerica-storage/objects/",
            "http://127.0.0.1:4000/api/agent/bots",
            "http://127.0.0.1:4000/mexerica-storage/objects/abc",
            "http://127.0.0.1:4000/api/mexerica-storage/objects/abc?x=1",
            "http://127.0.0.1:4001/api/mexerica-storage/objects/abc",
            "http://bucket.example/space/f1",
            "https://127.0.0.1/f1",
            "https://10.1.2.3/f1",
            "https://172.20.0.1/f1",
            "https://192.168.0.9/f1",
            "https://169.254.169.254/latest/meta-data",
            "https://0x7f.1/f1",
            "https://[::1]/f1",
            "https://[fe80::1]/f1",
            "https://[fd00::1]/f1",
            "https://[::ffff:10.0.0.1]/f1",
            "https://localhost/f1",
            "https://printer.local/f1",
            "https://intranet/f1",
            "https://user:pass@bucket.example/f1",
        ] {
            assert_eq!(link(refused), None, "{refused}");
        }
    }

    #[tokio::test]
    async fn a_download_never_follows_a_redirect() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = vec![0u8; 8192];
                let read = socket.read(&mut buffer).await.unwrap_or(0);
                let reply: &[u8] = if String::from_utf8_lossy(&buffer[..read]).starts_with("GET /moved") {
                    b"HTTP/1.1 302 Found\r\nlocation: /inside\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
                } else {
                    b"HTTP/1.1 200 OK\r\ncontent-length: 6\r\nconnection: close\r\n\r\ninside"
                };
                let _ = socket.write_all(reply).await;
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nota.pdf");
        assert!(save(url::Url::parse(&format!("{base}/moved")).unwrap(), &path, None).await.is_err());
        assert!(!path.exists());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn only_iso_dates_reach_the_terminal() {
        assert_eq!(iso_day("2026-12-01T10:00:00.000Z"), Some("2026-12-01"));
        assert_eq!(iso_day("2026-12-01"), Some("2026-12-01"));
        assert_eq!(iso_day("2026-12-01T10:00:00+03:00"), Some("2026-12-01"));
        for bad in
            ["\u{1b}]52;c;AAAA\u{7}", "2026-13-01T00:00:00Z", "2026-12-01\u{1b}[2J", "yesterday", "2026-1-01", ""]
        {
            assert_eq!(iso_day(bad), None, "{bad:?}");
        }
        let file = json!({ "id": "f1", "name": "a.pdf", "size": 1, "createdAt": "\u{1b}[31m2026-12-01", "purgeAfter": "x\u{7}" });
        let line = file_line(&file, None).unwrap();
        assert!(!line.contains('\u{1b}') && !line.contains("deleted for good"), "{line:?}");
    }

    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[tokio::test]
    async fn a_download_is_private_even_under_a_permissive_umask() {
        use std::os::unix::fs::PermissionsExt;
        #[cfg(target_os = "linux")]
        type Mode = u32;
        #[cfg(target_os = "macos")]
        type Mode = u16;
        extern "C" {
            fn umask(mask: Mode) -> Mode;
        }
        let (base, _) = fake_server(|_| (200, "bytes".into())).await;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("privado.pdf");
        let previous = unsafe { umask(0) };
        let saved = save(url::Url::parse(&format!("{base}/ok")).unwrap(), &path, None).await;
        unsafe { umask(previous) };
        assert_eq!(saved.unwrap(), 5);
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[tokio::test]
    async fn a_cut_download_leaves_nothing_and_a_full_one_never_overwrites() {
        let (base, _) = fake_server(|_| (200, "bytes".into())).await;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cut_base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = vec![0u8; 8192];
                let _ = socket.read(&mut buffer).await;
                let _ = socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\nonly a part").await;
            }
        });
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nota.pdf");
        assert_eq!(save(url::Url::parse(&format!("{base}/ok")).unwrap(), &path, None).await.unwrap(), 5);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "bytes");
        assert!(save(url::Url::parse(&format!("{base}/ok")).unwrap(), &path, None).await.is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "bytes");
        let cut = dir.path().join("cortado.pdf");
        assert!(save(url::Url::parse(&format!("{cut_base}/cut")).unwrap(), &cut, None).await.is_err());
        assert!(!cut.exists());
        let names: Vec<_> = std::fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, vec![std::ffi::OsString::from("nota.pdf")]);
    }

    #[test]
    fn a_zero_limit_is_no_space_and_null_is_no_limit() {
        let zero = quota_lines(&json!({ "bytes": 0, "limitBytes": 0, "freeBytes": 0 }), None).unwrap();
        assert_eq!(zero, vec!["No space for files on this account. The Bot cannot keep new files."]);
        let used = quota_lines(&json!({ "bytes": 10, "limitBytes": 0 }), None).unwrap();
        assert!(!used.iter().any(|l| l.contains("NaN") || l.contains("inf")));
        assert_eq!(quota_lines(&json!({ "bytes": 10, "limitBytes": null }), None), None);
    }

    #[test]
    fn quota_trash_and_restore_follow_the_terminal_language() {
        let pt = Some("pt-BR");
        let lines = quota_lines(&json!({ "bytes": 950e6, "limitBytes": 1e9, "freeBytes": 50e6 }), pt).unwrap();
        assert_eq!(lines[0], "95% usado · 950 MB de 1 GB · 50 MB livres");
        assert!(lines[1].starts_with("Quase sem espaço"));
        let zero = quota_lines(&json!({ "bytes": 0, "limitBytes": 0 }), pt).unwrap();
        assert_eq!(zero[0], "Sem espaço para arquivos nesta conta. O Bot não consegue guardar arquivos novos.");
        assert_eq!(lang::tr_in(pt, "Moved {name} to the trash.", &[("name", "a.pdf")]), "a.pdf foi para a lixeira.");
        assert_eq!(lang::tr_in(Some("es"), "The trash is empty.", &[]), "La papelera está vacía.");
    }

    #[test]
    fn trash_folders_usage_and_no_server_follow_the_terminal_language() {
        let pt = Some("pt-BR");
        let usage = json!({
            "bytes": 3000,
            "folders": { "recebidos": { "bytes": 2000, "files": 1 }, "gerados": { "bytes": 0, "files": 0 } },
            "trash": { "bytes": 1000, "files": 2 }
        });
        let lines = usage_lines(&usage, pt);
        assert_eq!(lines[0], "Arquivos do Bot: 3 KB");
        assert_eq!(lines[1], "  Recebidos: 2 KB (1 arquivo)");
        assert_eq!(lines[2], "  Gerados: 0 B (0 arquivos)");
        assert_eq!(lines.last().unwrap(), "  Lixeira: 1 KB (2 arquivos)");
        assert_eq!(usage_lines(&usage, None)[1], "  Received: 2 KB (1 file)");
        let trashed = json!({
            "id": "f2", "name": "velho.zip", "size": 1000, "folder": "backups/2026", "state": "pending",
            "createdAt": "2026-12-01T10:00:00.000Z", "purgeAfter": "2026-12-31T10:00:00.000Z"
        });
        assert_eq!(
            file_line(&trashed, pt).unwrap(),
            "velho.zip  1 KB  2026-12-01  f2  (Backups/2026 · Será apagado de vez em 2026-12-31)  (Indisponível)"
        );
        assert_eq!(
            file_line(&trashed, Some("es")).unwrap(),
            "velho.zip  1 KB  2026-12-01  f2  (Copias de seguridad/2026 · Se borrará para siempre el 2026-12-31)  (No disponible)"
        );
        assert_eq!(lang::tr_in(pt, NOT_AVAILABLE, &[]), "Os arquivos do Bot não estão disponíveis neste servidor.");
        assert_eq!(lang::tr_in(Some("ja"), "Nothing in this folder.", &[]), "このフォルダには何もありません。");
    }

    #[tokio::test]
    async fn downloads_and_searches_answer_in_portuguese() {
        let pt = Some("pt-BR");
        let path = Path::new("/tmp/nota.pdf");
        assert_eq!(saved_message(path, 2000, pt), "/tmp/nota.pdf salvo (2 KB).");
        assert_eq!(saved_message(path, 2000, None), "Saved /tmp/nota.pdf (2 KB).");

        let (base, _) = fake_server(|target| {
            if target.contains("/gone") {
                (404, String::new())
            } else {
                (200, r#"{"files":[],"folders":[],"canWrite":true}"#.into())
            }
        })
        .await;
        let dir = tempfile::tempdir().unwrap();
        let error =
            save(url::Url::parse(&format!("{base}/gone")).unwrap(), &dir.path().join("a.pdf"), pt).await.unwrap_err();
        assert_eq!(error.to_string(), "Não foi possível baixar o arquivo. Tente de novo. (erro 404)");
        let refused = download_url(&json!({ "url": "https://outro.example/x" }), "https://app.example", pt);
        assert_eq!(refused.unwrap_err().to_string(), "O servidor respondeu sem um link de download.");

        let api = Api::new(base.clone(), "token".into());
        let space = Space { api: &api, server: &base, language: pt, team: "t", session: "bot1", json: false };
        let missing = space.find("nao existe.pdf").await.unwrap_err();
        assert_eq!(
            missing.to_string(),
            "Nenhum arquivo com o nome nao existe.pdf; `mexerica files list BOT` mostra os arquivos."
        );
    }

    #[tokio::test]
    async fn a_transport_error_is_told_in_portuguese_without_the_ticket() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut buffer = vec![0u8; 8192];
                let _ = socket.read(&mut buffer).await;
                let _ = socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 1000\r\n\r\nmetade").await;
            }
        });
        let ticket = "c2VncmVkbw.dGlja2V0LXNlY3JldG8";
        let dir = tempfile::tempdir().unwrap();
        let link = url::Url::parse(&format!("{base}/mexerica-storage/objects/{ticket}")).unwrap();
        let cut = save(link, &dir.path().join("a.pdf"), Some("pt-BR")).await.unwrap_err().to_string();
        assert!(cut.starts_with("Não foi possível baixar o arquivo. Tente de novo. Detalhes: "), "{cut}");
        assert!(!cut.contains(ticket) && !cut.contains("mexerica-storage") && !cut.contains(&base), "{cut}");

        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let gone = format!("http://{}/mexerica-storage/objects/{ticket}", closed.local_addr().unwrap());
        drop(closed);
        let refused = save(url::Url::parse(&gone).unwrap(), &dir.path().join("b.pdf"), Some("pt-BR"))
            .await
            .unwrap_err()
            .to_string();
        assert!(refused.starts_with("Não foi possível baixar o arquivo. Tente de novo. Detalhes: "), "{refused}");
        assert!(!refused.contains(ticket) && !refused.contains("mexerica-storage"), "{refused}");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
