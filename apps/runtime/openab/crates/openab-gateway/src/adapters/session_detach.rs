//! Mexerica (MEP-2656): a client that is leaving lets go of a session before it closes.
//!
//! Closing alone loses what the agent says while the close travels. After a detach is answered,
//! everything said before it was sent, and everything after waits for the next `session/resume`.
//! A connection that dropped is let go of the same way, so nothing its turn still held is lost.
use super::*;

/// A detach that cannot confirm the turn's last frames answers anyway: its caller is shutting down.
const DRAIN: std::time::Duration = std::time::Duration::from_secs(1);

pub(super) async fn detach_session(state: &crate::AppState, channel: &str, connection: &str) {
    let working = if state.acp_session_automation.enabled(channel) {
        read_runtime_snapshot(state, channel).await
    } else {
        None
    }
    .filter(|snapshot| snapshot["state"] == "active");
    let turn = {
        let Some(registry) = &state.acp_reply_registry else {
            return;
        };
        let mut reg = registry.lock().unwrap_or_else(|e| e.into_inner());
        if !reg
            .get(channel)
            .is_some_and(|sink| sink.owner == connection)
        {
            return;
        }
        // The next client reads text only after it heard that the agent is working.
        if let Some(snapshot) = working {
            state.acp_missed_output.keep(
                channel,
                json!({"sessionUpdate":"runtime_state","snapshot":snapshot}),
            );
        }
        let turn = reg.remove(channel).and_then(|sink| sink.tx);
        if turn.is_some() {
            state.acp_missed_output.wait_for_turn(channel);
        }
        turn
    };
    if let Some(turn) = turn {
        let (drained, wait) = oneshot::channel();
        let sent = turn.send(ReplyChunk::Detached(drained)).is_ok();
        drop(turn);
        if sent {
            let _ = tokio::time::timeout(DRAIN, wait).await;
        }
        state.acp_missed_output.turn_handed_over(channel);
    }
}

/// A client that lost its connection is back before the old one was found dead: the turn still
/// talks to nobody there.
pub(super) async fn detach_dead_connection(
    state: &crate::AppState,
    channel: &str,
    connection: &str,
) {
    let holder = state.acp_reply_registry.as_ref().and_then(|registry| {
        let reg = registry.lock().unwrap_or_else(|e| e.into_inner());
        reg.get(channel).map(|sink| sink.owner.clone())
    });
    if let Some(holder) = holder.filter(|holder| holder != connection) {
        detach_session(state, channel, &holder).await;
    }
}
