# Mexerica Overview, Profile, Appearance, Sync, Updates & Help

## What Mexerica is
Mexerica is an open-source workspace where a team works with persistent AI **Agents** and one-off **Jobs** in shared or private chats, coordinated by **Berga** (the team's CEO/coordinator). It runs across Desktop (macOS, Windows, Linux), Mobile (iOS, Android), Chrome extension, and CLI (`mexerica`), against Mexerica Cloud or a self-hosted server.

- **Teams / Workspaces:** Everything — Agents, Berga chat, Jobs, Projects, Connectors, Skills, Memories, Computers, and personal areas — is isolated per team. Switch teams from the team switcher at the top of the sidebar.
- **Getting the apps:** Download Desktop, iOS, or Android and sign in with the **same account** (Google, Apple, or e-mail code). The new device joins your existing teams and syncs automatically.

## Settings navigation

On Desktop, search Settings with words in either order or type just the start of each word. For example, “dev sign” finds **Signed-in devices** and “conect dispo” finds **Dispositivos conectados** in Brazilian Portuguese. Press Enter to open the first result. The search covers setting names and terms, and leaves personal content out.
On iPhone, open **You → Settings**. **You** also holds the account, workspace switcher, **Shortcuts** and, when available, **Skill packs**. For the full list of tabs and gestures, see `client-surfaces.md`.

Desktop groups settings by what they are for. A page opens its options, and some options open a screen of their own, with the page's name at the top to go back.
- **You:** Account, Appearance, Notices and focus (when the server offers it), Privacy and security (Security, Signed-in devices, Privacy, Connected apps).
- **Your Agents:** Agents (Agent settings, Memories and instructions, Action approval, Agent reactions; more options: Automatic approvals and Hidden order check), AI and voice (AI for Agents, Voice, Web research, Image creation), Keys and passwords (Vault and the key of every service in one list), Computers (This computer, Device apps, Skyberga, and the team's computers).
- **Team**, with the team's name: People (name and icon, chat options, Members), Plan and usage (Billing, Files and storage).
- **Help**, and **Advanced** in the Complete mode (Sync my setup, Webhooks, Audit log, and server administration for server operators).

**Mexerica Cloud in Desktop Billing:** members can see the team plan and who can buy; only administrators can act on an offer. The section appears only when the server returns a visible customer answer, so older servers can omit it. Purchase, resume and payment status follow GET from the server: returning from the payment page does not mean payment succeeded. A delivered computer opens only when its `deviceId` is in the current person's `computers` list. iOS, Android, CLI and the extension do not have this purchase UI yet.

**Simple and Complete (Desktop, iPhone and Android):** the switch is at the foot of the Settings list and is saved on that device. **Simple**, the default, shows what most people use; each page has **Show more options** for the rest. **Complete** shows everything. Nothing changes place between the two, and the search finds every setting in both. If someone cannot find an option, suggest the search first, then **Complete**.

**No longer in the Settings list (Desktop):** the Team Wiki and My pages (open them from Drive), Projects (sidebar), Skills (Plugins → Skills) and Archived (the box icon above the **Conversations** and **Jobs** lists, once something is archived). The Settings search still opens them. An older Desktop app keeps the previous groups.

**Profile menu (Desktop):** your picture at the bottom of the sidebar opens **Settings**, **Appearance** (Light, Dark or System, right there), **Usage** (**Plan and usage**, **Stats**, **Agent resource use**), **Help** (**Help and support**, **What's new**, **Check for updates**), **Add account** and **Log out**. With more than one team, **Your teams** comes first: click a team to switch to it. With more than one account signed in, **Switch account** lists them, with **Log out of all accounts**.

## Profile
In **Settings → Account** (**Profile** on phones and older Desktop apps), edit your avatar (upload & crop or remove), display name (up to 100 chars), and username (1–40 chars: letters, numbers, `_`, `-`). Your sign-in e-mail is read-only. **Log out** signs out only this computer.

## Appearance, Style, Theme, Language & App Icons
In **Settings → Appearance**:
- **Style:** **Mexerica** (Light = warm Mexerica light; Dark = Slate / Ardósia) or **Classic** (Light = Porcelain; Dark = Graphite).
- **Theme:** **System**, **Light**, or **Dark**.
- **Time format (computer, iPhone and Android):** in Settings → Appearance, choose **System**, **12-hour**, or **24-hour**. Each option shows an example of 2:30 PM as it will look on this device. **System** is the default and follows the device's clock setting when available, or the device's regional setting otherwise, even if the app uses another language. The choice is saved on this device and applies right away; on the computer it applies to every open window. In **Snooze until** on the computer, you pick the hour and the minute separately, so any minute works (for example 2:37 PM); the hour list follows this choice. Changing this choice does not change the time zone, saved times, when a snoozed item returns, or when a routine runs. If the computer cannot save the choice, a message says so and the previous choice stays.
- **Language:** 21 supported languages (`en`, `pt-BR`, `pt-PT`, `es`, `es-AR`, `fr`, `it`, `de`, `pl`, `ru`, `uk`, `hi`, `bn`, `ur` [RTL], `gn`, `id`, `ja`, `ko`, `th`, `zh-CN`, `zh-TW`), saved locally and to your account. You can also switch language on the sign-in screen before logging in.
- **App icon:** 20 selectable icons (shown while the app is open; the OS shows the default icon when closed).
- **Notices and focus** (anchored in Appearance when Berga is active): configure Berga notice sources (Calendar, E-mail, Git — all off by default), Focus mode, Daily summary (on by default, no AI), and Quiet hours (default 22:00–08:00, `America/Sao_Paulo`).
- **Agent reactions and emoji** (on by default; the server can turn it off): per-person toggle (on by default) for Agent emoji reactions; human reactions are always on.
- **Swipe actions (iPhone and Android):** local to each phone, in **Settings → Conversations** on the phone app. Choose what **Swipe right** and **Swipe left** do on the Conversations list — **Pin**, **Archive**, or **None** — and turn on **Full swipe** to act without tapping the button. By default, the start edge pins and the end edge archives, with full swipe off. Archiving an Agent still asks for confirmation first.

## Team response style
On Desktop, **Settings → Memories and instructions → Team → Team instructions** starts with a **Response style** card: a short, editable text that sets the base tone of every reply in the team. It starts filled with a default (short, factual answers, short sentences, no exclamation marks, no invented data) and shows **Using the default** until someone edits it; **Edited** afterwards. Up to 1,200 characters. **Restore default** brings the default back. Administrators and editors can edit it; everyone else sees it read-only. Team and personal instructions win over it on tone and format. A change reaches an open conversation on its next message, without restarting it. If the server is older and does not offer it, the card does not appear.

## Personal instructions
On Desktop, go to **Settings → Memories and instructions → Personal → Personal instructions** to write standing guidance that applies only to **your** Agents and jobs in the current team. Other team members do not see it.
- **Limits:** up to 20 snippets per scope, 120 chars title, 8,000 chars per snippet, 24,000 chars total per scope. Each snippet can be toggled on or off individually.
- **Keys and tokens are refused:** team instructions, personal instructions and an Agent's standing instructions are not saved when they contain an API key or token. Keep it in the **Vault** or connect the service instead. If `~/.claude/CLAUDE.md` contains one, **Sync my setup** stops with the same message until it is removed.

## Sync my setup
In **Settings → Sync my setup**, mirror local skill folders (e.g. `~/.claude/skills`, quick add for `~/.codex/skills`, or any custom folder) and `~/.claude/CLAUDE.md` read-only into your personal Skills and Personal instructions for this team.
- Toggle **Keep in sync while open** or click **Sync now**.
- Skills over **4 MB** are skipped; each AI loads a limited number of files and MB of personal skills, so smaller skills sync first. When two folders share a skill name, the first folder wins. Editing a synced skill inside the app will be overwritten on the next sync.
- Skills with symlinks pointing outside their folder stay blocked until you review and allow them manually.

## App updates & Help
- **Profile picture → Help → Check for updates:** opens the updates window and checks for a new version. **Restart now** asks for confirmation because it interrupts running local jobs. **Install updates automatically** restarts only after **10 minutes** of keyboard/mouse inactivity with **zero** jobs running on this computer. It also waits while a meeting is being recorded, transcribed or saved, and for up to **7 days** while the recording bar still keeps the audio or text of a meeting. The update goes on by itself after that. **Restart now** does not wait, so finish the recording first. AI CLI programs update in **AI for Agents**. With your own server the app does not look for updates: the window says so and offers **Download installer**, which opens the Mexerica site.
- **Settings → Help:** keyboard shortcuts (`Cmd+/` on Mac or `Ctrl+/` on Windows and Linux), **What's new**, and an **Update** button when ready. **What's new** opens a window with one page per version, each change marked New, Improved or Fixed; **See the full notes** opens the page on the documentation site. On Mac it is also in the **Help** menu of the menu bar. After an update the window opens by itself once, with every version the account skipped on this computer, when the app is in front and nothing is in progress (an Agent replying, text not sent, another window open). It works without internet, never opens for an account new to this computer, and does not hold an automatic update: if the app restarts before the person closes it, it opens again. In **Keyboard shortcuts**, search by action (for example, “queue”) or keys (for example, “Command+Return” on Mac or “Ctrl+Enter” on Windows and Linux). The sheet shows the shortcuts that match your current settings. Clear the search to see all of them again.
