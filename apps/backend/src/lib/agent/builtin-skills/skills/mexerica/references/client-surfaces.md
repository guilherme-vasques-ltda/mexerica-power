# Client Surfaces: Desktop, Mobile, Chrome Extension & CLI

For a simple preference question repeated during the same request in your private conversation, Mexerica keeps the already open card when the question, details and choices match. Reply to that card. A new request, a changed question or a question with an attachment can produce a new card. Permissions and approvals always stay separate. The server enables this by default and its administrator can turn it off.

## Find an Appearance setting on Desktop

Ask Berga where to change the clock to 24 hours. Open **Settings → Appearance → Time format** and choose **System**, **12-hour** or **24-hour**. This changes only how times look: the time zone and scheduled times stay the same.

Under **Technical activity**, choose which steps this computer shows: **Show everything**, **Hide successful steps**, **Hide technical steps** or **Zen mode**. **Tips while you wait** turns suggestions during a long reply on or off.

Berga can guide you but cannot read or change these preferences, which stay on the device. If the names on your screen differ, tell Berga which app and version you use. On phones, look in the app's own settings.

## Message search on Desktop

If Messages fails to load, you can still open results from other sources. From the search field, press Tab to reach **Retry**. The same query and filters stay in place. Retry loads the missing message results without repeating successful searches.

## Terms and Privacy (Desktop, iOS and Android)

After signing in, review the Terms of Service and the Privacy Policy separately. Both have an in-app reader and a link to the official page. Check both boxes to continue, or leave the screen without agreeing. In **Account**, you can see each document's status, version and acceptance date. When a new version is required, the app asks you to review it again. If that happens while the desktop app is open, the review screen appears over your work right away: nothing you were writing is lost, and the app loads again as soon as you accept, there or on another device. On iPhone and Android, an updated app also shows the screen over what is open. On iPhone, after you accept, the app returns to Home, and the message you were writing is still there when you open its conversation again. In an older app, close it completely and open it again to see it. The next three sentences need an updated iPhone, iPad or Android app. If the app cannot ask the server about the acceptance, it says **You are offline** or **Could not reach the server** instead of showing the documents, and opens by itself once the server answers. If this phone or tablet confirmed the acceptance in the last 14 days and has lists to show, the app opens on them at once, offline too, and checks with the server as soon as it can. Copies of lists and recent conversations are kept on the device for up to 14 days and are deleted when you sign out. If an older app does not open without internet, connect and open it again. Consent for AI is separate. Older self-hosted servers that do not offer this feature do not show the screen.

## Sign in on this computer

When adding a tool in Desktop, choose **Use this computer's sign-in** to link an available terminal account. The option only appears on the computer itself. Claude Code and Codex have it. Grok Build, DeepSeek, Hermes Agent, Cursor, CodeBuddy and MiniMax Code need an updated Desktop app. If the option is not on screen for one of these six, do not look for it: continue with the regular sign-in.

For these six tools, changes to the linked sign-in may affect both. To keep accounts separate, continue with the regular sign-in.

When you sign out of one of these six tools in an updated Desktop app, Mexerica removes the link to the terminal login. It leaves the original file in place. If a whole login folder points elsewhere, Desktop skips it and may be unable to confirm sign-out. Check the account in the tool before trying again.

## CLI behind a proxy

Before installing the service with `agent`, set `HTTPS_PROXY` or `ALL_PROXY` to an HTTP or HTTPS URL. Use `NO_PROXY` for exceptions. For an internal certificate, set `NODE_EXTRA_CA_CERTS` to the trusted PEM file. Keep proxy passwords private.

With an updated Mexerica CLI on that computer, images in Agent replies use the proxy set in the service environment for both Mexerica and file storage. Allow both destinations. Local connections and addresses in `NO_PROXY` go directly. An older CLI may fail to deliver those images behind a proxy.

## Optional CLI tool updates

This needs an updated Mexerica CLI. An older one does not have the option, so there is nothing to turn on. On a managed computer, follow the CLI guide to opt in before installing the service. With automatic updates on and no active tasks, the service prepares a separate copy of the selected npm tool at least seven days after publication. The next launch uses it. Reinstall the service without the pilot setting to use the original. Personal installations stay unchanged.

## Desktop behind a proxy

When Desktop reaches Mexerica through the system's HTTP or HTTPS proxy, built-in Agent tools use that route in new sessions. A proxy set in the shell takes priority. Use HTTP or HTTPS instead of SOCKS for these tools. After a VPN change, let Desktop reconnect and start a new session.

## Help and About

On desktop, open **Settings → Help → About Mexerica**, or the **?** button at the bottom of the sidebar and then **About Mexerica**. On iPhone, open **You → Settings → About Mexerica**. On Android, go to **Areas → Settings → About Mexerica**. In Chrome, open the extension's settings and scroll to **About Mexerica**. About shows the installed app version. **Copy version** copies only that version, not account or workspace details; if copying is blocked, the version stays on screen so you can select it and copy it by hand. If the app cannot read the version, it says **Version unavailable** and you can still open every link. About does not depend on the server your app is connected to.

- **Support** on desktop (**Settings → Help → Support**) is a conversation with the Mexerica team. Choose **New conversation**, say what happened and send. The answer arrives in that same conversation, marked **New answer** until you open it, and an e-mail tells you there is one; replies to that e-mail are not read, so write in the app. Reports you sent from an Agent's card appear there too. Each conversation shows **Received**, **In progress** or **Resolved**; writing on a resolved one opens it again. Only you and the Mexerica team see it: Agents and other people in your team cannot. Passwords, keys and personal data the app recognizes are hidden before your message is kept, but do not send them on purpose. You can open 10 conversations a day and send 20 messages every 10 minutes, up to 4,000 characters each, in text only. Support shows only when your app is connected to the official Mexerica server and the team has enabled the support chat (off by default). It needs a version of the desktop app that includes Support; updating the server alone does not add it to an older app. It is not on iPhone, iPad, Android, Chrome or the CLI. The support conversation is cleared after the inactivity period in the privacy policy, or when your account is deleted. To request a copy, e-mail privacy@mexerica.app from your account address and give the subject or approximate dates; we verify your identity before sending a copy.
- **Talk to the people who make Mexerica** (desktop, **Settings → Help**) opens a box to write to the Mexerica team at `support@mexerica.app`. **Open in email** opens your own email app with your text ready; nothing is sent until you send it there, and **Cancel** discards it. You can also use **Copy message**, which is the way for a long text on Windows or when no email app opens. Mexerica adds no screenshots, files, logs or details about the computer; the team sees the address you send from. The email does not go through the server you use, so it works the same on a self-hosted server, where problems reported through an Agent stay with whoever runs that server.
- **Check for updates** on desktop opens the existing update settings, where you can check for a release or restart to install it. On iPhone and iPad it opens the TestFlight beta section of the download page. In Chrome it opens the extension's Chrome Web Store listing; Chrome installs extension updates by itself. Android is in internal testing, so its About has no update button.
- **Downloads** takes you to the [official download page](https://mexerica.app/download/) for Mac (Apple Silicon), Windows and Linux, the public iPhone/iPad TestFlight beta, and Mexerica for Chrome. TestFlight places are limited. There is no public Mexerica listing in the App Store or Google Play yet, and there is no public Android installer.
- **Documentation**, the **website**, **Terms**, the **Privacy Policy**, **Security**, the **Subprocessors** list and the **licenses and notices** link to published pages. If a page is not published in your language, it opens in a published language.
- The **Privacy Policy** explains how Mexerica handles data. Your personal choices, such as sharing usage data or allowing AI data sharing, stay in privacy or account settings.

## Desktop (macOS, Windows, Linux)

On Linux, after you restart to install an AppImage update, give Mexerica up to 10 seconds to finish closing the old copy before you open it again. Opening the app normally still brings the running window forward.

The full workspace app. Runs both the UI and your local computer host for Agents.

### Main workspace areas

Sidebar and overview navigation include **Conversations** (with **Berga** pinned at the top), **Jobs**, **Inbox**, **Control tower**, **Catalog** (tabs for **Connectors**, **Plugins**, **Device apps** and **Marketplace**), **Automation calendar**, **My tasks**, **People**, **Notes**, **Projects**, **Drive / Documents / Wiki**, **Shared tasks**, **Stats**, **Archived**, and **Settings**. On the computer, open **Settings** from your profile picture at the bottom of the sidebar, or with `⌘,` (`Ctrl+,` on Windows and Linux); there is no separate gear.

### Import Agents from OpenBot or Grok Bot (Desktop only)

Open **Conversations → + → New Agent → Import Agents**. You need a server with Agent imports enabled.

- **OpenBot** — In the server settings, open **Transfer**. Export the Agents with their settings and any working files they need.
- **Grok Bot** — Use the ZIP from Migrator by OpenBot. Or choose **Save skill** in Mexerica, add the Skill to a temporary helper in Grok Bot and ask it to prepare the ZIP. Approve working files separately.

1. Choose the ZIP. In the local preview, select Agents, groups, memories, Skills, files and routines. Include all members of each group and any files its Agents need.
2. Check the instructions and warnings about skipped items. Full chat history stays behind. Mexerica does not copy group memories to individual Agents.
3. Check the destination and send your selection to the server for validation. Review the result before confirming creation. To keep a model, select it beside the Agent when the destination offers the same model. Otherwise the Agent uses the destination default.
4. Imported Agents start without full access. Reconnect accounts manually in **Connectors** and review each Agent's permissions.
5. Compatible routines start paused. Ask for a draft with sample data and no sending. Check the result and the schedule. To avoid duplicate runs, pause the original before enabling the copy. Set up unsupported routines manually.

To resume after an interruption, use the same ZIP and selection, then choose **Retry incomplete items**. If a chosen model is no longer available, clear its checkbox before retrying. Agents already created keep their model and edits.

### Team status at the top of Stats

At the top of **Stats**, **Summary of Agent conversations** shows one or two short sentences, each starting with its period, for example "Now: 1 question waiting for you." and "Last 7 days: 3 jobs done." The server counts them without AI, and the last line says where the numbers come from and when ("From this team's conversations you can open · updated at 14:05").

- **Questions waiting for you** counts the open questions in your own conversations, without snoozed ones and setup preferences. It does not include sign-in requests, tool approvals or other Inbox items, so it can be lower than the Inbox.
- **Jobs done** counts jobs you can open that were marked done in the last 7 days (a rolling window ending at the stamp time).
- AI spend and conversations in progress are not part of this line, because they cannot yet be counted only from what you can see. Token usage keeps the spend numbers. There is no team budget.
- A number that could not be read is left out, never shown as zero. With no questions and nothing else to say, it says so; if nothing could be read, the line is hidden. If you lose access to the team, the line disappears the next time the app checks (it is not notified in real time). Older self-hosted servers without this feature do not show it.

### Tips while you wait

On the computer, when a reply takes more than 10 seconds, a short line under the working line can teach one thing the app does, for example a keyboard shortcut or how to quote part of a message. There is one tip per reply, only about something that conversation has, and it goes away when the reply ends, fails or the Agent needs you. Press **Close tip** to never see that tip again on this computer. To turn all tips off, open **Settings → Appearance → Tips while you wait**. Zen mode shows no tips. Phones do not have this.

### Analyze an image

In the message box menu, **Analyze an image** sends a PNG, JPEG or WebP picture (up to 25 MB) to an image model from **AI for Agents** and inserts the answer into your draft. Large pictures are reduced automatically to fit 1568 px and 5 MB; turn off **Reduce large images** in the dialog to send long screenshots at their original size, up to 5 MB. A picture over 5 MB is refused with the switch off: turn it on again or choose a smaller image.

### New Tab & Split Panes beside a chat

On Desktop, **New tab** shows favorites and up to six recent destinations. Search also finds tools in collapsed sections. Type a web address to open it in the browser. Hold Ctrl or ⌘ while clicking a destination or pressing Enter to request another tab. Look under **Advanced** for terminals, monitoring and the session computer when available.

The tab count opens the list of pages. Choose a page, duplicate the active tab, close the others or reopen the last closed tab. With a tab title focused, use Left and Right to switch, Shift with an arrow to reorder, Home or End to jump to either end and Delete to close.

Opening a **New tab** alongside an Agent or Job chat gives access to:

- **Projects** (when enabled on the server)
- **Browser** (_Navegador_): embedded web browser with page-level **pin comments** and extension support.
  - Open **Browser profiles** in the toolbar. The personal profile belongs to this account and team on this computer. Create a named profile to keep another account on the same site. Selecting a profile opens a new tab. **Previous browser** lets you explicitly associate the former shared data with one account and team. **Temporary** has no saved tabs, extensions or history. Downloaded files stay on the computer.
  - **Browser tabs** lets you find pages, save a group and reopen it, or preview and undo imports from HTML bookmarks and Chrome JSON history. **Browser data** offers search, zoom, a home page, one-time permissions, **Clear cache** and **Forget site**. Forgetting a site may sign you out of related subdomains. Manage extensions separately for each persistent personal or work profile.
  - Agents work in a separate profile. On this computer, the conversation can show a **Live preview** of the actual tab. Turn the preview off to hide the picture. Use **Take over** before signing in, entering a code or typing personal details, such as an ID number or a date of birth. The Agent cannot read or operate the browser during this pause. Changing tabs keeps the pause. **Hand back to the Agent** explicitly resumes work, or **Close tab** ends it. Keep passwords and login cookies in the browser. Do not send them in chat.
  - The site access prompt offers **Read only** and **Ask before acting**. Access expires in 15 minutes or when you take over. Approval applies to the displayed action once. If a click looks like a recent unverified attempt, the prompt warns you, even after a restart. Check the site before allowing it again. After a pause or changed page, check the account and outcome again before proceeding.
  - Tabs and pop-up windows that Agents open start muted. Your own tabs start with sound enabled. Use the speaker button in the browser toolbar or on the tab, or choose **Mute tab** or **Unmute tab** from the tab menu. The choice applies only to that tab and, for an Agent tab, any windows it opened. It stays in effect until you close the tab, even when the page reloads or the Desktop app restores the tab. It doesn't change voice or calls.
  - **Tabs your Agents open** in this browser close by themselves after **15 minutes** without use, to save memory. A tab you are looking at, a tab waiting for you (for example a sign-in), and your own tabs are never closed. These Agent tabs also skip a short list of known ad and tracker sites; sign-in pages and the sites you visit are not affected.
  - When an Agent wants to show you a page while you are in another conversation or area of the app, you stay where you are: the page waits in that Agent's conversation, and you see it when you open it.
- **Files** (_Arquivos_): Agent storage browser, trash (files in trash still count toward quota), permanent delete (up to 100 files per request).
- **Local terminal** (_Terminal local_): interactive shell on your own machine.
- **AI terminal** (_Terminal da IA_): terminal where the active conversation's AI works (requires an open conversation).
- **Maps** (_Mapas_ / Architecture): interactive process & architecture flow diagrams (including 3D isometric mode; older servers open read-only).
- **Screens** (_Telas_ / Designs): clickable UI screen prototypes.
- **Monitoring** (_Monitoramento_): uptime and health checks from connected providers (Better Stack, Grafana, etc.).

**When you switch teams on Desktop**, the browser, files, local terminal and other team page tabs beside the new chat page and the main pages wait for that team, and are back when you return to it. A command in a local terminal and a web page keep running meanwhile, sound included. Cloud account and cluster pages, SSH, pod and node shells, and computer screens close when you switch. Leaving the team or signing out closes the waiting tabs.

**Favorite an artifact (panel).** The star on an artifact's tab, or **Add to Favorites** in the tab menu, saves it with the conversation where it was made. Clicking the favorite, also after a restart, opens that conversation with the latest version beside it. File previews cannot be favorited. A favorite saved by an older version does not name its conversation: open that conversation, show the artifact and click the favorite again, or remove it.

### When the computer notifies

On the computer, you are told when an Agent finishes, fails or is waiting for you, and when someone mentions you, unless the window you are using is already showing that conversation. Another conversation or the Inbox in that window, another Mexerica window or another app in front all count as not looking, so the notification appears.

### Mentions on your phone

An ordinary alert does not prevent a mention from the same conversation from reaching your phone. If an Agent mentions you in a conversation you watch, you get one alert for that post. Repeated mentions can still be grouped. On Android, an older app can replace a mention still on screen with the next alert from the same conversation. An updated app keeps both. **Do not disturb** still applies.

### Marking as unread

Mark a reply or a whole conversation as unread to come back to it later: see **Mark a conversation as unread** in `bots-sessions-tasks.md`. It works on Desktop, and the highlight shows on all your devices.

### Do not disturb, with an end

In **Settings › Appearance › Notices and focus**, the first line, **Do not disturb**, pauses your alerts, on the computer and on your phones, for **1 hour**, **2 hours**, **until 8 in the morning** or **until you turn it off**. On the phone it is in **Settings → Notifications**, under the same name: tap **Pause alerts** and choose. While paused it shows when alerts come back and a **Resume alerts now** button; they come back on their own at that time.

- **What still alerts you:** an Agent that needs your answer, approval or plan review, and alerts about your account or computer security (such as a phone taking control of the screen). Everything else stays quiet: finished and failed jobs, mentions, bookings, a computer shared with you and skill pack updates. Berga does not interrupt either.
- **Nothing is lost:** alerts held back stay in the Inbox and in the conversation, still count as unread, and are not sent again when the pause ends.
- **It follows your account:** the choice is the same in every team, on every computer and on every phone you are signed in to: pausing in one place pauses all. Without a connection, the computer uses the last choice it read and still ends it on time.
- It does not change Berga's Focus or Quiet hours, which keep their own settings. On the phone, the number on the app icon keeps updating while paused, and on iPhone no new Live Activity card starts (one already showing keeps updating). Older self-hosted servers without this feature do not show it.

### Agent posts on Desktop

When a single attachment cannot be saved from a message, Desktop shows **Download failed** instead of a saved confirmation. The attachment card stays in the conversation, so you can try again. If the file is no longer available, ask for a new copy.

Desktop also notifies you when an Agent posts a new reply in a chat you watch, including a group. Clicking opens that chat. Old posts, chats already in view and chats linked to Slack do not raise these alerts. Several posts close together count as one. Stop watching the chat to turn these alerts off, or use **Do not disturb** to pause them.

### Clicking a notification

**Approvals in a conversation (Desktop):** each request names the Agent and what it wants to do, with the exact command, or the data the tool receives, in sight under **Data**, above **Approve once** and **Deny**. A request to change files shows each file with the lines that leave and enter it. One from Codex can be approved only when the server and the computer the Agent runs on are up to date. If a request does not say what it would do, or is too long to show in full, there is no **Approve**: choose **Ask the Agent to explain** or **Deny**. A request nobody answers in time expires and nothing is done. It then offers **Ask again**, which has the Agent make a new request, and **Dismiss**. Neither one approves anything. **Where you left off** counts only requests that still wait. When the same Agent asks more than once, use **Review approval** in the conversation or pick a request in the Inbox. For example, deny a publication requested after a file edit, then reopen the conversation to review the file edit. A decision you already sent in either place leaves the waiting list. In an updated Desktop app, once your decision is accepted, reconnecting does not reopen that request. Review each new request separately. If a reply fails, try sending it again. A reply the server already accepted takes effect once. **Ask again** needs an up-to-date server.

**Keys and passwords in a conversation (Desktop):** for a well-known service, the request names it, such as “Nina needs your fal.ai key”, and keeps the technical name in **View details**. For any other, it shows the name the Agent asked for. A request for the fal.ai key uses the one saved in **Settings → Image creation** instead: **Allow use** lets that Agent in. **Save to the Vault** keeps the value encrypted on this computer, out of the chat and away from the AI. When the request has **Send securely** instead, the value goes to a file on the computer where the Agent works, for the Agent to use, and does not appear in the conversation.

On the computer, clicking a Mexerica notification opens exactly what it was about and briefly outlines it: a mention opens the channel at that message; an Agent waiting for your approval or answer opens its card in the Inbox; a finished or failed job opens the conversation at its last reply or at the error. The click only works in the account and the team that are already open in the window that showed the notification: it never switches account or team, and it needs you to still have access to that conversation, which the app checks with the server before showing anything; if you change account or team while it is opening, it stops there. Otherwise nothing opens (the app tells you so when the team is not the open one). If the approval or question was already answered or expired, the app only tells you so, and the message that is gone is reported the same way. The click works while the app has a window open: with the app closed, it is not kept for later. When you click several notifications, the last click wins.

In the Desktop Inbox, the command, file changes, input, and risk notice come before the Agent’s explanation. A long explanation can scroll on its own, with the choices still visible. If the command and details do not fit, the whole card scrolls and the choices come after them. Press Tab and use the arrow keys to read the explanation. Opening another request starts at the top.

### Coming back after a restart

When the desktop app closes, crashes or restarts, it reopens on the same conversation in each pane and, if a job was open over that conversation, on that same job. The app first asks the server whether you can still open them. If a job was deleted or you lost access, the conversation opens without it. If the server cannot be reached, the app keeps trying and does not forget where you were. Coming back does not resend messages already sent or restart an Agent's finished work. Two things that were still pending can continue without a click: a message you wrote while offline is sent once the app is open with a connection, and the Agent then replies to it; and, when its conversation or job reopens, a port forward that an Agent had asked this computer to start, and that was still waiting, can run again.

### Code & GitHub PR integration

If a repository request returns `github_unavailable` (503), GitHub is temporarily unavailable. Try the read again later. You do not need to reinstall the GitHub App.

Inside repository views, inspect changed files, diffs, PR discussions, and check status, and submit **Approve**, **Request changes**, **Comment**, or **Merge** (merge commit, squash, or rebase) using your local `gh auth login` session.

### When a panel fails

If one part of the window cannot be shown (a chat, a side panel, the sidebar, the top bar or a dialog), only that part is replaced by a short notice, **This panel could not be displayed.**, and the rest of the window keeps working. **Try again** redraws the panel and **Reload** reloads the window; a dialog notice also has **Close**. When the panel failed because the app was just updated in the background, the window reloads by itself once to pick up the new version; if that happens again within the hour, the notice says **A newer version is available, so this panel could not load. Reload to update.** instead. Switching to another conversation or view also clears the notice.

## Mobile (iOS & Android)

- **Control Tower:** open **Areas → Control Tower** on iPhone or **Shortcuts → Tower** on Android. Tap a waiting job to read its conversation. If **Load more** appears, there may be more jobs even when this page is empty. If the connection fails, use **Try again**. Opening a job does not send another message. **For you** lists Berga's private notices, with the same answers as Desktop, and **What Berga learned** undoes a rule. **Keep daily** makes the summary come every day. Sources, quiet hours and turning the summary off are set on Desktop.
- **How to connect:** install the Mexerica app on iPhone/iPad (including iPhone Duo) or Android and **sign in with the same account** (Google, Apple on iOS, e-mail code, password + 2FA, or self-hosted HTTPS server). Your teams, **Conversations**, Berga & **Control Tower**, Jobs, Inbox, **Notes**, **People**, Projects, Vault, terminal, and remote desktop viewer (RFB/VNC) sync automatically.
- **Android navigation and shortcuts:** bottom bar (**Conversations · Inbox · Jobs · Search · Areas**, where **Areas** holds your account, team, Email, Notes, People, Control Tower, Computers, Vault, plugins and Settings) and a leading **Shortcuts** drawer (tap the top-left menu button or swipe toward content on **Conversations**) with account switching, square monochrome Mexerica tiles (**Agents**, **Inbox**, **Calendar**, **Jobs**, **People**, **Notes**, **Tower**, **Plugins**, **MCP** — unavailable workspace shortcuts stay disabled), and quick links to **Computers**, **Vault**, and **Settings**.
- **iPhone navigation** — The four main tabs are **Berga** (his character), **Conversations** (speech bubble), **Areas** and **You**. If a team does not have Berga, you start in **Conversations**.
- **Areas** puts **Connectors** first. The service icons are examples. Open **Connectors** to see which accounts are linked. Open **Projects**, **Jobs**, **Inbox**, **Automations**, **Agenda**, **Notes**, **Drive**, **Email**, **People** or **Control Tower** here. Some tiles depend on the features available to your team.
- **You** holds your account, workspace switcher, **Settings** and **Shortcuts**. When available, **Skill packs** opens the list of skills for this workspace. Under **You → Shortcuts**, pin up to two more tabs from **Jobs**, **Inbox**, **Projects** and **Automations**. You can also hold an eligible tile in **Areas** to pin it. Drag and drop tabs to reorder them, or use **Shortcuts** or VoiceOver actions. The order stays on this device and moving a tab keeps the current page open.
- **Conversations on iPhone** — Choose **All**, **Agents**, **Groups** or **Unread**. Search within that filter by name, latest message preview or section. Pinned conversations are filtered too. Clear the search and select **All** to restore the list. Use the magnifying glass for a broader search across the app.
- On **iPhone Duo** (iOS 27 / 27.1), the cover screen keeps the system vertical side tab rail with a floating header, unfolded landscape shows two panes side by side, unfolded portrait tucks the list into a drawer, and half-open Book/Laptop poses keep controls clear of the fold.
- **Berga on iPhone** — Tap the avatar or message field to start chatting. The small activity strip shows what Berga is doing. Tap it or pull up for steps and decisions. Pull down to collapse it. On a wide screen, Berga appears above the groups in **Conversations**.
- **Agent activity on iPhone and iPad** — Tap an Agent to open its chat. The task line takes you to a job or its project. Delegated work can continue after the Agent replies. Tap the avatar, name or status in the header to open that Agent’s settings. The owner can edit its name, avatar and instructions. Tap Berga’s header for its own options. Questions also appear in the **Inbox**.
- **Topics on iPhone** — In a private chat with your own Agent, tap the numbered button next to **+** above the message field. Search by title, return to **Main** or choose **New topic**. Each topic keeps its own history and draft. The button is available when the server supports topics for this Agent.
- **Quick access on iPhone** — In a chat with Berga or an Agent, tap the top-left menu or swipe right. The icons at the top switch between **Conversations**, **Projects** when available and **Jobs**. Search applies to the selected list. In **Conversations**, choose **All**, **Agents** or **Groups**. Tap Berga’s face at the top to chat without leaving your current conversation. Tap Berga in the list to switch to the full chat. For **Unread**, open the main **Conversations** tab. Your account and **Connectors** stay at the bottom. During a chat with Berga, the tab bar is also in this panel.
- **Control Tower on iOS** — Swipe left on Berga’s home tab or in the chat to see the tower alongside Berga. Swipe right, tap outside the panel or close it to return. Tap the diagonal arrows to open the tower full screen. The **+** above the composer also offers Control Tower. In a specialist’s chat the same swipe opens that Agent’s options.
- **Conversations on Android** — Expand the Berga card at the top and tap **Ask Berga** to open the conversation. Pinned Agents also stay in the list. When your server offers sections, the menu beside **Your Agents** groups them **By status** or **By section**. Questions for you stay in the **Inbox**.
- **Jobs on iPhone, iPad and Android:** the menu beside **Your jobs** groups them **By status** (working now, waiting for you, finished) or **By project**. By project, each project shows how many jobs are working and waiting, with its jobs linked under it; tap the name to fold it. The menu on a project opens it or pins it to the top, and **Sort and pin projects** lets you drag them into your order. Order and pins are kept on that device. Jobs an Agent started appear while they run or wait for you, and stay on the Agent's page after that.
- **Live voice on iPhone, iPad and Android** — Keep reading and typing during the call. On iPhone, tap the face or moving wave in the call bar to see the voice conversation. The back arrow returns to chat without hanging up. Use the microphone to mute or unmute and the red phone to hang up. Leaving the conversation or sending the app to the background ends the call. Dictation and reading aloud are unavailable during a call. See `voice-and-transcription.md` for what appears in the voice conversation.
- **Inbox and Search on iPhone, iPad and Android:** the **Inbox** holds everything that needs you: questions from Agents and jobs, Berga's proposals, and devices asking to enter your Vault (open the Vault to compare and approve them). The first question can be answered right in the list when it has up to three choices and nothing else to read. **Search** also finds projects and app areas such as Vault or Settings. On iPhone and Android, type at least two characters in the general search to see **Ask Berga** when Berga is available, even when there are results. If the conversation already has a draft, choose **Add to draft** to put the question on its own line. Review it in the composer and send it when you're ready. If Berga can't open, you stay on the search.
- **Settings on iPhone, iPad and Android:** open **You → Settings** on iPhone or **Areas → Settings** on Android. Your accounts are at the top, then one row for each subject: **Appearance and language** (light, dark or automatic theme, language, Agent avatars, app icon), **Notifications**, **Voice and microphone**, **Conversations**, **Connectors**, **Vault**, **Computers**, **Security**, **Privacy**, **About Mexerica** and **Delete account**. The search field finds a page by the name of a setting inside it. Theme and language are kept on that device; on iPhone and iPad, close and open the app to see everything in the new language, while Android changes it right away. In the **Vault**, your entries and items come first, then its password and devices.
- **Composer & approvals:** on iOS, the waveform button beside the message field starts a live call when available. The microphone in the field starts dictation. On Android the order is **Live · Microphone · Send**. Tool approval cards present **Deny** and **Approve once** with balanced touch targets (44 pt on iOS, 48 dp on Android).
- **Important limit:** Agents **do not run on phones**. You chat, approve Inbox cards, manage computers/Boxes, and control computer access permissions (`screen`, `apps`, `terminal`) from mobile. Holding a computer's screen on mobile pauses the Agent.
- **Stop Agents from the phone:** in computer access, each computer that reports whether its Agents are paused has **Stop Agents** (_Parar Agentes_). It asks for confirmation and says what stops: the screen, apps and terminal of that computer. The computer then shows **Agents paused on this computer**, and only the computer itself can resume them. Computers or servers on an older version show neither.
- **Attachments in a chat:** the composer has **Take photo** (opens the camera; on iPhone it asks for camera access the first time), **Photos**, **Files** and **Paste**. The photo is sent with your message and the Agent sees it, in a new or an existing conversation. If a photo or file can't be used in that conversation, the app says so in your language: attach it again there and send.
- **Photo drafts on iPhone and iPad:** This needs an updated app. In an older one, send the photo before you switch conversations, because it may not be kept. In an updated app, while it is open, switching conversations keeps the text and photos in the original conversation. This includes photos selected from **Photos** that are still loading and photos taken with **Take photo**. Wait until the photo is ready to send, or remove it. If preparation fails, use **Try again** or remove the photo. You can keep up to six photos per draft. Open the attachment menu and choose **Discard draft** to clear it. Signing out or closing the app clears the photo drafts. Returning to a conversation leaves the microphone off.
- **Files in a message that did not load (iPhone and iPad):** the app tries each failed group twice more, after 2 and 6 seconds. Under **Could not load the files**, tap **Retry** to try just that group right away. The files and names already shown stay visible while you wait. A file that expired, was deleted or is not shared with you is not tried again.
- **Notifications per phone:** in **Settings → Notifications** you can turn **Notify when a reply is ready** on or off on each phone. With it off, the phone still alerts you only when a conversation needs you: approvals, questions, plans, errors and reminders. The unread badge keeps updating either way. The switch appears only when the server supports it. To pause alerts for a while on every device, use **Do not disturb**, just above it.
- **iOS extras:** supports **Device apps** (Calendar, Reminders, Contacts, Location — not Notes), home screen Widgets, Live Activities, and Share Extension. **Android** cannot connect Device apps; where the server supports it, **Settings → Computers → Device apps** lists your devices and what each one can connect, read-only.
- **Mobile onboarding status:** signed-out Cloud builds show an animated Welcome screen with language selection before sign-in (self-hosted goes straight to sign-in). The post-login free-computer Cloud Tour is currently disabled in mobile builds.

### Places (iPhone and iPad)

In **Settings → Places**, save where you work, study or live, up to 20 places: search for an address, use your current location or move the map. A place is watched only while an automation that is on uses it (see **Automations by place** in the automations guide); Mexerica then notices when you come within about 200 meters and when you leave, and the page shows the last arrival or departure.

- **Permission:** iOS is asked for **Always** location only when you create an automation by place, never for saving a place.
- **Privacy:** places stay on that device. Addresses and coordinates are not sent to Mexerica or to your Agents, and they are not in backups. Signing out erases them. The map and the address search are from Apple.
- **Android** does not have Places yet.

## Mexerica for Chrome (Extension, Manifest V3)

Requires Chrome 120+ on desktop. Connects to Mexerica Cloud or self-hosted servers.

- **Side panel per tab:** chat with Agents alongside any site, attach images, dictate voice, or toggle **Use this page** (reads URL, title, selection, and visible text — **never** reads `<input>` values).
- **Stopping before a message goes out:** choosing **Stop** while its files are still uploading puts the text, the files and the page back in the box. Opening another chat or team at that moment does not send it either: a notice at the top says which chat it is in, and it is back in the box when that chat is open again. If more than 10 files end up in the box, remove some before sending. Closing the panel, signing out or signing in again discards it.
- **Visual annotations (`#1..#10`):** drop up to 10 numbered pins on page elements with notes and read-only React/Vue/Svelte tree inspection.
- **Browser control (CDP):** opens background tabs in colored Tab Groups or a background window with **Ask before**, **Automatic**, or **Read-only** modes. Top overlay (`Approve` / `Decline` / `Stop` / `Continue`) automatically blocks password, card, and OTP fields, also when the site names them in Portuguese or Spanish, redacts the credentials it recognizes in the addresses, responses and console of DevTools, and detaches immediately when closed.
- **Use my Chrome:** the side panel asks once whether Mexerica may use this Chrome. After **Use my Chrome**, the Agent can work in every open tab with the accounts already signed in there, without asking at each step: open sites, switch tabs, close a tab you name, fill in and send forms, and download files. It works in tabs behind the one on screen, and what it does goes out in the person's name. Incognito tabs stay out of reach. Chrome may also ask about downloads; refusing only means the Agent does not learn the folder of a saved file.
- **Several steps at once:** when the next steps are already clear, such as filling in a form and sending it, the Agent sends them together (up to 20) and gets back what each one changed. The batch ends at the first step that fails, that shows no effect, that the person refuses or that leads to another page, and the person's **Stop** ends it before the next step. It needs an updated extension; with an older one the Agent goes one step at a time.
- **Before a send:** while Skyberga is open on the Mac, a click or key in Chrome that sends something Skyberga asked for (a form, a message, a post) waits **3 seconds** in the Skyberga bar, with **Cancel**. Cancelled, it does not go out. It needs an updated app and extension. Without a Skyberga session open for that request, sends go out at once.
- **Opening a downloaded file:** ask Skyberga to open a file it just downloaded in Chrome, and it opens on the Mac in the usual app for it. It works for documents, pictures, sound and video from the last 24 hours. Programs, installers, web pages and compressed files are left for the person to open. It needs Skyberga open for that request and an updated app.
- **Without the extension, or with its side panel closed:** on a Mac, Skyberga does the work on the screen instead, in the browser page in front, so the person sees it happen there. Working in tabs behind, several tabs at once and opening a downloaded file need the side panel open. Only the person can open it, with a click.
- **What still asks:** passwords, the vault or security codes, and payments wait for the person's **Approve**, or for the person to fill them in, in every mode. Parts of a page the extension cannot read, such as some embedded frames, ask too. The card for a payment shows its total, and a new card comes when an amount on the page changes. When the extension cannot confirm the total, the person finishes the payment on the page.
- **Who can ask:** only the Agent's owner. In a group chat, a Slack or Discord thread or a shared conversation, the Agent uses the owner's Chrome only when the owner is the one asking. If a teammate, a teammate's Agent or an outside event such as a GitHub comment is part of the same turn, the Agent says that only its owner can ask to use the owner's Chrome and answers the rest normally. That includes a teammate who writes while the Agent is still working. The owner can ask again in a new message once that turn ends. Work the Agent hands to a helper or schedules for later follows whoever asked for it. In a workflow, once a teammate starts the run or moves it on (approves, asks for changes, tries again, skips or resumes), its next steps do not use the owner's Chrome. An automation uses it on its schedule or when its owner runs it, not when a webhook or an event of a connected account fires it. The direct conversation with the owner works as before, with no extra question.
- **Taking over one tab:** expand the list of **Chrome tabs** in the side panel to see every page the open conversation can reach; with **Use my Chrome**, that is every open page, also before the Agent works there. Each row shows the title, the site and the last Agent known to work there. **Take control** leaves the page open and stops the extension from reading or acting there, even with **Use my Chrome** on. The panel confirms with **You have control**. The Agent goes on in the other pages and waits for the person to choose **Return to Agent**, in any side panel open on the same conversation. From another conversation, open the side panel on that page and choose **Take control** there first. The choice stays when the panel reconnects, the extension updates or Chrome restarts and brings the tabs back: that page may then be held in more than one tab of the same site, to be on the safe side. Closing the tab ends it: opened again later, it is an ordinary page. **Close Mexerica tabs** leaves the tabs taken over open. It covers the extension only: Skyberga works on the screen and can still see and use that page while it is in view, so use Skyberga's own **Pause** for that. It needs an updated extension; without the list in the side panel, update it in Chrome. The Desktop browser has its own **Pause** and **Resume** controls on Agent tabs.
- **Taking it back:** open the extension's **Settings → Use of your Chrome → Turn off**. Work stops at once and the Agent goes back to the side panel's tab and the tabs it opens. Signing out also removes the permission.
- **X (`@mexericabot`):** optional helper on `x.com`/`twitter.com` to draft replies to mentions — you always publish replies yourself; the extension never posts on its own. On by default: the welcome screen says so and has the switch, also in **Settings → X (Twitter) mentions**. While you are signed in, a reply that mentions it is kept on the computer with up to 12 posts of the thread, and goes to the Agent when the side panel is open. Signing out, changing accounts or turning it off deletes what was not sent yet.

## CLI (`mexerica`, Rust)

Talks to the same API as Desktop for interactive terminal use and scripting.

- In a terminal, run `mexerica --version` to see the installed CLI version. `mexerica update` is the CLI's update command; the app's About screen shows the version of that app, not the CLI.
- Main commands: `login`, `logout`, `auth` (`status`, `list`, `switch`), `token`, `team`, `exec`, `resume`, `conversations`, `bots` (your Agents), `agents` (the AIs available to them), `model`, `stop`, `triggers` (`usage`), `projects`, `files` (`list`, `usage`, `download`, `trash`, `restore`), `vault` (`enroll`, `devices`, `approve`, `confirm`, `remove-device`, `restart`, `password`, `set`, `get`, `list`, `rm`, `keygen`), `voice`, `transcription`, `wacli` (`install`, `status`, `uninstall`: the official wacli on this computer, to run by hand; no sign-in), `private` (Incognito E2E chat over stdin/stdout, never written to disk), `agent`, `agent-profile`, `update`, and Linux-only `vps`.
- With `mexerica agents NAME --login` in an updated CLI, choose by number or name. For a secret key, code or full return address, type or paste it at the hidden prompt. Never put it in the command. An older CLI only asks for the code the page shows, and that code stays visible as you type. If it does not ask what the tool needs, sign in from Desktop. Time spent answering pauses the local timer. The provider can still expire the request.
- In the interactive terminal, the once-a-day notice of unusual use appears below a reply that just ended, when no other device told it first.
- Prebuilt CLI binaries are not yet published for general download; currently compiled from source (`apps/cli`).

## Report and block on a phone

On updated iPhone and Android apps with a compatible server, touch and hold someone else's message or an Agent's reply, choose **Report message**, write a short reason, then choose **Send report**. For a person's post, **Report member** reports the person instead. To report a published page, open **Settings → My pages → Report page** and paste its public link, or choose **Report page** in the menu beside a page shared by link.

Support receives your reason and an account reference. A message report also includes the message and chat references and up to 1,000 characters of the selected message's text, but not the transcript, attachments or the Agent's reasoning. A member report includes the member and team references; a page report includes the public link. The report is not posted to the chat. You can send up to five reports in 24 hours, at least five minutes apart. The report option is hidden if your server isn't set up to receive reports.

In a direct conversation with another team member, open **More → Block member**. Neither of you can send the other direct messages or direct chat invites in this team, and alerts for each other's @mentions stop. This doesn't remove the chat history, hide shared group messages or change anyone's team role or administrative access. Select **Unblock member** in the same menu to remove your block. If the other person also blocked you, their block stays in place.

The designated Mexerica administrator reviews reports in the private **Management → Reports** queue. The alert contains only a report reference. After a decision, the report evidence is removed from the active database. In a blocked direct chat, neither person can add members or Agents.

## Copy an excerpt as an image on Desktop

In an editable Desktop conversation, select plain text from a finished Agent reply and choose **Prepare image**. Review the warning about private details, edit the excerpt if needed, and check the preview before choosing **Copy image**. Only the reviewed text goes on the clipboard. Mexerica sends nothing. Long excerpts and recognized links, email addresses, or keys must be removed or shortened before copying. Turning on Broadcast mode closes the preview and hides the action. Turn off **Prepare images from replies** in Appearance if you do not want to see this action.

## Locate an unread reply on Desktop

Beside **Unread**, an arrow shows when an unread reply is above or below the visible rows. Choose the arrow to bring the nearest one into view. This leaves the current conversation and draft open and the reply unread. Collapsed groups and filtered-out rows stay hidden.
