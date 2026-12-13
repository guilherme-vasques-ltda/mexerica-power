use super::*;
use hpke::{kem::X25519HkdfSha256, Kem};
use rand::rngs::OsRng;

fn request() -> Request {
    Request {
        owner: "owner".into(),
        device: "device".into(),
        server: "https://example.invalid".into(),
        access: None,
        socket: String::new(),
        box_dir: None,
        challenge: String::new(),
    }
}

#[test]
fn box_channels_require_the_private_directory_and_a_separate_host_identity() {
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;
    let mut req = request();
    let mut saved = json!({"userId":req.owner,"deviceId":req.device,"apiUrl":req.server,
        "credential":format!("mxe_{}",uuid::Uuid::new_v4().simple()),"box":true,"engineHost":true});
    assert!(credential(&req, &saved).is_err());
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir(&dir).unwrap();
    let dir = dir.canonicalize().unwrap();
    req.box_dir = Some(dir.clone());
    req.socket = "b".repeat(64);
    assert!(credential(&req, &saved).is_ok());
    saved["credential"] = json!("worker");
    assert!(credential(&req, &saved).is_err());
    let file = dir.join(&req.socket);
    let _listener = UnixListener::bind(&file).unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(channel(&req).is_err());
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(channel(&req).is_ok());
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o666)).unwrap();
    assert!(channel(&req).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}

fn access() -> Access {
    Access {
        team: "team".into(),
        chat: "bot".into(),
        instance_id: format!("engine-{}", uuid::Uuid::new_v4()),
        token: uuid::Uuid::new_v4().to_string(),
        revision: String::new(),
        issue: false,
    }
}

#[test]
fn rejects_owner_device_server_and_box_changes_before_opening_any_item() {
    let req = request();
    let saved = json!({"userId":req.owner, "deviceId":req.device, "apiUrl":req.server,"credential":"fixture"});
    assert!(credential(&req, &saved).is_ok());
    for name in ["userId", "deviceId", "apiUrl", "box"] {
        let mut next = saved.clone();
        next[name] = json!("changed");
        assert!(credential(&req, &next).is_err());
    }
}

fn sealed(value: Value) -> (Value, vault::Device) {
    let (key, public) = X25519HkdfSha256::gen_keypair(&mut OsRng);
    let known = [17; 32];
    let ciphertext = vault::seal(&known, ITEM, &serde_json::to_vec(&value).unwrap()).unwrap();
    let wrapped = vault::wrap(&known, ITEM, &public).unwrap();
    (
        json!({"deviceId":"device","item":{"ciphertext":ciphertext, "keys":[{"deviceId":"device","wrapped":wrapped}]}}),
        vault::Device { id: String::new(), key },
    )
}

#[test]
fn secret_service_only_and_a_fresh_decryption_at_each_authorized_use() {
    assert!(vault::secure_device("missing-vps-device").unwrap().is_none());
    let marker = uuid::Uuid::new_v4().to_string();
    let (mut found, device) = sealed(json!({
        "kind":"card","model":"test","protocol":"openai-chat","baseUrl":"https://provider.invalid/v1","apiKey":marker
    }));
    let open = |data: &Value, gate: Option<&Access>| {
        response(data, vault::Device { id: String::new(), key: device.key.clone() }, gate)
    };
    let probe = open(&found, None).unwrap();
    assert!(!probe.to_string().contains(&marker));
    let mut gate = access();
    assert!(open(&found, Some(&gate)).is_err());
    gate.revision = probe["revision"].as_str().unwrap().into();
    assert!(!open(&found, Some(&gate)).unwrap().to_string().contains(&marker));
    gate.issue = true;
    assert!(open(&found, Some(&gate)).unwrap()["key"] == marker);
    found["item"]["keys"] = json!([]);
    assert!(open(&found, Some(&gate)).is_err());
    assert!(open(&found, None).is_err());
}

#[test]
fn managed_items_never_supply_credentials_or_choose_the_gateway() {
    let (doc, device) = sealed(json!({"kind":"managed","model":"demo"}));
    assert!(response(&doc, device, None).unwrap().get("key").is_none());
    for item in [
        json!({"kind":"managed","model":"demo","baseUrl":"https://other.invalid"}),
        json!({"kind":"card","model":"demo","apiKey":"fixture","baseUrl":"http://localhost","protocol":"openai-chat"}),
        json!({"kind":"card","model":"demo","apiKey":"fixture","baseUrl":"https://example.invalid","protocol":"other"}),
    ] {
        let (doc, device) = sealed(item);
        assert!(response(&doc, device, None).is_err());
    }
}

#[tokio::test]
async fn requires_an_explicit_grant_bound_to_the_exact_runtime() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let gate = access();
    for reply in [json!({"structuredContent":{"authorized":true}}), json!({"isError":true}), json!({})] {
        let server = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let api = Api::new(format!("http://{}", server.local_addr().unwrap()), gate.token.clone()).pinned(&[]).unwrap();
        let allowed = reply.get("structuredContent").is_some();
        let id = gate.instance_id.clone();
        let task = tokio::spawn(async move {
            let (mut stream, _) = server.accept().await.unwrap();
            let mut raw = vec![0; 16384];
            let mut used = 0;
            while !raw[..used].ends_with(b"}") {
                let read = stream.read(&mut raw[used..]).await.unwrap();
                assert!(read > 0);
                used += read;
            }
            let text = std::str::from_utf8(&raw[..used]).unwrap();
            assert!(text.starts_with("POST /agent-sessions/bot/teams/team/mcp-tools "));
            assert!(text.contains(&format!("local_owner_device_mexerica-engine_{id}")));
            let body = json!({"jsonrpc":"2.0","id":1,"result":reply}).to_string();
            stream
                .write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}", body.len()).as_bytes())
                .await
                .unwrap();
        });
        assert_eq!(authorized(&api, &request(), &gate).await.is_ok(), allowed);
        task.await.unwrap();
    }
}
