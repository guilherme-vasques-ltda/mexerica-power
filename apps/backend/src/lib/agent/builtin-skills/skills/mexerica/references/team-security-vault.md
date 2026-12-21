# Team Settings, Members, Security, Vault, Incognito, Privacy & Audit

## Team Settings (`Settings → General`)
- Edit team icon (preset or uploaded avatar) and name (up to 80 chars, Admin/Editor), and copy the Team ID.
- **Allowed email domains (Admin):** lets anyone with a verified e-mail on your company domain find and join the team (blocks public e-mail providers like `gmail.com`).
- **Google OAuth client (Admin):** optionally bring your own Google Cloud OAuth credentials for Gmail, Drive, and Calendar.
- **Link previews in chat (Admin, on by default):** fetched by the server (never from user devices).
- **Visuals in answers (Admin, on by default):** Bots add diagrams, simple mockups, charts and screenshots to their answers when a picture helps.
- **Danger Zone:**
  - **Leave team:** revokes your access, unshares your shared computers, and transfers team Boxes to the owner.
  - **Delete team (Owner):** cloud Boxes are deleted immediately; WhatsApp history and Mexerica Plugins sign-ins begin immediate removal; remaining team data is kept **30 days** before permanent deletion.
- **AI run records:** the technical log of each Bot run (steps, tool calls and results) is kept for **30 days** on the Mexerica server (a self-hosted server sets its own period) and then deleted; it also goes with the team or the account when they are deleted. Archiving a conversation does not delete it.

## Adding New Members & Roles (`Settings → Members`)
- **How to invite:** Admin opens **Settings → Members → Invite member**, enters the person's e-mail, picks a role (default **Editor**), and sends the invite or copies the **invite link** (valid only for that e-mail address). Private conversations remain private even after someone joins.
- **Roles:**
  - **Viewer:** view team, Boards, dashboards, and accounts; chat with Bots/Tasks; read-only database queries.
  - **Editor:** everything Viewer has + use cloud/K8s/Git credentials, edit Boards/Maps/Screens/dashboards, approve/run DB changes, manage monitors, edit team Skills/Instructions/Memories, create Triggers, rename team/icon.
  - **Administrator:** everything Editor has + connect/remove integrations, invite/change/remove members, manage webhooks, custom MCP servers, AI connections, the team's default model for new Bots, and allowed e-mail domains.

## Data Migration (`Settings → General`)
- **Export ZIP (Admin):** exports settings, knowledge, conversation text, and work items plus a reconnect checklist. **Excludes** credentials, running sessions, and files.
- **Import ZIP:** always creates a **new team**; accounts and computers must be reconnected.

## Authentication & Security (`Settings → Security`)
- **Email OTP:** 6-digit code valid **10 min** (60 s resend, max 5 attempts, 10/day per e-mail, 30/h per IP). Works for both new and existing accounts.
- **Delete account (profile on iPhone and Android):** confirm with `DELETE` plus your password or an e-mail code. Your personal GitHub/Linear sign-ins and your photo are removed right away. After **30 days** the account is disabled and anonymized: its email, name, photo, phone and sign-in methods (password, Apple, Google, company sign-in) are removed for good, and its sign-ins, vault, personal memories and instructions, phones, unfinished sign-ins to other services, the AI run records of your work and Mexerica's own data about you are deleted automatically. Messages the person left in teams that continue stay with the team and show as **Removed person** with a neutral avatar (no name, email or photo), in the app's language. Sign-in requests in the Inbox that the person made or received also stop showing their name. Teams you own alone are deleted too (their data 30 days later); if a team you own has other members, ownership must be transferred first. The rest of the conversations and some integration records are removed in a later step that is still being completed, already without the person's name, email or photo.
- **Google:** new account creation via Google is allowed for `@gmail.com` / `@googlemail.com` addresses; other domains sign in with e-mail OTP first and can link Google in Security.
- **Apple & OIDC:** supported when configured on the server. Linking/unlinking social providers requires a recent sign-in (10 min); e-mail sign-in cannot be removed.
- **2FA (TOTP):** standard 6-digit 30 s authenticator app + **10 single-use recovery codes** shown once (rate limit 10 failures/15 min).
  - At the code step, **Use a recovery code** switches the field to accept one of those saved codes (the screen says so); the option is hidden while 2FA is being turned on, because the codes only exist after setup finishes. A wrong code shows the reason in the app's language and stays on screen until you type again.
  - Turning 2FA on or off, a support reset and each recovery code used send a security e-mail in the language saved on the account (English when none is saved). It says how many recovery codes remain and, if it was not you, points to Settings → Account → Signed-in devices.
- **Passkeys:** up to **10 passkeys** per account in official Desktop builds (registered via `https://web.mexerica.app/passkey` through a local Desktop loopback callback). **Requires 2FA (TOTP) enabled first** — passkeys act as an additional second factor, not standalone passwordless login.

## Signed-in Devices (`Settings → Signed-in devices`)
Lists every device signed in to your account with name, approximate city/country (IP on hover), and last activity. Tokens expire after **14 days idle** or **30 days absolute**. **Sign out** or **Sign out all other devices** revokes sessions and closes tunnels immediately.

## Action approval for new conversations
Choose how new conversations on this device start: **Approve automatically** (Full Access: the Bot acts without asking) or **Ask first** (Auto Mode: the Bot asks before actions that change something). Each conversation can still switch with the toggle in its composer.
- **Where:** on the Desktop in `Settings → Bots → Action approval`; on the iPhone and Android in `Account → Action approval` (tap your avatar, then **Settings** if the account menu appears); in the CLI with `/full-access`, which switches between approving automatically and asking first.
- **If you never chose,** new conversations start in **Approve automatically**, but only on a server that checks destructive commands (below). On a server that does not check them yet, such as an older self-hosted server, they start in **Ask first**. The one-time notice links to **Settings** on the Desktop and **Account** on the iPhone and Android. In the CLI, it tells you to type `/full-access`.
- **Checked again before the first message.** Right before the first message of a conversation that would start with Full Access you never picked, the app asks the server again. If the server no longer checks destructive commands, or does not answer, the conversation starts in **Ask first**. Pressing Stop (or Esc in the CLI) during that moment keeps the message from being sent.
- **A choice you made stays.** Picking a mode in Settings, in the composer of a new conversation on the home screen, or with `/full-access` in the CLI, is kept on that device and always wins over the default. If the app cannot read the saved choice, it asks first.
- **Some conversations never get Full Access,** whatever you pick: Berga, conversations started by a live voice call and conversations a webhook starts for a Bot.
- A new Bot starts in Full Access, as before; change it on the Bot's page.

## Destructive commands always ask, even with Full Access
Some commands can wipe out work in one step: deleting a whole disk, the home folder or a system folder, erasing a drive, overwriting a repository's history on the remote, deleting a repository, a database, a cloud project or a cluster's resources, and deleting a Box. When a Bot tries one of these, Mexerica shows an approval card in the conversation **even when Full Access is on**. The card has no "always allow" option: each one needs its own yes. In an automatic turn (a schedule or a channel message) with nobody there to answer, the command is not run and the Bot says so. Ordinary commands, such as cleaning a project's build folder or a normal `git push`, keep running without a card under Full Access.

Where this applies:
- **Bots that ask before each action (Claude Code, Antigravity):** every command and action, including the Bot's own terminal.
- **Other Bots (for example Codex):** commands and actions that go through Mexerica's tools (running a command or typing in the shared terminal on a computer, and deleting a Box). Commands those Bots run in their own built-in terminal are not checked yet; keep Full Access off for them when the computer holds work you cannot lose.

**Folders that hold access keys and sign-in settings:** when a supported command targets a change in one of these folders (`.ssh`, `.gnupg`, `.aws`, `.kube` or `.docker` under a person's home folder on Linux, macOS or Windows), even a single file needs approval from a person. The same rule applies when a Bot saves an attachment there. A Bot's explanation never replaces approval for these folders.

**Bulk changes to ordinary files:** for some commands that remove or overwrite several files at once, Full Access gives the Bot one chance per reply to review the request and explain why the change helps. Only the exact same request on the same computer can use that explanation, within two minutes. Without a clear reason or where review isn't available, Mexerica asks the person instead. The shared terminal, scheduled runs and Bots that ask before every action go straight to the approval card. If nobody can answer a scheduled or channel request, the command does not run. Ordinary commands and existing mandatory approvals keep their usual behavior.

How the check reads a command:
- **Each command is read whole, on its own.** In the shared terminal, a Bot sends each command complete in one go. A piece that leaves a command unfinished for a later message (an open quote or a trailing backslash, for example), or that uses editing keys such as arrows, backspace or tab, is not run, and the Bot is told to send the command whole. To stop a running command, the Bot uses the terminal's stop action.
- **An unknown folder counts as the riskiest one.** The check does not assume which folder a command runs in unless the same command moved there itself. So a relative path that could mean the whole disk, the home folder, a system folder or a folder for access keys shows a card, while a plainly named project folder such as `build` or `node_modules` does not.
- **When it cannot tell, it asks.** If a risky command (such as a recursive delete or erasing a drive) points to a target it cannot read before running, runs a program whose name is only known when it runs, or hands text to another program to run (directly, through helpers such as `sudo`, `xargs`, `find` or `watch`, or as input sent to a shell), the card appears instead of guessing.
- **Simply mentioning a protected folder does not trigger approval.** Printing text, reading a file without changing it, searching, and read-only queries don't count as changes.
- **A command too long to show in full is not run.** Split it into shorter commands; each one is shown whole on its card.
- **The check reads the command, not the computer's files.** It cannot follow shortcuts to other folders, see what an already saved script does, or replace the computer's own access restrictions. Keep Full Access off when a Bot runs scripts you have not read on a computer that holds work you cannot lose.
- **Refusals stay private.** When a command is refused, the message and the logs say why in general words and do not repeat the command.

## Vault (`Settings → Vault`)
End-to-end encrypted store for API keys, tokens, and passwords — the server stores only ciphertext and cannot open items.
The team Vault is a different thing: it shares items with people, and it does not feed the Credentials for Integrations card.
- **Crypto:** per-device **X25519** keys (private key stays in OS keychain), **HPKE (RFC 9180)** key wrapping, **AES-256-GCM** payloads (max **64 KiB**/item). Item **names are not encrypted** (`[A-Za-z0-9][A-Za-z0-9._-]{0,127}`). Bots see `[vault:NAME]` in outputs instead of raw values.
- **Device enrollment & Vault Password:** the first device enrolls directly; additional devices are approved by comparing fingerprints (`XXXX-XXXX-XXXX-XXXX-XXXX`) from an existing device or entering your **Vault Password** (Argon2id, min 12 chars, optional 24-char Base32 recovery key).
- **Confirm it's you (Desktop on a Mac):** before **Show** reveals a value, before **Copy** puts one on the clipboard, before **Save a copy…** writes a document's file to disk, before an item or typed entry is saved or shared for one more computer, and before **Confirm** on a compared device hands it the items it missed, the Mac asks with Touch ID, an Apple Watch or the Mac's password, with a line naming the item or device ("show the value of stripe"). One confirmation lasts **5 minutes** in that window and account, is kept only in memory, and ends when the screen locks, the Mac sleeps or the app quits; if that happens before the value is handed over, nothing is shown, and before a save or share goes out, nothing is sent (a save already sent is not called back). Cancelling or failing shows nothing and raises no error; try again when ready. Unticking a computer, saving an item or entry for this computer only, deleting an item or entry, turning an old secret into an API key entry and removing a device never ask. Windows and Linux work as before (Windows Hello is not supported yet). Bots reading items through their own access are not affected.
- **Safety invariant:** an item can never be saved for Bots/Boxes only — at least one confirmed personal device must remain a reader.

## Incognito (Private E2E Conversation)
Parallel side chat between you and one Bot (**New incognito conversation**, also `mexerica private` in CLI).
- End-to-end encrypted with **HPKE** between your device and the Bot's computer (requires verifying the Vault fingerprint the first time).
- **Text-only, zero tools, outside history:** the server never opens it, nothing enters Memory, and the Bot runs no tools.

## Privacy, Audit Log, Billing & Server Administration
- **AI data sharing:** before using AI, each account accepts a notice saying what is sent and to which providers. To withdraw it, open **Account → Privacy** in the iPhone or Android app and choose the withdraw option; this stops new AI use for the account but does not undo data already sent or stop work already running. Desktop shows the notice but has no withdraw button yet.
- **Privacy (`Settings → Privacy`):** toggle **"Send crash reports and usage data"**, **OFF by default (opt-in)**, saved only on this computer.
- **Reporting a problem to the Mexerica team:** when a Bot prepares a report, a card shows exactly what would leave, with the hidden parts marked by labels such as "hidden e-mail" and a line saying how many hidden parts are marked in the text. In the Desktop app, **Edit** lets you change the title, description and steps before sending; whatever you type is cleaned again before it leaves, and text in brackets can be left as is. Nothing is sent until you press **Send report**, and **Don't send** sends nothing.
- **Personal data in error reports:** before a crash report, error report, diagnostic event or support report leaves the Desktop or the server, Mexerica removes the person's name from folder paths (macOS `/Users/…`, Linux `/home/…`, Windows `C:\Users\…`), e-mail addresses, user names and passwords inside links, sensitive link parameters (`token`, `key`, `secret`, `password`, `code`, `signature` and similar), `Authorization`, `Cookie` and `Set-Cookie` headers, and well-known key formats. Page-view diagnostics never carry the title of a conversation, document or sheet. It is always on and needs no setting. The support report card says so when the server does it (servers updated before this change keep their older cleaning and show no such line).
- **Broadcast mode** (*Modo apresentação*, Desktop): for sharing your screen or recording. Turn it on in **Settings → Privacy**, from the **View** menu, the command palette, or `Cmd+Shift+B` / `Ctrl+Shift+B`; it is off by default, chosen by each person, and remembered on this computer. While on, a small "Broadcast mode on" pill shows in the corner with **Turn off**. It visually masks e-mail addresses, IP addresses, keys/tokens/passwords, and money amounts in chats, the sidebar, notices and input fields. It is **visual only**: the real text, drafts, copied text (Ctrl+C) and sent messages are unchanged, and it does **not** cover the terminal, embedded web pages or browser views. It does not replace removing secrets on the server. Skyberga's HUD/credential windows and the Windows Vault code window also use OS content protection.
- **Audit log (`Settings → Audit log`):** tamper-evident journal + resource mutations, tabs `Tasks` / `All events`, filter by `Team` / `Mine`, `Mutations only`, and time range (`24h`, `7d`, `30d`, `all`), plus verifiable compliance export.
- **Billing (`Settings → Billing`):** tool credits, free credits, and monthly Box plans via Stripe (Admin manages plans/cards).
- **Server administration:** visible only to server operators when the server administrator turns it on (8 tabs, requires passkey).
