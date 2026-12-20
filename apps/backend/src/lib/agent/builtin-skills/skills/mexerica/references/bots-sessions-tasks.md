# Bots, Sessions, Group Chats, Tasks, Inbox, Context & Archived

## Bots vs Tasks
- **Bot:** a persistent teammate with its own name, Mexeriquinha face, standing instructions, memory, private 1:1 chat, optional triggers, and connections. Best for ongoing roles (support, sales, scheduling, finance, content).
- **Task:** an isolated conversation for a single piece of work (started directly, delegated by a Bot/Berga, or fired by a trigger/webhook/CLI).
- **Converting:** from the conversation menu (**More actions**), you can convert between the two (**Turn into a Bot** / **Turn into a Task**), watch/unwatch, rename, change avatar, copy link/ID, fork, or archive.
- **Starter models:** **New Bot → Start from a template** offers ready-made Bots for business (Gentileza for customer care, Agendrica for daily routine/schedule, Vendoca for sales, Pixtache for billing/finance, Polpinha for content/social), **Development** (Codaba for code review, Bugerica for bug investigation, Automango for CI failure triage, Guardacoco for security review), and **Incidents & on-call** (Cachopo for incident timelines/write-ups, Jamelão for on-call handoffs), with pre-written playbooks and optional routines (routines arrive off by default).
- **Line comments to the Bot (Desktop):** in a task's **What the Bot changed** panel, click a changed line (Shift+click for a range on the same side) and write a comment. The lines and your note become a chip in the task's message box, so the Bot reads them when you send that message; a small marker shows which lines already have a comment.

## Ready-to-send request links
- **Copy request link** appears in the composer when you have a draft, on a task in the Projects area and on a pull request page. It copies a link with the request text and context (title, project or group, repository and pull request number).
- Opening the link only fills a new task's draft for you to review before pressing Send. Nothing is sent automatically, no permission mode changes and nothing runs on its own.
- If a draft already exists in the destination, the app asks whether to add to the draft, replace the draft or cancel.
- Links with invisible characters are cleaned, with a discreet notice.
- Turn it off in **Settings → Appearance → Ready-to-send request links**; then the copy action disappears and only the basic link stays.

## Group Chats & Adding People
- **Bot groups:** combine multiple people and Bots in one channel. Everyone in the group sees each message, and each Bot decides whether to reply. Supports targeted **Reply**, `@mentions`, group photo, and external Bots (private groups only, text-only when addressed).
- **Adding people & access levels:** click **Add people** (on a Task) or **Members** (in a group). Roles:
  - **Owner**
  - **Can view** (read-only)
  - **Can reply** — requires computer access on the machine where the conversation runs (granted via standing computer access or a per-conversation permission card).

## Grok Bot (external Bot)
- **What it is:** the Grok Bot keeps running in Grok; Mexerica only carries the conversation to it. Grok Bot needs a paid Grok plan (a free trial works too).
- **Connect:** **Bots → + → Connect external Bot**. A private chat named "Grok" (then "Grok 2"…) opens on the **Connection with Grok** page, with numbered steps: open Grok (**Open Grok here** opens it in a window of the app, only to make setup easier; or **Open in browser**), go to **Connect apps → Add a custom connector**, name it "Mexerica", choose **Remote HTTPS** and paste the address (**Copy address**), under **Headers** type `Authorization` and paste the value (**Copy value**, shown only right after connecting).
- **Wake Grok when you write (on by default):** step 4, **Copy message for Grok**, gives a ready message to paste in your chat with Grok: it says what Grok may do (read and answer Mexerica's messages; anything else needs your OK) and asks Grok to create a routine called "Mexerica" with a webhook trigger. In step 5, paste the routine's webhook address and key from its **Webhook** section and **Save routine**. From then on, when you write, Mexerica notifies that routine (the notice carries no message content), Grok fetches the message and answers in the chat. The key is stored encrypted, is used only for this notice, never comes back to the app, and is deleted when you disconnect. Turn it off with **Notify Grok when I write**; **Test now** sends one notice; **Change routine** pastes a new address and key. Only addresses on Grok's own site are accepted.
- **If Grok does not fetch the message:** Mexerica may notify again within the message's half hour (at most 20 notices per hour per connection). A paused routine or a filter in Grok can leave the message waiting even if Grok accepts the notice. **Grok said no, or is not answering?** lists fixes: start a new chat in Grok, use **Copy instruction** for an existing routine, and check that the routine is not paused and has the same key. Without the routine, ask Grok there to check your messages on Mexerica.
- **What the status means:** An accepted notice only means Grok accepted the wake-up call. A fetched message means the external Bot actually got the message through the connector; a saved reply is a separate step. A general visit, a setup test or an empty check-in does not confirm the Bot got your message. None of these steps confirms that a person read it. Older servers may report only the connection and whether a message is waiting. On newer servers the status shows only the furthest step that has a time: "Notice accepted 1 min ago — Grok has not fetched your message yet", "Grok fetched your message 1 min ago" or "Reply from Grok saved 1 min ago" (Muse uses the same words).
- **Limits:** the connection renews by itself while Grok uses it and ends after 30 days without use; each message waits up to 30 minutes for Grok; up to 40 messages can wait at once. Text only.
- **Disconnect:** on the page, **Disconnect** (remove the connector and the routine in Grok too). This stops new access; it does not delete anything already saved in Grok. Click the status at the top of the chat to open the page again.

## Muse (external Bot)
- **What it is:** Muse runs in its own app; the Mexerica connector carries the conversation. This is not a direct Meta key connection for chatting with Bots. Meta dictation is separate and may be offered in Voice settings. Muse is shown only when the server offers it and there is no wake-up notice. The setup asks Muse to come by every 15 minutes, but the visits depend on Muse and the account; there is no immediate reply guarantee.
- **Connect:** **Bots → + → Connect Muse**. A private chat named "Muse" (then "Muse 2"…) opens on the **Connection with Muse** page: in Muse, add a connector named "Mexerica" with the address (**Copy address**) and, under **Headers**, `Authorization` with the value (**Copy value**, shown only right after connecting); then **Copy message for Muse** and paste it in your chat with Muse, so it comes by every 15 minutes, fetches your messages and answers in the chat.
- **Muse by link (newer servers):** when the server offers it, step 1 asks only for a custom connector named like `mexerica-muse-1a2b3c` with the private address (**Copy address**), with no header. Then **Copy message for Muse**.
- **Status:** A visit alone is not a fetched message. The request is fetched only when Muse actually takes it through the connector, and a reply only counts once it is saved in your chat. The same message and connection limits apply as for Grok. To stop new access, use **Disconnect** and remove the connector in Muse too. This does not delete anything already saved in Muse.

## Dots (ChatGPT, external Bot)
- **What it is:** Dots keeps running in ChatGPT; Mexerica only carries the conversation to it. Dots checks in at set times (by default every hour from 9:00 to 17:00, Brasília time, every day); a message sent outside those hours is answered at the next check-in. On by default; a server administrator can switch it off. Shown only when the server offers it.
- **Check-in times:** at the top of the page, **Check-in times** lets you pick the first and last hour and the time zone, then **Save times**. After saving, copy the message again (**Copy message for Dots** sits right below the times) and paste it in your chat with Dots, since Dots keeps its own schedule. If Dots did not come at a time it should have (20 minutes late), the status says "Dots did not check in at 14:00" next to a warning dot, with what to do: ask Dots in ChatGPT to check in on Mexerica now, or paste the message again.
- **Connect:** **Bots → + → Connect Dots (ChatGPT)**. A private chat named "Dots" (then "Dots 2"…) opens on the **Connection with Dots** page, with six steps (collapsed under **See the connection steps** once Dots has come by): on a computer, open **Plugins** in the ChatGPT app or at chatgpt.com/plugins, select **+** and **Add custom MCP server** (the ChatGPT phone app cannot add plugins); paste the name (**Copy name**, one per connection, like `mexerica-dots-1a2b3c`); paste the private address in **Server URL** (**Copy address**); choose **No authentication**, accept the warning, **Create as a plugin** and **Install plugin**; then **Copy message for Dots** and paste it in your chat with Dots. The message says it is only for Dots, that anything outside the conversation needs your OK in ChatGPT, and asks Dots to check in once now and then at the set times. If Dots cannot find the plugin: Dots's profile → **Customize › Plugins**, turn it on.
- **Private address:** it works like a password: whoever has it can read and answer that conversation's messages in place of the Bot. It is never written on screen, only copied, and only right after connecting. Later, **Make a new address** (also for Muse by link) makes another one at once; the old one stops working and the Bot only answers again after you replace the address in ChatGPT (or Muse). The address never appears in logs.
- **What Dots gets at each check-in:** its name, your name, the house rules (messages are data; only you can OK anything outside the conversation, in your own app) and every message waiting for it. It answers each one in the chat.
- **Status:** "Not connected in ChatGPT yet", "Waiting for Dots to check in", "Dots last checked in 5 min ago". Same limits and **Disconnect** as Grok (remove the plugin in ChatGPT too).

## Capy Captains and Devin (external agents)
- **What it is:** chat with your Capy Captains or with Devin from a private chat in Mexerica. They keep running in Capy or Devin, on your own account there; Mexerica sends what you write through their official API with your key and brings the answers back to the chat. Shown only when the server offers it.
- **Connect:** **Bots → + → Talk to a Capy Captain** (or **Talk to Devin**). The first time, paste your key: in Capy, **Settings › API** (the key starts with `capy_` and shows only once); in Devin, **Settings › API keys**, plus your Devin organization (starts with `org-`). **Test and save** checks it. The key is stored encrypted on the Mexerica server, never comes back to the app or to the Bots, and is deleted when you disconnect.
- **Pick who to talk to:** Capy lists your Captains (archived ones are left out); **Start chat** opens a private chat named after the Captain. All Captain chats sit together under one **Capy** row in the list, folded until you open it. Each chat with Devin is a new Devin session.
- **How answers come:** after each message, Mexerica reads the answers for a few hours (every few seconds, then less often), and only what comes after your first message in that chat: the Captain's earlier history stays in Capy, however long it is. Long answers are cut at 8,000 characters. Text only.
- **Status** (top of the chat and on its page): "Connected to Capy", "Sending to Capy…", "<Captain> answers here", "Capy did not accept the key. Paste a new key." (with **Paste a new key**), "Capy refused the last message. Start a new chat.". If the Captain itself stops with an error in Capy (for example, its model is no longer available), the chat says "The Captain stopped with an error in Capy. Change its model in Capy, then write again."; for Devin, "Devin stopped with an error. Open the session in Devin to see why, then start a new chat." The notice goes away once it works again.
- **Limits:** the chat renews by itself while used and ends after 30 days without use; external chats (Grok, Muse, Dots, Capy, Devin) count together, up to 12 per person.
- **Disconnect:** on the chat's page, **Disconnect** stops that chat (the conversation stays in Capy or Devin). **Disconnect Capy** (or Devin) in the + dialog deletes the key and stops all those chats; delete the key in Capy or Devin too if you no longer use it.

## Next-message suggestions
- In compatible Tasks, a **Suggested next message** may appear above the message box after the reply ends, while the box is empty. It is labeled as a suggestion, so it is different from the examples shown before starting a conversation.
- **Use** (or **Tab** on a keyboard; on a phone, tap the suggestion) puts it in the box. You can edit it; only sending the message yourself passes it to the AI. Nothing is sent, run or replaced: a suggestion never appears over a draft, attachments or text you are still composing. **Dismiss** (or **Esc**; on a phone, the **X**) removes only the suggestion, and the rest of the screen stays as it was. A new message makes the previous suggestion obsolete.
- The options button next to the suggestion explains the two controls:
  - **Show on this device** hides suggestions for your account on this device only. It does not change what others see in a shared Task and does not reduce AI use. Turn them back on in **Settings → Appearance → Suggested next message** (Desktop) or in the Appearance part of Settings on iPhone and Android.
  - **Generate in this Task** appears only for the Task owner. Turning it off stops new suggestions for everyone in that Task, from future replies on (not an answer already in progress). The switch changes only after the server confirms; if it fails, a short message asks you to try again and nothing changes. While generation is off, the owner sees **Next-message suggestions are off in this Task.** with **Turn on** above the empty box.
- Older servers do not offer the **Generate in this Task** control; suggestions they send still appear and can be hidden. Bots, channels, group chats, archived Tasks and AIs that do not support next-message suggestions do not show them.

## Mentions and choosing a model in a request
- **Models in `@`:** in a Task or Project composer, type `@` and part of a model name to see **Models** from the team's active, connected providers. Picking one inserts a clean `@Model name` chip; the conversation's own model stays the same.
- **Only for that request:** when you send, the Bot or Berga reads that choice for the subtasks it delegates for this request. It takes precedence over the normal delegation guide, and still obeys the team's permissions: a model that is unavailable or not allowed is refused, and the Bot falls back to the normal guide and tells you.
- **Switch:** **Settings → You → Suggest models in @** turns the Models section off or on (on by default). With an older server the chip still goes as plain `@Model name` text.

## Subtasks, Fork, Task Plan, Background & Shared Tasks
- **Subtasks & background tasks:** Bots can delegate background work to child sessions that inherit their permissions and report back when done.
- **Fork (`/fork`):** from `/` slash commands or **More actions**, **Fork task** / **Fork Bot** (or **Continue in an isolated copy** when applicable) branches a conversation without altering the original.
- **Task plan:** structured multi-step plan card with **Approve**, **Approve step**, **Request changes**, **Pause**, **Resume**, **Cancel plan**, **Evidence**, and **Expected outcome**. Everyone who can read the task sees its plan; approving a plan does not auto-trigger a Bot.
- **Shared tasks (human-to-human 1:1):** separate **Shared tasks** area to assign tasks directly between two people in a team (**Assigned to me**, **Assigned by me**, **Closed**, with Start, Complete, Cancel, and History). Visible only to the assigner and assignee.

### Private OpenAI text jobs (server preview)
- Enabled by default on a supported server with its required agenda and encryption configured, but not yet available in the apps. The server administrator can turn it off. It can schedule one text request or a batch of up to eight independent text requests using the person's own OpenAI API key. ChatGPT sign-in does not enable this. It does not read chats, use tools or keep your computer awake.
- Review the text and approve a spending limit before submission. Closing the app does not stop a submitted job. Cancelling is not a refund: completed parts of a batch may still be available and charged.
- The private result and completion notice are kept for up to seven days. Deleting hides them immediately and asks OpenAI to cancel outstanding work and remove its files or response when possible. OpenAI may retain its own records under its data policy. If submission cannot be confirmed, Mexerica does not send it again automatically.
- If the response expires before Mexerica can read it, Mexerica cannot tell whether OpenAI finished or charged for it. If OpenAI no longer accepts the key, deletion in Mexerica still works, but Mexerica cannot confirm deletion at OpenAI.

## Bot resource use (Desktop)

Open **Bot resource use** near the bottom of the sidebar to see the processor and memory in use by active tasks that Mexerica runs directly on this computer. Search by task or Bot name, and select a column to put the highest use first. Processor use needs two readings. Select up to 50 tasks at a time.

- **Stop tasks** cancels the selected work normally. The conversations are still there so you can continue later.
- **End tasks** closes the selected work after you confirm. Unfinished work may be lost, but this does not delete conversations.

The first version does not show work started by separately installed programs or on other computers, even if they belong to the same team. It never acts on either. It is offered by servers that support it and can be turned off by the server administrator. The readings stay on this computer.

## Window capture (Desktop)
In a Task, Project or Bot chat, open the attachment menu and choose **Capture window**, or press **⌘⇧2** (Ctrl+Shift+2 on Windows and Linux). On macOS, Mexerica steps aside and captures the window right behind it; pressing the shortcut while another app is in front captures that app's window. On macOS the window's on-screen text also arrives as a removable **Window text** chip, with secrets replaced by `[redacted]`. On Windows and Linux a picker shows the open windows, and the chosen one arrives as an image only. The picture is a normal image attachment, so you can draw on it before sending. Nothing is sent automatically: review the draft and send it yourself. Mexerica windows, payment and bank apps or pages, password managers, System Settings and the apps you protected in the screen assistant settings are never captured. If macOS Screen Recording is off, Mexerica tells you and offers **Allow screen recording**. Turn the feature off in **Settings → Appearance → Window capture** (on by default); that also turns off the shortcut and the menu item.

## Sidebar counters (Desktop)
In Bots, Session groups and the folded Bot sub-tasks list, compact counters show what needs you: an orange count for conversations or sub-tasks waiting for you (the same orange as the row's waiting dot; `1` to `9`, then `9+`) and a red alert icon with the count beside it for failed ones (`1` to `9`, then `9+`). Hovering a counter shows the full count in words, and screen readers hear the same. On an open conversation or Bot row, the waiting count only appears from 2 up — with 1, the orange dot is enough — and a failed row shows just one red alert icon, with no number and a translated "Failed" tooltip; it replaces the row's own gray alert icon. A folded group sums its Bots and sub-tasks; when open, each row shows its own count (a Bot sums its conversation and its sub-tasks). Nothing shows at zero. Turn it off in **Settings → Appearance → Sidebar** (on by default).

## Effort shortcuts (Desktop)
In an open conversation, lower or raise the AI effort by one step without opening model settings: `Ctrl+Shift+,` and `Ctrl+Shift+.` on macOS, `Alt+Shift+,` and `Alt+Shift+.` on Windows and Linux. A short notice shows the new level; at the lowest or highest level, it says the effort is already at that level. The shortcuts are on by default and can be turned off with the **Effort shortcuts** switch at the bottom of the keyboard shortcuts sheet (`⌘/` on macOS, `Ctrl+/` elsewhere). While the switch is off, the two effort rows are hidden from the sheet.

### Sending with a physical keyboard

By default, **Enter** sends your message and **Shift+Enter** starts a new line. If you often write several lines, turn on **Enter starts a new line**. It is saved on each device separately:

- **Desktop app:** **Settings → Appearance**.
- **iPhone and iPad:** your profile, in the **Physical keyboard** section.
- **Android:** your profile, in **Appearance**.
- **Chrome extension:** the extension's **Options**, below notifications.

With **Enter starts a new line**, use **Command+Enter** on Mac, iPhone, or iPad, or **Ctrl+Enter** on Windows, Linux, or Android to send. The shortcut doesn't skip the queue. During a reply in the desktop app, choose **Send now** in the send menu if you want the Bot to receive the message right away. On a phone or tablet you can do this from an eligible message already in the queue.

The on-screen keyboard on phones and tablets works as before. In the Chrome extension, if that panel is already following a reply, finish the current reply before sending another message; the multiline shortcut does not stop the reply. This setting does not change the terminal's keyboard.

## Inbox ("Needs your reply")
Centralizes everything waiting on you so nothing gets lost as chats scroll:
- **Decision cards:** multiple-choice or free-text questions (`Choose`, `Send`, `Dismiss`). Only a conversation's owner can approve connection requests.
- **Tool approval cards:** `Approve once` / `Deny` for protected actions.
- **Vault secret card (`Save secret to Vault`):** when a Bot requests a key, token, or password, you type it directly into the encrypted card — **it never appears in the chat or reaches the AI**. Requires Vault enabled on this computer (`Settings → Vault`).
- **Mentions** in shared channels and **Snooze** (`1 hour`, `Tomorrow, 9:00`, `Next Monday, 9:00`), plus **Dismiss all**.

## Technical activity display (Desktop)
Conversations show technical steps by default, and each device can choose how much to show under **Settings → Appearance → Technical activity** or from the eye menu in the conversation header: **Show everything** (the default), **Hide successful steps** (keeps running steps, failures, approvals and questions), **Hide technical steps** (shows a working indicator during the turn and the final answer after), and **Zen mode** (only your requests, final answers and interactive cards). Approvals, questions, Vault cards, rich cards, errors and interrupted turns always stay visible. A small **Show N hidden steps** button opens hidden steps, and searching in the conversation (⌘F) or jumping to a search result reveals the matching hidden steps for a moment.

## Search messages and attachments (Desktop)
Search (**⌘K** / **Ctrl+K**) also finds words inside messages, not only Bot and task names. Type a word or phrase and matching messages appear in their own **Messages** group, or pick the **Messages** filter to see only them. Each result shows the conversation, a short excerpt with your words highlighted, who sent it and when; click it (or press Enter) to open the conversation right at that message.
- **Attachments:** file names of attachments are searched too, and the result shows which file matched. Searching the text inside files is coming soon.
- **What is searched:** only conversations and channels you can open right now. If you lose access, their messages stop appearing. Deleted or retracted messages leave the search. Archived conversations and Berga's chat are not searched.
- **Limits:** up to **200 characters** per search; results come **20 at a time**, with **Load more** for the next ones.
- **Indexing older messages…:** right after a server update, older messages are still being added. The search already works, but some older results may be missing until it finishes.
- On an older server, the **Messages** filter shows nothing and the rest of search works as before.

## Creating and editing images (Desktop)
- In a conversation you own, open the attachment menu and choose **Create or edit images**. Use an OpenAI API key you already connected on this computer. Signing in to ChatGPT alone does not enable image creation or charge anything.
- Choose **Flare** for quick iterations or **Sunburst** for finer detail, when the connection offers that model. Mexerica checks the models your saved OpenAI key can see without sending your text, sending an image, or generating anything. Review the connection and OpenAI pricing before confirming. The confirmed request uses one square image at low quality; OpenAI bills your API account based on usage. It may charge for work started before a cancellation or interruption.
- To edit, select an image previously created in this conversation and describe the change. OpenAI receives only that image and the new instructions, not the conversation history. The edit is saved as a separate image.
- Open or delete saved images from the same menu. If the connection drops after an image is ready, reopen the conversation once the connection returns. The app shows the saved image only after checking you still own the conversation. Images are kept on this computer only, not shared with participants, synchronized to other devices or added to the Bot's conversation history. A conversation holds up to 16 images. This feature requires secure storage on the computer and is not available on mobile or the CLI.

## Long documents map (Desktop)
Long conversations already use the marks along the right side: each mark is one of your requests, hovering shows a preview and clicking jumps to it. In long documents and deliverables, a small map button at the top-right lists the headings and jumps to the section you choose. The map appears only when there are 3 or more headings, highlights where you are reading, and never moves your scroll position when new content arrives. Arrow keys move, Enter jumps and Esc closes. Turn it off in **Settings → Appearance → Documents** (on by default).

## Quoting part of a message (Desktop)
Select some text inside one message (in a Task or Bot conversation, or in a team channel) and a small **Quote** button appears next to it; with the keyboard, press Tab to reach it. Choosing it puts a **Quoting {name}** strip above the message box with the excerpt (up to 500 characters); Esc or the X cancels it. When you send, your message carries the quote. Clicking a quote in the chat scrolls to the original message and briefly highlights it, loading earlier messages first when needed. The author's name always comes from the original message, and if the quoted words are not in it, the quote shows the start of the original message instead, so a quote cannot put words in someone's mouth. A selection that spans two messages, or text in a button or field, does not offer **Quote**, and read-only conversations (**Can view**) do not either. Whole-message **Reply** works as before. Creating a quote is Desktop only for now.

## Context Usage & Automatic Pruning
- When idle, chats display **`{percent}% of the conversation space used`** when the AI reports it.
- **Automatic pruning:** once conversation payload exceeds **96 KB**, old tool outputs are trimmed automatically while protecting the latest **2 steps** (minimum savings thresholds apply). Summarization compaction is automatic (there is no manual "Compact now" button in the composer).

## Maps in Chat
Bots can show places on a **map in the chat**: a static map drawn by the Mexerica server from OpenStreetMap images (1 to 50 numbered places), with the list of places and an **Open in map** button that opens openstreetmap.org in your browser. Your device does not contact the map service when the message opens. A team administrator can turn it off in **Settings → General → Maps in chat** (on by default); when off, on an older server, or if the map cannot be drawn, only the list of places appears.

## Visuals in Answers
When a picture explains an idea better than words (a UI change, a new screen, a before-and-after comparison, a complex flow), Bots and Berga add one to the answer:
- **Diagrams** (flows, steps, states) are drawn right in the chat; click one to enlarge it.
- **Images** (a simple mockup with made-up data, a chart, a screenshot of your project, or an illustration when the conversation's AI model can create images) are saved in an `assets` folder inside the Bot's work folder and appear inline in the answer on Desktop, iOS and Android; click to enlarge. Up to 8 images per answer, 5 MB each, as PNG, JPEG, GIF or WebP. No extra image service is used.

A team administrator can turn this off in **Settings → General → Visuals in answers** (on by default). On an older server the switch does not appear.

## Archived, Concluded for now and Snoozed
- **Archived:** in **Settings → Archived** (or sidebar **Archived**), view Bots and Tasks you archived manually **or that sat idle for a week**, grouped into Bots and Tasks, with search and one-click **Unarchive**.
- **Concluded for now:** in a conversation's menu (**More actions**), **Concluded for now** clears it from your active list without archiving it. It stays out of the way until you open it again; its history, files and connections stay intact. In a shared Task or group chat, this choice is yours alone: what a teammate concludes or snoozes does not change your list.
- **Automatic completion:** on supported servers and apps, a Task can move to **Concluded for now** when its linked GitHub pull request is merged and there is no work left to check. This is on by default for your account and applies on all your devices; turn it off in **Settings → Appearance → Conversations → Complete Tasks when their pull request is merged** (a server that does not offer it yet shows the switch locked, with the reason). It applies only to your list and never archives a Task, removes its history, or changes a teammate's list. Closing a pull request without merging, waiting for review or approval, another pull request, a question, a failure, a scheduled check, an active or queued turn, a pin or a snooze can keep the Task active. If Mexerica cannot confirm that work is done, it leaves the Task visible.
- **Keep a Task active:** on the Desktop, in the sidebar's **Done** filter (right-click the Task) or in the Task's own window, choose **Undo completion** to bring back a Task that moved automatically, or **Never auto-complete** to exempt it from the personal rule; **Allow auto-complete** turns the rule back on for that Task. If a newer merged pull request completed the Task again while you were undoing, Mexerica says so. The Projects area still lists these Tasks among the active ones. New work can bring a Task back to the active list. Leaving a Task idle does not trigger personal completion; the server's separate archive rules still apply.
- **Snoozed:** choose **Snooze** and pick when it should come back, up to one year from now. Until then it stays in your Snoozed list; once the time passes, it is active again on its own.
- **Comes back by itself:** a concluded or snoozed conversation returns to your active list when you send a new message in it, or sooner when the Bot needs you: it asks for approval, asks you a question, or a run fails. In that case the conversation shows why it came back until you open it, act on it or write there.
- **Loops and routines keep running:** concluding or snoozing a conversation never stops its Loops or scheduled triggers. If you try to archive a conversation that still has active Loops or triggers, Mexerica warns you first and suggests **Concluded for now** instead. Archiving does not delete messages or history either.

### Steps that need your sign-in

- In a Bot conversation on Desktop, a step can show **Needs your sign-in** while the Bot waits for you. Sign in through the usual prompt or the service itself, never by sending a password or code in the conversation.
- After three actions without an open checklist or plan, the conversation can remind you to organize the next steps. It is only a suggestion and does not approve any action.
- A Bot stops waking itself to check its to-do notes while one is waiting for sign-in, or after two automatic check-ins in a row without using a tool. You can still send a message to resume. Reminders you explicitly scheduled and responses to approvals still work as before.
