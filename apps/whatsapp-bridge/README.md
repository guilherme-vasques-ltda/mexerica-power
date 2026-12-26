# Mexerica WhatsApp bridge

**License: GPL-3.0-only** ([LICENSE](LICENSE)). This folder is the only part of the
repository under the GPL; everything else is Apache-2.0.

WhatsApp by bot links a bot's own WhatsApp number to Mexerica as a linked device
(the same way WhatsApp Web does). This is **not** an official WhatsApp or Meta
integration: WhatsApp may block the number. Use a number dedicated to the bot.

The bridge is a small separate program. It holds the WhatsApp Web sockets through
the [Baileys](https://github.com/WhiskeySockets/Baileys) library (MIT), which
depends on [libsignal-node](https://github.com/WhiskeySockets/libsignal-node)
(GPL-3.0). The Mexerica server never imports it: the two talk over a local socket.

## On the bot's own computer (host mode, MEP-397)

The same program also runs on the bot's computer, launched by the Desktop or the
CLI host as a separate process over stdio (`src/host-index.ts`): the host pipes
the device tunnel's `whatsapp` stream to it. There the session and the inbox
live in a local store sealed with a key that never leaves that computer, and a
received message leaves only as a notice — `{account, generation, id, chatKey,
fromMe, group, kind, timestamp}`, and for a media its `{type, seconds, bytes}` — where `chatKey` is an HMAC of the chat. The
server answers by chat key (`message.replyTo`, `inbox.read`, `inbox.keepSent`,
media and pictures resolve the address here); it never names a chat address and
never holds the session. The server-side mode above stays for deployments that
do not opt in with `MEXERICA_WHATSAPP_HOST`.

Here there is no `hello`: the server asks `host.features` instead, and reads a
bridge that refuses it as one from before 0.2.0. With `inbox.transcript`, the
text of a transcribed audio or video is kept beside its message on that computer
(`inbox.keepTranscript {account, generation, chatKey, id, text}`, `null` forgets
it) and comes back with `inbox.read`; a bridge without it is given nothing to
transcribe.

With `message.fileStaged`, one of the bot's files goes in two steps, so the server
can ask the owner's choices again in between. `file.fetch {account, generation,
url, bytes, type, mimetype, name}` downloads exactly `bytes` (100 MiB at most)
from the https address, with no redirect, and answers a `token` good for one
minute. `message.fileTo {account, generation, chatKey, token, caption, quote}`
sends it, once; `media.drop` forgets it. An audio takes no caption, and an Ogg one
goes as a voice message.

With `inbox.draft`, the host stores pending reply text in its sealed local inbox.
`inbox.draft {account, generation, chatKey, id, expiresAt, action, text?}` writes,
reads or deletes a draft (`write`, `read`, `delete`). `expiresAt` is in milliseconds.
These operations never call WhatsApp. Only a separate reply request sends text.

With `inbox.forget`, the bridge also deletes from what it keeps.
`inbox.forget {account, generation, chatKey, ago, keep, keepChat}` deletes one
chat, forgotten `ago` seconds before the request: what arrived here after that
stays, and so do the message ids in `keep`. Its address goes when no message is
left, unless `keepChat`. `inbox.expire {account, generation, before, keepChats}`
deletes messages older than `before`, in seconds, with their transcripts, and
then the address of each chat with no message left that is not in `keepChats`.

## What stays on the server

The bridge keeps nothing on disk. The server answers its `auth.*` requests from
MongoDB, sealing every session value with AES-256-GCM under
`MEXERICA_WHATSAPP_SESSION_KEY` (bound to the number and key name). Rules, limits,
queues and routes live on the server too. When the server disconnects, the bridge
drops every WhatsApp socket without unlinking the devices.

## Wire

One JSON object per line over a stream socket:

- request `{"t":"req","id":1,"m":"account.start","p":{...}}`, answered by
  `{"t":"res","id":1,"ok":true,"r":{...}}` or `{"t":"res","id":1,"ok":false,"e":{"code":"…","message":"…"}}`
- event `{"t":"evt","e":"message.received","p":{...}}`

The server connects and sends `hello` with `{client: nonce, protocol: 2}`. The
bridge answers with its own nonce and an HMAC-SHA256 of the shared token over
both nonces; the server checks it, then sends `auth` with its own HMAC. The
token never crosses the socket, and neither side serves the other before both
proofs check out (the server answers no `auth.*` request before that). Anything
else, a wrong proof or another protocol version closes the socket. Up to 8
authenticated server copies stay connected side by side and all get every
event; past that, the oldest is dropped. In protocol 2 every account command
and every `auth.*` request carries the pairing attempt (`generation`): a
command for another attempt is refused as `stale` before it touches the phone,
and each attempt keeps its own session.

| Direction       | Method / event                                    | Purpose                                                 |
| --------------- | ------------------------------------------------- | ------------------------------------------------------- |
| server → bridge | `account.start`, `account.stop`                   | open or drop a number's socket                          |
| server → bridge | `account.pairingCode`                             | 8-character code for a phone number                     |
| server → bridge | `account.logout`                                  | unlink the device and clear the session                 |
| server → bridge | `message.send`                                    | one text (≤ 4096 chars) to one chat, optionally quoting |
| server → bridge | `account.media`                                   | audio/video types the server may ask for (none default) |
| server → bridge | `media.fetch`, `media.put`, `media.drop`          | hold one allowed media, then PUT it or forget it        |
| server → bridge | `stats`                                           | memory and account states                               |
| bridge → server | `auth.read`, `auth.write`, `auth.clear`           | session values                                          |
| bridge → server | `account.qr`, `account.state`, `message.received` | events                                                  |

### Media for transcription

`message.received` carries `media: {type, seconds, bytes, mimetype}` for an audio
(voice notes included) or a video; `kind` stays `other`. Nothing is downloaded.
Only for the types the server set with `account.media` does the bridge keep the
message key and media part (no caption or quoted text), in memory, per chat and
message id, for 15 minutes and at most 500 of them; expired ones are dropped on
time. `account.media {account, generation, types, rev}` always needs the choice
revision: an older `rev` changes nothing, the same `rev` with another list is
refused (`stale`), and the same `rev` with the same list answers again. Every
media call is refused without the `generation`.

Sending is in two steps, so the server can check the contact and the chat again
after the download. `media.fetch {account, generation, chat, id, maxBytes}`
fetches that one media itself, only over https from a WhatsApp media host and
with no redirect, decrypts it in memory checking its MAC, refuses more than
`maxBytes` (100 MiB at most), answers `media_expired` when WhatsApp no longer
has it (no re-upload is asked), and holds the bytes in memory for 60 seconds
under a one-time `token`. `media.put {account, generation, token, uploadUrl}`
PUTs it once to the signed https address the server got from its provider;
`media.drop {account, generation, token}` forgets it. The address and the bytes
are never logged or written to disk. At most two transfers run or are held at
once (`busy` otherwise), each within 5 minutes from download to PUT. A stopped
number, another attempt or a type turned off forgets what was kept or held and
cancels transfers in flight; the permission is checked again right before and
after the PUT. The `hello` answer lists
`features: ["media.revision", "media.staged"]`; a bridge without both is never
asked for media, and the server then offers no transcription.

## Run

```sh
bun install
MEXERICA_WHATSAPP_BRIDGE_TOKEN=… bun run start   # at least 32 characters
bun test && bun run typecheck
```

| Variable                          | Default                                   | Meaning                                                        |
| --------------------------------- | ----------------------------------------- | -------------------------------------------------------------- |
| `MEXERICA_WHATSAPP_BRIDGE_TOKEN`  | —                                         | shared secret, same value as the server's                      |
| `MEXERICA_WHATSAPP`               | —                                         | must be `true`, or the bridge exits without listening          |
| `MEXERICA_WHATSAPP_BRIDGE_LISTEN` | `unix:/run/mexerica-whatsapp/bridge.sock` | `unix:/abs/path`, created `0600`; there is no network listener |

The image (`Dockerfile`) runs the bridge as its own process. Share the socket
folder with the server container as a volume; both run as the same user.
