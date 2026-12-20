//! `mexerica files upload`: one file from this computer into a Bot's folder (MEP-1270). The server
//! opens a slot for it and signs a short link on its own address; the bytes stream there from disk.

use std::path::Path;

use anyhow::{anyhow, bail, Result};
use futures_util::stream;
use serde_json::{json, Value};
use tokio::io::AsyncReadExt;

use crate::mexerica::files::download_url;
use crate::mexerica::lang;

const TYPES: [(&str, &str); 18] = [
    ("pdf", "application/pdf"),
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("gif", "image/gif"),
    ("webp", "image/webp"),
    ("heic", "image/heic"),
    ("mp3", "audio/mpeg"),
    ("m4a", "audio/mp4"),
    ("wav", "audio/wav"),
    ("mp4", "video/mp4"),
    ("mov", "video/quicktime"),
    ("txt", "text/plain"),
    ("md", "text/markdown"),
    ("csv", "text/csv"),
    ("json", "application/json"),
    ("zip", "application/zip"),
    ("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
];

/// The type a file is sent with, from its extension; anything unknown goes as plain bytes.
pub fn content_type(path: &Path) -> &'static str {
    let extension = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    TYPES.iter().find(|(ext, _)| *ext == extension).map_or("application/octet-stream", |(_, kind)| kind)
}

/// What the server is asked for: a slot in `folder` for a file of this name, size and type.
pub fn slot_body(folder: &str, name: &str, size: u64, kind: &str) -> Value {
    json!({ "folder": folder, "name": name, "size": size, "contentType": kind })
}

/// The signed PUT link on the app's own server; any other link in the answer is never used.
pub fn upload_link(answer: &Value, server: &str, language: Option<&str>) -> Result<url::Url> {
    let refused = || anyhow!(lang::tr_in(language, "The server answered without an upload link.", &[]));
    if answer["upload"]["method"] != "PUT" {
        return Err(refused());
    }
    download_url(&answer["upload"], server, language).map_err(|_| refused())
}

/// Streams the file at `path` to `link`, without the sign-in and without following a redirect.
pub async fn send(link: url::Url, path: &Path, size: u64, kind: &str, language: Option<&str>) -> Result<()> {
    let failed = |error: &dyn std::fmt::Display| {
        anyhow!(lang::tr_in(
            language,
            "Could not upload the file. Try again. Details: {error}",
            &[("error", &error.to_string())]
        ))
    };
    let file = tokio::fs::File::open(path).await.map_err(|e| failed(&e))?;
    let chunks = stream::unfold(file, |mut file| async move {
        let mut buffer = vec![0u8; 256 * 1024];
        match file.read(&mut buffer).await {
            Ok(0) => None,
            Ok(read) => {
                buffer.truncate(read);
                Some((Ok::<_, std::io::Error>(buffer), file))
            }
            Err(error) => Some((Err(error), file)),
        }
    });
    let client =
        reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().map_err(|e| failed(&e))?;
    let mut request = client
        .put(link)
        .header("content-type", kind)
        .header("content-length", size)
        .body(reqwest::Body::wrap_stream(chunks));
    if let Some(language) = language {
        request = request.header("accept-language", language);
    }
    let response = request.send().await.map_err(|e| failed(&e.without_url()))?;
    if response.status().is_success() {
        return Ok(());
    }
    let status = response.status().as_u16().to_string();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    match body["error"]["message"].as_str() {
        Some(message) => bail!(lang::tr_in(
            language,
            "Could not upload the file: {message}",
            &[("message", &crate::render::clean(message))]
        )),
        None => bail!(lang::tr_in(
            language,
            "Could not upload the file. Try again. (error {status})",
            &[("status", &status)]
        )),
    }
}

/// A file this command can send: a regular file, with a name.
pub async fn local_file(path: &Path, language: Option<&str>) -> Result<(String, u64)> {
    let not_a_file =
        || anyhow!(lang::tr_in(language, "{path} is not a file.", &[("path", &path.display().to_string())]));
    let meta = tokio::fs::metadata(path).await.map_err(|_| not_a_file())?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).filter(|n| !n.is_empty());
    match (meta.is_file(), name) {
        (true, Some(name)) => Ok((name, meta.len())),
        _ => Err(not_a_file()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;

    #[test]
    fn a_file_goes_with_the_type_its_extension_names() {
        assert_eq!(content_type(Path::new("/x/Foto.JPG")), "image/jpeg");
        assert_eq!(content_type(Path::new("/x/nota.pdf")), "application/pdf");
        assert_eq!(content_type(Path::new("/x/sem-extensao")), "application/octet-stream");
    }

    #[test]
    fn only_a_put_link_on_the_app_server_is_taken() {
        let server = "https://servidor.test";
        let ok = json!({ "upload": { "method": "PUT", "url": "https://servidor.test/mexerica-storage/objects/t1" } });
        assert_eq!(
            upload_link(&ok, server, None).unwrap().as_str(),
            "https://servidor.test/mexerica-storage/objects/t1"
        );
        for bad in [
            json!({ "upload": { "method": "GET", "url": "https://servidor.test/mexerica-storage/objects/t1" } }),
            json!({ "upload": { "method": "PUT", "url": "https://outro.test/mexerica-storage/objects/t1" } }),
            json!({ "upload": { "method": "PUT", "url": "https://servidor.test/agent/files" } }),
            json!({}),
        ] {
            assert!(upload_link(&bad, server, None).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_slot_names_the_folder_size_and_type() {
        assert_eq!(
            slot_body("recebidos", "nota.pdf", 12, "application/pdf"),
            json!({ "folder": "recebidos", "name": "nota.pdf", "size": 12, "contentType": "application/pdf" })
        );
    }

    #[tokio::test]
    async fn the_bytes_stream_to_the_link_and_a_refusal_is_told_plainly() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nota.txt");
        tokio::fs::File::create(&path).await.unwrap().write_all(b"conteudo da nota").await.unwrap();
        assert_eq!(local_file(&path, None).await.unwrap(), ("nota.txt".into(), 16));
        assert!(local_file(dir.path(), None).await.is_err());

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            let mut first = true;
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut all = Vec::new();
                let mut buffer = vec![0u8; 8192];
                loop {
                    let read = socket.read(&mut buffer).await.unwrap_or(0);
                    all.extend_from_slice(&buffer[..read]);
                    let text = String::from_utf8_lossy(&all).to_string();
                    if read == 0 || text.ends_with("conteudo da nota") {
                        break;
                    }
                }
                let _ = tx.send(String::from_utf8_lossy(&all).to_string());
                let reply = if first {
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}".to_string()
                } else {
                    let body = r#"{"error":{"code":"storage_file_too_large","message":"Arquivo grande demais"}}"#;
                    format!("HTTP/1.1 413 X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len())
                };
                first = false;
                let _ = socket.write_all(reply.as_bytes()).await;
            }
        });
        let link = url::Url::parse(&format!("{base}/mexerica-storage/objects/t1")).unwrap();
        send(link.clone(), &path, 16, "text/plain", None).await.unwrap();
        let seen = rx.recv().await.unwrap();
        assert!(seen.starts_with("PUT /mexerica-storage/objects/t1 "), "{seen}");
        assert!(!seen.to_lowercase().contains("authorization"));
        assert!(seen.ends_with("conteudo da nota"));
        let error = send(link, &path, 16, "text/plain", None).await.unwrap_err().to_string();
        assert_eq!(error, "Could not upload the file: Arquivo grande demais");
    }
}
