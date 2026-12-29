//! The CLI may display an embedded installation. Only the Bot editor can bind it.

use serde_json::Value;

use super::lang;

pub const ENABLED: bool = cfg!(feature = "mexerica-engine");

pub fn embedded(runtime: &Value) -> bool {
    runtime["provider"] == "mexerica-engine"
}

pub fn choice_error(runtime: &Value) -> Option<String> {
    embedded(runtime).then(|| lang::tr("Choose Mexerica Engine in the Agent settings on your computer.", &[]))
}

pub fn provider_name(id: &str) -> &str {
    match id {
        "mexerica-engine" => "Mexerica Engine",
        "opencode" => "OpenCode",
        "pi" => "Pi",
        _ => id,
    }
}

fn version_number(version: &str) -> bool {
    if version.len() > 64 {
        return false;
    }
    let value = version.strip_prefix('v').unwrap_or(version);
    let digits = match value.split_once(['-', '+']) {
        Some((core, suffix))
            if !suffix.is_empty() && suffix.bytes().all(|c| c.is_ascii_alphanumeric() || b"_.+-".contains(&c)) =>
        {
            core
        }
        Some(_) => return false,
        None => value,
    };
    digits.split('.').count() == 3
        && digits.split('.').all(|field| !field.is_empty() && field.bytes().all(|b| b.is_ascii_digit()))
}

pub fn detail(runtime: &Value, language: Option<&str>) -> Option<String> {
    let local = runtime.get("local")?.as_object()?;
    let report = local.get("engine").unwrap_or(&Value::Null);
    let label = match (runtime["provider"].as_str()?, report["origin"].as_str()) {
        ("mexerica-engine", Some("embedded")) => "Mexerica Engine — included and tested",
        ("opencode", Some("external")) => "OpenCode — installed on this computer",
        ("pi", Some("external")) => "Pi — installed on this computer",
        ("opencode", _) => return Some(lang::tr_in(language, "OpenCode — previous configuration", &[])),
        _ => return None,
    };
    let label = lang::tr_in(language, label, &[]);
    Some(match report["version"].as_str().filter(|v| version_number(v)) {
        Some(version) => format!("{label} · {version}"),
        None => label,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::Prefs, shared};
    use serde_json::json;

    #[tokio::test]
    async fn catalog_opts_in_and_still_accepts_an_older_servers_answer() {
        use crate::api::Api;
        use std::net::Ipv4Addr;
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let api = Api::new(format!("http://{}", listener.local_addr().unwrap()), String::new()).pinned(&[]).unwrap();
        let server = tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let mut reader = BufReader::new(socket);
            let mut request = String::new();
            while !request.ends_with("\r\n\r\n") {
                assert!(reader.read_line(&mut request).await.unwrap() > 0);
            }
            assert!(request.starts_with("GET /teams/test/agent-runtimes?mexericaEngine=1 HTTP/1.1\r\n"));
            let body = r#"{"runtimes":[{"provider":"opencode","kind":"local","local":{}}]}"#;
            let response = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}", body.len());
            reader.get_mut().write_all(response.as_bytes()).await.unwrap();
        });
        let rows = api.runtime_catalog("test", true).await.unwrap();
        server.await.unwrap();
        assert_eq!(detail(&rows[0], None).unwrap(), "OpenCode — previous configuration");
    }

    #[test]
    fn no_opt_in_preserves_the_original_labels_and_catalog() {
        let runtime = json!({"provider":"opencode","kind":"local","local":{}});
        assert_eq!(shared::runtime_detail_for(&runtime, false), "local");
        assert_eq!(shared::runtime_detail_for(&runtime, true), "OpenCode — previous configuration");
        if !ENABLED {
            assert_eq!(shared::label(&runtime), "opencode");
            assert_eq!(shared::runtime_detail(&runtime), "local");
        }
    }

    #[test]
    fn offline_identity_keeps_the_chosen_name_and_uses_the_last_report() {
        let mut runtime = json!({
            "id": "local_engine", "provider": "mexerica-engine", "kind": "local", "status": "active",
            "label": "Studio", "local": {"online": false, "ownerUserId": "owner",
                "engine": {"origin": "embedded", "version": "1.8.0"}}
        });
        assert_eq!(shared::label(&runtime), "Studio");
        assert_eq!(detail(&runtime, Some("pt-BR")).unwrap(), "Mexerica Engine — incluído e testado · 1.8.0");
        assert!(shared::runtime_detail_for(&runtime, true).contains("1.8.0"));
        let rows = [runtime.clone()];
        assert!(shared::find(&rows, "Studio", "runtime").is_err());
        let mut prefs = Prefs::default();
        assert!(shared::default_runtime(&rows, &prefs, "team", "owner").is_none());
        prefs.runtime_ids.insert("team".into(), "local_engine".into());
        assert!(shared::default_runtime(&rows, &prefs, "team", "owner").is_none());
        runtime["provider"] = json!("opencode");
        assert_eq!(detail(&runtime, None).unwrap(), "OpenCode — previous configuration");
        runtime["local"]["engine"] = json!({"origin": "external", "version": "2.0.0"});
        assert_eq!(detail(&runtime, None).unwrap(), "OpenCode — installed on this computer · 2.0.0");
        runtime["provider"] = json!("pi");
        assert_eq!(detail(&runtime, None).unwrap(), "Pi — installed on this computer · 2.0.0");
        runtime["local"]["engine"]["version"] = json!("pi 2.0.0");
        assert_eq!(detail(&runtime, None).unwrap(), "Pi — installed on this computer");
        runtime["local"] = json!({});
        runtime["provider"] = json!("opencode");
        assert_eq!(detail(&runtime, Some("pt-BR")).unwrap(), "OpenCode — configuração anterior");
        runtime["local"] = Value::Null;
        assert!(detail(&runtime, None).is_none());
    }
}
