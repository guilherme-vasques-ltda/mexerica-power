# Voice, Live Calls, TTS, Dictation & Audio/Video Transcription

Open **Settings → Voice**. Which voice features appear (dictation with your own key, live calls, read aloud, transcription) depends on what the server administrator turned on; check the live server flags before promising one.

On Desktop, use **Add connection** to manage a service once for all the voice features it supports. A connected service can receive your audio or text and bill you for using it. Choose the tab that matches what you want to do:

- **Reading and dictation:** use the speaker below a reply to hear text the Bot has already written. Use the microphone in the message box to speak instead of typing. You can review the text before you send it.
- **Live voice:** use the phone beside the microphone to talk back and forth with a Bot. The server relays audio between your device and the voice provider in both directions. A live conversation is more natural for follow-up questions and usually costs more than reading a reply.
- **Transcription and translation:** choose which service transcribes recordings. When translation is available, enable it in the Bot’s tools. Send the recording in a conversation and ask, for example, “Transcribe this meeting and translate the summary into Spanish.” Settings does not process files.

If you don't see these tabs, your app or server may still show separate sections for the same features.

### Choose a voice for one Bot or all your Bots

On Desktop, iPhone and Android, look in **Settings → Voice**. You need a server with per-Bot voice settings turned on. Choose a tab, then a Bot you created in this team. Choose **All** to apply the same settings to the Bots shown in this team. This changes only the current tab, not future Bots or anyone else's Bots. Dictation is always your own setting.

On your phone, use **Add connection** to connect a service once. On iPhone, tap a Bot to open its settings. On Android, swipe across the Bot names and select one to edit it on the same screen. Look below the Bots for your account settings. If your server doesn't offer per-Bot voices, you can still use the voice options it supports.

- **Read aloud:** choose the device to keep speech synthesis local, or use a connected service. Pick a model and voice where available. Use the preview to hear a short example in your app language before saving. A provider preview may cost money. Speed, tone and other controls depend on the model.
- **Live voice:** choose the voice you want to talk with and how long the call can stay silent. This is a two-way conversation, usually more expensive than hearing a written reply. Previewing the voice does not start a call or turn on your microphone.
- **Transcription and translation:** let the selected Bots use the tools your server offers. Send files in a conversation, not in Settings.

If some Bots could not be updated, check the results before trying again. **Undo** restores only successful changes that nobody has edited since. If you changed the voice on another device, reload it before saving. A missing connection or unavailable model can stop playback or a call; reconnect the service or choose a different voice.

### Optional backup for reading and dictation

If your server offers a backup, it starts off. In **Reading and dictation**, connect another service, select it as the backup and read the notice before confirming. For reading, you can choose its own model, voice and available controls, then listen to a preview. A preview can cost money and does not enable the backup. Dictation uses your account, regardless of which Bot you select.

The backup service can receive the reply text for reading or your microphone recording and any vocabulary hints for dictation. It may charge your account. The switch is only attempted once, when the server temporarily cannot look up the main service’s address **before sending anything**. It is not a general retry: if a request might have reached the main service, the app stops instead of sending the same content elsewhere. A missing key, refused permission, spending limit or cancellation does not trigger the backup.

Choose **No backup** or **Turn off the backup** to turn it off. Undoing a change does not restore a previous backup unless you confirm it again. Live calls, file transcription and translation do not use this backup. Older apps and servers continue using the main service alone.

## Dictation (Speech-to-Text in the Composer)
- **Standard dictation (`Cmd+Shift+U` / `Ctrl+Shift+U`):** uses the server's OpenAI `gpt-transcribe` when configured, not your personal key. Limits: up to **10 minutes** per recording and **25 MiB** audio size.
- **Dictation with your own key:** in **Settings → Voice → Reading and dictation**, choose who turns your speech into text. The service list shows what is included, what uses your own paid key and what still needs a connection:
  - **OpenAI:** `gpt-transcribe` (max 25 MiB)
  - **Google:** `gemini-3.5-transcribe` (max **14 MiB** base64)
  - **Grok (xAI):** `grok-voice-transcribe-2.0` (max 25 MiB)
  - **Deepgram:** Nova-3 with language detection. Uses the same Deepgram key saved for transcription, so one key serves both; **Add connection** shows it is also used for Dictation. Deepgram keeps the audio only while it transcribes, and Mexerica asks it not to use the audio to improve its service.
  - **ElevenLabs:** Scribe, with the ElevenLabs key saved for voice. ElevenLabs may keep the audio and the text under its own terms.
  - **Muse (Meta):** use an API access key created in Meta's dashboard, not the key included with a Muse Code subscription. Your audio goes to Meta. Under its standard API terms, Meta does not use that content to train its models, but it may retain it as needed under its terms; there is no general deletion deadline. Dictation is off unless the installation operator has confirmed it is authorized to hold and use the keys and enabled it. This is separate from your own decision: before any audio is sent, you must accept the current notice on that server. Previous acceptances do not count. You may withdraw at any time to stop future sends; withdrawal does not delete audio that already reached Meta. The updated dictation needs both an app and a server that support the current notice. Recordings up to **10 minutes**.
  - Every provider used with your own key is billed to your own account with that provider. The server administrator chooses which of these providers are offered; a provider that is not offered is neither shown nor called. When you dictate with your own key, the server sends the recording to the provider. This does not apply to offline dictation on the device.
- **Desktop dictation with Google, Grok, or Muse:** on a current server, the app can suggest spellings and, when the app is set to Portuguese, give the service a Portuguese language hint. This does not force the language, change your service, or summarize what you said. Dictation with no recognized speech does not insert a message. Discarding an in-progress take stops it and ignores a late transcript, but cannot undo an upload already received by the service. Muse accepts recordings of up to 10 minutes in mono WAV (16-bit PCM at 16 or 24 kHz). Grok remains limited to 25 MiB in Mexerica.
- **Dictate in other apps (Desktop, on by default):** press **⌥⇧⌘D** on a Mac or **Ctrl+Alt+Shift+D** on Windows and Linux in any app, speak, and press it again; the text goes to your clipboard, ready to paste. Up to **5 minutes** per dictation; it uses the same transcription as dictation. If the app is in the background, a system notice says it is listening. Change the keys or turn it off in **Settings → Voice → Reading and dictation → Dictate in other apps** (click the shortcut and press the new keys; a shortcut always needs a modifier key). If another app already uses the keys, the switch stays off and says so. It pauses while a meeting is being recorded in Notes. On Linux with Wayland the system may not allow app shortcuts.
- **Dictation keeps going when you switch conversations (Desktop):** a recording stays tied to the conversation where it started. If you open another conversation or tab, it keeps recording and the text goes into the original conversation's draft, never into the one you are looking at. A small floating pill shows the conversation name and elapsed time, with **Go to conversation**, **Stop and save draft**, and **Discard recording**. Only one recording runs at a time: starting another one elsewhere does not replace it.

## Bot Voice / Read Aloud (Text-to-Speech)
- **Device voice (OS):** free, built-in, runs locally.
- **Own-key read aloud (up to 4,000 chars / 32 MiB per request):**
  - **Google:** `gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts` (30 voices)
  - **Grok (xAI):** 28 voices. The service detects the reply's language and can turn written numbers or abbreviations into spoken words. Seeing a voice listed does not guarantee that your key can read with it.
  - **ElevenLabs:** `eleven_v4_turbo` / `eleven_v4`
  - **OpenAI TTS (`gpt-4o-mini-tts`):** currently **disabled** in Mexerica.

- **Per-Bot voice (Bot panel → Voice, for the Bot's maker):** on Desktop, choose **Open Voice**, then select this Bot in Settings → Voice. Save a new primary service before activating a backup. A change during a long reply stops the reading instead of sending the remaining text to another service. On older servers, use “This Bot can speak”, “Which voice” and “Takes calls (costs more)” in the Bot panel. Whoever listens or calls uses their own voice key.

## Live Voice Calls & Berga by Voice
- **Live calls (own key):** real-time voice conversations over **OpenAI** (`gpt-live-1.2` default) or **Google** (`gemini-live-1` default; requires accepting Gemini terms and disconnects after ~10 min). Costs more than text.
- **Requests to a Bot on an OpenAI call:** say the request clearly. If the request is unclear or is not sent, try saying it again or use the chat. A call does not grant permission to take actions or replace approvals required in the app.
- **In the car (Apple CarPlay, iPhone with iOS 26.4+):** pick Berga or a Bot on the car's screen to call it; you hear it on the car's speakers and it hears you through the car's microphone. While the Bot speaks, and for a moment after, the microphone pauses so the car's speakers do not answer for you: wait for it to finish, or hang up on the screen.
- **Allow the microphone before driving:** on your iPhone, open **Account → Settings → Voice**. Under **CarPlay microphone**, tap **Allow microphone access** and confirm in the iPhone prompt. If you previously denied access, tap **Open Settings** and turn on **Microphone** for Mexerica there. No recording starts. The section disappears once access is allowed.
- **Share a CarPlay report:** if a call does not connect or the microphone does not work, park safely before opening **Account → Settings → Voice** on your iPhone. If **Share CarPlay report** appears, tap it and choose where to send it, such as to support. The summary covers only the last call attempt made with the current account and contains no audio, messages or account details. Mexerica does not save the report or send it automatically. If you close the app completely, the report is no longer available.
- **Limits:** requires **HTTPS** (or loopback), default **30 min** max duration (1–120 min), **60 s** silence timeout, 1 live call per person (20 per server).
- **Berga by voice:** lets you check status (read-only overview, omitting sensitive IDs/titles) and, on by default (the server administrator can turn it off or limit it to listed people), act by voice inside **Before you drive** (iPhone, Settings → Voice): a permission the person gives before the call for 15/30/60 min and one call, naming up to 12 of their Bots, with a recent sign-in. In that call the Berga can forward one short request to one of those Bots, and that Bot can create one simple event on the person's own Google calendar; each is read aloud and needs a spoken yes (3 per call). Messages, deleting, inviting and anything sensitive stay in the app.

## Audio Tools for Bots (ElevenLabs, own key)
When enabled, Bots can generate speech (up to 2,500 chars), sound effects (up to 450 chars, 0.5–30 s), and clean audio (up to 25 MiB) using the creator's ElevenLabs key. Cap: **20 calls per Bot per day** (up to 200 Bots).

## Voice Use and Cost (Estimate)
- **What it shows:** Settings > Voice shows, for the current month, how much each block used with **your own keys** (minutes dictated, characters read aloud, minutes of live calls, minutes transcribed, audio tool uses) and an **approximate** cost (marked "≈") at the providers' public list prices. The provider's invoice is the one that counts: providers bill by their own rules. Gemini read-aloud is estimated using the token counts Google reports for each reading, at the list price in effect when it was requested. Older readings without those counts are not priced; a mix can show a partial estimate. OpenAI read-aloud and audio tool calls show "No estimate". A Bot's own use shows in that Bot's settings, to its creator only. The calculator estimates monthly cost where it has a rate by time or character count; it does not guess Gemini tokens from characters.
- **OpenAI call requests:** OpenAI processes the words of a request to a Bot as a separate use of your voice key. This text use is not included in Mexerica's estimate for live call minutes.
- **Monthly cap (optional, off by default):** you may pick a monthly cap. From 80% of it the screen warns; once reached, reading aloud, dictation with your key, voice previews and new live calls stop until next month. Audio tools for Bots and audio/video transcription are **not** stopped; they only count toward the estimate. Use on the server's own (team) plan is not counted here.
- **Availability:** on by default; a server admin can turn it off, and older servers show no cost.

## Audio & Video Transcription and Translation
- **What it is for:** turning long audio or video recordings (meetings, interviews, voice memos, classes, WhatsApp audio) into clean text and translated transcripts (1–10 target languages) inside Mexerica.
- **Who transcribes:** in **Settings → Voice → Transcription and translation**, pick **Mamute** (default; Mamute Cloud, may use the minutes this server includes) or **Deepgram** (uses only your own Deepgram account and key, saved in **Add connection** via **Get a Deepgram key**). Nothing falls back to the other provider: with Deepgram picked and no key saved, nothing is transcribed until you save the key.
- **One switch per source:** **WhatsApp**, **Files in chats**, and **Meetings**. On WhatsApp, Deepgram transcribes only audio and video your Bot keeps in its files. Meeting text comes live from the meeting bot service (see the WhatsApp & meetings doc), so the provider choice does not change it; turning meetings off makes Bots refuse to join meetings for you. Anyone who changes nothing keeps Mamute with every source on.
- **Limits & retention:** default max **60 minutes** (server-configurable 1–360 min), **100 MiB** (1–2,048 MiB), up to **200,000 chars** transcript / **500,000 chars** translation. Mamute keeps audio and text for **7 days**. Transcription and translation are available when the server administrator turns them on.
