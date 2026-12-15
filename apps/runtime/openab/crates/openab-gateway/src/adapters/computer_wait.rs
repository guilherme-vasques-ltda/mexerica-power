// MEP-796: admit one prompt per held delivery, across gateway restarts.
use serde::Deserialize;
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const DAY_MS: u64 = 86_400_000;
// Bound clock skew and transport delay. Reserve this margin before the deadline.
const CLOCK_MARGIN_MS: u64 = 30_000;
pub(super) const CAPABILITY: &str = "ai.mexerica/computerWait";
pub(super) const EXPIRED: &str = "Computer wait deadline reached";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Delivery {
    id: String,
    expires_at_ms: u64,
    sent_at_ms: u64,
}

impl Delivery {
    pub(super) fn from_prompt(params: Option<&Value>) -> Result<Option<Self>, &'static str> {
        params
            .and_then(|params| params.get("_meta")?.get(CAPABILITY))
            .map(|value| {
                let mut delivery: Self = serde_json::from_value(value.clone())
                    .map_err(|_| "Invalid computer wait delivery")?;
                delivery.id = Uuid::parse_str(&delivery.id)
                    .map_err(|_| "Invalid computer wait delivery")?
                    .to_string();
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
        fs::create_dir_all(dir)?;
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(dir.join(&self.id))?;
        file.sync_all()?;
        #[cfg(unix)]
        fs::File::open(dir)?.sync_all()?;
        Ok(())
    }

    pub(super) fn admit(&self) -> Result<(), &'static str> {
        self.check(now_ms()?)?;
        let dir = super::super::runtime_credentials::state_dir().join("computer-wait-deliveries");
        self.reserve(&dir).map_err(|error| {
            if error.kind() == ErrorKind::AlreadyExists {
                "Computer wait delivery already reserved"
            } else {
                "Could not reserve the computer wait delivery"
            }
        })?;
        self.check(now_ms()?)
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
        let path = std::env::temp_dir().join(format!("openab-delivery-{}", Uuid::new_v4()));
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
}
