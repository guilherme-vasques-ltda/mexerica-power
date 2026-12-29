//! `mexerica private`: a private conversation between one person and one Bot (MEP-396, pilot), only
//! on a server that announces it. Text only. Each conversation has a random 32-byte key, wrapped
//! with the vault's HPKE for this device and for the vault device of the Bot's computer, with the
//! room id — a uuid made here — bound to it; each packet is sealed with that key the way a vault item is
//! (`crate::vault`), so the server and support keep only ciphertext. The text comes from stdin,
//! never from the command line, and is shown only on stdout; no key or text is written to disk. The
//! first sealing for a Bot's computer asks for the fingerprint to confirm and pins it locally; a
//! changed fingerprint blocks instead of sealing. A packet's payload is the raw UTF-8 text: whose
//! message it is comes from `senderDeviceId`, never from the payload. Format v3: the room key is
//! wrapped with HPKE `info = "nuphos-vault/v1 item-key:" + roomId` and empty associated data (the
//! vault item wrap is untouched); packets keep the vault seal, whose AAD is the room id.

use std::collections::{BTreeMap, HashSet};
use std::io::{BufRead, IsTerminal, Read, Write};
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Result};
use base64::Engine;
use hpke::aead::AesGcm256;
use hpke::kdf::HkdfSha256;
use hpke::kem::X25519HkdfSha256;
use hpke::{Deserializable, Kem, OpModeR, OpModeS, Serializable};
use rand::rngs::SysRng;
use rand::TryRng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::api::{Api, Method};
use crate::cli::Ctx;
use crate::mexerica::{compact, lang};
use crate::render::clean;
use crate::vault::{self, Device, PrivateKey, PublicKey};

const BASE: &str = "/mexerica-private";
/// A message, not a file.
const MAX_TEXT: usize = 32 * 1024;
const POLL: Duration = Duration::from_secs(2);

pub const NOT_AVAILABLE: &str = "Private conversations are not available on this server.";
pub const NO_RECOVERY: &str = "Before your first message: this conversation opens only on your devices and on the Agent's computer. If you lose all your devices and the Agent's computer, the history does not come back. Nobody, not even support, can read or recover it.";
pub const REDIRECT: &str = "The messages show only on this screen. If you send the output to a file or another program (with > or |), the text is saved there without encryption.";

#[derive(clap::Args)]
pub struct PrivateArgs {
    /// Start a private conversation with this Bot (its id or name).
    #[arg(long, required_unless_present = "room", conflicts_with = "room")]
    pub bot: Option<String>,
    /// Continue the private conversation with this id.
    #[arg(long)]
    pub room: Option<String>,
    /// The vault device of the Bot's computer, when your vault has more than one other device.
    #[arg(long, conflicts_with = "room")]
    pub device: Option<String>,
    /// Kept for compatibility; it never replaces the fingerprint confirmation, which the person
    /// always answers at the terminal on a first sealing.
    #[arg(long)]
    pub yes: bool,
    /// Seconds to wait for the Bot's reply after each message.
    #[arg(long, default_value_t = 120)]
    pub wait: u64,
}

/// Only an exact `privateRooms: true` turns it on; `{}` or anything else is off.
pub fn parse_capabilities(answer: &Value) -> bool {
    answer["privateRooms"] == true
}

/// What the server offers; a 404, a refusal or no answer at all means nothing.
pub async fn available(api: &Api) -> bool {
    match api.call(Method::GET, &format!("{BASE}/capabilities"), &[], None).await {
        Ok(answer) => parse_capabilities(&answer),
        Err(_) => false,
    }
}

/// An id goes into a path, so only a plain one is accepted.
fn check_id(id: &str) -> Result<&str> {
    let ok =
        !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !ok {
        bail!(lang::tr("{id} is not a conversation id.", &[("id", &clean(id))]));
    }
    Ok(id)
}

/// The room id is a uuid made here; it is also the name the vault binds the key and packets to.
fn new_room_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// A room id goes into a path and into the vault's associated data, so only a uuid is accepted.
fn check_room_id(id: &str) -> Result<&str> {
    check_id(id)?;
    if uuid::Uuid::parse_str(id).is_err() {
        bail!(lang::tr("{id} is not a conversation id.", &[("id", &clean(id))]));
    }
    Ok(id)
}

/// The id this device saved for a conversation must be the id itself, so a saved pin from
/// another naming cannot silently open this conversation under a different name.
fn pinned_name(pinned: Option<&str>, id: &str) -> Result<String> {
    match pinned {
        Some(pinned) if pinned != id => {
            bail!(lang::tr("The name saved for this conversation is not its id; it was not opened.", &[]))
        }
        _ => Ok(id.to_string()),
    }
}

/// What this device pinned beside `cli.yaml`: room ids (each its own name) and, per Bot computer,
/// the fingerprint confirmed on first sealing. Never a key or text.
#[derive(Default, Serialize, Deserialize)]
struct Pins {
    rooms: BTreeMap<String, String>,
    hosts: BTreeMap<String, String>,
}

fn pins_path() -> Result<std::path::PathBuf> {
    crate::config::checked_path(&crate::config::session_path().with_file_name("private-rooms.json"))
}

fn string_map(value: &Value) -> BTreeMap<String, String> {
    value
        .as_object()
        .map(|map| map.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_string()))).collect())
        .unwrap_or_default()
}

fn read_pins() -> Pins {
    let Some(text) = pins_path().ok().and_then(|path| std::fs::read_to_string(path).ok()) else {
        return Pins::default();
    };
    let Some(value) = serde_json::from_str::<Value>(&text).ok() else { return Pins::default() };
    if value["rooms"].is_object() || value["hosts"].is_object() {
        Pins { rooms: string_map(&value["rooms"]), hosts: string_map(&value["hosts"]) }
    } else {
        // The first format was the rooms map alone.
        Pins { rooms: string_map(&value), hosts: BTreeMap::new() }
    }
}

fn save_pins(pins: &Pins) -> Result<()> {
    crate::config::write_private(&pins_path()?, &serde_json::to_vec(pins)?)
}

fn save_pin(pins: &mut Pins, room: &Room) -> Result<()> {
    pins.rooms.insert(room.id.clone(), room.name.clone());
    save_pins(pins)
}

fn save_host_pin(pins: &mut Pins, device_id: &str, fingerprint: &str) -> Result<()> {
    pins.hosts.insert(device_id.to_string(), fingerprint.to_string());
    save_pins(pins)
}

/// Whether this sealing may go ahead for a Bot's computer, against the pinned hosts: a pinned
/// fingerprint must still match; a host with a different device id than the pinned one blocks
/// (no new confirmation, no pin written over); a first host needs the person's explicit answer
/// at the terminal (`answer`), which `--yes` never replaces. Returns the fingerprint to pin.
fn host_decision(
    pinned_hosts: &BTreeMap<String, String>,
    device_id: &str,
    fingerprint: &str,
    answer: Option<&str>,
) -> Result<String> {
    if fingerprint.is_empty() {
        bail!(lang::tr("Could not read {id}'s fingerprint from the server's answer.", &[("id", &clean(device_id))]));
    }
    if let Some(pinned) = pinned_hosts.get(device_id) {
        return if pinned == fingerprint {
            Ok(fingerprint.to_string())
        } else {
            bail!(lang::tr(
                "The Agent computer {id}'s fingerprint changed since you confirmed it; nothing was sealed. Check that device in your vault before trying again.",
                &[("id", &clean(device_id))]
            ));
        };
    }
    if let Some(other) = pinned_hosts.keys().next() {
        bail!(lang::tr(
            "An Agent computer is already pinned as {other}, and {id} is another device; nothing was sealed and the pin was not changed. Check your vault devices before trying again.",
            &[("other", &clean(other)), ("id", &clean(device_id))]
        ));
    }
    match answer.map(str::trim) {
        Some("y" | "Y" | "yes" | "s" | "S" | "sim") => Ok(fingerprint.to_string()),
        Some(_) => bail!(lang::tr("Not confirmed; nothing was sealed.", &[])),
        None => bail!(lang::tr(
            "Confirm this Agent computer's fingerprint in a terminal first; --yes does not replace that confirmation, and nothing was pinned or sealed.",
            &[]
        )),
    }
}

/// Asks, on the terminal, whether to seal for this Bot's computer with this fingerprint.
fn ask_host_confirmation(name: &str, id: &str, print: &str) -> Result<String> {
    eprint!(
        "{}",
        lang::tr(
            "Seal for {name} ({id}) with fingerprint {print}? Confirm only if it matches the one Desktop showed. [y/N] ",
            &[("name", &clean(name)), ("id", &clean(id)), ("print", &clean(print))]
        )
    );
    std::io::stderr().flush()?;
    let mut answer = String::new();
    std::io::stdin().lock().read_line(&mut answer)?;
    Ok(answer)
}

/// The vault device of the Bot's computer: the one named, or the only other approved device.
fn bot_device<'a>(devices: &'a [Value], mine: &str, wanted: Option<&str>) -> Result<&'a Value> {
    let others: Vec<&Value> =
        devices.iter().filter(|d| d["state"] == "enrolled" && d["id"].as_str() != Some(mine)).collect();
    if let Some(wanted) = wanted {
        return others.into_iter().find(|d| d["id"].as_str() == Some(wanted)).ok_or_else(|| {
            anyhow!(lang::tr(
                "{id} is not another approved device in your vault; `mexerica vault devices` lists them.",
                &[("id", &clean(wanted))]
            ))
        });
    }
    match others.as_slice() {
        [one] => Ok(one),
        [] => bail!(lang::tr("Your vault has no approved device for the Agent's computer. Add that computer to your vault from Desktop, then try again.", &[])),
        _ => bail!(lang::tr("Your vault has more than one other device: pass --device with the one of the Agent's computer (`mexerica vault devices` lists them).", &[])),
    }
}

/// An open conversation: its id, the name its key is bound to, and the key, in memory only.
pub struct Room {
    pub id: String,
    name: String,
    key: Vec<u8>,
}

impl Room {
    fn seal(&self, text: &str) -> Result<String> {
        vault::seal(&self.key, &self.name, text.as_bytes())
    }

    /// A packet changed on the way, or sealed for another conversation, does not open.
    fn open(&self, packet: &str) -> Result<String> {
        let bytes = vault::open(&self.key, &self.name, packet).map_err(|_| {
            anyhow!(lang::tr("A message did not open: it was changed or belongs to another conversation.", &[]))
        })?;
        String::from_utf8(bytes).map_err(|_| anyhow!(lang::tr("A message did not open: it is not text.", &[])))
    }
}

const ROOM_WRAP_INFO: &str = "nuphos-vault/v1 item-key:";

/// Wraps the room key for one device (format v3): the room id goes in the HPKE `info`, and the
/// associated data is empty. The vault's item wrap keeps its own format.
fn room_wrap(key: &[u8], room_id: &str, to: &PublicKey) -> Result<String> {
    let info = format!("{ROOM_WRAP_INFO}{room_id}");
    let (encapped, sealed) = hpke::single_shot_seal::<AesGcm256, HkdfSha256, X25519HkdfSha256>(
        &OpModeS::Base,
        to,
        info.as_bytes(),
        key,
        b"",
    )
    .map_err(|e| anyhow!(lang::tr("wrapping the room key: {error}", &[("error", &clean(&e.to_string()))])))?;
    Ok(base64::engine::general_purpose::STANDARD.encode([encapped.to_bytes().as_slice(), &sealed].concat()))
}

/// Opens a room key wrapped for this device (format v3), bound to this room id alone.
fn room_unwrap(wrapped: &str, room_id: &str, key: &PrivateKey) -> Result<Vec<u8>> {
    use base64::engine::general_purpose::STANDARD as B64;
    let bytes = B64.decode(wrapped)?;
    let split = <X25519HkdfSha256 as Kem>::EncappedKey::size();
    if bytes.len() <= split {
        bail!(lang::tr("the wrapped room key is too short", &[]));
    }
    let encapped = <X25519HkdfSha256 as Kem>::EncappedKey::from_bytes(&bytes[..split])
        .map_err(|_| anyhow!(lang::tr("the wrapped room key is damaged", &[])))?;
    let info = format!("{ROOM_WRAP_INFO}{room_id}");
    hpke::single_shot_open::<AesGcm256, HkdfSha256, X25519HkdfSha256>(
        &OpModeR::Base,
        key,
        &encapped,
        info.as_bytes(),
        &bytes[split..],
        b"",
    )
    .map_err(|_| anyhow!(lang::tr("this device cannot open the room key", &[])))
}

/// Makes the key, wraps it for this device and the Bot's computer, and creates the room.
async fn create_room(api: &Api, bot_session: &str, me: &Device, bot: &Value) -> Result<Room> {
    let room_id = new_room_id();
    let mut key = vec![0u8; 32];
    SysRng.try_fill_bytes(&mut key)?;
    let keys = json!([
        { "deviceId": me.id, "wrapped": room_wrap(&key, &room_id, &X25519HkdfSha256::sk_to_pk(&me.key))? },
        { "deviceId": bot["id"], "wrapped": room_wrap(&key, &room_id, &vault::public_key_of(bot)?)? },
    ]);
    let body = json!({
        "roomId": room_id,
        "botSessionId": bot_session,
        "hostVaultDeviceId": bot["id"],
        "keys": keys,
    });
    let made = api.call(Method::POST, &format!("{BASE}/rooms"), &[], Some(&body)).await?;
    let returned = check_room_id(
        made["roomId"]
            .as_str()
            .ok_or_else(|| anyhow!(lang::tr("Mexerica did not return the conversation's id.", &[])))?,
    )?;
    if returned != room_id {
        bail!(lang::tr("Mexerica returned another conversation id than the one sent; it was not opened.", &[]));
    }
    Ok(Room { id: room_id.clone(), name: room_id, key })
}

/// The room's key, unwrapped with this device's key.
async fn join_room(api: &Api, id: &str, me: &Device, pinned: Option<&str>) -> Result<Room> {
    let id = check_room_id(id)?;
    let name = pinned_name(pinned, id)?;
    let answer = api.call(Method::GET, &format!("{BASE}/rooms/{id}/keys"), &[], None).await?;
    let keys = answer["keys"].as_array().cloned().unwrap_or_default();
    let mine = keys
        .iter()
        .find(|k| k["deviceId"].as_str() == Some(me.id.as_str()))
        .ok_or_else(|| anyhow!(lang::tr("This conversation is not shared with this device.", &[])))?;
    let key = room_unwrap(mine["wrapped"].as_str().unwrap_or_default(), &name, &me.key)?;
    if key.len() != 32 {
        bail!(lang::tr("This conversation's key is damaged.", &[]));
    }
    Ok(Room { id: id.to_string(), name, key })
}

#[derive(Debug, PartialEq)]
pub struct Message {
    pub seq: u64,
    pub mine: bool,
    pub text: String,
}

/// A room as this device reads it: what it has seen, and the packets it sent, whose echo is skipped.
struct Chat {
    room: Room,
    me: String,
    after: u64,
    sent: HashSet<String>,
}

impl Chat {
    fn new(room: Room, me: &str) -> Self {
        Chat { room, me: me.to_string(), after: 0, sent: HashSet::new() }
    }

    async fn send(&mut self, api: &Api, text: &str) -> Result<()> {
        // Each message here is an AI session of its own, so /compact is explained and never sent.
        if compact::typed(text).is_some() {
            bail!(lang::tr(compact::PRIVATE, &[]));
        }
        if text.len() > MAX_TEXT {
            bail!(lang::tr("A message holds at most {size} KiB.", &[("size", &(MAX_TEXT / 1024).to_string())]));
        }
        let packet = self.room.seal(text)?;
        let body = json!({ "senderDeviceId": self.me, "packet": packet, "kind": "user" });
        api.call(Method::POST, &format!("{BASE}/rooms/{}/packets", self.room.id), &[], Some(&body)).await?;
        self.sent.insert(packet);
        Ok(())
    }

    /// Packets after the last one seen, opened. One that does not open is reported and skipped.
    async fn next(&mut self, api: &Api) -> Result<Vec<Message>> {
        let after = self.after.to_string();
        let path = format!("{BASE}/rooms/{}/packets", self.room.id);
        let answer = api.call(Method::GET, &path, &[("after", &after)], None).await?;
        let mut rows: Vec<(u64, &Value)> = answer["packets"]
            .as_array()
            .or(answer.as_array())
            .into_iter()
            .flatten()
            .filter_map(|p| Some((p["seq"].as_u64()?, p)))
            .filter(|(seq, _)| *seq > self.after)
            .collect();
        rows.sort_by_key(|(seq, _)| *seq);
        let mut messages = Vec::new();
        for (seq, row) in rows {
            self.after = seq;
            let packet = row["packet"].as_str().unwrap_or_default();
            if self.sent.remove(packet) {
                continue;
            }
            match self.room.open(packet) {
                Ok(text) => {
                    let mine = row["senderDeviceId"].as_str() == Some(self.me.as_str());
                    messages.push(Message { seq, mine, text });
                }
                Err(e) => eprintln!("mexerica: {e}"),
            }
        }
        Ok(messages)
    }

    /// Shows new messages until one from the Bot arrives or `wait` passes.
    async fn wait_reply(&mut self, api: &Api, wait: Duration, show: &impl Fn(&Message)) -> Result<bool> {
        let deadline = Instant::now() + wait;
        loop {
            let fresh = self.next(api).await?;
            fresh.iter().for_each(show);
            if fresh.iter().any(|m| !m.mine) {
                return Ok(true);
            }
            if Instant::now() >= deadline {
                return Ok(false);
            }
            tokio::time::sleep(POLL).await;
        }
    }
}

/// Plain text for a script; with labels at a prompt. Control characters never reach the terminal.
fn show(message: &Message, labels: bool, json: bool) {
    if json {
        println!("{}", json!({ "seq": message.seq, "fromYou": message.mine, "text": message.text }));
        return;
    }
    let label = match (labels, message.mine) {
        (false, _) => "",
        (true, true) => "you> ",
        (true, false) => "bot> ",
    };
    for line in message.text.lines() {
        println!("{label}{}", clean(line));
    }
}

/// `mexerica private --bot BOT | --room ROOM`: at a terminal, a prompt; otherwise stdin is one
/// message (or, when empty, the conversation so far is printed).
pub async fn command(ctx: &Ctx, args: PrivateArgs) -> Result<i32> {
    if !available(&ctx.api).await {
        if ctx.json {
            println!("{}", json!({ "available": false }));
        } else {
            eprintln!("mexerica: {}", lang::tr(NOT_AVAILABLE, &[]));
        }
        return Ok(1);
    }
    let me = vault::enrolled_device(ctx)?;
    let devices = ctx.api.vault_devices().await?;
    if !devices.iter().any(|d| d["id"].as_str() == Some(me.id.as_str()) && d["state"] == "enrolled") {
        bail!(lang::tr(
            "This device is not approved in your vault yet: approve it from a device already in your vault.",
            &[]
        ));
    }
    let api = ctx.api.pinned(&[])?;
    let mut pins = read_pins();
    let room = match (&args.bot, &args.room) {
        (Some(bot), _) => {
            let (bots, _) = ctx.api.bots(&ctx.team_id()).await?;
            let found = crate::bots::find_bot(&bots, bot)?;
            let session = found["sessionId"].as_str().ok_or_else(|| anyhow!(lang::tr("This Agent has no id.", &[])))?;
            let device = bot_device(&devices, &me.id, args.device.as_deref())?;
            eprintln!(
                "{}",
                lang::tr(
                    "Sealing for the Agent's computer {name} ({id}), fingerprint {print}: it must match the one Desktop showed when you added it.",
                    &[
                        ("name", &clean(device["name"].as_str().unwrap_or_default())),
                        ("id", &clean(device["id"].as_str().unwrap_or_default())),
                        ("print", &device_print(device)),
                    ]
                )
            );
            let host_id = device["id"].as_str().unwrap_or_default().to_string();
            // --yes never confirms a fingerprint pin: a first host is always confirmed at the
            // terminal, where the name, id and fingerprint above were just shown.
            let _ = args.yes;
            let mut answer = None;
            if pins.hosts.is_empty() && std::io::stdin().is_terminal() {
                answer = Some(ask_host_confirmation(
                    device["name"].as_str().unwrap_or_default(),
                    &host_id,
                    &device_print(device),
                )?);
            }
            let print = host_decision(&pins.hosts, &host_id, &device_print(device), answer.as_deref())?;
            if !pins.hosts.contains_key(&host_id) {
                save_host_pin(&mut pins, &host_id, &print)?;
            }
            let room = create_room(&api, session, &me, device).await?;
            save_pin(&mut pins, &room)?;
            room
        }
        (None, Some(id)) => {
            let id = check_id(id)?;
            let room = join_room(&api, id, &me, pins.rooms.get(id).map(String::as_str)).await?;
            if !pins.rooms.contains_key(id) {
                save_pin(&mut pins, &room)?;
            }
            room
        }
        (None, None) => bail!(lang::tr("Pass --bot to start a private conversation, or --room to continue one.", &[])),
    };
    eprintln!("{}\n{}", lang::tr(NO_RECOVERY, &[]), lang::tr(REDIRECT, &[]));
    let id = room.id.clone();
    if ctx.json {
        println!("{}", json!({ "room": id }));
    }
    eprintln!("{}", lang::tr("Conversation {id}. Continue it with `mexerica private --room {id}`.", &[("id", &id)]));
    let mut chat = Chat::new(room, &me.id);
    let wait = Duration::from_secs(args.wait);
    let no_reply = || {
        eprintln!("{}", lang::tr("No reply yet. Read it later with `mexerica private --room {id}`.", &[("id", &id)]))
    };

    let stdin = std::io::stdin();
    if stdin.is_terminal() {
        let labelled = |m: &Message| show(m, true, ctx.json);
        chat.next(&api).await?.iter().for_each(labelled);
        eprintln!(
            "{}",
            lang::tr("Type a message and press Enter. An empty line checks for new messages; Ctrl-D ends.", &[])
        );
        loop {
            eprint!("> ");
            std::io::stderr().flush()?;
            let mut line = String::new();
            if stdin.lock().read_line(&mut line)? == 0 {
                break;
            }
            let text = line.trim();
            if text.is_empty() {
                chat.next(&api).await?.iter().for_each(labelled);
                continue;
            }
            if compact::typed(text).is_some() {
                eprintln!("{}", lang::tr(compact::PRIVATE, &[]));
                continue;
            }
            chat.send(&api, text).await?;
            if !chat.wait_reply(&api, wait, &labelled).await? {
                no_reply();
            }
        }
        return Ok(0);
    }

    let mut text = String::new();
    stdin.lock().take(MAX_TEXT as u64 + 1).read_to_string(&mut text)?;
    let plain = |m: &Message| show(m, false, ctx.json);
    if text.trim().is_empty() {
        chat.next(&api).await?.iter().for_each(plain);
        return Ok(0);
    }
    chat.next(&api).await?;
    chat.send(&api, text.trim()).await?;
    if !chat
        .wait_reply(&api, wait, &|m: &Message| {
            if !m.mine {
                plain(m)
            }
        })
        .await?
    {
        no_reply();
    }
    Ok(0)
}

/// The fingerprint of the key the server lists for a device.
fn device_print(device: &Value) -> String {
    use base64::engine::general_purpose::STANDARD;
    STANDARD
        .decode(device["publicKey"].as_str().unwrap_or_default())
        .map(|k| vault::fingerprint(&k))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use base64::engine::general_purpose::STANDARD as B64;
    use hpke::{Deserializable, Serializable};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;
    use crate::vault::{PrivateKey, PublicKey};

    fn device(id: &str) -> (Device, PublicKey) {
        let (key, public) = X25519HkdfSha256::gen_keypair();
        (Device { id: id.into(), key }, public)
    }

    fn listed(id: &str, state: &str, public: &PublicKey) -> Value {
        json!({ "id": id, "state": state, "name": id, "publicKey": B64.encode(public.to_bytes()) })
    }

    /// Desktop's vector (apps/desktop/electron/vault/crypto.test.ts) and the CLI's (in the Android
    /// pilot's VaultCryptoTest), both for the private key 0x11 x 32 and the item key 0x22 x 32.
    #[test]
    fn opens_the_vault_vectors_byte_for_byte() {
        let key = PrivateKey::from_bytes(&[0x11u8; 32]).unwrap();
        let vectors = [
            (
                "t+xL8fwNZ2wtS3K9/3xHowoAHbiQwAQFhMjYuZ2NLQ3wLbnSZj2UqvcrDYKMbFJma6Lg//iSmYiAcVHFc6L2NAcrITpAnRFkWeIXaB2cn7Q=",
                "ydWnj73hmkELeBsotFkEkxEQcIkvwyxYro/Md9+mMlIbMvZSHuXi",
            ),
            (
                "DLhrFkE1hgChQy3jTc0W87HZBTGOjG0c/oUm4cAgBlvHWhJ3SaCq9zIcBSUFkR0fMWfD84axVHZj+0jveXqArLuWR5oTnwXsJd+rUT5M3Zo=",
                "62kjfgR0VtLvMfSScbFoakfj5xH1qgtso2+Ads8wl1bbsnejc3W1",
            ),
        ];
        assert_eq!(
            B64.encode(X25519HkdfSha256::sk_to_pk(&key).to_bytes()),
            "e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM="
        );
        for (wrapped, sealed) in vectors {
            let room_key = vault::unwrap(wrapped, "github-token", &key).unwrap();
            assert_eq!(room_key, [0x22u8; 32]);
            let room = Room { id: "r".into(), name: "github-token".into(), key: room_key };
            assert_eq!(room.open(sealed).unwrap(), "ghp_example");
            assert!(vault::unwrap(wrapped, "private-room-other", &key).is_err());
        }
    }

    /// The common v3 vector, made by Desktop's vault: private key 0x11 x 32, room id bound in the
    /// wrap's HPKE `info` and in the packet seal's AAD, room key 0x22 x 32, raw UTF-8 text.
    #[test]
    fn opens_the_common_v3_vector() {
        let key = PrivateKey::from_bytes(&[0x11u8; 32]).unwrap();
        assert_eq!(
            B64.encode(X25519HkdfSha256::sk_to_pk(&key).to_bytes()),
            "e06Qm75//kTEZaIgA31gjuNYl9Me+XLwf3SJLLD3PxM="
        );
        let room_id = "00000000-0000-4000-8000-000000000001";
        let wrapped = "bR43paL+8kld0RMozB3o5AGrAlHn/BuC4NxOaZtCkQwJfFy8T3vP3bdnHqMaKqPo4V7ctGHs3aIYl5aW9c1mL9kVC2VIAP4mIJc2oad+QnE=";
        let room_key = room_unwrap(wrapped, room_id, &key).unwrap();
        assert_eq!(room_key, [0x22u8; 32]);
        let room = Room { id: room_id.into(), name: room_id.into(), key: room_key.clone() };
        let sealed = "5FVdXyAk/Vx/AfztTZyhZT64vg++V7a38cbNqFXi6eUmDq1UWVf6SqR0JIQjRY+Pba9WZEIRaNCpeFHSVByy";
        assert_eq!(room.open(sealed).unwrap(), "conversa privada — vetor comum v3");
        // Another room id is another `info` (and another seal AAD): both reject.
        assert!(room_unwrap(wrapped, "00000000-0000-4000-8000-000000000002", &key).is_err());
        assert!(vault::unwrap(wrapped, room_id, &key).is_err());
        let other = Room { id: new_room_id(), name: new_room_id(), key: room_key.clone() };
        assert!(other.open(sealed).is_err());
    }

    #[test]
    fn a_changed_packet_does_not_open() {
        let room_id = new_room_id();
        let room = Room { id: room_id.clone(), name: room_id, key: vec![0x22; 32] };
        let sealed = room.seal("só entre nós").unwrap();
        assert_eq!(room.open(&sealed).unwrap(), "só entre nós");
        let mut bytes = B64.decode(&sealed).unwrap();
        for at in [0, 12, bytes.len() - 1] {
            bytes[at] ^= 1;
            assert!(room.open(&B64.encode(&bytes)).is_err(), "byte {at}");
            bytes[at] ^= 1;
        }
        assert!(room.open(&B64.encode(&bytes[..bytes.len() - 1])).is_err());
        assert!(room.open("").is_err());
    }

    #[test]
    fn a_packet_or_key_of_another_room_does_not_open() {
        let key = vec![0x22; 32];
        let (here_id, there_id) = (new_room_id(), new_room_id());
        let here = Room { id: here_id.clone(), name: here_id.clone(), key: key.clone() };
        let there = Room { id: there_id.clone(), name: there_id, key };
        assert_ne!(here.name, there.name);
        assert!(here.open(&there.seal("v").unwrap()).is_err());
        let other_key = Room { id: here_id.clone(), name: here.name.clone(), key: vec![0x33; 32] };
        assert!(here.open(&other_key.seal("v").unwrap()).is_err());
        let (me, public) = device("laptop");
        let wrapped = room_wrap(&here.key, &there.name, &public).unwrap();
        assert!(room_unwrap(&wrapped, &here.name, &me.key).is_err());
        assert_eq!(room_unwrap(&wrapped, &there.name, &me.key).unwrap(), here.key);
    }

    #[test]
    fn a_room_id_is_a_fresh_uuid_and_the_name_that_binds_the_room() {
        let id = new_room_id();
        assert!(uuid::Uuid::parse_str(&id).is_ok());
        assert_eq!(check_room_id(&id).unwrap(), id);
        assert_ne!(id, new_room_id());
        assert!(check_room_id("github-token").is_err());
        assert!(check_room_id("65f0c0ffee_r-1").is_err());
        for bad in ["", "a/b", "..", "a?b", &"a".repeat(129)] {
            assert!(check_id(bad).is_err(), "{bad}");
            assert!(check_room_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_saved_pin_from_another_naming_does_not_open_the_room() {
        let id = new_room_id();
        assert_eq!(pinned_name(Some(&id), &id).unwrap(), id);
        assert_eq!(pinned_name(None, &id).unwrap(), id);
        assert!(pinned_name(Some("private-room-oldname"), &id).is_err());
        assert!(pinned_name(Some(&new_room_id()), &id).is_err());
    }

    #[test]
    fn capabilities_count_only_when_announced() {
        assert!(!parse_capabilities(&json!({})));
        assert!(!parse_capabilities(&Value::Null));
        assert!(!parse_capabilities(&json!({ "privateRooms": "yes" })));
        assert!(!parse_capabilities(&json!({ "mexericaPrivate": true })));
        assert!(parse_capabilities(&json!({ "privateRooms": true })));
    }

    #[test]
    fn a_first_host_fingerprint_needs_confirmation_before_it_is_pinned() {
        let none: BTreeMap<String, String> = BTreeMap::new();
        // No terminal answer (None) refuses and pins nothing: --yes feeds no answer here.
        let refused = host_decision(&none, "box", "AA-BB", None).unwrap_err();
        assert!(refused.to_string().contains("terminal"), "{refused}");
        assert!(host_decision(&none, "box", "AA-BB", Some("n")).is_err());
        assert!(host_decision(&none, "box", "AA-BB", Some("")).is_err());
        assert_eq!(host_decision(&none, "box", "AA-BB", Some("s")).unwrap(), "AA-BB");
        assert_eq!(host_decision(&none, "box", "AA-BB", Some("sim")).unwrap(), "AA-BB");
        assert_eq!(host_decision(&none, "box", "AA-BB", Some("y")).unwrap(), "AA-BB");
        assert!(host_decision(&none, "box", "", Some("s")).is_err());
        assert!(none.is_empty());
    }

    #[test]
    fn a_pinned_host_fingerprint_must_not_change() {
        let pinned: BTreeMap<String, String> = [("box".into(), "AA-BB".into())].into();
        assert_eq!(host_decision(&pinned, "box", "AA-BB", None).unwrap(), "AA-BB");
        assert!(host_decision(&pinned, "box", "CC-DD", None).is_err());
        assert!(host_decision(&pinned, "box", "CC-DD", Some("yes")).is_err());
    }

    #[test]
    fn a_host_with_another_device_id_blocks_instead_of_a_new_confirmation() {
        let pinned: BTreeMap<String, String> = [("box".into(), "AA-BB".into())].into();
        for answer in [None, Some("yes"), Some("s")] {
            let blocked = host_decision(&pinned, "desk", "AA-BB", answer).unwrap_err();
            assert!(blocked.to_string().contains("box"), "{blocked}");
        }
        assert_eq!(pinned.get("box").map(String::as_str), Some("AA-BB"));
        assert!(!pinned.contains_key("desk"));
    }

    #[test]
    fn the_bot_computer_is_the_one_named_or_the_only_other_approved_device() {
        let (_, public) = device("x");
        let devices = vec![
            listed("laptop", "enrolled", &public),
            listed("box", "enrolled", &public),
            listed("phone", "pending", &public),
        ];
        assert_eq!(bot_device(&devices, "laptop", None).unwrap()["id"], "box");
        assert!(bot_device(&devices, "laptop", Some("phone")).is_err());
        assert!(bot_device(&devices, "laptop", Some("laptop")).is_err());
        let more = [devices.clone(), vec![listed("desk", "enrolled", &public)]].concat();
        assert!(bot_device(&more, "laptop", None).is_err());
        assert_eq!(bot_device(&more, "laptop", Some("desk")).unwrap()["id"], "desk");
        assert!(bot_device(&devices[..1], "laptop", None).is_err());
    }

    #[derive(Default)]
    struct Server {
        room: Value,
        packets: Vec<Value>,
        bodies: Vec<String>,
    }

    async fn read_request(socket: &mut tokio::net::TcpStream) -> (String, String) {
        let mut data = Vec::new();
        let mut buffer = [0u8; 4096];
        loop {
            let read = socket.read(&mut buffer).await.unwrap_or(0);
            if read == 0 {
                break;
            }
            data.extend_from_slice(&buffer[..read]);
            let text = String::from_utf8_lossy(&data).to_string();
            if let Some(end) = text.find("\r\n\r\n") {
                let length = text[..end]
                    .lines()
                    .find_map(|l| {
                        l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse().unwrap_or(0))
                    })
                    .unwrap_or(0usize);
                if data.len() >= end + 4 + length {
                    let line = text.lines().next().unwrap_or("").split(' ').take(2).collect::<Vec<_>>().join(" ");
                    return (line, text[end + 4..].to_string());
                }
            }
        }
        (String::new(), String::new())
    }

    /// The contract's routes over memory; the server only ever sees what the client sends.
    async fn fake_server(state: Arc<Mutex<Server>>) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let (target, body) = read_request(&mut socket).await;
                let (status, reply) = {
                    let mut s = state.lock().unwrap();
                    s.bodies.push(body.clone());
                    let sent: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
                    let room_id = s.room["roomId"].as_str().unwrap_or_default().to_string();
                    let keys_path = format!("GET /mexerica-private/rooms/{room_id}/keys");
                    let post_path = format!("POST /mexerica-private/rooms/{room_id}/packets");
                    let get_prefix = format!("GET /mexerica-private/rooms/{room_id}/packets?after=");
                    if target == "GET /mexerica-private/capabilities" {
                        (200, json!({ "privateRooms": true }))
                    } else if target == "POST /mexerica-private/rooms" {
                        s.room = sent.clone();
                        (
                            201,
                            json!({
                                "roomId": sent["roomId"],
                                "ownerId": "me",
                                "teamId": "team1",
                                "botSessionId": sent["botSessionId"],
                                "hostDeviceId": "runtime1",
                                "hostVaultDeviceId": sent["hostVaultDeviceId"],
                                "keys": sent["keys"],
                                "createdAt": "2026-12-11T00:00:00.000Z",
                            }),
                        )
                    } else if target == keys_path {
                        (200, json!({ "keys": s.room["keys"] }))
                    } else if target == post_path {
                        let seq = s.packets.len() + 1;
                        let row = json!({
                            "seq": seq,
                            "senderDeviceId": sent["senderDeviceId"],
                            "packet": sent["packet"],
                            "kind": sent["kind"],
                            "createdAt": "2026-12-11T00:00:00.000Z",
                        });
                        s.packets.push(row.clone());
                        (201, row)
                    } else if target.starts_with(&get_prefix) {
                        let after: u64 = target.rsplit('=').next().unwrap().parse().unwrap();
                        let fresh: Vec<Value> =
                            s.packets.iter().filter(|p| p["seq"].as_u64().unwrap() > after).cloned().collect();
                        (200, json!({ "packets": fresh }))
                    } else {
                        (404, json!({ "error": { "code": "not_found", "message": "Not found" } }))
                    }
                };
                let reply = reply.to_string();
                let head = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                    reply.len()
                );
                let _ = socket.write_all(format!("{head}{reply}").as_bytes()).await;
            }
        });
        base
    }

    #[tokio::test]
    async fn only_a_server_that_announces_it_has_private_conversations() {
        let state = Arc::new(Mutex::new(Server::default()));
        let api = Api::new(fake_server(state).await, "token".into());
        assert!(available(&api).await);
        assert!(!available(&Api::new("http://127.0.0.1:9".into(), "token".into())).await);
    }

    #[tokio::test]
    async fn a_person_and_the_bot_computer_talk_and_the_server_keeps_only_ciphertext() {
        let state = Arc::new(Mutex::new(Server::default()));
        let api = Api::new(fake_server(state.clone()).await, "token".into()).pinned(&[]).unwrap();
        let (me, _) = device("laptop");
        let (bot, bot_public) = device("box");
        let (stranger, _) = device("phone");

        let room = create_room(&api, "bot1", &me, &listed("box", "enrolled", &bot_public)).await.unwrap();
        let room_id = room.id.clone();
        assert!(uuid::Uuid::parse_str(&room_id).is_ok());
        {
            let s = state.lock().unwrap();
            assert_eq!(s.room["roomId"], room_id);
            assert_eq!(s.room["hostVaultDeviceId"], "box");
            assert_eq!(s.room["keys"][1]["deviceId"], "box");
        }
        let mut chat = Chat::new(room, "laptop");
        for text in ["/compact", "/compact now"] {
            assert!(chat.send(&api, text).await.is_err(), "{text} went out as a message");
        }
        chat.send(&api, "olá, só entre nós").await.unwrap();
        {
            let s = state.lock().unwrap();
            assert_eq!(s.packets[0]["senderDeviceId"], "laptop");
            assert_eq!(s.packets[0]["kind"], "user");
        }

        let bot_room = join_room(&api, &room_id, &bot, None).await.unwrap();
        let first = state.lock().unwrap().packets[0]["packet"].as_str().unwrap().to_string();
        assert_eq!(bot_room.open(&first).unwrap(), "olá, só entre nós");
        assert!(join_room(&api, &room_id, &stranger, None).await.is_err());
        assert!(join_room(&api, &room_id, &bot, Some(&new_room_id())).await.is_err());

        let reply = bot_room.seal("oi! tudo certo").unwrap();
        let other_id = new_room_id();
        let other =
            Room { id: other_id.clone(), name: other_id, key: bot_room.key.clone() }.seal("de outra sala").unwrap();
        let mut changed = B64.decode(bot_room.seal("adulterado").unwrap()).unwrap();
        changed[20] ^= 1;
        {
            let mut s = state.lock().unwrap();
            let at = "2026-12-11T00:00:00.000Z";
            s.packets
                .push(json!({ "seq": 2, "senderDeviceId": "box", "packet": other, "kind": "host", "createdAt": at }));
            s.packets.push(json!({ "seq": 3, "senderDeviceId": "box", "packet": B64.encode(changed), "kind": "host", "createdAt": at }));
            s.packets
                .push(json!({ "seq": 4, "senderDeviceId": "box", "packet": reply, "kind": "host", "createdAt": at }));
            // `mine` is decided by senderDeviceId alone: a `user` packet from the Bot's device is
            // not mine, and a `host` packet sent by this device is.
            s.packets.push(json!({
                "seq": 5, "senderDeviceId": "box", "packet": bot_room.seal("sou eu, do outro lado").unwrap(),
                "kind": "user", "createdAt": at
            }));
            s.packets.push(json!({
                "seq": 6, "senderDeviceId": "laptop", "packet": bot_room.seal("eco meu").unwrap(),
                "kind": "host", "createdAt": at
            }));
        }
        let got = chat.next(&api).await.unwrap();
        assert_eq!(
            got,
            vec![
                Message { seq: 4, mine: false, text: "oi! tudo certo".into() },
                Message { seq: 5, mine: false, text: "sou eu, do outro lado".into() },
                Message { seq: 6, mine: true, text: "eco meu".into() },
            ]
        );
        assert!(chat.next(&api).await.unwrap().is_empty());

        let mine = join_room(&api, &room_id, &me, None).await.unwrap();
        assert_eq!(mine.key, bot_room.key);
        let s = state.lock().unwrap();
        for body in &s.bodies {
            assert!(!body.contains("entre nós") && !body.contains("tudo certo"), "{body}");
            assert!(!body.contains(&B64.encode(&mine.key)));
        }
        assert!(s.room.get("botSessionId").is_some_and(|b| b == "bot1"));
    }
}
