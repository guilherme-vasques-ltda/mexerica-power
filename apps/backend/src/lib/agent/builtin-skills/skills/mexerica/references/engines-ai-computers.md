# AI for Bots, Mexerica Engine, Computers, Runtimes, Mobile & VPS

## How Bots Think and Where They Run
Every Bot needs two things: a **computer** (where it sits and runs) and an **AI** (the model that thinks).

## AI for Bots (`Settings → AI for Bots`)
Connect and manage all AI sources in one screen:
1. **Your existing AI plan (subscriptions):** connect programs such as **Claude Code** (Claude Pro/Max), **Codex** (ChatGPT Plus/Pro/Business), **OpenCode**, **Antigravity**, **Grok**, **DSH**, **Cursor**, or **Hermes** (Windows does not support Cursor/CodeBuddy/MiniMax/Custom). Sign in through your browser; nothing changes in your external account. CLI auto-updates are **on by default** on packaged builds (checks every 6 h, never interrupts active tasks).
2. **Pay-per-use API account:** **38 pre-configured providers** (including Maritaca AI, Fireworks, Kimi, GLM, OpenRouter, Anthropic, OpenAI, Google Gemini, Azure, Amazon Bedrock, DeepSeek, Groq, HuggingFace, Mistral, Together, xAI, MiniMax, Qwen, etc.) plus **Your own address** (`openai-chat` or `anthropic-messages`). Keys are tested (Fetch models / Test key / optional Test tools) and stored **only in your OS keychain**.
3. **Mexerica Engine (embedded runtime):** runs directly inside Desktop with no external CLI required (macOS, Windows, Linux x64/ARM64; **Linux requires glibc ≥ 2.36**; verified by SHA-256). Supports multiple numbered profiles per provider, model visibility filters (hide `:batch`, `:free`, `:tee`), and switching an idle Bot between profiles while preserving conversation history. Requires the server to enable `MEXERICA_ENGINE_ENABLED`.
4. **Mexerica AI (managed):** offered only when the server enables `MEXERICA_AI_GATEWAY` (currently coming soon on default deployments; default caps 200 req/day and 1M tokens/day per person when enabled).
5. **Switching models & team fallback:** choose a Bot's runtime and model per conversation (there is **no** team-wide default model setting). Reordering connections in **AI for Bots** sets the **team fallback chain**.

## Computers & Runtimes (`Settings → Computers`)

### This Computer (`Settings → This computer`)
- Rename your machine and inspect live Bot activity.
- Under `⋯ → Settings…`:
  - **Open at login** and **Install updates automatically** (CLI host checks every 15 min).
  - **Low-memory protection (on by default):** >**80%** stops idle runtimes, >**90%** stops child processes (optional toggle to stop Docker containers too), >**95%** restarts all runtimes.
  - **Hold new sessions threshold (on, default 90%):** adjustable 70%–95% (warns at 75%).
  - **Standing computer permissions (all OFF by default):** *See the screen*, *Open and use apps*, *Use the terminal*.
  - **Sleep prevention (macOS only):** Off, While local tasks are running, or While signed in (+ only on power / keep screen on).
  - **Workspace folder** and **Local ports** (refreshes every 10 s, shows PID and allows stopping allowed processes).

### Watching a Computer's Screen Live
- In Mexerica Desktop, a Linux computer's screen (including Boxes) can arrive over a faster direct connection when the server is set up for it; if that connection can't be made, the app quietly keeps the usual one. Nothing to turn on, and taking or handing back control works the same way.
- iPhone, Android, Mac and Windows computers keep the usual connection for now.
- A computer's owner can turn the faster connection off on that computer by starting it with `MEXERICA_DESKTOP_WEBRTC=0`.

### Device Apps (`Settings → Device apps`, macOS 14+ & iOS)
When enabled on the server (`MEXERICA_DEVICE_APPS`), grants private Bots controlled per-Bot access to native OS apps:
- **Calendar** (macOS, iOS): None / Read / Read & write (updating or deleting events **always** shows an approval card).
- **Reminders** (macOS, iOS): None / Read / Read & write (updating or deleting **always** shows an approval card).
- **Contacts** (macOS, iOS): None / Read only.
- **Notes** (macOS only): None / Read / Read & write (`search`, `read`, `create` — cannot edit or delete).
- **Location** (iOS only): None / Read (**always** asks approval; response sealed).
- Messages, Mail, Home, Alarms, Finder, and Shortcuts are **not** available. Approval cards expire in **2 min** and can only be answered by the authenticated human owner.

### Connecting Another Computer or Phone (Mac, Windows, Linux, iOS, Android)
- **Another computer (Mac, Windows, Linux):** simply **download Mexerica Desktop** on that computer and **sign in with the same account** (Google, Apple, or e-mail). It connects automatically to your teams and appears under **Computers & runtimes** so Bots can run on it too.
- **Phone (iPhone, iPad, Android):** simply **download the mobile app and sign in with the same account**. Your Berga, Bots, Inbox, and computers appear immediately. Phones manage and approve work — they do not run as Bot runtimes.

### Connecting a Private Linux Server / VPS (24/7)
- **Check live server/build availability first:** in current Desktop builds, the **"Your own computer"** dialog (SSH / one-time join command) and VPS embedded Engine are gated by `ADD_COMPUTER_ENABLED` and `MEXERICA_ENGINE_VPS_ENABLED` (currently marked **Coming soon** in default builds until the official CLI installer is published).
- **When enabled on a build/server:** go to **Settings → Computers & runtimes → Add computer → Your own computer** and connect via your local SSH (if `mexerica` CLI is installed) or run the one-time join command (`mexerica agent --join -`, valid once for 1 h in UI) on a Linux x64/ARM64 server with glibc ≥ 2.36, Node 22+, and an unlocked Secret Service session. Then approve the server's fingerprint in **Settings → Vault** and share the `mexerica-engine` Vault item with it.
- **Immediate alternative while VPS pairing is disabled:** install **Mexerica Desktop** on a second always-on Mac/Windows/Linux computer and sign in with the same account, or use a **Rented Box** if available on your server.

### Rented Computers (Boxes / instabox)
Available when connected to `https://api.mexerica.app` and enabled on the server (or using the team's own instabox account).
- Pre-installed with Claude Code, Codex, OpenCode, Pi, Grok, and `agent-browser` (Xvnc/XFCE/Chromium). Starts with `vault: false`.
- **Plans:** **Starter** 4 vCPU ($20/mo), **Pro** 12 vCPU ($50/mo), **Scale** 24 vCPU ($100/mo). Only **running** Boxes consume vCPU; paused Boxes do not. Access can be Private, Everyone, or Shared with specific members.
