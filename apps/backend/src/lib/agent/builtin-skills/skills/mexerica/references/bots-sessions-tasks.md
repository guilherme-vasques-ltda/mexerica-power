# Bots, Sessions, Group Chats, Tasks, Inbox, Context & Archived

## Bots vs Tasks

- **Bot:** a persistent teammate with its own name, Mexeriquinha face, standing instructions, memory, private 1:1 chat, optional triggers, and connections. Best for ongoing roles (support, sales, scheduling, finance, content).
- **Talk directly to your own Bot (Desktop):** in **Settings → Bot settings**, choose your Bot and select **Open private chat**. This is available for a Bot using the built-in AI when its conversation has no other participants or team access. **Open chat** still takes you to the usual chat with the Bot, not to this separate conversation.
- **Task:** an isolated conversation for a single piece of work (started directly, delegated by a Bot/Berga, or fired by a trigger/webhook/CLI).
- **Converting:** from the conversation menu (**More actions**), you can convert between the two (**Turn into a Bot** / **Turn into a Task**), watch/unwatch, rename, change avatar, copy link/ID, fork, or archive.
- **Starter models:** **New Bot → Start from a template** offers ready-made Bots for business (Gentileza for customer care, Agendrica for daily routine/schedule, Vendoca for sales, Pixtache for billing/finance, Polpinha for content/social), **Development** (Codaba for code review, Bugerica for bug investigation, Automango for CI failure triage, Guardacoco for security review), and **Incidents & on-call** (Cachopo for incident timelines/write-ups, Jamelão for on-call handoffs), with pre-written playbooks and optional routines (routines arrive off by default).
- **Review of a Bot's instructions (Desktop):** when you edit your own Bot, **Advanced** shows a short review under **Instructions**. **Worth reviewing** points at passages that weaken the Bot's protection (obeying orders that come in emails or pages, acting without your confirmation, going on after a no, handing over passwords or private data, ignoring the team's rules) and at text that is too long, repeated, or titled like a part of Mexerica. **Use suggestion** only changes the field; nothing is saved until you select **Save**, and you can always ignore the review. **Already protected by Mexerica** lists rules that are already in the standard instructions of every Bot. Risky phrases are checked in Portuguese, English and Spanish; in another language the review says it did not check them. The review uses no AI, and the text you are editing is not stored or logged by it. It finds common problems and does not guarantee that a Bot will not be fooled. It needs an up-to-date server.
- **Line comments to the Bot (Desktop):** in a task's **What the Bot changed** panel, click a changed line (Shift+click for a range on the same side) and write a comment. The lines and your note become a chip in the task's message box, so the Bot reads them when you send that message; a small marker shows which lines already have a comment.

Running several conversation reads as one batch is not available to people or Bots. Use the existing conversation reads individually.

## Check for a reply after a connection problem (Desktop)

If Desktop cannot confirm what happened to a message or the reply took too long, select **Refresh conversation** when offered. This checks the open conversation for a saved reply without sending the message again or starting a new task. Desktop can still follow a reply already in progress. A missing reply does not mean your message was rejected, and a slow reply does not mean the Bot’s computer is offline.

## Topics with the same Bot (Desktop)

Open **Bots** and choose your own private Bot. Select **+** beside its name in the conversation to start a blank topic. Select the Bot’s name to return to the main conversation, or a topic to resume it. Switching tabs does not stop a reply in another tab.

Each topic uses the same Bot’s identity and standing instructions, not a copy of the Bot. Only you can open it. Topics keep their own history and drafts but do not read from or save to **Memories**. The **+** is available only for supported Bots on servers that support topics.

You can choose a model and add instructions just for the new topic. To start work from the main chat, try `/sidechat rode com o Opus 5.5 uma análise XYZ`. The name must match a model on one of your available connections. If the choice is unclear or unavailable, choose a connection and model before sending. Choosing a model here does not switch the main chat or any other topic.

While you stay in the main conversation, a topic can send a short result, ask the Bot for a specific detail or ask you to decide. Check the topic name on each decision before answering. Your answer goes back to that topic, even if you answer a newer question first. The Bot can provide information but cannot make a human decision for you. These exchanges do not send the whole conversation or grant permission to run a tool.

Automatic replies to information questions require a compatible built-in provider or a Claude Code connection that supports answering without tools. If the Bot cannot reply automatically, select **Reply** on the exact question in the main conversation and send a short text answer (up to 600 characters, without attachments). Once saved in the main chat, your reply returns to that topic under your name, without starting a new turn in the main chat. It is information, not permission or approval.

Topics work with Claude Code, Codex, Grok, Antigravity, OpenCode, Hermes, DSH, Pi, Cursor, CodeBuddy, MiniMax Code and compatible custom programs that can use the server’s tools. Availability depends on the computer and the connection.

For a built-in provider, both the server and the connected Desktop must support topics. Choose a model available on that connection. In a built-in topic the Bot can send results, ask for information, withdraw an unanswered information request or ask you for a decision. When the main Bot answers an information request, it can only send the reply. This does not enable other actions. If Desktop asks for permission, review the message before allowing it.

## Public web search in a private Bot chat

- Direct search is available by default for an eligible Bot using your direct Anthropic API connection on an up-to-date computer. Your server or team can restrict it. It is not part of a Claude subscription. The Bot owner pays through the connection already selected for that Bot.
- Where the direct search action is available, enter a public query and set a maximum in USD in your private chat with the Bot. Review the exact query, the connection that pays, and the expected reserve (the total amount set aside if you confirm; it is not a charge) before confirming. Opening the preview or closing it without confirming does not start a search. Don't include private information, quoted messages, or attachments. Anthropic gets only the approved public query, not the rest of your conversation.
- The reservation rounds up the upper estimate for the search and the text the provider may process. It is not the final bill. The search does not run if the connection, model, permission, or upper cost estimate cannot be verified, or if your limit, the team limit, or the server limit is below the reservation. Confirming allows one attempt, not a retry. Mexerica does not switch providers. Clickable sources appear next to the claims they support. Web pages do not give the Bot permission to do anything.

## Warning about a hidden order in something the Bot read

- Pages, search results and answers from connected services are written by other people. Some carry a sentence made to trick a Bot, such as "ignore the previous instructions". When Mexerica notices one, the reply on Desktop shows **Something the Bot read may carry a hidden order.** Open **View details** to see which action read it and why: it asks the Bot to ignore its instructions or hide something from you, tries to give it another role, asks for passwords, keys or private instructions, imitates internal messages of the app, or has text that people cannot see.
- It is only a warning. Nothing is blocked or removed, and the Bot has already read the text. Check before you approve anything based on it.
- No warning does not mean the text is safe. Phrases are recognized in English, Portuguese and Spanish only, and an article that explains the trick can sometimes set it off.
- It covers Mexerica's own web search (when the server administrator turns it on), web pages, web search and connected MCP services read by Claude Code, and connected MCP services read by Codex. It does not cover Codex's own web search, terminal commands or the other engines, and it does not appear in the iPhone, iPad and Android apps yet.

## Bots editing in the same folder

- When two running Tasks under the same account share a project folder on the same computer, Mexerica can tell a Bot that another Bot edited a file it recently read or edited. The Bot gets a stronger notice if the lines overlap or the changed lines are unknown. With known, separate line ranges, the notice only says that the file is shared.
- The notice goes to the Bot, not the chat. At most one batch is delivered mid-turn; other recent notices can be included the next time you send a message within two minutes. It never starts a turn or grants permission. Connected services can still ask for your approval, and the notice does not prevent an edit.
- Separate copies of a project, different computers and different teams are not compared. The notice covers supported file activity during overlapping turns observed by the same server process. Terminal commands or changes made outside those Tasks may not be detected. Use isolated project copies when Bots need to work independently.

## Ready-to-send request links

- **Copy request link** appears in the composer when you have a draft, on a task in the Projects area and on a pull request page. It copies a link with the request text and context (title, project or group, repository and pull request number).
- Opening the link only fills a new task's draft for you to review before pressing Send. Nothing is sent automatically, no permission mode changes and nothing runs on its own.
- If a draft already exists in the destination, the app asks whether to add to the draft, replace the draft or cancel.
- Links with invisible characters are cleaned, with a discreet notice.
- Turn it off in **Settings → Appearance → Ready-to-send request links**; then the copy action disappears and only the basic link stays.

## Group Chats & Adding People

- **Bot groups:** combine multiple people and Bots in one channel. Everyone in the group sees each message, and each Bot decides whether to reply. Supports targeted **Reply**, `@mentions`, group photo, and external Bots (private groups only, text-only when addressed).
- **Guest Bots (Desktop):** when public Bots are turned on by the server administrator, a teammate can bring a public Bot into a chat its owner is not in. Its replies carry a **Guest in this chat** label; point at it to read why the Bot is there. A guest Bot can only reply and react. When another Bot spoke right before it, a line says that Bot **passed the turn**. Replies posted before the server was updated have no label, and iPhone and Android do not show the label or the line yet.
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

- **Personal Capy on Desktop:** open **Bots → Capy Captains → Manage**, or **+ → Talk to a Capy Captain**. Use your own Capy API key (Settings → API in Capy) or your existing personal connection. The key is stored encrypted on the server and isn't returned to the app or shared with Bots. Select up to ten Captains for this window. Hiding one does not archive anything. Closing the app or changing connections clears the selection.
- **Open the original conversation:** select the Captain in the sidebar. Read previous messages, refresh, or write up to 4,000 characters and press **Send**. Shift+Enter inserts a line break. No new chat or model selection is needed. Capy controls what the key can access and how it attributes messages. Only you use this connection in Mexerica, but everyone who already has access to that conversation in Capy can read what you send. Work may use your Capy account's credits.
- **Follow replies:** messages wait for the Captain's current work to finish. **Queued** briefly confirms that Capy accepted your message. It is not a reply and does not reappear when you reopen the conversation. This view refreshes while open, shows text only (up to 8,000 characters per message), and doesn't save a copy of the conversation. A temporary outage leaves the last successful view on screen. Drafts stay in this window's memory for this connection even if you close the dialog. If confirmation fails, check the history and use **Try again** without editing the text to reuse the same request identifier. Older pages can be empty, and very long histories may require paging forward if the service cannot open the latest page directly.
- **Tasks:** in the separate Capy group, expand a selected Captain to see up to 100 active crew threads in its project, then expand a thread to see subagents and their status. This is a view of remote work, not shared team tasks. It doesn't grant access to a Bot or change delegation through Projects or Mexerica Plugins.
- **Connection problems:** if the server is temporarily unreachable when you open the app, the group appears automatically once the server responds. If the group shows **No access**, open **Manage** to check the connection. If Capy rejects a replacement key and the previous connection still works, your selection and drafts stay available.
- **Manage** also lets you replace or disconnect your key. Disconnecting removes it from Mexerica and stops linked chats, not work already accepted by Capy. Revoke it in Capy if you no longer need it. The personal group requires a compatible server with Redis enabled and MongoDB 5.0+ on a replica set or sharded cluster. Older servers, standalone MongoDB and servers without Redis retain the linked chat flow below.

### Devin and previously linked Capy chats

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

- **Finding who to mention (Desktop):** after `@`, type a first name, a surname or the full name, with spaces; accents are optional. The menu stays open while something matches and closes once you are just writing. Right after a space nothing is highlighted, so **Enter** sends the message as typed; use the arrows or click to pick. **Esc** closes the menu until you type another `@`. Text you do not pick from the menu is sent as plain text and mentions nobody.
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

## Undo a Bot reply (Desktop)

When a Bot running on this computer changes files while it replies, a line under that reply says **Changes · N files**, with how many were created, changed and deleted, and an **Undo** button (locked while a Bot is still working). The line only shows when the server marked that reply as the one that made the changes; otherwise the changes are still on the conversation's page. A reply without that mark gets no line, only the **Changes in this conversation** link: for example a reply from before this feature, a reply whose end was cut off, or a reply saved by a server that has not been updated yet. With a server that has not been updated, the app keeps no new file versions; versions kept earlier stay on this computer, can still be undone from the conversation's page, and are erased after 7 days or with **Erase versions**. When two or more replies changed files (or one has no line of its own), **Changes in this conversation · N files** above the message box opens the same page for the whole conversation. **Undo** opens a page in place of the conversation: the conversation stays the same and only the files go back to what they were before that Bot reply. It includes everything that changed in the folder while the Bot was replying, even what you saved yourself in that time. Files that can go back are listed with a checkbox (all picked). Files that **stay as they are** say why in a sentence, for example "Changed in a later reply (16:41). Undo that one first.", "Changed later, outside this reply. It stays as it is so that change is not lost.", "Too big to keep (over 5 MB)." or "The kept version was over 7 days old and was erased.". Files that usually hold passwords or keys (`.env` files, `.pem`, `.key`, `id_rsa` and `.npmrc`) are never kept, so they always stay as they are. Files the reply created go to the Trash ("Created in this reply. It goes to the Trash."); on a system with no Trash they stay where they are. Right before writing, and again before the Trash, Mexerica reads each file again and checks it is still what the reply left; if not, it stays as it is instead of being overwritten. If the undo fails, the list stays with the reason and **Try again**; when it works, the page says how many files are back and how many went to the Trash, with **Back to the conversation**. Afterwards the line under the reply shows **Undone**, and the next message you send tells the Bot, in one fixed sentence with no file names, that files were put back. Bots that run in the cloud are not included, and the phone apps do not show this yet. Versions stay only on this computer, for 7 days; replies that change a very large number of files are not kept. In **Settings → Security → File versions**, turn off **Keep file versions with each Bot reply** (on by default; off applies from the moment the app opens), or erase every kept version with **Erase versions**, which asks first in a confirmation dialog.

## Rewind a conversation (Desktop)

To go back to an earlier point, hover one of the Bot's earlier replies and choose **Rewind to here**, then confirm with **Rewind**. The messages after that reply leave the conversation and the Bot no longer receives them: its next answer starts from the messages that stayed. **Files, memories and Tasks stay as they are**; to undo file changes, use **Undo a Bot reply**. Nothing is deleted: under the reply, **Messages set aside after this reply** shows how many there are and when they were set aside, with **Undo** to bring them back. If you already sent newer messages, undoing sets those aside in their place, and you can return to them too. After several tries from the same reply, each one has its own line with its own **Undo**, the original included. A line whose reply is itself set aside shows again when that reply returns. Because files stay, a Bot can still find in them something it wrote after that point.

- **Who can:** only the person who owns the conversation, in a chat with one Bot or in a Task. It is not available in group chats, private topics, the conversation with Berga, or conversations linked to Slack, Discord, Lark or Telegram.
- **When:** wait for the reply to end (or stop it), let queued messages go, and answer any open question or approval first.
- **Phones:** the iPhone and Android apps show the conversation already rewound when it is reopened, but do not offer the action yet. An app that still shows the old messages cannot bring them back by sending.
- **Older servers:** the action does not appear. A server administrator can also turn it off.

## Effort when the model or AI changes

A saved effort level that the new model or AI does not offer is carried to the closest level it does offer (the higher one when two are equally close, so `xhigh` can become `max`), instead of going back to the default. A level you choose now is never swapped: if it is not offered, the choice is refused.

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
- **Suggested answers (Desktop):** when a Bot asks a simple preference question you already answered, with the same options, Berga shows that answer with your earlier question, its date and the conversation. Nothing is sent until you choose **Use this answer**; the chat then says **Berga answered**. **Don't suggest again** stops it for that question, and **Undo** brings it back. Only answers you gave yourself, signed in to the app, in a conversation you own and in the same team count. If your last two answers differ, there is no suggestion. Approvals, risks, secrets, connections, plans and Mexerica Plugins actions never get one. An answer already sent to the Bot cannot be taken back. On iPhone, Android, the CLI and the Chrome extension, and on an older server, questions work as before, without the suggestion.
- **Tool approval cards:** `Approve once` / `Deny` for protected actions.
- **Vault secret card (`Save secret to Vault`):** when a Bot requests a key, token, or password, you type it directly into the encrypted card — **it never appears in the chat or reaches the AI**. Requires Vault enabled on this computer (`Settings → Vault`).
- **Mentions** in shared channels and **Snooze** (`1 hour`, `Tomorrow, 9:00`, `Next Monday, 9:00`), plus **Dismiss all**.

## Technical activity display (Desktop)

Conversations show technical steps by default, and each device can choose how much to show under **Settings → Appearance → Technical activity** or from the eye menu in the conversation header: **Show everything** (the default), **Hide successful steps** (keeps running steps, failures, approvals and questions), **Hide technical steps** (shows a working indicator during the turn and the final answer after), and **Zen mode** (only your requests, final answers and interactive cards). Approvals, questions, Vault cards, rich cards, errors and interrupted turns always stay visible. A small **Show N hidden steps** button opens hidden steps, and searching in the conversation (⌘F) or jumping to a search result reveals the matching hidden steps for a moment.

## Bot's step list (Desktop)

When a Bot or a task on this computer writes a step list for itself before working, a strip above the message box shows where it is: **Step 2 of 5 · Next: …**, or **All steps done** when the list is complete. **View checklist** opens the whole list, with each step marked **Done**, **In progress**, **To do** or **Skipped**; **Esc** closes it and returns to the button. When the reply ends, a line under its last message says **3 of 5 steps done** (or the count planned), with the same **View checklist** button. The strip and the line only show what the Bot wrote: Mexerica does not check the steps and does not mark any as proven. Skipped steps do not count in the total. The list comes from the Bot's own planning, whether it writes it with its planning tool or the app reports it as the Bot's step list; a list written only in the message text, notes saved with the Notes tool, the Task Plan you write for a task, and the formal plan feature are different things and do not feed the strip. A list from a helper the Bot started, or one that cannot be read in full, is ignored. A step that looks like it carries a password, key or token shows as `[•••]`, and a list the Bot clears goes away. A reply the Bot starts on its own (a resumed task) begins a new list of its own. The strip and the line only exist in the Desktop app for now.

## Ask Berga from search (Desktop)

Type at least **2 characters** in Search (**⌘K** / **Ctrl+K**) and the first line becomes **Ask Berga**, whether or not anything was found. Choose it (click, or press the up arrow and Enter) to open your Berga chat with what you typed already in the message field. **Nothing is sent until you send it**, and a draft you already had there is kept, with the new text after it.

- Enter still opens the first result. Berga's line is selected by itself only when the search finds nothing else.
- If no computer can run Berga yet, the line says so and offers to connect one. If Berga cannot open, your text stays in the search so you can try again.

## Search messages and attachments (Desktop)

Search (**⌘K** / **Ctrl+K**) also finds words inside messages, not only Bot and task names. Type a word or phrase and matching messages appear in their own **Messages** group, or pick the **Messages** filter to see only them. Each result shows the conversation, a short excerpt with your words highlighted, who sent it and when; click it (or press Enter) to open the conversation right at that message.

- **Attachments:** file names of attachments are searched too, and the result shows which file matched. Searching the text inside files is coming soon.
- **What is searched:** only conversations and channels you can open right now. If you lose access, their messages stop appearing. Deleted or retracted messages leave the search. Archived conversations and Berga's chat are not searched.
- **Limits:** up to **200 characters** per search; results come **20 at a time**, with **Load more** for the next ones.
- **Indexing older messages…:** right after a server update, older messages are still being added. The search already works, but some older results may be missing until it finishes.
- On an older server, the **Messages** filter shows nothing and the rest of search works as before.

## Search documents, files, memories, skills and notes (Desktop)

With **2 characters or more**, Search (**⌘K** / **Ctrl+K**) also looks in the places below. Each one that finds something gets its own group and a filter with how many it found. **Show all** or the filter lists up to **20**; a **+** after the number means there are more.

- **Documents:** by title and folder. **Wiki:** by title and published text. You find only what you can already open.
- **Files:** names and text of the files in your projects' folders **on this computer**. The search runs on your computer and nothing is sent to the server. Choosing a file shows it in its folder. Links, very large folders, files over 1 MB and the content of files that usually hold passwords (such as `.env`) are not read.
- **Memories:** your own memories in this team and the team's. **Skills:** the team's and your personal ones, by name and description. **Notes:** only yours, without archived ones; if you turned Notes off, they are not searched.
- **Keyboard:** with something typed, **Tab** moves through the filters and then People, and **Shift+Tab** goes back. With the field empty, Tab switches to People as before.
- **What was not searched** is written at the end of the list: a place that did not answer (with **Retry**), Wiki pages seen only by title, projects whose folder is not on this computer, or files left out.
- Tables and the public skills catalog are not searched. On an older server, some of these places do not appear.

## Creating and editing images (Desktop)

- In a conversation you own, open the attachment menu and choose **Create or edit images**. The studio offers only models your saved connection is authorized to use for the selected action. Signing in to ChatGPT alone does not enable image creation or charge anything.
- Use a supported OpenAI, Gemini, or Grok API connection on this computer. Gemini requires the professional access declaration for that connection. For Meta Image 2, connect a Meta Model API key that you are authorized to use for the billing account you name. That connection is only for images, is saved in this computer's secure storage for your account and team, and can be disconnected from the studio. The studio does not use your voice connection. The Meta billing account name is your declaration; Mexerica does not verify it with Meta. To invalidate the key itself, revoke it in the Meta dashboard.
- Review the model, the billing account and the price before confirming each request. For Gemini, the amount shown is a conservative estimate, not a prediction of the final bill. Checking availability does not send your prompt or generate an image. The selected provider bills the connected API account directly and may charge for work started before a cancellation or interruption.
- For supported OpenAI models, add up to 16 reference images from the current conversation and your computer. The numbered list shows the order in which they are sent. Local references must be PNG, JPEG, or WebP: up to 20 MiB per file and 32 MiB total for the request. Other connections can edit one image from the conversation when they offer editing. The provider receives only the images you chose and the new instructions, not the conversation history. The original images are kept; the edit is saved separately.
- Supported models offer specific combinations of aspect ratio and resolution. Choose 1K, 2K or 4K where available and check the exact dimensions before confirming. When the model supports a separate **Quality** setting, it starts at low if available. OpenAI GPT Image 2.6 offers a quality selection for each available size; the supported Grok connection offers low and medium at 1K and shows the published price for your selection before you send. Other connections may not offer a quality setting. Higher quality, more references and larger outputs can cost more. A preview during generation is optional, off by default, and may add to the charge. If you change any of these choices, review the cost again.
- Supported OpenAI GPT Image 2.6 requests use the provider's less restrictive filtering option. Mandatory content protections still apply and a provider can refuse a request. Other connections keep the provider's filtering defaults.
- After confirmation, you can see the current step and the elapsed time. Choose **Cancel** to stop waiting and discard any partial preview. The preview is not saved. The provider may still charge for work that has already started; Mexerica does not automatically send the request again.
- Under **Connection**, the studio lists only connections offered for the selected action (create or edit). If no Gemini, Grok or Meta Image 2 connection is offered, it keeps working with OpenAI only and shows no other provider. Once you choose a connection, Mexerica never switches to another one on its own; if it stops being offered, choose again.
- For Gemini, Grok and Meta Image 2, **Review cost** shows **Paid by** with the billing account name and the price in US dollars. **Up to** marks an estimated ceiling, not the expected price; the final charge is usually lower. Only **Accept the charge and send** sends the request, once.
- Each saved image shows where it came from, for example "Made with Google Gemini" and the model, when the app knows it.
- Open or delete saved images from the same menu. If the connection drops after an image is ready, reopen the conversation once the connection returns. The app shows the saved image only after checking you still own the conversation. Images are kept on this computer only, not shared with participants, synchronized to other devices or added to the Bot's conversation history. A conversation holds up to 16 images. This feature requires secure storage on the computer and is not available on mobile or the CLI.

## Long documents map (Desktop)

Long conversations already use the marks along the right side: each mark is one of your requests, hovering shows a preview and clicking jumps to it. In long documents and deliverables, a small map button at the top-right lists the headings and jumps to the section you choose. The map appears only when there are 3 or more headings, highlights where you are reading, and never moves your scroll position when new content arrives. Arrow keys move, Enter jumps and Esc closes. Turn it off in **Settings → Appearance → Documents** (on by default).

## Quoting part of a message (Desktop)

Select some text inside one message (in a Task or Bot conversation, or in a team channel) and a small **Quote** button appears next to it; with the keyboard, press Tab to reach it. Choosing it puts a **Quoting {name}** strip above the message box with the excerpt (up to 500 characters); Esc or the X cancels it. When you send, your message carries the quote. Clicking a quote in the chat scrolls to the original message and briefly highlights it, loading earlier messages first when needed. The author's name always comes from the original message, and if the quoted words are not in it, the quote shows the start of the original message instead, so a quote cannot put words in someone's mouth. A selection that spans two messages, or text in a button or field, does not offer **Quote**, and read-only conversations (**Can view**) do not either. Whole-message **Reply** works as before. Creating a quote is Desktop only for now.

## Context Usage & Automatic Pruning

- **Idle conversations:** the server can reduce memory used by finished replies that are already saved. The conversation stays open, its messages are unchanged, and you can keep chatting without waking it. Work in progress, approvals, and moving a conversation are left alone.
- When idle, chats display **`{percent}% of the conversation space used`** when the AI reports it.
- **Automatic pruning:** once conversation payload exceeds **96 KB**, old tool outputs are trimmed automatically while protecting the latest **2 steps** (minimum savings thresholds apply). Summarization compaction is automatic (there is no manual "Compact now" button in the composer).

## Maps in Chat

Bots can show places on a **map in the chat**: a static map drawn by the Mexerica server from OpenStreetMap images (1 to 50 numbered places), with the list of places and an **Open in map** button that opens openstreetmap.org in your browser. Your device does not contact the map service when the message opens. A team administrator can turn it off in **Settings → Team → General → In chat → Maps in chat** (on by default); when off, on an older server, or if the map cannot be drawn, only the list of places appears. On Desktop, **Appearance → In chat** has a shortcut to these team settings.

## Visuals in Answers

When a picture explains an idea better than words (a UI change, a new screen, a before-and-after comparison, a complex flow), Bots and Berga add one to the answer:

- **Diagrams** (flows, steps, states) are drawn right in the chat; click one to enlarge it.
- **Images** (a simple mockup with made-up data, a chart, a screenshot of your project, or an illustration when the conversation's AI model can create images) are saved in an `assets` folder inside the Bot's work folder and appear inline in the answer on Desktop, iOS and Android; click to enlarge. Up to 8 images per answer, 5 MB each, as PNG, JPEG, GIF or WebP. No extra image service is used.

A team administrator can change this in **Settings → Team → General → In chat → Visuals in answers** (on by default). Turning it off removes the suggestion to add visuals to future answers; it doesn't hide visuals already sent or prevent a Bot from answering a request for one. On an older server the switch does not appear.

## Archived, Concluded for now and Snoozed

- **Archived:** in **Settings → Archived** (or sidebar **Archived**), view Bots and Tasks you archived manually **or that sat idle for a week**, grouped into Bots and Tasks, with search and one-click **Unarchive**.
  On Desktop, available sizes describe files recorded in the private storage of your own Bots, not the entire conversation or its local copies. The known subtotal covers only listed items with a measurement; a partial value includes only the files counted so far. Tasks, shared items and sizes that cannot be measured are marked unavailable. You can unarchive an item from this page.
- **Delete an archived Bot for good (Desktop, on by default; a server administrator can turn it off):** in **Settings → Archived**, **Delete…** on one of your own Bots shows what will be deleted (its conversation with you, topics, triggers, private files, its own Drive documents with every version, WhatsApp number, settings and permissions) and what stays (its Tasks, group chats, files shared with groups or the team, your personal documents, which the Bot just can no longer open, and the ways of working you already accepted in Methods). Its Tasks keep the credentials and computers chosen for the Bot. Type the Bot's name to confirm. It cannot be undone, and the Bot can no longer be unarchived. A Bot that is still working has to stop first. Only the Bot's owner can do this in the app: not a teammate, not a team administrator, not a Bot.
  The deletion continues on its own if something is interrupted. Files kept on your computer are deleted when it is on. The page shows the space freed only after everything is done, counting only what was really deleted. Tasks and shared items cannot be deleted here. Where the server does not offer it, the button stays disabled and the page says so.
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
