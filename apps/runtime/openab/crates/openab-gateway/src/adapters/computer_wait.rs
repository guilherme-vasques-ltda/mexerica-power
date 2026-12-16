// MEP-796: admit one prompt per held delivery, across gateway restarts, and answer for it.
//
// Each delivery id owns one file in the gateway's state directory. Its creation is the right to
// submit the prompt; its content is the outcome: `reserved` while the prompt is on its way to the
// agent, `submitted` once the agent backend took it, `refused` when it never did. A receipt query
// for an id with no file creates it as `revoked`, so a prompt still in flight can never be admitted
// after the backend was told it was not: the answer is final either way.
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::mpsc;
use uuid::Uuid;

const DAY_MS: u64 = 86_400_000;
// Bound clock skew and transport delay. Reserve this margin before the deadline.
const CLOCK_MARGIN_MS: u64 = 30_000;
pub(super) const CAPABILITY: &str = "ai.mexerica/computerWait";
pub(super) const RECEIPT_METHOD: &str = "_mexerica/computerWait/receipt";
pub(super) const EXPIRED: &str = "Computer wait deadline reached";

const RESERVED: &str = "reserved";
const SUBMITTED: &str = "submitted";
const REFUSED: &str = "refused";
const REVOKED: &str = "revoked";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Delivery {
    id: String,
    expires_at_ms: u64,
    sent_at_ms: u64,
}

fn parse_id(id: &str) -> Result<String, &'static str> {
    Uuid::parse_str(id)
        .map(|id| id.to_string())
        .map_err(|_| "Invalid computer wait delivery")
}

fn deliveries_dir() -> PathBuf {
    super::super::runtime_credentials::state_dir().join("computer-wait-deliveries")
}

/// Exclusive creation with durable content: the file exists only with its first state.
fn create(dir: &Path, id: &str, state: &str) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dir.join(id))?;
    file.write_all(state.as_bytes())?;
    file.sync_all()?;
    #[cfg(unix)]
    fs::File::open(dir)?.sync_all()?;
    Ok(())
}

fn write_state(dir: &Path, id: &str, state: &str) -> io::Result<()> {
    let mut file = OpenOptions::new()
        .write(true)
        .truncate(true)
        .open(dir.join(id))?;
    file.write_all(state.as_bytes())?;
    file.sync_all()
}

/// What the backend learns about a delivery id: `accepted`, `unsent` (final: it can never run
/// now) or `uncertain` (the gateway stopped between reserving it and handing it over).
fn receipt_in(dir: &Path, id: &str) -> io::Result<&'static str> {
    match create(dir, id, REVOKED) {
        Ok(()) => return Ok("unsent"),
        Err(error) if error.kind() != ErrorKind::AlreadyExists => return Err(error),
        Err(_) => {}
    }
    Ok(match fs::read_to_string(dir.join(id))?.trim() {
        SUBMITTED => "accepted",
        REFUSED | REVOKED => "unsent",
        _ => "uncertain",
    })
}

pub(super) fn receipt(params: Option<&Value>) -> Result<&'static str, &'static str> {
    let id = params
        .and_then(|params| params.get("deliveryId"))
        .and_then(Value::as_str)
        .ok_or("Invalid computer wait delivery")?;
    receipt_in(&deliveries_dir(), &parse_id(id)?)
        .map_err(|_| "Could not read the computer wait delivery")
}

impl Delivery {
    pub(super) fn from_prompt(params: Option<&Value>) -> Result<Option<Self>, &'static str> {
        params
            .and_then(|params| params.get("_meta")?.get(CAPABILITY))
            .map(|value| {
                let mut delivery: Self = serde_json::from_value(value.clone())
                    .map_err(|_| "Invalid computer wait delivery")?;
                delivery.id = parse_id(&delivery.id)?;
                Ok(delivery)
            })
            .transpose()
    }

    fn check(&self, now: u64) -> Result<(), &'static str> {
        if self.expires_at_ms > self.sent_at_ms.saturating_add(DAY_MS) {
            return Err("Invalid computer wait deadline");
        }
        if now.abs_diff(self.sent_at_ms) > CLOCK_MARGIN_MS {
            return Err("Could not verify the computer wait clock");
        }
        if now.max(self.sent_at_ms).saturating_add(CLOCK_MARGIN_MS) >= self.expires_at_ms {
            return Err(EXPIRED);
        }
        Ok(())
    }

    // Exclusive creation persists the right to submit before sending the event. An interrupted
    // write or handoff leaves the delivery uncertain, so another process cannot repeat it.
    fn reserve(&self, dir: &Path) -> io::Result<()> {
        create(dir, &self.id, RESERVED)
    }

    pub(super) fn admit(&self) -> Result<(), &'static str> {
        self.check(now_ms()?)?;
        self.reserve(&deliveries_dir()).map_err(|error| {
            if error.kind() == ErrorKind::AlreadyExists {
                "Computer wait delivery already reserved"
            } else {
                "Could not reserve the computer wait delivery"
            }
        })?;
        self.check(now_ms()?)
    }

    /// Records whether the agent backend took the prompt. A failed write leaves `reserved`,
    /// which a receipt reports as uncertain: never a reason to send it again.
    pub(super) fn settle(&self, submitted: bool) {
        self.settle_in(&deliveries_dir(), submitted);
    }

    pub(super) fn settle_in(&self, dir: &Path, submitted: bool) {
        let _ = write_state(dir, &self.id, if submitted { SUBMITTED } else { REFUSED });
    }
}

const PENDING_DELIVERY_TTL: Duration = Duration::from_secs(120);

#[derive(Deserialize)]
struct EventIdOnly {
    event_id: String,
}

struct TrackedDelivery {
    delivery: Delivery,
    ack: Option<(mpsc::UnboundedSender<String>, String)>,
    tracked_at: Instant,
}

/// Tracks deliveries broadcast to `event_tx` until the transport writer forwards them.
#[derive(Default)]
pub struct PendingDeliveries(Mutex<HashMap<String, TrackedDelivery>>);

impl PendingDeliveries {
    pub(super) fn track(
        &self,
        event_id: String,
        delivery: Delivery,
        ack: Option<(mpsc::UnboundedSender<String>, String)>,
    ) {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        map.retain(|_, entry| entry.tracked_at.elapsed() < PENDING_DELIVERY_TTL);
        map.insert(
            event_id,
            TrackedDelivery {
                delivery,
                ack,
                tracked_at: Instant::now(),
            },
        );
    }

    pub(super) fn abort(&self, event_id: &str) {
        let entry = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(event_id);
        if let Some(entry) = entry {
            entry.delivery.settle(false);
        }
    }

    pub fn settle_event_json(&self, event_json: &str, forwarded: bool) {
        self.settle_event_json_in(&deliveries_dir(), event_json, forwarded);
    }

    fn settle_event_json_in(&self, dir: &Path, event_json: &str, forwarded: bool) {
        let entry = {
            let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
            if map.is_empty() {
                return;
            }
            let Ok(parsed) = serde_json::from_str::<EventIdOnly>(event_json) else {
                return;
            };
            map.remove(&parsed.event_id)
        };
        if let Some(entry) = entry {
            entry.delivery.settle_in(dir, forwarded);
            if forwarded {
                if let Some((out_tx, payload)) = entry.ack {
                    let _ = out_tx.send(payload);
                }
            }
        }
    }
}

fn now_ms() -> Result<u64, &'static str> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| u64::try_from(duration.as_millis()).ok())
        .ok_or("Could not verify the computer wait clock")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        std::env::temp_dir().join(format!("openab-delivery-{}", Uuid::new_v4()))
    }

    #[test]
    fn delayed_and_uncertain_clocks_fail_closed() {
        let delivery = Delivery {
            id: Uuid::new_v4().to_string(),
            expires_at_ms: 100_000,
            sent_at_ms: 50_000,
        };
        assert_eq!(delivery.check(69_999), Ok(()));
        assert_eq!(delivery.check(70_000), Err(EXPIRED));
        assert_eq!(
            delivery.check(100_000),
            Err("Could not verify the computer wait clock")
        );
        assert_eq!(
            delivery.check(19_999),
            Err("Could not verify the computer wait clock")
        );
    }

    #[test]
    fn persisted_reservation_rejects_another_instance() {
        let path = temp_dir();
        let id = Uuid::new_v4().to_string();
        let delivery = Delivery {
            id: id.clone(),
            expires_at_ms: 100_000,
            sent_at_ms: 50_000,
        };
        let duplicate = Delivery {
            id,
            expires_at_ms: 100_000,
            sent_at_ms: 50_000,
        };
        assert!(delivery.reserve(&path).is_ok());
        assert_eq!(
            duplicate.reserve(&path).unwrap_err().kind(),
            ErrorKind::AlreadyExists
        );
        fs::remove_dir_all(path).unwrap();
    }

    #[test]
    fn receipt_reports_each_outcome() {
        let path = temp_dir();
        let submitted = Uuid::new_v4().to_string();
        let refused = Uuid::new_v4().to_string();
        let interrupted = Uuid::new_v4().to_string();
        create(&path, &submitted, RESERVED).unwrap();
        write_state(&path, &submitted, SUBMITTED).unwrap();
        create(&path, &refused, RESERVED).unwrap();
        write_state(&path, &refused, REFUSED).unwrap();
        create(&path, &interrupted, RESERVED).unwrap();
        assert_eq!(receipt_in(&path, &submitted).unwrap(), "accepted");
        assert_eq!(receipt_in(&path, &refused).unwrap(), "unsent");
        assert_eq!(receipt_in(&path, &interrupted).unwrap(), "uncertain");
        fs::remove_dir_all(path).unwrap();
    }

    #[test]
    fn receipt_for_an_unknown_delivery_revokes_it() {
        let path = temp_dir();
        let id = Uuid::new_v4().to_string();
        assert_eq!(receipt_in(&path, &id).unwrap(), "unsent");
        // A prompt that arrives after the answer can no longer reserve the id.
        let late = Delivery {
            id: id.clone(),
            expires_at_ms: 100_000,
            sent_at_ms: 50_000,
        };
        assert_eq!(
            late.reserve(&path).unwrap_err().kind(),
            ErrorKind::AlreadyExists
        );
        assert_eq!(receipt_in(&path, &id).unwrap(), "unsent");
        fs::remove_dir_all(path).unwrap();
    }

    #[test]
    fn pending_delivery_stays_uncertain_until_transport_forwards() {
        let path = temp_dir();
        let deliveries = PendingDeliveries::default();
        let delivered_id = Uuid::new_v4().to_string();
        let failed_id = Uuid::new_v4().to_string();
        let unforwarded_id = Uuid::new_v4().to_string();
        let (ack_tx, mut ack_rx) = mpsc::unbounded_channel::<String>();

        for (event_id, id) in [
            ("evt_1", &delivered_id),
            ("evt_2", &failed_id),
            ("evt_3", &unforwarded_id),
        ] {
            let delivery = Delivery {
                id: id.clone(),
                expires_at_ms: 100_000,
                sent_at_ms: 50_000,
            };
            delivery.reserve(&path).unwrap();
            deliveries.track(
                event_id.into(),
                delivery,
                Some((ack_tx.clone(), event_id.into())),
            );
        }

        // Before forwarding, receipt must be uncertain and no prompt_accepted ack is emitted.
        assert_eq!(receipt_in(&path, &delivered_id).unwrap(), "uncertain");
        assert_eq!(receipt_in(&path, &unforwarded_id).unwrap(), "uncertain");
        assert!(ack_rx.try_recv().is_err());

        deliveries.settle_event_json_in(&path, r#"{"event_id":"evt_1"}"#, true);
        deliveries.settle_event_json_in(&path, r#"{"event_id":"evt_2"}"#, false);

        assert_eq!(receipt_in(&path, &delivered_id).unwrap(), "accepted");
        assert_eq!(receipt_in(&path, &failed_id).unwrap(), "unsent");
        assert_eq!(receipt_in(&path, &unforwarded_id).unwrap(), "uncertain");
        assert_eq!(ack_rx.try_recv().unwrap(), "evt_1");
        assert!(ack_rx.try_recv().is_err());
        fs::remove_dir_all(path).unwrap();
    }
}
