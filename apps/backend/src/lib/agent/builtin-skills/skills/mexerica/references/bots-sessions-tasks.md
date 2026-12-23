# Bots, Sessions, Group Chats, Jobs, Inbox, Context & Archived

## Bots vs Jobs

- **Bot:** a persistent teammate with its own name, Mexeriquinha face, standing instructions, memory, private 1:1 chat, optional triggers, and connections. Best for ongoing roles (support, sales, scheduling, finance, content).
- **Talk directly to your own Bot (Desktop):** in **Settings → Bot settings**, choose your Bot and select **Open private chat**. This is available for a Bot using the built-in AI when its conversation has no other participants or team access. **Open chat** still takes you to the usual chat with the Bot, not to this separate conversation.
- **Job:** an isolated conversation for a single piece of work (started directly, delegated by a Bot/Berga, or fired by a trigger/webhook/CLI).
- **Jobs and tasks are different things:** a **task** (*tarefa*) is what a person does and lives in **My tasks** or **Shared tasks**; a **job** (*trabalho*) is what a Bot does and lives in **Jobs**. The part of a job a Bot hands to another conversation is a **helper job** (*trabalho auxiliar*, formerly *subtask*). In every language the app uses two different words for them.
  - Until December 2026 the app called jobs **Tasks** (*Tarefas*), so people may still say "task" for a Bot's work. "Create a task to call the client tomorrow" is an entry in **My tasks**; "create a task for the Bot to fix the site" is a job. When the request fits both, ask one short question before creating anything: is it for the person to do, or for a Bot?
- **Converting:** from the conversation menu (**More actions**), you can convert between the two (**Turn into a Bot** / **Turn into a Job**), watch/unwatch, rename, change avatar, copy link/ID, fork, or archive.
- **Starter models:** **New Bot → Start from a template** offers ready-made Bots for business (Gentileza for customer care, Agendrica for daily routine/schedule, Vendoca for sales, Pixtache for billing/finance, Polpinha for content/social), **Development** (Codaba for code review, Bugerica for bug investigation, Automango for CI failure triage, Guardacoco for security review), and **Incidents & on-call** (Cachopo for incident timelines/write-ups, Jamelão for on-call handoffs), with pre-written playbooks and optional routines (routines arrive off by default).
- **Review of a Bot's instructions (Desktop):** when you edit your own Bot, **Advanced** shows a short review under **Instructions**. **Worth reviewing** points at passages that weaken the Bot's protection (obeying orders that come in emails or pages, acting without your confirmation, going on after a no, handing over passwords or private data, ignoring the team's rules) and at text that is too long, repeated, or titled like a part of Mexerica. **Use suggestion** only changes the field; nothing is saved until you select **Save**, and you can always ignore the review. **Already protected by Mexerica** lists rules that are already in the standard instructions of every Bot. Risky phrases are checked in Portuguese, English and Spanish; in another language the review says it did not check them. The review uses no AI, and the text you are editing is not stored or logged by it. It finds common problems and does not guarantee that a Bot will not be fooled. It needs an up-to-date server.
- **Line comments to the Bot (Desktop):** in a job's **What the Bot changed** panel, click a changed line (Shift+click for a range on the same side) and write a comment. The lines and your note become a chip in the job's message box, so the Bot reads them when you send that message; a small marker shows which lines already have a comment.

Running several conversation reads as one batch is not available to people or Bots. Use the existing conversation reads individually.

## Sending with no internet

When there is no internet, or it drops before the server has your message, press **Send** as usual. The message and its attachments leave the message box and wait just above it under **Queued on this device**. This works for the first message of a new conversation and for the ones after it.

- **Nothing is lost:** you can leave the conversation or close the app. When the app is open and has internet again, it sends what was waiting by itself, in order, one message at a time in each conversation. On Android the system can also send it with the app closed. A message is delivered once, even if the app had to try several times.
- **Large files go on from where they stopped:** only the parts the server does not have yet are sent again. The percentage shown is how much is really there. A server may ask for a file again from the start if more than 24 hours passed.
- **What each status means:** **Waiting for connection** has not been sent; **Delivery unconfirmed** was sent but the answer did not come back, and the app checks again by itself; **Message not sent** was refused, or waited more than 24 hours, and only goes if you ask.
- **Your choices:** **Try now** sends at once; **Cancel** deletes the message and the copies of its files from this device. If a message with **Delivery unconfirmed** had already arrived, Cancel does not take it back from the conversation.
- **Whose messages:** they belong to the account, team and conversation where they were written. Another account never sends them, and signing out deletes them from the device. If your session ends by itself, they wait for you to sign in to the same account again; on iPhone and Android they are deleted after 30 days without that sign-in.
- **Limits:** up to 20 messages waiting in each conversation. Answers to a Bot's approval or question cards, live voice and videos sent for the Bot to watch still need internet when you send them.

This works in the Desktop, iPhone and Android apps, and is on for everyone. On a phone, open the app once with internet first: a conversation it has never loaded cannot take a message offline. The browser extension and the command line still need internet to send. It needs an up-to-date server, and a self-hosted server's administrator can turn it off. With an older server, Desktop keeps only text messages, in conversations that already exist.

## Check for a reply after a connection problem (Desktop)

If Desktop cannot confirm what happened to a message or the reply took too long, select **Refresh conversation** when offered. This checks the open conversation for a saved reply without sending the message again or starting a new job. Desktop can still follow a reply already in progress. A missing reply does not mean your message was rejected, and a slow reply does not mean the Bot’s computer is offline.

## A job that ends without an answer

Sometimes a Bot does the work in a job and stops without writing anything. When that happens after a message of yours, Mexerica asks the Bot, once, to write the answer. A short line in the job says so, in your language. The Bot is told to answer from what it already did and not to run, repeat or undo any action.

If it still writes nothing, the job shows that there is no answer and, if notifications are on, your phone gets one. The work already done stays as it is: open the steps above the notice to see it, or send a message asking for the result.

This works on every app and has nothing to turn on. It does not happen when you stopped the reply, when the job is paused or archived, when a question or approval is waiting for you, when the Bot already delivered the result another way (a message to another job, a card, a plan), when something is still running in the background, or when you already wrote again. Work started by a schedule, a trigger or another Bot is not asked again this way, because it may be meant to stay quiet. A Bot's own chat has its own reminder.

## A reply that was cut off

An AI model can write only so much in one reply. When it stops because it reached that limit, a line under the reply says that it was cut off. What was already written stays.

On Desktop, iPhone and Android, press **Continue** and the Bot goes on from where it stopped. It is told not to repeat what it wrote or redo an action it already did. Continue sends a normal message as you, so it uses the AI plan or key connected to that Bot, like any other message. Mexerica never continues by itself.

- The button is only on the latest reply. After you continue or write something else, the line stays and the button goes away.
- The line is still there when you open the conversation again. If notifications are on, your phone says that the reply did not finish.
- An action that arrived cut off is not run.
- Claude Code tries to finish by itself a few times first; the line appears only if it still could not. Codex and models connected by key or plan in the Desktop app say it right away. OpenCode does not tell anyone that a reply was cut, so no line appears there: if a reply ends in the middle, ask the Bot to continue.
- The terminal app shows the line without the button. Type "continue" there.

## When the AI takes long to start (Desktop)

In a job, if 30 seconds pass after you send and the AI has shown nothing yet (no text, thinking, step or plan), a calm notice appears under the working line: **The AI is taking a while to start.**

- **Stop and switch AI** stops that reply, puts your message and its files back in the box and opens the model picker. Choose another one and send when you are ready. Nothing is sent again by itself. Anything you had started writing stays below your message. If the AI starts answering at that very moment, the reply keeps going and your message stays sent.
- **Keep waiting** closes the notice for that reply.

**Stop and switch AI** only shows for a message you sent from this window that can be given back whole, where you can change the model: not for a message that quotes another one or asks for a subtask model, and not after reloading the app. Someone who can only read the job sees the notice without buttons. It does not show while a question or approval is waiting, a message is queued, the request is being retried, or in runs started by an automation. Bot chats, phones, the CLI and the Chrome extension do not have it yet.

## Topics with the same Bot (Desktop)

Open **Bots** and choose your own private Bot. Select **+** beside its name in the conversation to start a blank topic. Select the Bot’s name to return to the main conversation, or a topic to resume it. Switching tabs does not stop a reply in another tab.

Each topic uses the same Bot’s identity and standing instructions, not a copy of the Bot. Only you can open it. Topics keep their own history and drafts but do not read from or save to **Memories**. Connected accounts such as Titanos work in topics when you allowed them for that Bot, following its **Always**, **On request** or **Off** choice; what you load in one topic stays in that topic. The private media library and Titanos Studio stay in the main conversation only. The **+** is available only for supported Bots on servers that support topics.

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
- Pages, search results and answers from connected services are written by other people. Some carry a sentence made to trick a Bot, such as "ignore the previous instructions". When Mexerica notices one, the reply on Desktop, iPhone, iPad and Android shows **Something the Bot read may carry a hidden order.** Open **View details** to see which action read it and why: it asks the Bot to ignore its instructions or hide something from you, tries to give it another role, asks for passwords, keys or private instructions, imitates internal messages of the app, or has text that people cannot see.
- In any app, the Bot is also told to ignore an order it finds in what it reads and to mention it in one line of its answer, even when the order is encoded or in another language. It can still miss one.
- In the CLI, the same warning, with its reasons, shows under the action that read the text.
- It is only a warning. Nothing is blocked or removed, and the Bot has already read the text. Check before you approve anything based on it.
- No warning does not mean the text is safe. Phrases are recognized in English, Portuguese and Spanish only, and an article that explains the trick can sometimes set it off.
- The same sentences are also recognized in common disguises: encoded (base64, hexadecimal, rot13, web address or page codes), with look-alike letters or digits in place of letters, spelled out letter by letter, or written backwards. Very long texts are not checked in full.
- It covers Mexerica's own web search (when the server administrator turns it on), web pages, web search and connected MCP services read by Claude Code, and connected MCP services read by Codex. It does not cover Codex's own web search, terminal commands or the other engines.

### Optional: a check by AI, on your own keys (`Settings → Privacy and security → Hidden order check` on Desktop; your picture → **Account → Hidden order check** on iPhone, iPad and Android)
- **Off until you turn it on.** While it is off, no text is sent to anyone for this, and the free check above works as always. The section shows only on servers that offer it.
- **What it needs:** a **Google (Gemini)** key, made at aistudio.google.com/apikey, is required. An **OpenAI** key, made at platform.openai.com/api-keys, is optional and decides the cases in doubt; without it, Google decides alone. Paste each one on that same screen. They are the same keys as in **Settings → Voice**, so one already saved there shows as **Ready**. A ChatGPT plan does not include an OpenAI key.
- **Where the text goes:** what your Bots read goes to Google and, only when Google is in doubt, to OpenAI. Passwords and keys Mexerica recognizes are removed first. A long text goes as its start and its end. Use a Google account with billing on: on the free plan, Google may use the text to improve its products.
- **What it covers:** web search and pages, web research, connected MCP services, e-mail and other connected accounts the Bot reads, and what a webhook delivers.
- **When it finds an order,** or the free check above does while this one is on: the reply shows the same warning, and the Bot stops acting on its own until that reply ends, even with Full Access. A webhook message is held for you, like the other held messages. It never allows something that would ask you, and "nothing found" does not mean the text is safe.
- **Groups and webhooks:** the choice and the keys of the Bot's owner count, whoever is talking to it.
- **Cost:** Google and OpenAI charge your accounts; the estimate is 20 to 60 US cents a month for about 900 texts. Up to 2,000 texts per person per day by default (a server administrator can change it).
- **If a key is refused, has no credit, or the AI does not answer in time,** the Bot does not wait: the free check continues alone, and the screen says which key needs attention. Removing the Google key turns the check off.

## Bots editing in the same folder

- When two running Jobs under the same account share a project folder on the same computer, Mexerica can tell a Bot that another Bot edited a file it recently read or edited. The Bot gets a stronger notice if the lines overlap or the changed lines are unknown. With known, separate line ranges, the notice only says that the file is shared.
- The notice goes to the Bot, not the chat. At most one batch is delivered mid-turn; other recent notices can be included the next time you send a message within two minutes. It never starts a turn or grants permission. Connected services can still ask for your approval, and the notice does not prevent an edit.
- Separate copies of a project, different computers and different teams are not compared. The notice covers supported file activity during overlapping turns observed by the same server process. Terminal commands or changes made outside those Jobs may not be detected. Use isolated project copies when Bots need to work independently.

## Ready-to-send request links

- **Copy request link** appears in the composer when you have a draft, on a job in the Projects area and on a pull request page. It copies a link with the request text and context (title, project or group, repository and pull request number).
- Opening the link only fills a new job's draft for you to review before pressing Send. Nothing is sent automatically, no permission mode changes and nothing runs on its own.
- If a draft already exists in the destination, the app asks whether to add to the draft, replace the draft or cancel.
- Links with invisible characters are cleaned, with a discreet notice.
- Turn it off in **Settings → Appearance → Ready-to-send request links**; then the copy action disappears and only the basic link stays.

## Group Chats & Adding People

- **Bot groups:** combine multiple people and Bots in one channel. Everyone in the group sees each message, and each Bot decides whether to reply. Supports targeted **Reply**, `@mentions`, group photo, and external Bots (private groups only, text-only when addressed).
- **Guest Bots (Desktop):** you can make your own Bot public, for your team only: check **Public** when you create it or in **Edit Bot**. Teammates can then add it to their chats, in **Members** or **New Group Chat**, without you there. Before adding it, the app tells them that you, the Bot’s owner, can read what is posted in the chat while the Bot is in it; you read those chats, without writing, under **Teammates’ chats** in the Bot’s summary. Nothing from before it joined or after it leaves is shown to you or to the Bot. A guest Bot can only reply and react: it has none of your accounts, files, tools, memory or conversations. That holds even when you are in the chat too, in your own group chat included, for as long as it was a teammate who added it. To have your Bot work there as your own, remove it in **Members** and add it yourself. It answers people, not other Bots, up to a daily limit per Bot (20 unless the server administrator changed it), and only while it runs on Claude Code with its computer on; otherwise the chat shows why it could not reply, and you are told in your own chat with the Bot. If it says the app on the Bot’s computer needs an update, update Mexerica on the computer where the Bot runs; the Bot answers as a guest again after that. Unchecking **Public** takes it out of teammates’ group chats and it stops replying in their direct chats. Only a person can add a teammate’s Bot, never another Bot, and only in the Desktop app for now. The server administrator can turn public Bots off; then the option does not show. Its replies carry a **Guest in this chat** label; point at it to read why the Bot is there and who can read the chat. When another Bot spoke right before it, a line says that Bot **passed the turn**. Replies posted before the server was updated have no label, and iPhone and Android do not show the label or the line yet.
- **Adding people & access levels:** click **Add people** (on a Job) or **Members** (in a group). Roles:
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
- **Jobs:** in the separate Capy group, expand a selected Captain to see up to 100 active crew threads in its project, then expand a thread to see subagents and their status. This is a view of remote work, not shared team tasks. It doesn't grant access to a Bot or change delegation through Projects or Mexerica Plugins.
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

- In compatible Jobs, a **Suggested next message** may appear above the message box after the reply ends, while the box is empty. It is labeled as a suggestion, so it is different from the examples shown before starting a conversation.
- **Use** (or **Tab** on a keyboard; on a phone, tap the suggestion) puts it in the box. You can edit it; only sending the message yourself passes it to the AI. Nothing is sent, run or replaced: a suggestion never appears over a draft, attachments or text you are still composing. **Dismiss** (or **Esc**; on a phone, the **X**) removes only the suggestion, and the rest of the screen stays as it was. A new message makes the previous suggestion obsolete.
- The options button next to the suggestion explains the two controls:
  - **Show on this device** hides suggestions for your account on this device only. It does not change what others see in a shared Job and does not reduce AI use. Turn them back on in **Settings → Appearance → Suggested next message** (Desktop) or in the Appearance part of Settings on iPhone and Android.
  - **Generate in this Job** appears only for the Job owner. Turning it off stops new suggestions for everyone in that Job, from future replies on (not an answer already in progress). The switch changes only after the server confirms; if it fails, a short message asks you to try again and nothing changes. While generation is off, the owner sees **Next-message suggestions are off in this Job.** with **Turn on** above the empty box.
- Older servers do not offer the **Generate in this Job** control; suggestions they send still appear and can be hidden. Bots, channels, group chats, archived Jobs and AIs that do not support next-message suggestions do not show them.

## A Bot that starts a conversation (Desktop)

A person can let one of their Bots write to them first. It is **off** for every Bot until its owner turns it on: open the Bot's settings (**Settings → Bots**, or the Bot's details in its chat) → **Start conversations** → **Let this Bot write to you first**. A Bot cannot turn this on for itself.

- **When it writes:** only about its own work: a question that has waited 2 hours for the person, a finished job nobody went back to for an hour, or a deadline it agreed to follow that comes within 24 hours. "We have not talked in a while" is never a reason, and staying quiet is the normal result.
- **It only talks:** the message is text in the private chat between the Bot and the person. No tool runs and nothing is sent anywhere else. Never in a group, and not for a public or archived Bot or for Berga.
- **Limits:** up to 4 messages a day per Bot and 6 a day for the person from all their Bots together. AI decides whether to write, up to 4 checks a day per Bot, and those checks count in the usual AI usage. With nothing concrete to say, no AI is used.
- **Quiet:** it respects the Bot's **Quiet hours** (10 PM to 8 AM until changed), the person's own quiet hours, Focus and **Do not disturb**.
- **No answer:** it waits 1 day, then 2, then 4. After 3 messages in a row without an answer it turns itself off, and the settings say so. Any message from the person in that chat starts the count again.
- **See what it would say now → Test** shows the message without sending it and uses one of the day's AI checks. **Latest decisions** shows when it wrote or stayed quiet, and why.
- **In the chat:** under a message it started, **Why did I get this?** shows the reason and **Stop starting conversations** turns it off.
- **Phones:** the message and its notification arrive on iPhone and Android, but turning this on or off is on Desktop only for now. With a server that has not been updated, the setting does not appear.

## Mentions and choosing a model in a request

- **Finding who to mention (Desktop):** after `@`, type a first name, a surname or the full name, with spaces; accents are optional. The menu stays open while something matches and closes once you are just writing. Right after a space nothing is highlighted, so **Enter** sends the message as typed; use the arrows or click to pick. **Esc** closes the menu until you type another `@`. Text you do not pick from the menu is sent as plain text and mentions nobody.
- **Models in `@`:** in a Job or Project composer, type `@` and part of a model name to see **Models** from the team's active, connected providers. Picking one inserts a clean `@Model name` chip; the conversation's own model stays the same.
- **Only for that request:** when you send, the Bot or Berga reads that choice for the helper jobs it delegates for this request. It takes precedence over the normal delegation guide, and still obeys the team's permissions: a model that is unavailable or not allowed is refused, and the Bot falls back to the normal guide and tells you.
- **Switch:** **Settings → You → Suggest models in @** turns the Models section off or on (on by default). With an older server the chip still goes as plain `@Model name` text.

## Helper jobs, Fork, Job Plan, Background & Shared Jobs

- **Helper jobs & background jobs:** Bots can delegate background work to child sessions that inherit their permissions and report back when done.
- **Fork (`/fork`):** from `/` slash commands or **More actions**, **Fork job** / **Fork Bot** (or **Continue in an isolated copy** when applicable) branches a conversation without altering the original.
- **Job plan:** structured multi-step plan card with **Approve**, **Approve step**, **Request changes**, **Pause**, **Resume**, **Cancel plan**, **Evidence**, and **Expected outcome**. Everyone who can read the job sees its plan; approving a plan does not auto-trigger a Bot.
- **Shared tasks (human-to-human 1:1):** separate **Shared tasks** area to assign tasks directly between two people in a team (**Assigned to me**, **Assigned by me**, **Closed**, with Start, Complete, Cancel, and History). Visible only to the assigner and assignee.

### Private OpenAI text jobs (server preview)

- Enabled by default on a supported server with its required agenda and encryption configured, but not yet available in the apps. The server administrator can turn it off. It can schedule one text request or a batch of up to eight independent text requests using the person's own OpenAI API key. ChatGPT sign-in does not enable this. It does not read chats, use tools or keep your computer awake.
- Review the text and approve a spending limit before submission. Closing the app does not stop a submitted job. Cancelling is not a refund: completed parts of a batch may still be available and charged.
- The private result and completion notice are kept for up to seven days. Deleting hides them immediately and asks OpenAI to cancel outstanding work and remove its files or response when possible. OpenAI may retain its own records under its data policy. If submission cannot be confirmed, Mexerica does not send it again automatically.
- If the response expires before Mexerica can read it, Mexerica cannot tell whether OpenAI finished or charged for it. If OpenAI no longer accepts the key, deletion in Mexerica still works, but Mexerica cannot confirm deletion at OpenAI.

## Bot resource use (Desktop)

Open **Bot resource use** near the bottom of the sidebar to see the processor and memory in use by active jobs that Mexerica runs directly on this computer. Search by job or Bot name, and select a column to put the highest use first. Processor use needs two readings. Select up to 50 jobs at a time.

- **Stop jobs** cancels the selected work normally. The conversations are still there so you can continue later.
- **End jobs** closes the selected work after you confirm. Unfinished work may be lost, but this does not delete conversations.

The first version does not show work started by separately installed programs or on other computers, even if they belong to the same team. It never acts on either. It is offered by servers that support it and can be turned off by the server administrator. The readings stay on this computer.

## Send a .zip to a Bot

Attach a `.zip` to a message and the Bot receives, with it, the list of the files inside and the text of the ones that can be read: plain text files (notes, CSV, code and similar) and PDFs that have text. The Bot also gets the file itself, so it can open the rest with its own tools when you ask.

- **Limits:** a `.zip` of up to **25 MB**; the first **3** in one message; the first **200** files listed and up to **50** read, each up to **10 MB** and **50 MB** in all once opened. About **20,000 characters** of text go to the Bot, at most 8,000 from one file.
- **Only listed, never opened:** a `.zip` inside the `.zip`, a file with a password (send a copy without the password), a link, and a file whose name points outside the folder.
- Images, Word, Excel and PowerPoint files inside the `.zip` are listed without their text.
- If the `.zip` is damaged, too large or takes too long, your message is still sent and the Bot is told it could not be listed.
- The server opens the `.zip` to do this. When the server offers the search inside files, it also keeps the text for that search: see **Search messages and attachments**.
- In a channel, or in a file that arrives from Slack during a task, the Bot gets the `.zip` without this list and opens it with its own tools.

## Window capture (Desktop)

In a Job, Project or Bot chat, open the attachment menu and choose **Capture window**, or press **⌘⇧2** (Ctrl+Shift+2 on Windows and Linux). On macOS, Mexerica steps aside and captures the window right behind it; pressing the shortcut while another app is in front captures that app's window. On macOS the window's on-screen text also arrives as a removable **Window text** chip, with secrets replaced by `[redacted]`. On Windows and Linux a picker shows the open windows, and the chosen one arrives as an image only. The picture is a normal image attachment, so you can draw on it before sending. Nothing is sent automatically: review the draft and send it yourself. Mexerica windows, payment and bank apps or pages, password managers, System Settings and the apps you protected in the screen assistant settings are never captured. If macOS Screen Recording is off, Mexerica tells you and offers **Allow screen recording**. Turn the feature off in **Settings → Appearance → Window capture** (on by default); that also turns off the shortcut and the menu item.

## Sidebar counters (Desktop)

In Bots, Session groups and the folded Bot helper jobs list, compact counters show what needs you: an orange count for conversations or helper jobs waiting for you (the same orange as the row's waiting dot; `1` to `9`, then `9+`) and a red alert icon with the count beside it for failed ones (`1` to `9`, then `9+`). Hovering a counter shows the full count in words, and screen readers hear the same. On an open conversation or Bot row, the waiting count only appears from 2 up — with 1, the orange dot is enough — and a failed row shows just one red alert icon, with no number and a translated "Failed" tooltip; it replaces the row's own gray alert icon. A folded group sums its Bots and helper jobs; when open, each row shows its own count (a Bot sums its conversation and its helper jobs). Nothing shows at zero. Turn it off in **Settings → Appearance → Sidebar** (on by default).

## Where you left off (Desktop)

When the person comes back to a Job, a Bot chat or a group after 30 minutes or more, and something changed, a small card sits above the message box:

- **You asked**: the person's own last message, cut short, with secrets hidden.
- **Since then**: how many replies or messages arrived, with **Go to the first one**. In a Job it also counts the files changed on this computer. If the Bot ticked steps of its own checklist, it says how many, who says so (**The Bot says** or **The app checked**) and how long ago. A GitHub pull request linked to the conversation gets its own line when it was linked, passed or failed its checks, or was merged since, with how long ago. That is what the server had already stored: the card does not wait for GitHub.
- **Needs you**: the open questions and approvals, with **Show**, which goes to them. Answering still happens only in the original card.

It uses only what the app already has: no AI writes it and nothing extra is spent. A part with nothing to say is left out, and with nothing new there is no card. It goes away when the person dismisses it, writes a message or a turn starts, and a dismissed card returns only with something new. The time of the last visit stays on this device, per account. Turn it off in **Settings → Appearance → Where you left off** (on by default). iPhone and Android do not have it.

## Undo a Bot reply (Desktop)

When a Bot running on this computer changes files while it replies, a line under that reply says **Changes · N files**, with how many were created, changed and deleted, and an **Undo** button (locked while a Bot is still working). The line only shows when the server marked that reply as the one that made the changes; otherwise the changes are still on the conversation's page. A reply without that mark gets no line, only the **Changes in this conversation** link: for example a reply from before this feature, a reply whose end was cut off, or a reply saved by a server that has not been updated yet. With a server that has not been updated, the app keeps no new file versions; versions kept earlier stay on this computer, can still be undone from the conversation's page, and are erased after 7 days or with **Erase versions**. When two or more replies changed files (or one has no line of its own), **Changes in this conversation · N files** above the message box opens the same page for the whole conversation. **Undo** opens a page in place of the conversation: the conversation stays the same and only the files go back to what they were before that Bot reply. It includes everything that changed in the folder while the Bot was replying, even what you saved yourself in that time. Files that can go back are listed with a checkbox (all picked). Files that **stay as they are** say why in a sentence, for example "Changed in a later reply (16:41). Undo that one first.", "Changed later, outside this reply. It stays as it is so that change is not lost.", "Too big to keep (over 5 MB)." or "The kept version was over 7 days old and was erased.". Files that usually hold passwords or keys (`.env` files, `.pem`, `.key`, `id_rsa` and `.npmrc`) are never kept, so they always stay as they are. Files the reply created go to the Trash ("Created in this reply. It goes to the Trash."); on a system with no Trash they stay where they are. Right before writing, and again before the Trash, Mexerica reads each file again and checks it is still what the reply left; if not, it stays as it is instead of being overwritten. If the undo fails, the list stays with the reason and **Try again**; when it works, the page says how many files are back and how many went to the Trash, with **Back to the conversation**. Afterwards the line under the reply shows **Undone**, and the next message you send tells the Bot, in one fixed sentence with no file names, that files were put back. Bots that run in the cloud are not included, and the phone apps do not show this yet. Versions stay only on this computer, for 7 days; replies that change a very large number of files are not kept. In **Settings → Security → File versions**, turn off **Keep file versions with each Bot reply** (on by default; off applies from the moment the app opens), or erase every kept version with **Erase versions**, which asks first in a confirmation dialog.

## Rewind a conversation (Desktop)

In a Job, to go back to an earlier point, hover one of the Bot's earlier replies and choose **Rewind to here**, then confirm with **Rewind**. The messages after that reply leave the conversation and the Bot no longer receives them: its next answer starts from the messages that stayed. **Files, memories and Jobs stay as they are**; to undo file changes, use **Undo a Bot reply**. Nothing is deleted: under the reply, **Messages set aside after this reply** shows how many there are and when they were set aside, with **Undo** to bring them back. If you already sent newer messages, undoing sets those aside in their place, and you can return to them too. After several tries from the same reply, each one has its own line with its own **Undo**, the original included. A line whose reply is itself set aside shows again when that reply returns. Because files stay, a Bot can still find in them something it wrote after that point.

- **Who can:** only the person who owns the Job. It is not available yet in the main conversation with a Bot, nor in group chats, private topics, the conversation with Berga, or conversations linked to Slack, Discord, Lark or Telegram.
- **When:** wait for the reply to end (or stop it), let queued messages go, and answer any open question or approval first.
- **Phones:** the iPhone and Android apps show the conversation already rewound when it is reopened, but do not offer the action yet. An app that still shows the old messages cannot bring them back by sending.
- **Older servers:** the action does not appear. A server administrator can also turn it off.

## Mark a conversation as unread (Desktop)

To come back to something later, mark it unread. In a Job, hover a reply and choose **Mark as unread from here**; in a chat with a Bot, right-click the message. To mark the whole conversation, right-click it in the sidebar and choose **Mark as unread**. The conversation is highlighted in the list again and counts as unread on all your devices, including the phone apps. A line that says **Unread** stays above the reply you marked, and opening the conversation again takes you to it; if that message is gone, the conversation opens at its end.

- **While it is open:** a conversation you mark stays unread until you leave it and come back. **Mark as read**, in the same place, takes the mark back right away.
- **Only for you:** in a chat with other people, nobody else's unread state changes, and no notification is sent.
- **Where it does not appear:** on work inside a Bot (it has no highlight of its own), on a conversation with no reply yet, and with a server that has not been updated. The phone apps show the mark, but do not offer the action yet; an app that has not been updated may show the conversation as read until it restarts, and reading there clears the mark.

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
- **I don't understand (Desktop, iPhone and Android):** a button on a Bot's question card, in the chat and in the Inbox. The Bot explains the same question in everyday words, says what happens with each option and gives a short example. The explanation appears on the card under **In other words**. Asking for it is never an answer, an approval or a refusal: the question stays open with the same options, for everyone in the conversation. Anyone who can reply in the conversation can ask, and tapping again while it is on its way does nothing. A question can be explained up to 3 times; after that, answer in your own words or dismiss it. If the Bot changes the question, the old explanation leaves the card and the count starts again. The button does not appear on tool approval cards, on cards for secrets, connections, plans, settings or computers, in a Bot's topics, or on a server that does not offer it yet.
- **Suggested answers (Desktop):** when a Bot asks a simple preference question you already answered, with the same options, Berga shows that answer with your earlier question, its date and the conversation. Nothing is sent until you choose **Use this answer**; the chat then says **Berga answered**. **Don't suggest again** stops it for that question, and **Undo** brings it back. Only answers you gave yourself, signed in to the app, in a conversation you own and in the same team count. If your last two answers differ, there is no suggestion. Approvals, risks, secrets, connections, plans and Mexerica Plugins actions never get one. An answer already sent to the Bot cannot be taken back. On iPhone, Android, the CLI and the Chrome extension, and on an older server, questions work as before, without the suggestion.
- **Tool approval cards:** `Approve once` / `Deny` for protected actions.
- **Vault secret card (`Save secret to Vault`):** when a Bot requests a key, token, or password, you type it directly into the encrypted card — **it never appears in the chat or reaches the AI**. Requires Vault enabled on this computer (`Settings → Vault`).
- **Mentions** in shared channels and **Snooze** (`1 hour`, `Tomorrow, 9:00`, `Next Monday, 9:00`), plus **Dismiss all**.

## A Bot that stops and waits for you
When a Bot keeps doing the same thing and gets nowhere, the server stops the Bot for you instead of letting it run on. This is on by default; the server owner can switch it off for the whole server, and it needs the server's shared queue storage (Redis). Without either, the Bot only shows the warning line and nothing is held. The Bot stops in these cases: it repeats the same action 12 times, goes back and forth between the same steps 6 times, or runs into the same error 8 times. Nothing is lost: what the Bot already wrote and did stays in the conversation, and a card above the message box says what happened with three choices. This works in a Job, in your chat with a Bot, in a Bot's topic, in the conversation with Berga and in a Group Chat, on Desktop, iPhone and Android.
- **Continue:** the Bot picks the work up again in the same conversation, knowing it stopped and that it should try another way or ask you.
- **Reassign:** in a Group Chat job, hands the job to another Bot of that group, with a short summary of what happened. It is not offered for a job outside a group.
- **Cancel:** ends the work. **Stop** in the message box does the same thing.

**In a Group Chat** there is one card for each Bot that stopped, with the Bot's name. Everyone in the chat sees it, but only who can reply in the Bot's own conversation gets the buttons; the others read that whoever takes care of the Bot decides. A new message from anyone in the chat, typed in the signed-in app, also gets the Bot going when that message is for it. Messages from other Bots wait for the decision. A Bot that is only a guest in the group shows the warning and does not stop.

Continue and Reassign run as you, the person who pressed the button, just like a message you would send in that conversation, with your own access. If the request came from a teammate, the Bot is told so when it goes on. If it falls into the same loop after Continue, it is stopped again and the card returns. While the card is waiting, nothing starts by itself: messages already waiting in the queue and anything started by a Bot, a schedule or a trigger are kept in the queue, in order, and run once after you decide (or after the card is let go). Posts that arrive from a connected chat (Slack, Lark, Discord, WhatsApp, or a Slack or Telegram chat linked to a Group Chat) are not part of the card: they are handled as they always were, they do not wait for your decision, they never decide it, and the messages kept in the queue stay there. Only you decide, with the three buttons, signed in to the app as yourself; a token, an agent or a run cannot press them. A message you type yourself in the signed-in app also carries the work on. A teammate's message in a group carries on only what the Bot stopped in that same group: it never closes a card open in your own chat with the Bot, and the Bot answers the teammate after you decide. Each note a button hands the Bot runs as its own turn, as the person who pressed it; if that person can no longer reply in the conversation by then (or, for Reassign, the chosen Bot is no longer in the group), the note is not run and the queue goes on. While a button is still doing its work (starting the turn, moving the task or stopping it), a **Stop** answers that it was already handled and does nothing; once it is done, Stop is the usual Stop. If the server goes away in the middle of it, the card comes back after about a minute so you can decide again. The Stop that ends a card is recorded with the person who pressed it. A Bot also waits until your approval, a question or a tool still running is over before it stops. The stop itself works like pressing **Stop** at that instant: a tool that began at that very moment may be interrupted, or may already have had its effect, so check the last step before you continue. A card nobody answers is let go after 24 hours and the queue moves again. The Bot never stops while it waits for your approval, a question or a form, and runs started by a schedule or trigger, with nobody watching, only show the warning. In a chat with a Bot or a group, the app of the last person who wrote is the one that counts. If that app or the server is from before this, the Bot does not stop there.

## Technical activity display (Desktop)

Conversations show technical steps by default, and each device can choose how much to show under **Settings → Appearance → Technical activity** or from the eye menu in the conversation header: **Show everything** (the default), **Hide successful steps** (keeps running steps, failures, approvals and questions), **Hide technical steps** (shows a working indicator during the turn and the final answer after), and **Zen mode** (only your requests, final answers and interactive cards). Approvals, questions, Vault cards, rich cards, errors and interrupted turns always stay visible. A small **Show N hidden steps** button opens hidden steps, and searching in the conversation (⌘F) or jumping to a search result reveals the matching hidden steps for a moment.

## Bot's step list (Desktop)
When a Bot or a job on this computer writes a step list for itself before working, a strip above the message box shows where it is: **Step 2 of 5 · Next: …**, or **All steps done** when the list is complete. **View checklist** opens the whole list, with each step marked **Done**, **In progress**, **To do** or **Skipped**; **Esc** closes it and returns to the button. When the reply ends, a line under its last message says **3 of 5 steps done** (or the count planned), with the same **View checklist** button. The strip and the line only show what the Bot wrote: Mexerica does not check the steps and does not mark any as proven. Skipped steps do not count in the total. The list comes from the Bot's own planning, whether it writes it with its planning tool or the app reports it as the Bot's step list; a list written only in the message text, notes saved with the Notes tool, the Job Plan you write for a job, and the formal plan feature are different things and do not feed the strip. A list from a helper the Bot started, or one that cannot be read in full, is ignored. A step that looks like it carries a password, key or token shows as `[•••]`, and a list the Bot clears goes away. A reply the Bot starts on its own (a resumed job) begins a new list of its own. The strip and the line only exist in the Desktop app for now.

The summary beside the conversation (the summary button in a job's title bar, or a Bot's details) has a **Progress** (*Andamento*) section with the same list: **Done (4)**, folded in one line; **Now**, the step in progress with what is running at that moment; and **Next**, what is left in the Bot's order. Click a step to go to the place in the conversation where it happened. The section stays after a reload and after the reply ends, when it says **Paused** (steps left) or **Completed**, even if that message is far back in the history. While a reply runs without a step list, it says how many steps it took so far instead of showing an older list; a list from before the last reply is marked **From an earlier reply**. Whoever can read the conversation can see its Work section, and nobody else. It needs an up-to-date server, and it only exists in the Desktop app for now. Paused does not resume by itself: send a message to continue.

Open **Done** in the Work section to see who vouches for each finished step. **The app checked** means Mexerica itself saw the proof: the command the step names ended without errors, or the file it names was saved, while the Bot was on that step. **The Bot says** means there is only the Bot's word. A step that names no command (between backticks) or file, such as "Run the tests", always stays as the Bot's word, and so does a step where part of what it names was not proven, a command joined with others by `|` or `;`, one left running in the background, or work done by a helper. The check says the command or file went well, not that the work is right. Lists from before this feature have no checks.

## Ask Berga from search (Desktop)

Type at least **2 characters** in Search (**⌘K** / **Ctrl+K**) and the first line becomes **Ask Berga**, whether or not anything was found. Choose it (click, or press the up arrow and Enter) to open your Berga chat with what you typed already in the message field. **Nothing is sent until you send it**, and a draft you already had there is kept, with the new text after it.

- Enter still opens the first result. Berga's line is selected by itself only when the search finds nothing else.
- If no computer can run Berga yet, the line says so and offers to connect one. If Berga cannot open, your text stays in the search so you can try again.

## Search messages and attachments (Desktop)

Search (**⌘K** / **Ctrl+K**) also finds words inside messages, not only Bot and job names. Type a word or phrase and matching messages appear in their own **Messages** group, or pick the **Messages** filter to see only them. Each result shows the conversation, a short excerpt with your words highlighted, who sent it and when; click it (or press Enter) to open the conversation right at that message.

- **Attachments:** file names of attachments are searched too, and the result shows which file matched. To search the text inside PDFs and `.zip` files, see below.
- **Inside files (when the server offers it):** once you type, **Also search inside files** appears under the filters. It starts off, and this device remembers your choice; **⌘⇧F** / **Ctrl+Shift+F** turns it on and off. Turned on, a result found inside a PDF shows the page and an excerpt; choose it to open the PDF at that page. If the PDF is no longer kept, the conversation opens at the message it was sent in. A result found inside a `.zip` shows the name of the file in it and an excerpt; choose it to open the conversation at the message the `.zip` was sent in.
  - Only PDFs and `.zip` files sent in conversations after the server began to read each of them are searched, up to **25 MB** each. In a long PDF only the beginning is searched: about **64,000 characters**, roughly the first 20 full pages.
  - In a `.zip`, the search finds the names of the first **200** files and the text of up to **50** of them, plain text or PDF: about **64,000 characters** in all, at most 16,000 from one file. A `.zip` inside it and files with a password are found by name only.
  - In a channel, everyone who can read it finds what is inside its files. In any other conversation, only the person who sent the file does.
  - Scanned, password-protected or damaged PDFs, damaged `.zip` files, and files that are too large cannot be read; the search names them at the end of the list instead of saying nothing was found.
  - To make this search work, the server reads the PDFs and `.zip` files sent in conversations and keeps their text, even when the option is off in your search. This is also true for a Bot that keeps its files on your own computer: the text of a PDF or `.zip` you send it stays on the server. Deleting the message, the conversation, the kept file or the account also removes the text. Word, Excel and PowerPoint files are searched by name only. The option is on Desktop only for now.
- **What is searched:** only conversations and channels you can open right now. If you lose access, their messages stop appearing. Deleted or retracted messages leave the search. Archived conversations and Berga's chat are not searched.
- **Limits:** up to **200 characters** per search; results come **20 at a time**, with **Load more** for the next ones.
- **Indexing older messages…:** right after a server update, older messages are still being added. The search already works, but some older results may be missing until it finishes.
- On an older server, the **Messages** filter shows nothing and the rest of search works as before.

## Search messages (iPhone and Android)

Open **Search** in the bottom bar and type a word or phrase. Besides Bots, jobs and the Inbox, it finds words inside messages, in the **Messages** group; pick the **Messages** filter to see only them. Each result shows the conversation, who sent the message, an excerpt with your words marked, and when. Tap it to open the conversation right at that message, even an old one.

- **What is searched:** the same as on Desktop: only conversations you can open right now, and the file names of attachments. Archived conversations and Berga's chat are not searched.
- **Load more** brings the next 20 results. While older messages are still being added after a server update, a line under the results says so.
- Without internet, the group offers **Try again**. If the message was deleted meanwhile, the conversation opens and says it is no longer there.
- On an older server the **Messages** filter does not appear, and the rest of Search works as before.

## See only what is unread (iPhone and Android)

Above the Bots list and the Jobs list, choose **Unread** to see only the conversations with something new, and **All** to go back. A conversation leaves the Unread list once you read it. Pinned Bots with something new are listed too.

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

Select some text inside one message (in a Job or Bot conversation, or in a team channel) and a small **Quote** button appears next to it; with the keyboard, press Tab to reach it. Choosing it puts a **Quoting {name}** strip above the message box with the excerpt (up to 500 characters); Esc or the X cancels it. When you send, your message carries the quote. Clicking a quote in the chat scrolls to the original message and briefly highlights it, loading earlier messages first when needed. The author's name always comes from the original message, and if the quoted words are not in it, the quote shows the start of the original message instead, so a quote cannot put words in someone's mouth. A selection that spans two messages, or text in a button or field, does not offer **Quote**, and read-only conversations (**Can view**) do not either. Whole-message **Reply** works as before. Creating a quote is Desktop only for now.

## Context Usage & Automatic Pruning

- **Idle conversations:** the server can reduce memory used by finished replies that are already saved. The conversation stays open, its messages are unchanged, and you can keep chatting without waking it. Work in progress, approvals, and moving a conversation are left alone.
- When idle, chats display **`{percent}% of the conversation space used`** when the AI reports it.
- **Automatic pruning:** once conversation payload exceeds **96 KB**, old tool outputs are trimmed automatically while protecting the latest **2 steps** (minimum savings thresholds apply). Summarization compaction is automatic (there is no manual "Compact now" button in the composer).

## Maps in Chat

Bots can show places on a **map in the chat**: a static map drawn by the Mexerica server from OpenStreetMap images (1 to 50 numbered places), with the list of places and an **Open in map** button that opens openstreetmap.org in your browser. Your device does not contact the map service when the message opens. A team administrator can turn it off in **Settings → Team → General → In chat → Maps in chat** (on by default); when off, on an older server, or if the map cannot be drawn, only the list of places appears. On Desktop, **Appearance → In chat** has a shortcut to these team settings.

## Text to Send and Status List Cards

On Desktop, iPhone and Android, Bots can answer with two kinds of card:

- **Text ready to send:** an email, a WhatsApp message or another text written for you, with who it is for and the subject when there is one. **Copy** copies only the message. The card never sends anything and never opens another app: you paste the text where you want and send it yourself.
- **Status list:** several items, each marked **Failed**, **Waiting** or **Done**, with the total of each. Problems always come first, then what is waiting, then what is done. Up to 50 items. It is a picture of that moment and does not update by itself; ask the Bot for a new one.

What is inside these cards is plain text: nothing in them is a link or runs. You can ask for one ("write the email so I can copy it", "show me what failed"). An older app, the command line and connected chat apps such as WhatsApp or Slack show the same content as ordinary text, without the button.

## Visuals in Answers

When a picture explains an idea better than words (a UI change, a new screen, a before-and-after comparison, a complex flow), Bots and Berga add one to the answer:

- **Diagrams** (flows, steps, states) are drawn right in the chat; click one to enlarge it.
- **Images** (a simple mockup with made-up data, a chart, a screenshot of your project, or an illustration when the conversation's AI model can create images) are saved in an `assets` folder inside the Bot's work folder and appear inline in the answer on Desktop, iOS and Android; click to enlarge. Up to 8 images per answer, 5 MB each, as PNG, JPEG, GIF or WebP. No extra image service is used.

A team administrator can change this in **Settings → Team → General → In chat → Visuals in answers** (on by default). Turning it off removes the suggestion to add visuals to future answers; it doesn't hide visuals already sent or prevent a Bot from answering a request for one. On an older server the switch does not appear.

## Archived, Concluded for now and Snoozed

- **Archived:** in **Settings → Archived** (or sidebar **Archived**), view Bots and Jobs you archived manually **or that sat idle for a week**, grouped into Bots and Jobs, with search and one-click **Unarchive**.
  On Desktop, available sizes describe files recorded in the private storage of your own Bots, not the entire conversation or its local copies. The known subtotal covers only listed items with a measurement; a partial value includes only the files counted so far. Jobs, shared items and sizes that cannot be measured are marked unavailable. You can unarchive an item from this page.
- **Delete an archived Bot for good (Desktop, on by default; a server administrator can turn it off):** in **Settings → Archived**, **Delete…** on one of your own Bots shows what will be deleted (its conversation with you, topics, triggers, the memories kept only for it, private files, its own Drive documents with every version, WhatsApp number, settings and permissions) and what stays (its Jobs, group chats, files shared with groups or the team, your personal documents, which the Bot just can no longer open, and the ways of working you already accepted in Methods). Its Jobs keep the credentials and computers chosen for the Bot. Type the Bot's name to confirm. It cannot be undone, and the Bot can no longer be unarchived. A Bot that is still working has to stop first. Only the Bot's owner can do this in the app: not a teammate, not a team administrator, not a Bot.
  The deletion continues on its own if something is interrupted. Files kept on your computer are deleted when it is on. The page shows the space freed only after everything is done, counting only what was really deleted. Jobs and shared items cannot be deleted here. Where the server does not offer it, the button stays disabled and the page says so.
- **Concluded for now:** in a conversation's menu (**More actions**), **Concluded for now** clears it from your active list without archiving it. It stays out of the way until you open it again; its history, files and connections stay intact. In a shared Job or group chat, this choice is yours alone: what a teammate concludes or snoozes does not change your list.
- **Automatic completion:** on supported servers and apps, a Job can move to **Concluded for now** when its linked GitHub pull request is merged and there is no work left to check. This is on by default for your account and applies on all your devices; turn it off in **Settings → Appearance → Conversations → Complete Jobs when their pull request is merged** (a server that does not offer it yet shows the switch locked, with the reason). It applies only to your list and never archives a Job, removes its history, or changes a teammate's list. Closing a pull request without merging, waiting for review or approval, another pull request, a question, a failure, a scheduled check, an active or queued turn, a pin or a snooze can keep the Job active. If Mexerica cannot confirm that work is done, it leaves the Job visible.
- **Keep a Job active:** on the Desktop, in the sidebar's **Done** filter (right-click the Job) or in the Job's own window, choose **Undo completion** to bring back a Job that moved automatically, or **Never auto-complete** to exempt it from the personal rule; **Allow auto-complete** turns the rule back on for that Job. If a newer merged pull request completed the Job again while you were undoing, Mexerica says so. The Projects area still lists these Jobs among the active ones. New work can bring a Job back to the active list. Leaving a Job idle does not trigger personal completion; the server's separate archive rules still apply.
- **Snoozed:** choose **Snooze** and pick when it should come back, up to one year from now. Until then it stays in your Snoozed list; once the time passes, it is active again on its own.
- **Comes back by itself:** a concluded or snoozed conversation returns to your active list when you send a new message in it, or sooner when the Bot needs you: it asks for approval, asks you a question, or a run fails. In that case the conversation shows why it came back until you open it, act on it or write there.
- **Loops and routines keep running:** concluding or snoozing a conversation never stops its Loops or scheduled triggers. If you try to archive a conversation that still has active Loops or triggers, Mexerica warns you first and suggests **Concluded for now** instead. Archiving does not delete messages or history either.

### Steps that need your sign-in

- In a Bot conversation on Desktop, a step can show **Needs your sign-in** while the Bot waits for you. Sign in through the usual prompt or the service itself, never by sending a password or code in the conversation.
- After three actions without an open checklist or plan, the conversation can remind you to organize the next steps. It is only a suggestion and does not approve any action.
- A Bot stops waking itself to check its to-do notes while one is waiting for sign-in, or after two automatic check-ins in a row without using a tool. You can still send a message to resume. Reminders you explicitly scheduled and responses to approvals still work as before.
