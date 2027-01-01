// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//! Gateway operations remain runtime truth until their response is released.
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};
#[derive(Default)]
struct Operation {
    pending: usize,
    configuring: usize,
    steering: usize,
    outcome: Option<Value>,
    /// The last turn accepted here, the only one whose end may set `outcome`.
    turn: Option<String>,
    cancelling: bool,
    generation: u64,
    active_execution_id: Option<String>,
    active_execution_generation: u64,
}
#[derive(Default)]
pub struct SessionOperations(
    Mutex<HashMap<String, Operation>>,
    tokio::sync::Notify,
    AtomicU64,
);
pub struct PromptGuard {
    operations: Arc<SessionOperations>,
    channel: String,
    configuring: bool,
    steering: bool,
}
pub struct ExecutionGuard {
    operations: Arc<SessionOperations>,
    channel: String,
    generation: u64,
}
impl SessionOperations {
    pub fn channels(&self) -> Vec<String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .keys()
            .cloned()
            .collect()
    }

    pub fn prompt(self: &Arc<Self>, channel: String) -> PromptGuard {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(channel.clone())
            .or_default()
            .pending += 1;
        PromptGuard {
            operations: self.clone(),
            channel,
            configuring: false,
            steering: false,
        }
    }
    pub fn configuration(self: &Arc<Self>, channel: String) -> PromptGuard {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let operation = all.entry(channel.clone()).or_default();
        operation.pending += 1;
        operation.configuring += 1;
        PromptGuard {
            operations: self.clone(),
            channel,
            configuring: true,
            steering: false,
        }
    }
    /// Atomically verifies `expected_execution_id` (when provided) against the active prompt's
    /// execution id before reserving a steering guard, returning the bound generation and
    /// confirmed active execution id.
    pub fn try_steering(
        self: &Arc<Self>,
        channel: String,
        expected_execution_id: Option<&str>,
    ) -> Result<(PromptGuard, u64, Option<String>), &'static str> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let (current, current_generation, active_generation, cancelling) = all
            .get(&channel)
            .map(|op| {
                (
                    op.active_execution_id.clone(),
                    op.generation,
                    op.active_execution_generation,
                    op.cancelling,
                )
            })
            .unwrap_or((None, 0, 0, false));
        if cancelling {
            return Err("Runtime cannot accept steering now");
        }
        if let Some(expected) = expected_execution_id {
            if current.as_deref() != Some(expected) || current_generation != active_generation {
                return Err("execution_mismatch");
            }
        }
        let operation = all.entry(channel.clone()).or_default();
        operation.pending += 1;
        operation.steering += 1;
        Ok((
            PromptGuard {
                operations: self.clone(),
                channel,
                configuring: false,
                steering: true,
            },
            current_generation,
            current,
        ))
    }
    /// Verifies that the channel is still active (not cancelling) and on the exact execution
    /// generation and execution id captured when steering was admitted.
    pub fn execution_matches(
        &self,
        channel: &str,
        expected_generation: u64,
        expected_execution_id: Option<&str>,
    ) -> bool {
        let all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.get(channel).is_some_and(|op| {
            !op.cancelling
                && op.pending > 0
                && op.generation == expected_generation
                && op.active_execution_generation == expected_generation
                && op.active_execution_id.as_deref() == expected_execution_id
        })
    }
    /// A prompt response cannot overtake the receipts of its native steering calls.
    pub async fn wait_for_steering(&self, channel: &str) {
        loop {
            let changed = self.1.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            if self
                .0
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(channel)
                .is_none_or(|op| op.steering == 0)
            {
                return;
            }
            changed.await;
        }
    }
    /// Resolves once the session is being cancelled. ACP has the client answer every
    /// pending permission request with `cancelled` after `session/cancel`.
    pub async fn cancelled(&self, channel: &str) {
        loop {
            let changed = self.1.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            if self
                .0
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(channel)
                .is_some_and(|op| op.cancelling)
            {
                return;
            }
            changed.await;
        }
    }
    /// Names the turn just admitted by [`Self::try_accept_execution`].
    pub fn began(&self, channel: &str, turn_id: &str) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.entry(channel.into()).or_default().turn = Some(turn_id.into());
    }
    pub fn accepted(&self, channel: &str, turn_id: &str) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let operation = all.entry(channel.into()).or_default();
        operation.outcome = None;
        operation.turn = Some(turn_id.into());
        operation.cancelling = false;
        operation.generation = self.2.fetch_add(1, Ordering::Relaxed) + 1;
    }
    pub fn accepted_execution(
        self: &Arc<Self>,
        channel: &str,
        execution_id: Option<String>,
    ) -> ExecutionGuard {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let operation = all.entry(channel.into()).or_default();
        operation.outcome = None;
        operation.cancelling = false;
        let generation = self.2.fetch_add(1, Ordering::Relaxed) + 1;
        operation.generation = generation;
        operation.active_execution_id = execution_id;
        operation.active_execution_generation = generation;
        ExecutionGuard {
            operations: self.clone(),
            channel: channel.into(),
            generation,
        }
    }
    /// Atomically rejects prompt admission while cancellation or native steering is in flight so
    /// a new execution cannot overwrite `active_execution_id` underneath an in-flight steer.
    pub fn try_accept_execution(
        self: &Arc<Self>,
        channel: &str,
        execution_id: Option<String>,
    ) -> Result<ExecutionGuard, &'static str> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let operation = all.entry(channel.into()).or_default();
        if operation.cancelling || operation.steering > 0 {
            return Err("Runtime session is busy");
        }
        operation.outcome = None;
        operation.cancelling = false;
        let generation = self.2.fetch_add(1, Ordering::Relaxed) + 1;
        operation.generation = generation;
        operation.active_execution_id = execution_id;
        operation.active_execution_generation = generation;
        Ok(ExecutionGuard {
            operations: self.clone(),
            channel: channel.into(),
            generation,
        })
    }
    pub fn start_cancellation(self: &Arc<Self>, channel: String) -> Option<(PromptGuard, u64)> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let operation = all.entry(channel.clone()).or_default();
        if operation.cancelling {
            return None;
        }
        operation.cancelling = true;
        operation.active_execution_id = None;
        operation.pending += 1;
        self.1.notify_waiters();
        Some((
            PromptGuard {
                operations: self.clone(),
                channel,
                configuring: false,
                steering: false,
            },
            operation.generation,
        ))
    }
    pub fn pending_count(&self, channel: &str) -> usize {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(channel)
            .map_or(0, |operation| operation.pending)
    }
    pub fn finish_cancellation(&self, channel: &str, generation: u64) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(operation) = all
            .get_mut(channel)
            .filter(|op| op.generation == generation)
        {
            operation.cancelling = false;
            operation.outcome = Some(json!({"result":{"stopReason":"cancelled"}}));
        }
    }
    pub fn cancelling(&self, channel: &str, generation: u64) -> bool {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(channel)
            .is_some_and(|operation| operation.cancelling && operation.generation == generation)
    }
    pub fn outcome(&self, channel: &str, outcome: Value) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(channel.into())
            .or_default()
            .outcome = Some(outcome);
    }
    /// The agent finished `turn_id`. A connection that drops takes its prompt task with it,
    /// and without an outcome the backend reads the finished turn as lost and sends it again.
    pub fn turn_ended(&self, channel: &str, turn_id: &str, outcome: Value) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(operation) = all
            .get_mut(channel)
            .filter(|op| op.turn.as_deref() == Some(turn_id))
        {
            operation.outcome.get_or_insert(outcome);
        }
    }
    pub fn pending(&self, channel: &str) -> bool {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(channel)
            .is_some_and(|operation| operation.pending > 0)
    }
    pub fn snapshot(&self, channel: &str) -> Value {
        let all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match all.get(channel) {
            Some(operation) => {
                json!({"promptPending":operation.pending > 0,"configuring":operation.configuring,"steering":operation.steering,"lastOutcome":operation.outcome,"cancelling":operation.cancelling})
            }
            None => {
                json!({"promptPending":false,"configuring":0,"steering":0,"lastOutcome":null,"cancelling":false})
            }
        }
    }
}
impl Drop for ExecutionGuard {
    fn drop(&mut self) {
        let mut all = self.operations.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(operation) = all.get_mut(&self.channel) {
            if operation.active_execution_generation == self.generation {
                operation.active_execution_id = None;
            }
            if operation.pending == 0
                && operation.outcome.is_none()
                && operation.active_execution_id.is_none()
                && operation.turn.is_none()
            {
                all.remove(&self.channel);
            }
        }
    }
}
impl Drop for PromptGuard {
    fn drop(&mut self) {
        let mut all = self.operations.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(operation) = all.get_mut(&self.channel) {
            operation.pending -= 1;
            if self.steering {
                operation.steering -= 1;
                self.operations.1.notify_waiters();
            }
            if self.configuring {
                operation.configuring -= 1;
            }
            if operation.pending == 0
                && operation.outcome.is_none()
                && operation.active_execution_id.is_none()
                && operation.turn.is_none()
            {
                all.remove(&self.channel);
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn steering_receipt_must_precede_prompt_release() {
        let operations = Arc::new(SessionOperations::default());
        let prompt = operations.prompt("s".into());
        let steer = operations.try_steering("s".into(), None).unwrap().0;
        let other = operations.try_steering("other".into(), None).unwrap().0;
        assert_eq!(operations.snapshot("s")["steering"], 1);
        assert!(tokio::time::timeout(
            std::time::Duration::from_millis(10),
            operations.wait_for_steering("s")
        )
        .await
        .is_err());
        drop(steer);
        operations.wait_for_steering("s").await;
        assert!(operations.pending("s"));
        drop(prompt);
        assert!(!operations.pending("s"));
        drop(other);
    }
    #[test]
    fn session_prompt_ownership_survives_an_overlapping_rejection() {
        let operations = Arc::new(SessionOperations::default());
        let first = operations.prompt("s".into());
        let overlapping = operations.prompt("s".into());
        drop(overlapping);
        assert!(operations.pending("s"));
        operations.outcome("s", json!({"stopReason":"cancelled"}));
        drop(first);
        assert!(!operations.pending("s"));
        assert_eq!(
            operations.snapshot("s")["lastOutcome"]["stopReason"],
            "cancelled"
        );
    }
    #[test]
    fn try_steering_enforces_active_execution_id_and_clears_on_drop() {
        let operations = Arc::new(SessionOperations::default());
        assert_eq!(
            operations.try_steering("s".into(), Some("exec-1")).err(),
            Some("execution_mismatch")
        );
        let guard = operations.accepted_execution("s", Some("exec-1".into()));
        assert_eq!(
            operations.try_steering("s".into(), Some("exec-2")).err(),
            Some("execution_mismatch")
        );
        let (steer, generation, confirmed) = operations
            .try_steering("s".into(), Some("exec-1"))
            .expect("matching executionId must succeed");
        assert_eq!(confirmed.as_deref(), Some("exec-1"));
        assert!(operations.execution_matches("s", generation, Some("exec-1")));
        // A concurrent prompt cannot overwrite active_execution_id while steering is in flight.
        assert_eq!(
            operations
                .try_accept_execution("s", Some("exec-2".into()))
                .err(),
            Some("Runtime session is busy")
        );
        drop(steer);
        drop(guard);
        assert!(!operations.execution_matches("s", generation, Some("exec-1")));
        assert_eq!(
            operations.try_steering("s".into(), Some("exec-1")).err(),
            Some("execution_mismatch")
        );
        // Once steering finished, a new execution is admitted with a strictly newer generation.
        let guard2 = operations
            .try_accept_execution("s", Some("exec-1".into()))
            .expect("new execution after steer completes");
        assert!(!operations.execution_matches("s", generation, Some("exec-1")));
        // Starting cancellation immediately invalidates execution_matches even while a steer guard is held.
        let (steer2, gen2, _) = operations
            .try_steering("s".into(), Some("exec-1"))
            .expect("second execution accepts steer");
        assert!(operations.execution_matches("s", gen2, Some("exec-1")));
        let (cancel_guard, cancel_gen) = operations
            .start_cancellation("s".into())
            .expect("cancellation starts");
        assert_eq!(cancel_gen, gen2);
        assert!(!operations.execution_matches("s", gen2, Some("exec-1")));
        operations.finish_cancellation("s", cancel_gen);
        // Even after cancellation finishes, the cancelled execution stays invalidated.
        assert!(!operations.execution_matches("s", gen2, Some("exec-1")));
        drop(cancel_guard);
        drop(steer2);
        drop(guard2);
    }
    #[test]
    fn only_the_accepted_turns_end_sets_the_outcome() {
        let operations = Arc::new(SessionOperations::default());
        let prompt = operations.prompt("s".into());
        operations.accepted("s", "evt_2");
        drop(prompt);
        operations.turn_ended("s", "evt_1", json!("superseded"));
        assert_eq!(operations.snapshot("s")["lastOutcome"], Value::Null);
        operations.turn_ended("s", "evt_2", json!("finished"));
        assert_eq!(operations.snapshot("s")["lastOutcome"], "finished");
    }
    #[test]
    fn a_turn_whose_connection_dropped_still_records_how_it_ended() {
        let operations = Arc::new(SessionOperations::default());
        let prompt = operations.prompt("s".into());
        let execution = operations.try_accept_execution("s", None).unwrap();
        operations.began("s", "evt_1");
        drop(execution);
        drop(prompt);
        operations.turn_ended("s", "evt_1", json!("finished"));
        assert_eq!(operations.snapshot("s")["lastOutcome"], "finished");
    }
}
