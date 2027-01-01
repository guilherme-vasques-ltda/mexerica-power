# WhatsApp, Recall.ai Meeting Bots & Other Channels

## WhatsApp per Agent
The **wacli** tool on the Plugins page is a different thing: you run it yourself and Mexerica connects no Agent to it, though an Agent running on the same computer can reach it once your phone is linked.

Installed from **Plugins → WhatsApp** (`whatsapp-bridge`), which runs as a separate GPL-3.0 process using **Baileys** (WhatsApp Web protocol).
- **Important warning:** this is **not** an official Meta/WhatsApp Business API integration. Mexerica shows a mandatory risk notice recommending a **dedicated phone number** for your Agent.
- **Two run modes:**
  - **Server mode:** bridge talks to the backend over a local Unix socket; session is encrypted in MongoDB with AES-256-GCM.
  - **Host mode (on the Agent's computer):** Desktop or CLI runs the bridge locally over stdio; session and inbox stay local and sealed on that computer, sending the server HMAC chat keys and, for media, its kind, length and size. Received files go to the Agent's storage when storage is on. On Desktop, WhatsApp is updated from **Plugins → Updates**; a computer that runs the CLI updates it by itself, from the signed release, the next time WhatsApp connects, unless automatic updates are off on that computer.
- **Pairing:** QR code or pairing code.
- **Cautious defaults per Agent (**Agent settings → Connections → WhatsApp**):**
  - Wake mode: **`on-demand`** (options: `on-demand`, `each-message`, or `interval` 15–1,440 min, default 60).
  - Power: **`view`** (read-only; options: `view`, `reply-direct`, `reply-groups`).
  - Send mode: **`ask`** or **`auto`**. For a marked contact, allow replies first. With **Ask before sending**, open **WhatsApp → Conversations** on an updated Desktop as the Agent’s owner. Choose the conversation, check the account, recipient and reference message, then edit the draft and choose **Send** or **Discard**. The destination stays fixed. Load older messages if needed. Sending requires an identifiable recipient and an available reference.
  - A draft expires after 24 hours. A new message or a change in permissions requires **Review again** before **Send**. After relinking a number, request a new draft. If delivery is unconfirmed, check WhatsApp before doing anything else. The app does not automatically retry.
  - For groups, match the **Group #** code in the conversation and the draft. It identifies the chat, not the person who wrote a message. Do not send if you cannot recognize the group. If an older message is quoted, check both the quote and the latest message before sending. Reviewing does not change the quote.
  - In host mode, an updated WhatsApp component keeps the original draft sealed on the Agent’s computer. Reconnect that computer to recover it after a server restart, within the original 24 hours. With an older component, text stays in temporary server memory and may disappear after a restart or when another process handles the request. Ask for a new draft if needed. Unsent edits stay only in the open review.
  - In automatic mode, group replies with detected secrets, Brazilian tax IDs, card numbers or Pix keys require review. Detection can miss sensitive data. Keep **Ask before sending** on for private information.
  - Inbox retention: **7, 30 (default), or 90 days**. Recent history import is only readable by the Agent if explicitly enabled. In host mode, no message is deleted for its age until the owner picks one of the three on iPhone or Android; a deleted conversation and messages past the retention are deleted on the Agent's computer too, once it is on and its WhatsApp component is up to date.
  - Audio/video transcription: saved sealed directly onto the incoming message. In host mode the text stays on the Agent's computer and shows while that computer is on; if it is off for over an hour after the audio arrives, the transcription ends as failed.
  - Sending files (host mode): in its own conversation with you, the Agent can send a photo, video, audio or document kept in its **Files** to a marked contact, in automatic mode only. File proposals are unavailable. A group caption flagged for review blocks the file. Server mode and replies the Agent starts on its own when a message wakes it stay text only.
- **Built-in send rate limits:** wait **20 s** after the contact's last message (0–600 s), max **3 replies/min** (1–20), **30 s** gap per contact (0–3,600 s), **10 s** gap across all chats (0–600 s).

## Meeting Bots (Recall.ai)
Configured by a team Admin under **Settings → Keys and passwords → Show more options → Meeting bots** (BYOK Recall.ai key — does not consume workspace tool credits or require Recall dashboard webhooks).
- **Regions:** `us-west-2` (default), `us-east-1`, `eu-central-1`, `ap-northeast-1`.
- **Real-time transcription:** **Deepgram (`nova-3`)** with `multi` language (covers 9 of 10 app languages; Traditional Chinese `zh-TW` requires setting `zh-TW` explicitly) or `recallai`. Optional separate speaker streams.
- **Default limits:** waiting room timeout **5 min**, empty call timeout **5 min**, max meeting duration **2 hours**, **1 concurrent meeting bot per team**, up to **20 meeting bots per team per 24 h**.
- **Reading your meetings from another AI app:** an AI app connected to Mexerica with **your own key** can list your meeting bots, see a meeting's speakers and read its transcript page by page (read only). It sees only meetings you started in that team; keys of an Agent or of a job cannot read them. Transcripts are kept for **90 days**.
- **Joining a meeting via Berga:** Berga checks the Agent's `meetingJoin` status and points you to the Agent's direct chat so you approve the meeting card yourself — Berga does not delegate joining directly.

## Pausing an Agent in a Mexerica channel

In a Desktop channel, whoever looks after the channel can choose the Agent under **In this channel**, then **Pause in this channel**. Other channel members see the pause by that Agent. If the Agent leads the channel, the conversation header also shows the pause. New requests, calls and reminders for this Agent in this channel stay in the conversation. A mention keeps the pause in place. Already started work can finish and other conversations keep running.

To resume, choose **Review messages** for the paused Agent. Check the latest messages and replies directed to the Agent since the pause, then choose **Resume in this channel**. The app may ask for a fresh review if the channel changed. Resuming accepts new requests only. Ask again in a new message if you want the Agent to work on an older request. Administrators of self-hosted installations can turn off new channel pauses. Existing pauses can still be reviewed and resumed.

## Other Channels
- **Team channels & GitHub:** connect GitHub repositories, collaborate with teammates and Agents in shared channels, and mention `@` participants.
- **Copy a document from a chat (Desktop):** This needs an updated Desktop app. In an older one, use **Download** and attach the saved file. Choose **Copy file** on an available document, wait for **Copied**, then paste the file into a folder or a message draft in a compatible app. The message stays in the draft until the person sends it. Paste within 1 hour, or copy the file again. If **Copy file** is missing or the app refuses the pasted file, use **Download** and attach the saved file. Pictures also have their own **Copy image** action.
- **Messaging bridges in backend:** Slack, Discord, Telegram, and Lark/Feishu integrations live under **Connectors**.
- **X (`@mexericabot`):** handled via the Chrome extension on `x.com`/`twitter.com`; Agents draft replies and **you always publish them manually**.

## Schedule a question in a channel

On Desktop, in an internal channel, open **Scheduled questions**, choose the Agent, enter the question, check the date, time and zone, then choose **Schedule question**. The list shows your own requests. Open it again to cancel before delivery starts.

Mexerica checks the channel’s membership and sharing, the selected Agent and its pause at delivery. Schedule again if the channel audience changes or the Agent is paused and resumes before delivery. If the channel or Agent is no longer available, the list shows why the question was held. After an interruption, Mexerica has up to an hour to post it. A posted question is not proof that the Agent has answered. The request waits for a busy Agent to finish its current work.

This is a one-time text request. The controls are available on Desktop with an updated server. A self-hosted administrator can turn scheduling off.
