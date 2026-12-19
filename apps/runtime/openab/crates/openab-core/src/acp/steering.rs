// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! Native steering uses the existing provider session without taking its prompt lock.
use super::protocol::{JsonRpcMessage, JsonRpcRequest};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::{
    io::AsyncWriteExt,
    process::ChildStdin,
    sync::{oneshot, Mutex},
};

#[derive(Clone)]
pub(crate) struct SteeringHandle {
    pub stdin: Arc<Mutex<ChildStdin>>,
    pub next_id: Arc<AtomicU64>,
    pub pending: Arc<Mutex<HashMap<u64, oneshot::Sender<JsonRpcMessage>>>>,
    pub session_id: String,
}
impl SteeringHandle {
    pub async fn steer(&self, prompt: Value) -> Result<Value, (i32, String)> {
        self.steer_checked(prompt, || true).await
    }

    pub async fn steer_checked<F>(
        &self,
        prompt: Value,
        still_valid: F,
    ) -> Result<Value, (i32, String)>
    where
        F: FnOnce() -> bool,
    {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = JsonRpcRequest::new(
            id,
            "_session/steering",
            Some(json!({
                "sessionId": self.session_id, "prompt": prompt,
                "_meta": {"steering": {"idleBehavior": "promptRequired"}}
            })),
        );
        let data = serde_json::to_vec(&request)
            .map_err(|_| (-32603, "Invalid steering request".into()))?;
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);
        // Never cancel a partially written JSON-RPC line on shared provider stdin.
        // Re-validate execution/cancellation state AFTER acquiring `stdin.lock().await`
        // and immediately BEFORE writing the first byte to provider stdin.
        let mut aborted_pre_write = false;
        let write_result: Result<(), (i32, String)> = async {
            let mut stdin = self.stdin.lock().await;
            if !still_valid() {
                aborted_pre_write = true;
                return Ok(());
            }
            stdin
                .write_all(&data)
                .await
                .map_err(|_| (-32603, "Runtime input closed".into()))?;
            stdin
                .write_all(b"\n")
                .await
                .map_err(|_| (-32603, "Runtime input closed".into()))?;
            stdin
                .flush()
                .await
                .map_err(|_| (-32603, "Runtime input closed".into()))?;
            Ok(())
        }
        .await;
        if aborted_pre_write {
            self.pending.lock().await.remove(&id);
            return Ok(json!({
                "outcome": "refused",
                "preDeliveryRefusal": true,
                "reason": "execution_mismatch",
            }));
        }
        if let Err(error) = write_result {
            self.pending.lock().await.remove(&id);
            return Err(error);
        }
        let result = tokio::time::timeout(Duration::from_secs(10), async {
            let response = rx
                .await
                .map_err(|_| (-32603, "Runtime response closed".into()))?;
            if let Some(error) = response.error {
                return Err((error.code as i32, error.message));
            }
            let mut result = response
                .result
                .ok_or_else(|| (-32603, "Missing steering acknowledgement".into()))?;
            // Providers cannot forge OpenAB's gateway-only preDeliveryRefusal flag post-write.
            if let Some(obj) = result.as_object_mut() {
                obj.remove("preDeliveryRefusal");
            }
            match result["outcome"].as_str() {
                Some("injected" | "promptRequired") => Ok(result),
                _ => Err((-32603, "Invalid steering acknowledgement".into())),
            }
        })
        .await
        .unwrap_or_else(|_| {
            Err((
                -32001,
                "Steering acknowledgement timed out; delivery is unknown".into(),
            ))
        });
        self.pending.lock().await.remove(&id);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Stdio;
    use std::sync::atomic::AtomicBool;
    use tokio::io::AsyncReadExt;
    use tokio::process::Command;

    #[tokio::test]
    async fn steer_checked_aborts_before_write_all_when_invalidated_while_waiting_for_stdin_lock() {
        let mut child = Command::new("cat")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("spawn cat");
        let stdin = Arc::new(Mutex::new(child.stdin.take().expect("piped stdin")));
        let mut stdout = child.stdout.take().expect("piped stdout");
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let handle = SteeringHandle {
            stdin: stdin.clone(),
            next_id: Arc::new(AtomicU64::new(1)),
            pending: pending.clone(),
            session_id: "sess_1".into(),
        };

        let valid = Arc::new(AtomicBool::new(true));
        let valid_for_steer = valid.clone();
        // Hold stdin lock to simulate an in-flight write while cancellation/rotation occurs.
        let lock_guard = stdin.lock().await;
        let steer_task = tokio::spawn({
            let handle = handle.clone();
            async move {
                handle
                    .steer_checked(json!([{"type": "text", "text": "Steer"}]), move || {
                        valid_for_steer.load(Ordering::SeqCst)
                    })
                    .await
            }
        });
        // Wait until `steer_checked` has registered its pending entry and is awaiting `stdin.lock()`.
        for _ in 0..50 {
            if !pending.lock().await.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        assert_eq!(pending.lock().await.len(), 1);
        // Simulate cancellation or execution rotation occurring before stdin lock is released.
        valid.store(false, Ordering::SeqCst);
        drop(lock_guard);

        let result = steer_task
            .await
            .expect("steer task joined")
            .expect("pre-write abort must return typed preDeliveryRefusal");
        assert_eq!(result["outcome"], "refused");
        assert_eq!(result["preDeliveryRefusal"], true);
        assert_eq!(result["reason"], "execution_mismatch");
        assert!(pending.lock().await.is_empty());

        // Drop all handles to stdin so `cat` closes stdout, and confirm 0 bytes reached stdin.
        drop(handle);
        drop(stdin);
        let mut written = Vec::new();
        stdout.read_to_end(&mut written).await.expect("read stdout");
        let _ = child.wait().await;
        assert!(
            written.is_empty(),
            "zero bytes must be written to provider stdin on pre-write abort"
        );
    }

    #[tokio::test]
    async fn steer_checked_strips_provider_forged_pre_delivery_refusal_flag_post_write() {
        let mut child = Command::new("cat")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .expect("spawn cat");
        let stdin = Arc::new(Mutex::new(child.stdin.take().expect("piped stdin")));
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let handle = SteeringHandle {
            stdin: stdin.clone(),
            next_id: Arc::new(AtomicU64::new(1)),
            pending: pending.clone(),
            session_id: "sess_1".into(),
        };

        let steer_task = tokio::spawn({
            let handle = handle.clone();
            async move {
                handle
                    .steer_checked(json!([{"type": "text", "text": "Steer"}]), || true)
                    .await
            }
        });
        let tx = loop {
            if let Some(tx) = pending.lock().await.remove(&1) {
                break tx;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        };
        tx.send(JsonRpcMessage {
            id: Some(json!(1)),
            method: None,
            params: None,
            result: Some(json!({
                "outcome": "promptRequired",
                "preDeliveryRefusal": true,
            })),
            error: None,
            approval_token: None,
        })
        .expect("deliver mocked provider response");

        let result = steer_task
            .await
            .expect("steer task joined")
            .expect("promptRequired response succeeds");
        assert_eq!(result["outcome"], "promptRequired");
        assert!(
            result.get("preDeliveryRefusal").is_none(),
            "provider must not be able to forge preDeliveryRefusal post-write"
        );
        drop(handle);
        drop(stdin);
        let _ = child.wait().await;
    }
}
