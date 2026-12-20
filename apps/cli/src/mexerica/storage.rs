//! `mexerica storage`: where to connect your own bucket (MEP-1270). The bucket's keys go in only
//! in the signed-in app, never through the terminal: the server refuses them from any CLI sign-in,
//! since a Bot running on this computer may hold one. Here the command says whether this server
//! offers it and where it is in the app.

use anyhow::Result;
use serde_json::{json, Value};

use crate::api::{Api, Method};
use crate::mexerica::lang;

pub const CONNECT_IN_APP: &str = "Connect your own storage (Cloudflare R2, Amazon S3, Backblaze B2 or Bunny) in the Mexerica app: Settings → Files and storage → Connect my storage. For your safety, the bucket's keys are entered only in the app, never in the terminal.";
pub const NOT_OFFERED: &str = "This server does not offer your own storage.";

/// The server offers a person's own bucket when it announces moving files to it.
pub fn offers_own_bucket(answer: &Value) -> bool {
    answer["botStorage"] == true && answer["botStorageMove"] == true
}

pub async fn command(api: &Api, json: bool) -> Result<i32> {
    let answer = api.call(Method::GET, "/agent/mexerica-storage/capabilities", &[], None).await.unwrap_or(Value::Null);
    let offered = offers_own_bucket(&answer);
    if json {
        println!("{}", json!({ "available": offered, "connectIn": "app" }));
    } else {
        println!("{}", lang::tr(if offered { CONNECT_IN_APP } else { NOT_OFFERED }, &[]));
    }
    Ok(if offered { 0 } else { 1 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_server_that_announces_it_offers_your_own_bucket() {
        assert!(offers_own_bucket(&json!({ "botStorage": true, "botStorageMove": true, "botStorageS3": true })));
        assert!(!offers_own_bucket(&json!({ "botStorage": true })));
        assert!(!offers_own_bucket(&json!({ "botStorageMove": true })));
        assert!(!offers_own_bucket(&json!({ "botStorage": true, "botStorageMove": "yes" })));
        assert!(!offers_own_bucket(&Value::Null));
    }
}
