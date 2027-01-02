// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#[cfg(feature = "agentcore")]
pub mod agentcore;
pub mod connection;
#[path = "mexerica/memory_room.rs"]
pub(crate) mod memory_room;
pub mod pool;
pub mod protocol;
pub mod session_credentials;
pub mod session_state;
mod startup;
mod steering;

pub use connection::ContentBlock;
pub use pool::SessionPool;
pub use protocol::{classify_notification, parse_turn_result, AcpEvent, TurnResult};
