// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
use std::net::TcpListener;
use std::process::Command;

#[test]
fn update_is_off_and_asks_no_backend_for_a_release() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    listener.set_nonblocking(true).unwrap();
    let home = std::env::temp_dir().join(format!("nuphos-update-test-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_nuphos"))
        .arg("update")
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .env("HOME", &home)
        .env("NUPHOS_CLI_CONFIG", home.join("cli.yaml"))
        .env("NUPHOS_API_URL", format!("http://{address}/"))
        // Trap a hardcoded HTTPS target locally instead of reaching it.
        .env("HTTPS_PROXY", format!("http://{address}"))
        .env("NO_PROXY", "127.0.0.1")
        .output()
        .unwrap();
    std::fs::remove_dir_all(home).unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    assert!(String::from_utf8_lossy(&output.stdout).contains("automatic updates are off"));
    assert!(listener.accept().is_err(), "update reached a backend while updates are off");
}
