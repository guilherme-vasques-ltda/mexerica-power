# Voice, Live Calls, TTS, Dictation & Mamute Transcription

Open **Settings → Voice** (availability of BYOK voice features depends on server flags such as `MEXERICA_VOICE`, `MEXERICA_VOICE_REALTIME`, `MEXERICA_VOICE_TTS`, `MEXERICA_VOICE_STT`, and `MEXERICA_TRANSCRIPTION`).

## Dictation (Speech-to-Text in the Composer)
- **Standard dictation (`Cmd+Shift+U` / `Ctrl+Shift+U`):** uses server OpenAI `whisper-1` when configured. Limits: up to **10 minutes** per recording and **25 MiB** audio size.
- **BYOK dictation (own API key):**
  - **OpenAI:** `gpt-transcribe` (max 25 MiB)
  - **Google:** `gemini-3.5-transcribe` (max **14 MiB** base64)
  - **Grok (xAI):** `grok-voice-transcribe-2.0` (max 25 MiB)
  - Note: Deepgram is **not** used in Voice/Dictation (it is used only for Recall.ai meeting bots).

## Bot Voice / Read Aloud (Text-to-Speech)
- **Device voice (OS):** free, built-in `window.speechSynthesis`, runs locally.
- **BYOK TTS (up to 4,000 chars / 32 MiB per request):**
  - **Google:** `gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts` (30 voices)
  - **Grok (xAI):** 28 voices
  - **ElevenLabs:** `eleven_v4_turbo` / `eleven_v4`
  - **OpenAI TTS (`gpt-4o-mini-tts`):** currently **disabled** in Mexerica.

## Live Voice Calls & Berga by Voice
- **Live calls (BYOK relay):** real-time voice conversations over **OpenAI** (`gpt-live-1.2` default) or **Google** (`gemini-live-1` default; requires accepting Gemini terms and disconnects after ~10 min). Costs more than text.
- **Limits:** requires **HTTPS** (or loopback), default **30 min** max duration (1–120 min), **60 s** silence timeout, 1 live call per person (20 per server).
- **Berga by voice:** lets you check status (read-only overview, omitting sensitive IDs/titles) and, on by default (an operator can turn it off with `MEXERICA_VOICE_BERGA_ACTS=false` or narrow it to listed people), act by voice inside **Before you drive** (iPhone, Settings → Voice): a permission the person gives before the call for 15/30/60 min and one call, naming up to 12 of their Bots, with a recent sign-in. In that call the Berga can forward one short request to one of those Bots, and that Bot can create one simple event on the person's own Google calendar; each is read aloud and needs a spoken yes (3 per call). Messages, deleting, inviting and anything sensitive stay in the app.

## Audio Tools for Bots (ElevenLabs BYOK)
When enabled, Bots can generate speech (up to 2,500 chars), sound effects (up to 450 chars, 0.5–30 s), and clean audio (up to 25 MiB) using the creator's ElevenLabs key. Cap: **20 calls per Bot per day** (up to 200 Bots).

## Voice Use and Cost (Estimate)
- **What it shows:** Settings > Voice shows, for the current month, how much each block used with **your own keys** (minutes dictated, characters read aloud, minutes of live calls, minutes transcribed, audio tool uses) and an **approximate** cost (marked "≈") at the providers' public list prices, with the date those prices were checked. The provider's invoice is the one that counts: providers bill by their own rules. A use without a published price per unit (OpenAI and Gemini reading aloud, audio tool calls) shows "No estimate". A Bot's own use shows in that Bot's settings, to its creator only. A calculator works out "if I use X a month, it comes to ≈ Y" on the computer, from the same prices.
- **Monthly cap (optional, off by default):** you may pick a monthly cap. From 80% of it the screen warns; once reached, reading aloud, dictation with your key, voice previews and new live calls stop until next month. Audio tools for Bots and audio/video transcription are **not** stopped; they only count toward the estimate. Use on the server's own (team) plan is not counted here.
- **Gated by** `MEXERICA_VOICE_COST` (on by default); older servers show no cost.

## Mamute Audio & Video Transcription and Translation
- **What it is and what it's for:** async cloud transcription and translation service (**Mamute Cloud**, `api.mamutecloud.com`) for turning long audio or video recordings (meetings, interviews, voice memos, classes) into clean text and translated transcripts (1–10 target languages) inside Mexerica.
- **How it works:** uploads audio/video via signed upload URLs and returns transcripts asynchronously.
- **Limits & retention:** default max **60 minutes** (server-configurable 1–360 min), **100 MiB** (1–2,048 MiB), up to **200,000 chars** transcript / **500,000 chars** translation. Uploaded files are retained on Mamute for **7 days**. Controlled by `MEXERICA_TRANSCRIPTION` and `MEXERICA_TRANSLATION`.
