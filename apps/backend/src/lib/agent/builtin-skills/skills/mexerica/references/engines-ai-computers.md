# AI for Bots, Team Default Model, Computers, Mobile & VPS

## How Bots Think and Where They Run
Every Bot needs two things: a **computer** (where it sits and runs) and an **AI** (the model that thinks).

## AI for Bots (`Settings → AI for Bots`)
Connect and manage all AI sources in one screen:
1. **Your existing AI plan (subscriptions):** connect programs such as **Claude Code** (Claude Pro/Max), **Codex** (ChatGPT Plus/Pro/Business), **OpenCode**, **Antigravity**, **Grok**, **DSH**, **Cursor**, or **Hermes** (Windows does not support Cursor/CodeBuddy/MiniMax/Custom). Sign in through your browser; nothing changes in your external account. CLI auto-updates are **on by default** on packaged builds (checks every 6 h, never interrupts active tasks).
2. **Pay-per-use API account:** **38 pre-configured providers** (including Maritaca AI, Fireworks, Kimi, GLM, OpenRouter, Anthropic, OpenAI, Google Gemini, Azure, Amazon Bedrock, DeepSeek, Groq, HuggingFace, Mistral, Together, xAI, MiniMax, Qwen, etc.) plus **Your own address** (`openai-chat` or `anthropic-messages`). Keys are tested (Fetch models / Test key / optional Test tools) and stored **only in your OS keychain**.
   - **Vercel AI Gateway and Vercel Token Pass (Desktop):** one Vercel key serves both. In the model picker, the models included in the Token Pass appear first in a **Vercel Token Pass** group (search "token pass" to find it); the full catalog stays below under **Vercel AI Gateway**. The group only filters what is shown, not what is billed: to never spend paid credits, create the key on Vercel with **Restrict to Token Pass only**. A restricted key is accepted by Test key and only works with the Token Pass models. On by default.
3. **AI built into Desktop (no extra program):** a pay-per-use API account can run Bots directly inside Desktop, with nothing else to install (macOS, Windows, Linux x64/ARM64; **Linux requires glibc ≥ 2.36**). Supports multiple numbered profiles per provider, model visibility filters (hide `:batch`, `:free`, `:tee`), and switching an idle Bot between profiles while preserving conversation history. The person only picks the provider and the model. Available when the server administrator turns it on.
4. **Mexerica AI (managed):** offered only when the server administrator turns it on (currently coming soon on default deployments; default caps 200 req/day and 1M tokens/day per person when enabled).
5. **Switching models per conversation:** choose a Bot's AI and model per conversation, from the Bot's details.
6. **Default model for new Bots (team):** below the connection list in **AI for Bots**, the **Default model for new Bots** block lists "Connection · Model" for each connection, plus **No default**. Only a team administrator can change it; other members see the current value with "Only a team administrator can change this." A new Bot created on the default's connection starts with that model; a Bot created without a chosen connection (CLI/API) goes to the default's connection when the person has access to it. In Desktop, the new Bot screen always sends the connection you pick, so the default applies only when you pick the default's connection. Existing Bots are not changed. Shown in Desktop only (iOS, Android and CLI do not have this screen), and only when the server supports it.
7. **Team fallback:** reordering connections in **AI for Bots** sets the **team fallback chain**.

**What this connection can do (Desktop):** below the checks, the key page shows three lines kept apart: **Connected** (the key was accepted, accepted with limited permissions, refused, or not verified), **Model available** (on the provider's list, not on it, retired, or not verified) and **Tools** (confirmed only after **Test tools** passes for that exact model; otherwise not verified or not available). Listing models or getting a text answer never counts as tools. Fetch models, Test key and saving only read the provider's lists and never generate paid content; **Test tools** is optional, asks first and may be charged by the provider.
   - **OpenAI keys with limited permissions:** a restricted OpenAI key that cannot list models is shown as accepted with limits, not as a wrong key. Type the model name your key allows; it stays "not verified" until a test proves it. If **Test tools** is refused because the key's permissions do not allow that model, the key stays accepted and Tools says **Limited**: allow the model in the key's settings on OpenAI and test again.
   - **Known OpenAI limits on this connection:** models OpenAI retired (`gpt-5` and `gpt-5-mini`, since December 11, 2026) are not offered, saved or tested. GPT Astra 6.3, Astra 6.2, Sol 6.2, Sol 6.1 and Terra 6.1 answer text on this connection but call tools only through another OpenAI API, so Tools says **Not available** and Test tools stays off. GPT Sol 6 and Luna use tools here only with reasoning turned off. Other providers keep "not verified" until tested.
   - A subscription sign-in (Codex, Claude Code) is an account, not an API key: key checks say nothing about its models or tools.

**Key from the wrong company:** if you paste a key that clearly belongs to another company (for example an Anthropic key in the OpenAI field), Desktop says which company it looks like and keeps **Connect** (or **Sign in**) off until you paste the right key or pick that company's provider. The key is never sent, and the warning never shows any part of it. Gateways such as OpenRouter, **Your own address**, and keys in a format Desktop does not recognize are never blocked. This works in **AI for Bots** and in the API key sign-in for Claude Code and Codex.

**Conversation usage (Desktop):** after a reply, the small ring at the right of the message box shows how much of the conversation space is used. Click it, or focus it and press Enter (touch works too), to open the detail; Esc closes it. It shows the share used, how much is left, **Total used**, and, only when the AI provider reports them, **Read for the first time** (new text the AI read in the last reply), **Reread from the conversation** (earlier text it read again at a lower cost), **Saved for the next reply** (text kept to be reused in the next reply) and **Written in the last reply** (what the AI wrote). When the provider reports only some of these, a short note says it does not report the others; a provider or an older server that reports none shows only the total. Desktop only for now (iOS, Android and CLI do not show the ring).

## Computers (`Settings → Computers & AI`)

### Moving a Conversation With Its Files (Desktop)
- A conversation without a project can move to another computer together with its own files (the files the Bot created or received in that conversation, up to **500 files** and **200 MB**, with each file up to **25 MB**). A conversation in a project keeps moving its project folder as before.
- Before moving, Desktop asks for confirmation and says how many files and how much space go along ("2 files (3.4 MB) from this conversation go along."); the button reads **Move with files**. If the files do not go along because the setting is off, a file is over the limit (500 files or 200 MB, or 25 MB per file), the destination computer needs an updated Mexerica app, or the files cannot be read there, the button reads **Move without files** and a message says the files do not go along.
- **Setting:** in **Settings → Computers & AI → This computer**, **Bring the conversation's files when moving** is on by default. Turn it off to always move only the conversation; a message before moving says the files do not go along when the conversation has files.
- After the conversation moves, its files finish moving in the background. When it ends, one message says the files reached the other computer, or that some did not (with **Try again**), or that they did not go along (with **Try again** when it can be retried). The conversation never moves back automatically: it already moved, but its files did not go along.

### This Computer (`Settings → This computer`)
- Rename your machine and inspect live Bot activity.
- Under `⋯ → Settings…`:
  - **Open at login** and **Install updates automatically** (CLI host checks every 15 min).
  - **Low-memory protection (on by default):** >**80%** stops idle AIs (they resume on the next message), >**90%** stops the processes they started (optional toggle to stop Docker containers too), >**95%** restarts all AIs on this computer (interrupts active turns).
  - **Hold new sessions threshold (on, default 90%):** adjustable 70%–95% (warns at 75%).
  - **Standing computer permissions:** *See the screen*, *Open and use apps*, *Use the terminal*. A new install of Mexerica Desktop on your own computer starts with all three **on**; a team computer (Box), the CLI host, and a computer that already had these switches saved keep what they had (off unless someone turned them on). Turn any of them off at any time.
  - **How free your bots are here** (only on the computer itself, only for your own computer, not a Box):
    - *Keep bots out of browsers* (off by default): when off, bots can read and type in web browsers on your computer. Password, verification-code and card fields stay locked either way, and bots never control Mexerica's own windows.
    - *Ask before each app* (off by default): when off, **your own** bots, in a chat you are in, use apps without an approval card per app. Guests, other people's bots, and automatic tasks (triggers, automations, delegations) still get the card every time.
    - *Resume from your phone* (on by default): after you pause the bots on this computer, you, as its owner, can resume them from your phone as well as from the computer. A teammate who manages the computer can pause, never resume. Needs a phone app that offers Resume; until then, resume on the computer.
    - These defaults are for a new install. A computer that already had Mexerica Desktop, and an older Desktop that does not send these switches, keep the previous, stricter behavior (browsers refused, a card per app, resume only on the computer) until you change them here.
  - **Sleep prevention (macOS only):** Off, While local tasks are running, or While signed in (+ only on power / keep screen on).
  - **Open terminal links in the conversation (Linux and macOS, on by default):** when a command in a local terminal opens a web page, like a sign-in page, it opens as a tab in that conversation's browser instead of your computer's default browser. Turn it off in Computer settings; terminals you open after changing it use the new setting. A `BROWSER` you set yourself is left alone.
  - **Workspace folder** and **Local ports** (refreshes every 10 s, shows PID and allows stopping allowed processes).

### Watching a Computer's Screen Live
- In Mexerica Desktop, a Mac or Linux computer's screen (including Boxes) can arrive over a faster direct connection when the server is set up for it; if that connection can't be made, the app quietly keeps the usual one. Nothing to turn on, and taking or handing back control works the same way.
- Watching from iPhone or Android, and the screen of a Windows computer, keep the usual connection for now. A Mac may ask once to allow incoming network connections.

### Device Apps (`Settings → Device apps`, macOS 14+ & iOS)
When the server administrator turns it on, grants private Bots controlled per-Bot access to native OS apps:
- **Calendar** (macOS, iOS): None / Read / Read & write (updating or deleting events **always** shows an approval card).
- **Reminders** (macOS, iOS): None / Read / Read & write (updating or deleting **always** shows an approval card).
- **Contacts** (macOS, iOS): None / Read only.
- **Notes** (macOS only): None / Read / Read & write (`search`, `read`, `create` — cannot edit or delete).
- **Location** (iOS only): None / Read (**always** asks approval; response sealed).
- Messages, Mail, Home, Alarms, Finder, and Shortcuts are **not** available. Approval cards expire in **2 min** and can only be answered by the authenticated human owner.

### Connecting Another Computer or Phone (Mac, Windows, Linux, iOS, Android)
- **Another computer (Mac, Windows, Linux):** simply **download Mexerica Desktop** on that computer and **sign in with the same account** (Google, Apple, or e-mail). It connects automatically to your teams and appears under **Settings → Computers & AI** so Bots can run on it too.
- **Phone (iPhone, iPad, Android):** simply **download the mobile app and sign in with the same account**. Your Berga, Bots, Inbox, and computers appear immediately. Phones manage and approve work — Bots do not run on phones.

### Connecting a Private Linux Server / VPS (24/7)
- **Coming soon:** in current Desktop builds, the **"Your own computer"** option (SSH / one-time join command) and running the built-in AI on a VPS are marked **Coming soon** until the official CLI installer is published. Check the live server flags before promising it.
- **When it is turned on:** go to **Settings → Computers & AI → Add computer → Your own computer** and connect via your local SSH (if the `mexerica` CLI is installed) or run the one-time join command (`mexerica agent --join -`, valid once for 1 h in UI) on a Linux x64/ARM64 server with glibc ≥ 2.36, Node 22+, and an unlocked Secret Service session. Then approve the server's fingerprint in **Settings → Vault** and share with it the Vault item the setup asks for.
- **Immediate alternative while VPS pairing is disabled:** install **Mexerica Desktop** on a second always-on Mac/Windows/Linux computer and sign in with the same account, or use a **Rented Box** if available on your server.

### Rented Computers (Boxes / instabox)
Available when connected to `https://api.mexerica.app` and enabled on the server (or using the team's own instabox account).
- Pre-installed with Claude Code, Codex, OpenCode, Pi, Grok, and `agent-browser` (Xvnc/XFCE/Chromium). Starts with `vault: false`.
- **Plans:** **Starter** 4 vCPU, **Pro** 12 vCPU, **Scale** 24 vCPU. Mexerica is not selling plans yet, so never quote a price for them. Only **running** Boxes consume vCPU; paused Boxes do not. Access can be Private, Everyone, or Shared with specific members. Everyone a Box is shared with in its team can open its screen, not only those who manage it.
