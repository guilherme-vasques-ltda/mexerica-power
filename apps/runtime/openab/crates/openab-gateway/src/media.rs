use image::ImageReader;
use std::io::Cursor;

/// Media type for download functions — avoids stringly-typed branching.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaKind {
    Image,
    Audio,
}

pub const IMAGE_MAX_DIMENSION_PX: u32 = 1200;
pub const IMAGE_JPEG_QUALITY: u8 = 75;
pub const IMAGE_MAX_DOWNLOAD: u64 = 10 * 1024 * 1024; // 10 MB
pub const FILE_MAX_DOWNLOAD: u64 = 20 * 1024 * 1024; // 20 MB (same as store cap)
pub const AUDIO_MAX_DOWNLOAD: u64 = 20 * 1024 * 1024; // 20 MB
pub const GIF_MAX_SIZE: usize = 5 * 1024 * 1024; // 5 MB — prevents base64 bloat exceeding LLM payload limits

/// Resize image so longest side <= 1200px, then encode as JPEG.
/// GIFs under 5MB are passed through unchanged to preserve animation.
pub fn resize_and_compress(raw: &[u8]) -> Result<(Vec<u8>, String), image::ImageError> {
    let reader = ImageReader::new(Cursor::new(raw)).with_guessed_format()?;
    let format = reader.format();
    if format == Some(image::ImageFormat::Gif) {
        if raw.len() > GIF_MAX_SIZE {
            return Err(image::ImageError::Limits(
                image::error::LimitError::from_kind(image::error::LimitErrorKind::DimensionError),
            ));
        }
        return Ok((raw.to_vec(), "image/gif".to_string()));
    }
    let img = reader.decode()?;
    let (w, h) = (img.width(), img.height());
    let img = if w > IMAGE_MAX_DIMENSION_PX || h > IMAGE_MAX_DIMENSION_PX {
        let max_side = std::cmp::max(w, h);
        let ratio = f64::from(IMAGE_MAX_DIMENSION_PX) / f64::from(max_side);
        let new_w = (f64::from(w) * ratio) as u32;
        let new_h = (f64::from(h) * ratio) as u32;
        img.resize(new_w, new_h, image::imageops::FilterType::Lanczos3)
    } else {
        img
    };
    let mut buf = Cursor::new(Vec::new());
    let encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, IMAGE_JPEG_QUALITY);
    img.write_with_encoder(encoder)?;
    Ok((buf.into_inner(), "image/jpeg".to_string()))
}

/// Derive file extension from Content-Type for audio files.
pub fn audio_extension(content_type: &str) -> &'static str {
    if content_type.contains("mpeg") || content_type.contains("mp3") {
        "mp3"
    } else if content_type.contains("m4a") || content_type.contains("mp4") {
        "m4a"
    } else {
        "ogg"
    }
}

/// Check if a file name has a text-like extension, or is a well-known text file,
/// so its content can be read as UTF-8.
pub fn is_text_file(filename: &str) -> bool {
    const TEXT_EXTS: &[&str] = &[
        "txt", "csv", "log", "md", "json", "jsonl", "yaml", "yml", "toml", "xml", "rs", "py", "js",
        "ts", "jsx", "tsx", "go", "java", "c", "cpp", "h", "hpp", "rb", "sh", "bash", "zsh",
        "fish", "ps1", "bat", "sql", "html", "css", "scss", "less", "ini", "cfg", "conf", "env",
        "swift", "kt", "scala", "r", "pl", "lua", "graphql", "tsv",
    ];
    const TEXT_NAMES: &[&str] = &[
        "dockerfile", "makefile", "justfile", "rakefile", "gemfile", "procfile", "vagrantfile",
        ".gitignore", ".dockerignore", ".editorconfig",
    ];
    let name = filename.to_lowercase();
    let ext = name.rsplit('.').next().unwrap_or("");
    TEXT_EXTS.contains(&ext) || TEXT_NAMES.contains(&name.as_str())
}

/// Why a download was refused: the size known so far and the attachment status text.
pub type Refusal = (u64, String);

fn check_size(size: u64, max: u64) -> Result<(), Refusal> {
    if size > max {
        let reason = format!(
            "size exceeded: {} exceeds {}",
            format_bytes(size),
            format_bytes(max)
        );
        return Err((size, reason));
    }
    Ok(())
}

/// Send a download request and refuse any non-success status. Some platforms put the bot
/// token in the URL, so the logs here and below leave it out.
pub async fn open_download(request: reqwest::RequestBuilder) -> Result<reqwest::Response, Refusal> {
    let resp = request.send().await.map_err(|e| {
        tracing::warn!(error = %e.without_url(), "media download request failed");
        (0, "download failed: network error".to_string())
    })?;
    check_status(resp)
}

pub fn check_status(resp: reqwest::Response) -> Result<reqwest::Response, Refusal> {
    if resp.status().is_success() {
        Ok(resp)
    } else {
        Err((
            0,
            format!("download failed: HTTP {}", resp.status().as_u16()),
        ))
    }
}

/// Refuse an oversized body before buffering it, when the server announces its length.
fn check_content_length(resp: &reqwest::Response, max: u64) -> Result<(), Refusal> {
    let length = resp.headers().get(reqwest::header::CONTENT_LENGTH);
    match length.map(|cl| cl.to_str().unwrap_or("0").parse::<u64>()) {
        Some(Ok(size)) => check_size(size, max),
        _ => Ok(()),
    }
}

/// Read a body of at most `max` bytes. Content-Length may be absent or wrong, so the
/// real size is checked too.
pub async fn read_limited(resp: reqwest::Response, max: u64) -> Result<axum::body::Bytes, Refusal> {
    check_content_length(&resp, max)?;
    let bytes = resp.bytes().await.map_err(body_read_error)?;
    check_size(bytes.len() as u64, max)?;
    Ok(bytes)
}

/// Like [`read_limited`], but stops reading as soon as the body passes `max`.
pub async fn read_limited_chunks(
    mut resp: reqwest::Response,
    max: u64,
) -> Result<Vec<u8>, Refusal> {
    check_content_length(&resp, max)?;
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(body_read_error)? {
        body.extend_from_slice(&chunk);
        check_size(body.len() as u64, max)?;
    }
    Ok(body)
}

fn body_read_error(e: reqwest::Error) -> Refusal {
    tracing::warn!(error = %e.without_url(), "media download body read failed");
    (0, "download failed: body read error".to_string())
}

/// [`open_download`] followed by [`read_limited`].
pub async fn fetch_limited(
    request: reqwest::RequestBuilder,
    max: u64,
) -> Result<axum::body::Bytes, Refusal> {
    read_limited(open_download(request).await?, max).await
}

/// Format a byte count as a human-readable string (B / KB / MB).
pub fn format_bytes(n: u64) -> String {
    if n >= 1024 * 1024 {
        format!("{:.1} MB", n as f64 / (1024.0 * 1024.0))
    } else if n >= 1024 {
        format!("{:.1} KB", n as f64 / 1024.0)
    } else {
        format!("{} B", n)
    }
}

/// Collects this thread's logs until the guard drops.
#[cfg(test)]
pub(crate) fn capture_logs() -> (
    std::sync::Arc<std::sync::Mutex<Vec<u8>>>,
    tracing::subscriber::DefaultGuard,
) {
    #[derive(Clone)]
    struct Sink(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);
    impl std::io::Write for Sink {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let logs = std::sync::Arc::default();
    let sink = Sink(std::sync::Arc::clone(&logs));
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(false)
        .with_writer(move || sink.clone())
        .finish();
    (logs, tracing::subscriber::set_default(subscriber))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn failed_downloads_are_logged_without_their_url() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            // The first request gets no answer, the second a body cut short.
            drop(listener.accept().await.unwrap());
            let (mut socket, _) = listener.accept().await.unwrap();
            let _ = socket.read(&mut [0; 1024]).await;
            let _ = socket
                .write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 9\r\n\r\ncut")
                .await;
        });
        let client = crate::http_client::client_builder()
            .no_proxy()
            .retry(reqwest::retry::never())
            .build()
            .unwrap();
        let url = format!("http://{address}/file/botfixture-token/a.txt");
        let (logs, _guard) = capture_logs();

        assert!(fetch_limited(client.get(&url), 100).await.is_err());
        assert!(fetch_limited(client.get(&url), 100).await.is_err());

        let logs = String::from_utf8(logs.lock().unwrap().clone()).unwrap();
        assert!(logs.contains("media download request failed"), "{logs}");
        assert!(logs.contains("media download body read failed"), "{logs}");
        assert!(!logs.contains("fixture-token"), "{logs}");
    }

    #[test]
    fn gif_under_limit_passes_through() {
        let gif = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x00\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;";
        let result = resize_and_compress(gif);
        assert!(result.is_ok());
        let (data, mime) = result.unwrap();
        assert_eq!(mime, "image/gif");
        assert_eq!(data, gif);
    }

    #[test]
    fn gif_over_limit_returns_error() {
        let mut data = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00".to_vec();
        data.resize(GIF_MAX_SIZE + 1, 0);
        let result = resize_and_compress(&data);
        assert!(result.is_err());
    }

    #[test]
    fn small_jpeg_not_resized() {
        let img = image::RgbImage::from_pixel(2, 2, image::Rgb([255, 0, 0]));
        let mut buf = std::io::Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Jpeg).unwrap();
        let result = resize_and_compress(&buf.into_inner());
        assert!(result.is_ok());
        assert_eq!(result.unwrap().1, "image/jpeg");
    }

    #[test]
    fn large_image_gets_resized() {
        let img = image::RgbImage::from_pixel(2000, 2000, image::Rgb([0, 128, 255]));
        let mut buf = std::io::Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        let result = resize_and_compress(&buf.into_inner());
        assert!(result.is_ok());
        let (data, mime) = result.unwrap();
        assert_eq!(mime, "image/jpeg");
        let decoded = image::load_from_memory(&data).unwrap();
        assert!(decoded.width() <= IMAGE_MAX_DIMENSION_PX);
        assert!(decoded.height() <= IMAGE_MAX_DIMENSION_PX);
    }

    #[test]
    fn text_file_check() {
        assert!(is_text_file("main.rs"));
        assert!(is_text_file("data.csv"));
        assert!(is_text_file("MAIN.PY"));
        assert!(is_text_file("App.swift"));
        assert!(is_text_file("Dockerfile"));
        assert!(is_text_file(".gitignore"));
        assert!(!is_text_file("archive.zip"));
        assert!(!is_text_file("photo.jpg"));
        assert!(!is_text_file("doc.pdf"));
    }

    #[test]
    fn audio_extension_detects_common_line_formats() {
        assert_eq!(audio_extension("audio/ogg"), "ogg");
        assert_eq!(audio_extension("audio/mpeg"), "mp3");
        assert_eq!(audio_extension("audio/mp4"), "m4a");
        assert_eq!(audio_extension("audio/x-m4a"), "m4a");
    }
}
