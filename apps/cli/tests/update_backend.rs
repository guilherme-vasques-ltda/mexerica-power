// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
use std::io::{Read, Write};
use std::net::TcpListener;
use std::process::Command;
use std::time::{Duration, Instant};

#[test]
fn update_asks_the_download_site_for_the_release_not_the_backend() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    listener.set_nonblocking(true).unwrap();
    let receiver = std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Ok((mut stream, _)) = listener.accept() {
                stream.set_nonblocking(false).unwrap();
                stream.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
                let mut bytes = [0; 4096];
                let len = stream.read(&mut bytes).unwrap();
                let request = String::from_utf8_lossy(&bytes[..len]).to_string();
                // Refuse the tunnel: nothing leaves this machine and no installer runs.
                stream
                    .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                    .unwrap();
                return request;
            }
            assert!(Instant::now() < deadline, "update made no request");
            std::thread::sleep(Duration::from_millis(10));
        }
    });
    let home = std::env::temp_dir().join(format!("nuphos-update-test-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_nuphos"))
        .arg("update")
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .env("HOME", &home)
        .env("NUPHOS_CLI_CONFIG", home.join("cli.yaml"))
        .env("NUPHOS_API_URL", format!("http://{address}/"))
        // Trap the HTTPS download site locally instead of reaching it.
        .env("HTTPS_PROXY", format!("http://{address}"))
        .env("NO_PROXY", "127.0.0.1")
        .output()
        .unwrap();
    let request = receiver.join().unwrap();
    std::fs::remove_dir_all(home).unwrap();
    assert!(
        request.starts_with("CONNECT download.mexerica.app:443 HTTP/1.1\r\n"),
        "unexpected request: {}",
        request.lines().next().unwrap_or_default()
    );
    assert!(!output.status.success());
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("https://download.mexerica.app/cli/latest"),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}
