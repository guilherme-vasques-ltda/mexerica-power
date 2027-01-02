# Automations, Automation Calendar, Triggers & Loops

## Automation Calendar

On Desktop, choose **Automations** at the bottom of the team sidebar or use the calendar icon in the rail. The calendar opens in the main area without changing the team sidebar. The date range appears below the title. The view menu starts on **Week**. Use it to select **Month**, **Day**, or **Next 7 days**. Use the arrows to move between periods and **Today** to return. The day and week grids open near the first scheduled item. Scroll up to see earlier hours. On narrower windows, the seven dates stay above the schedule and the week view shows three to five consecutive days around the date you select, or only that day when three do not fit. Select the date heading of a column to open **Day**. The status key, time zone and local time appear below the grid.

Open the calendar sidebar with the filter button to see the mini calendar and all sources. Desktop remembers whether you left it open. With the sidebar closed, wider windows show up to four source shortcuts. Select one to hide or restore its events.

- **Combined sources:**
  - **Google Calendar** (connected calendars — Agents only touch your calendar when you ask in a direct chat; **inviting guests and deleting events with guests can only be done by you in the app**, never by Agents).
    - **Separate Google authorization for Agents** is an optional server feature, off by default. When enabled, connecting your calendar for yourself does not give Agents access. Google must separately authorize the same account for reading, and your Agent permissions and hidden calendars still apply. Until that authorization is available, use the calendar yourself. Agents cannot create, change or delete events in this mode, including by voice.
  - **Linked calendars** (iCal / URL feeds).
  - **Scheduled posts** (posts scheduled in your connected Otto accounts, read only).
  - **Calendly** is connected from **Connectors → Calendars → Calendly** (see Connectors); its meetings do not show in this calendar yet.
  - **Automations** (upcoming scheduled trigger runs).
  - **Loops** (next scheduled check-ins).
  - **My tasks** (personal tasks with dates).
- Filter by Agents, Channels & groups, Personal, or Other.

In **Month** on Desktop, a day shows four or more upcoming times of the same automation in one row, for example **Stock · 8 times**. The accessible label identifies the Agent responsible for the automation when available. Select that row to open **Day** with each time and the same filters. Select an individual event to open its details. Past runs, failures, paused automations and other sources keep individual entries. The date announces the total after filters, and **+N more** counts occurrences in rows the month cell has no room to show.

### Know whether a calendar is up to date (Desktop)

In the calendar sidebar, each connected Google account and calendar link has a second line:

- **Updated 2 min ago:** read in full. Hover to see the date and time in your time zone.
- **Incomplete:** only part of it was read, for example because one of its calendars did not answer.
- **Not updated · last read 20 min ago:** the latest read failed. The events from the last good read of the same days stay on the grid.
- **Could not read:** there is no earlier read of these days to show.
- **Connect again:** sign in to that account again in the Calendars settings. Its events are removed from the screen.
- **Reading…:** the days on screen are still being read.

An answer received more than ten minutes ago counts as not updated until a new one arrives. While the list of your calendars or the calendars on screen are still being read, a plain line above **Month**, **Week** or **Day** says so and that empty times may not be free. When a calendar you have not filtered out could not be fully read, the line names it, shows a warning sign and offers **Try again**. If the list of your calendars cannot be loaded, the line says **Could not load your calendars**, also with **Try again**. A calendar link can be up to five minutes old, and the time shown is when it was actually read. With an older server the states appear without times. Events are kept only while the app is open. Agents do not receive these read times.

### See the next seven days (Desktop)

Switch from **Week** to **Next 7 days** to see what your Agents and Berga will run from now through the end of the sixth day after today. Choose which Agents to show in the sidebar, including Berga when she has a routine. A routine that runs more than once on a day shows the remaining count and next time in one row. Select a row for the same details as in Week or Day. Paused and past runs are omitted. A Loop shows only its next scheduled check.

### Investigating a stopped automation from the Inbox

If a run is missed because its computer is connected but the tool is unavailable, the first alert for that outage names the automation and the time. Check the tool on that computer before running the automation again.

Select **Open automation** on a pause notice to read that routine's current state, even if another has the same name. The notice says when and why it stopped. If the routine changed, use its current notice. When your project has an eligible repair workflow, choose it and select **Find the cause** to start the investigation. Opening the notice only reads the case. Changes to the automation or its schedule require approval in the repair workflow.

## Triggers (Automations)

On Desktop, when People and checks by reads are available (on by default; the server's operator can turn them off), edit a scheduled automation in your own private task. In **Check before waking**, choose **A date in People is today**. Enter the exact label, choose one person or everyone, allow the check and test it. It compares the day and month in the schedule's time zone. The Agent receives only a signal, at most once per matching day for this step. It cannot read a contact or the year through this check. A changed schedule or instruction needs fresh permission. To stop the check from reading and waking the Agent, withdraw consent. Removing the check instead lets the automation run unconditionally.

Triggers wake an existing Agent or Job conversation automatically without anyone typing at that moment. Every trigger belongs to **one conversation** — readers of the conversation can see its triggers, and only the owner can edit them.

### Recover a missed schedule after reconnecting on Desktop

If your private routine uses Claude Code on your own computer and asks before acting, the Inbox can show when a run never started because the AI account was disconnected. The calendar keeps each missed time. Reconnecting starts nothing by itself.

For an internal routine with no connectors, after the original account is verified you can choose **Run once** for one updated report or **Wait for the next run**. If the account or the scope cannot be verified, check the routine before running it again. Only the routine’s owner can decide. Editing, pausing, removing access or a newer scheduled run can close the choice. The schedule itself follows the times you set. If the routine is paused, turn it back on yourself. This feature is on by default where the server supports it and can be turned off by the server administrator.

If the server restarts before it queues your choice, the saved choice can still start the same run once. It does not run if your account, access or routine has changed in the meantime.

### Four trigger types

1. **Scheduled (`cron`):** runs on a cron schedule with an explicit time zone.
2. **Webhook (`webhook`):** runs when an external service calls its unique URL (`POST /webhooks/:triggerId`) with `X-Webhook-Secret` (or `?secret=`). The secret is shown once at creation and can be rotated. Also verifies **AWS SNS** signatures and CloudWatch notifications.
3. **Connected account event (Mexerica Plugins):** reacts to events on the owner's personal Google account connected through Mexerica Plugins:
   - `GMAIL_NEW_GMAIL_MESSAGE`
   - `GOOGLECALENDAR_EVENT_STARTING_SOON_TRIGGER`
   - `GOOGLECALENDAR_GOOGLE_CALENDAR_EVENT_CREATED_TRIGGER`
   - `GOOGLECALENDAR_GOOGLE_CALENDAR_EVENT_UPDATED_TRIGGER`
   - `GOOGLECALENDAR_EVENT_CANCELED_DELETED_TRIGGER`
4. **Place (`place`):** runs when its owner arrives at a place saved on their iPhone, or leaves it. Only the owner creates one, on the iPhone or by voice in a call opened there; an Agent cannot create it. See **Automations by place** below.

### Edit an automation on Desktop

Open the automation in the conversation's side panel, in **Edit Agent → Automations**, or in its **Automation Calendar** details, then choose **Edit**. The owner can change the name, instructions, expiry, and (for scheduled automations) the schedule and time zone. The preview uses your local time. Saving updates the same automation: its conversation, past runs, failures, and usage stay in place. It does not turn the automation on or off.

When you edit the schedule, time zone or expiry, the preview warns if the first upcoming run falls at or after the expiry. It shows both times in your local time zone. Choose **Adjust schedule** or **Adjust expiry** to go directly to that field and change it yourself.

**Time limit per run** is optional, from **30 seconds to 30 minutes**. **Server default** restores the server's usual behavior. The clock starts when the Agent accepts the run, not while it waits in the queue. The limit applies to new runs that start an Agent turn, not to automations that post to a channel without starting their own turn. When time runs out, the turn stops and the run counts toward the five consecutive failures that pause an automation. Earlier actions are not undone; check what already happened before trying again. The control is hidden when the server is too old to support it.

**Stop and ask me before…** is optional: write up to **10 points, one per line, up to 200 characters each**, such as "Sending the email". When a run reaches one, the Agent is asked to show a card with exactly what it is about to do and wait. The card also appears in your **Inbox** and on your phone. Approve it, refuse it, or write a change, and the work goes on from there. The other points still hold after your answer: the Agent is reminded of them each time the work goes on. If the Agent changes the question while you are reading it, an answer to the old version is not accepted: the card comes back with the new question for you to read and answer. This needs an up-to-date app.

- **It is a request to the Agent, not a security lock.** The Agent can miss a point. To really prevent an action, limit the Agent's permissions. Approvals and permissions you already have still apply; a point only adds a stop.
- **Only you answer.** Berga and other Agents cannot answer for you, and text from an email or webhook cannot add or remove a point.
- **Only you change the list.** An Agent can add a point to a draft it made, never change or remove one.
- **Where it works:** you write the points on **Desktop**. Automations that only post to a channel have none, and the field is hidden when the server is too old to support it. Changes apply from the next run.

**One job per item** is optional and starts off. Turn it on when a run goes through a list, such as clients, orders or pull requests. The Agent is asked to open a separate job for each item, and the next run skips the ones already handled.

- **An item that changed is handled again.** That depends on the source telling its version, such as the time it was last updated. Without one, an item is handled once.
- **Up to 20 jobs per run.** What is left waits for the next run. Each job uses the AI you connected, on your plan or key.
- **When a job fails,** what happens depends on whether it began. If it never started, for example because the AI was offline, a later run tries that item again, up to three jobs for the same version. If it began and stopped partway, or if that cannot be known, the item waits for you, even if it changes at the source: part of the work may be done. Open the job, check it, and choose **Handle again** if you want another.
- **Stop points go along:** when the automation has **Stop and ask me before…** points, each job a run opens gets the points as they were in that run, in every message of the job and in the helper jobs it opens. They are still a request to the Agent, not a lock.
- **See and redo:** the automation's editor shows what the last run did, such as "3 new · 1 redone · 12 already handled", and the list of items. **Open** goes to the job. **Handle again** makes the next run that finds the item open a new job for it; **Undo** takes that back.
- **Private results in the Desktop Calendar:** The automation's owner can open an occurrence and choose **View results** to see the latest 100 items. The date and counts describe the most recent run that recorded items. For example, it may have deferred seven items at the time. **Pending items** shows what still needs work or review among the displayed items. **Completed jobs** shows confirmed completions with no outstanding quote. An opened job can still be in progress. You can open an item or its quote from the same list.
- **What is kept:** the item's id and version at its source, its job and the dates, never its content. Only you see the list. An item no run has seen for 180 days is forgotten, and deleting the automation deletes its list.
- **Waiting for a slot (Desktop):** a queued run can show whether this workflow or the team is full. When the app has no confirmed reason, it shows **Queued**. The label disappears when the run moves on. Waiting for a slot is different from waiting for your approval.
- **Limits:** the Agent chooses the id of each item. If it uses one that changes from run to run, the item can be handled twice. Work the Agent does by itself, without opening a job, is not in the list.
- **Where it works:** the switch and the list are on **Desktop**, for automations that run in an Agent's own conversation or in a job. It is not available for ones that only post to a channel or that wake Berga, and it is hidden when the server is too old to support it.

### Let a scheduled routine read personal data (Desktop)

This is on by default; the server's operator can turn it off. It needs an Agent whose selected model is Mexerica AI. Open **Edit automation → What this routine can read** on an enabled schedule for your own private Task or Agent conversation. Select **Notes**, **People** or **My tasks**, choose the scope, and review what the selected AI model receives. The fields, a fictional example and the usage limits appear before **Allow reading**. Only the signed-in owner can confirm. Save draft changes before reviewing them.

At the scheduled time the selected Mexerica AI model uses your AI balance for a private text report. A run reads up to 50 items per area and asks for up to 1,024 output tokens. An input over 100,000 bytes ends the run without sending the report input. Open and review the report in **Private read history** after the run. Its separate text result is encrypted and kept for up to 30 days while the grant is valid. The run has no tools for sending, posting, delegating or changing data. Send anything you want to share yourself after review.

In the Desktop editor, choose **How late the private report can start** under **What this routine can read**. If the scheduler catches up after a delay, only the latest scheduled report can start. It skips that report if the delay exceeds your choice, and the calendar shows why. **No limit** keeps the previous behavior. The limit only applies to private reports, and it never repeats older reports.

Uncheck an area to revoke its access immediately. **Manage read access** lists grants in the current team and revokes by area, routine or together. Changes to the instructions, Agent, destination or model require review. Review stale grants when needed. A scheduled run uses the grants that are current when it starts. If it loses one of those grants during execution, the report is discarded. With no current grant, the routine waits. **Resume ordinary runs** confirms the switch back to the usual conversation and removes the routine's read access and private results. **Check before waking** remains a separate decision.

Scheduled reads support Desktop and the selected Mexerica AI route, with no model fallback. Abraçaí, shared conversations, projects, channels, bridges, manual runs, rehearsals and event or place starts have no scheduled read access. Schedules with external conditions, stop points or one job per item cannot use it.

### Require a quote for each order (Desktop)

In the automation's editor, turn on **One job per item** and **Require one quote per order**. The second switch appears when the automation runs in a project where its Agent can create internal deliverables. It starts off. Each new job gets one new internal quote for its own order and keeps the same 20-job limit per run.

The existing list shows work and quote status on their own lines. **Waiting** means the job is still under way. **Delivered** means **Open quote** can open the exact saved revision, even if the deliverable has a newer edit. **Quote missing** means the job finished and the check found no matching quote. **Unconfirmed** means the app could not verify it, for example if access changed or a version was removed. Use **Check job** to investigate. A report that says “quote created” helps you check the job and does not confirm a version. The app checks your access again when opening.

A blocked automation that never started creates no work to check. A missing quote does not fail the work or repeat it. If you decide to try again, **Handle again** asks the next run to open a new job for that item. Review the quote before you choose to approve, export or send it.

### Try your next automation runs in a private Agent chat (Desktop)

When you ask for the same automation agenda twice, Desktop may offer a weekly summary. **Try once** lets you confirm a preview that reads your Power automation schedule for the next seven days. The preview uses no Agent balance. It shows the next time each enabled scheduled automation runs.

In the optional Desktop trial, only matching requests answered on different local days within a week count. Dismissing the offer hides it for that Agent, account and team on this device for 14 days. You can still schedule it yourself.

After the preview, **Choose a schedule** opens the editor. Check the Agent, instructions, time zone and next run. **Create automation** saves the schedule. If the same routine already exists, Desktop opens it. Future runs may use the Agent’s balance. An Agent running this routine can read names and times in its owner's private internal conversation while access continues. No connector contents are part of the agenda. Turning off chat suggestions hides the offer.

### Create an automation in the calendar

On **Desktop**, open the **Automation calendar** in **Week** or **Day** view and click an empty time. Choose **Every week** (on that day), **Weekdays**, or **Every day**, and the short form opens with the time filled in. **New automation** at the top opens the same form, starting at 09:00 every day.

- **Fill in:** the name, what the Agent should do, the conversation and the schedule. Only your own conversations are listed. The next runs appear before you save.
- **Nothing is created until you choose Create automation.** A double click does not create two, and if saving fails, what you wrote stays.
- **With a Google account connected,** the same menu also offers **New event**.
- **With the keyboard:** press Tab until an empty time is selected, move with the arrow keys and press Enter.
- In **Month** view, clicking a day opens that day.
- **Limit:** each team has a maximum number of active automations. When it is reached, pause or delete one first.
- On **iPhone**, use **Areas → Automations** (below). On **Android**, ask an Agent in chat to create the automation. This form is only for schedules; webhooks and account events are also set up in chat.

### Drafting a new automation with an Agent

On Desktop, open a new automation from Calendar, select the conversation and use **Ask the Bot** with a goal. While **Description** is empty, **Use example** fills it with an editable request: every Monday at 9:00, summarize overdue orders in that conversation and send nothing to the team. Filling or editing it calls no model, schedules nothing and sends nothing. Name and instructions can fill the draft. If the Agent proposes a different schedule, check the preview and select **Apply** to replace the time picked in Calendar. For example, asking for Friday updates only when an order is late puts Friday in the schedule and the condition in the instructions. An edited field keeps the person's value. Switching the conversation or time zone discards a suggestion still writing. Review the destination and the next run, then select **Create automation**. Suggestions use the selected conversation's AI in a session without tools and are available when the server enables the feature.

In Brazilian Portuguese, an explicit weekly request such as “Conferir os pedidos toda segunda às 9h” keeps Monday in the suggested schedule. Review the preview and choose **Apply** to use the suggestion.

### Copy a scheduled automation on Desktop

Open **Edit** on a scheduled automation you own and choose **Duplicate** when offered. Review the instructions for the new destination, choose a private conversation, and **Save draft**. The copy keeps the schedule, time zone, any future end date, and limits. It starts paused with its own history and permissions. Review which connections its destination uses before you rehearse or turn it on. Routines with separate account restrictions, a check before waking, or private reads cannot be copied with this form.

### Automations on iPhone

Open **Areas → Automations** to see every automation of the team you can see, grouped **By place**, **By time** and **By a notice from another service**. Each row has its switch; tap one for its instructions, **Run now**, its last runs, **Edit** and **Delete automation**. **See the agenda** opens the calendar.

- **Create:** tap **+**, choose **At a time**, **When I arrive** or **When I leave**, then the Agent and what to do. Only your own Agents are listed.
- **Schedules the form cannot show,** such as one day of the month, stay as they are: change them on Desktop or by asking the Agent.
- The page appears where the server offers the automation calendar.

### Automations by place

An automation can start **when you arrive** at a place or **when you leave** it, even with the app closed. Choose one of your saved places or save a new one while creating it.

- **By voice, also in CarPlay:** in a live call opened on the iPhone, say, for example, "when I get to the office, tell me my messages". The voice reads back when, the place, what to do and the Agent, and creates it only after a clear yes. In the car a spoken yes is enough here, because it is your own request; approving something an Agent asks for in the car still takes a tap. If the place is not saved, the voice says so and never guesses.
- **Permission:** iOS needs location set to **Always**, with **Precise Location** on. The app explains this and asks only after you save such an automation. Without it, the automation is saved and waits; **Run now** still works.
- **Privacy:** the address and the coordinates of a saved place are never sent to Mexerica. Searching for an address uses Apple's search, so what you type there goes to Apple. If your session ends by itself and nobody signs in to that account on the iPhone for 30 days, the app erases its places the next time it opens; signing out erases them right away. When one starts, the server learns only which automation it was, and whether you arrived or left. Agents cannot see your places. What you write or say yourself, such as the name of a place in a call, is handled like any other message.
- **Other devices:** Desktop and Android list these automations, and there you can pause, resume and run them. On Desktop, **Edit** changes the name and instructions and sets what the automation can do alone. Creating one, changing its place and deleting it are done on the iPhone. On another iPhone, the automation asks you to choose the place on that iPhone before it can start there.
- **Without internet,** the arrival waits and is sent when the connection returns, for up to 1 hour; after that it is dropped and the last runs say so. The same arrival never runs twice. Crossing the same border again within 10 minutes counts as the same visit.
- **Pausing:** an automation paused on the iPhone and turned back on from Desktop or Android starts by place again only after you open the app on the iPhone once.
- **Limits:** up to 20 places, each about 200 meters around the pin. It runs with only what you already allowed: arriving approves nothing.
- The options are hidden when the server is too old or has them turned off. Exporting a team leaves these automations out and lists them to recreate.

### When a scheduled run is missed

If the scheduler misses a run, the next check can record it in the Automation Calendar and notify the owner after a 15-minute grace period. Editing the name or instructions keeps the missed run eligible for notice, and a new notice uses the saved name. Changing the schedule or time zone, or turning the automation back on, starts counting from that change. You can open the missed occurrence in the calendar to check what happened.

### Run an automation now

**Run now** runs an automation once, right away, to test it or to make up for a missed run. On **Desktop** it is in the automation's row in the conversation's side panel, in its **Automation Calendar** details and in **Edit**. On **iPhone** and **Android**, open the conversation's automations and tap one; on iPhone, **Areas → Automations** has it too. Only the owner sees it, and an Agent can never use it.

**If the server was off** when a scheduled automation was due, that automation runs once, as soon as the server is back, and then follows its schedule again. If it missed several times, or the next time comes before the late run starts, only the newest one runs. If the next time comes while the late run is already working, that one runs after it, as usual.

- **It is a real run:** it uses the automation's permissions, can send messages and spends the same as any other run. The app asks before it starts.
- **One press, one run:** a double click or a retry after losing the connection does not run it twice.
- **The schedule does not change.** A paused automation runs this once and stays paused.
- **Webhook and account event automations** get a test event instead of a real one, so the Agent may find nothing to act on.
- **If the Agent is busy,** the run waits until the Agent is free. In **Edit**, save your changes first.
- **If it cannot start,** for example because the conversation is archived, the app says so. What happens after it starts appears in the conversation; a run that is lost or times out also appears in the calendar as **Manual run**.
- The button is hidden when the server is too old to support it.

### Check before waking (reads)

A scheduled automation can look at your own data first and wake the Agent only if something changed. When nothing changed, the Agent is not woken, no turn starts and no tokens are spent. It is part of **Edit**, under **Check before waking**, and is on by default on Desktop (a server administrator can turn it off, and a server that does not have it simply hides the option).

- **What it can look at (up to 4 steps):** new messages in one of your own conversations, notes you added or changed (optionally in one category), and an entry of **My tasks** that changed status (optionally to one status). It reads only what you own, and only reads: it never changes anything and it runs no code, written by you or by an Agent.
- **How steps combine:** wake the Agent when any step matches (default) or only when every step matches. The first check only notes where things stand and never wakes the Agent.
- **Your permission:** you must tick the permission box when you save the check. Only you can set, change, take back or remove it, not an Agent or another member, even on a draft. If you untick it on a saved check and save, the check stays but stops: it reads nothing and the Agent is not woken until you tick it and save again. Only choosing **None** and saving removes the check, and the editor then warns that every scheduled run will wake the Agent.
- **Where it wakes the Agent:** only a conversation that is yours alone (not shared, not a team chat, not a Slack channel and not linked to any outside channel or bridge). If the conversation is shared or linked later, the check stops until you fix it. The waking message carries one fixed sentence, never what was read, and only you see what the check watches.
- **If the Agent does not wake up.** When too many checks are running, the automation skips the read and keeps its previous reference. Once a check finds a change, it remembers the new value. If you withdraw permission or the conversation is busy, the Agent skips that turn. It won’t try again when the conversation is free. For example, a task that stays completed won’t wake the Agent again.
- **Why a run did not start.** On Desktop, the owner can open **Edit** for the latest problem or select the occurrence in the calendar. When available, the reason says whether the conversation was busy or the check or permission was no longer valid. Other viewers only see that the run did not start.
- **Test check:** shows what would happen now. A test never wakes the Agent, never spends tokens and never changes what the check remembers.
- **If a read fails:** the Agent is not woken. After 3 failures in a row the automation is paused, you get one notice, and the editor says it was paused; fix the check and turn the automation on again.
- **Loops:** this kind of check is for scheduled automations (Triggers) only; Loops do not use it.

### Test automation savings

In the Desktop Calendar, edit an enabled scheduled automation in a private task. When **Notify only when there is news** is on and there is no active check, **Test automation savings** opens a short section where you choose one of your open tasks and allow one read of whether it is done at each scheduled time. A finished or repeating task cannot be chosen, because it never moves to **Done** again. The automation still runs and uses AI. Manual runs and earlier history are outside the test.

The first scheduled run records a starting point. The next runs compare whether a move to **Done** would wake the Agent with the run's own result. A run with no reliable result, one combined with another message, or one whose check cannot read the task stays outside the comparison. The test stops collecting after 20 scheduled runs or 30 days. Changing the automation, sharing its conversation, or losing access to the task stops the test.

The report counts how many comparable runs the check would have left quiet. It cannot predict a bill. If the check would have missed a run with news, keep the current settings. Once the history includes both a matching run with news and a matching quiet run, **Fill in check for review** fills the regular check editor with your task. If that task is already done, choose the next open one first: a check on a finished task would never wake the Agent. Review the rule and give permission to save it there. A saved check starts from a new starting point. **Discard test** removes the test and its history at any time without editing the automation. Saving any edit, or pausing the automation, ends the test: discard it to start another. The section is hidden when the server has checks by reads switched off or does not support trials.

### What an automation can do alone

When a scheduled automation runs with nobody there, a step that needs your permission is skipped and the Agent goes on with the rest. In **Edit**, under **What this automation can do alone**, the owner can allow just what that automation needs, instead of turning on full access for the whole Agent.

- **What can be allowed:** **Read files in a folder**, **Save files in a folder** and **Open a site**. One folder or one site at a time, up to **20** per automation.
- **Folders:** the full path on the computer where the Agent runs, with what is inside it. A shortcut inside the folder that leads somewhere else does not count. Your whole home folder, system folders and hidden folders are not accepted, and hidden files inside an allowed folder stay out. **Choose folder** appears when the Agent runs on the computer you are using; there, a shortcut you type is replaced by the folder it leads to, and a folder that does not exist is refused. For another computer, type the folder exactly as that computer shows it: a shortcut or different capital letters do not work.
- **Reading is by file name:** write the names in the instructions. The Agent does not list the folder. Saving creates files; to change one that exists, allow reading the folder too.
- **Sites:** only that address, such as `example.com`, with or without `www`. The site can see what the Agent writes in the address it opens. Another address of the same site, such as `news.example.com`, needs its own permission.
- **Agent instruction files stay out:** saving over files such as `CLAUDE.md` or `AGENTS.md` always needs you, even inside an allowed folder.
- **Never included:** commands, sending, publishing, deleting, spending and passwords. They keep asking, or are skipped when nobody is there.
- **Only in that automation:** it does not apply to your chat with the Agent, to another automation or to another Agent it calls. If someone writes in the conversation during the run, the rest of that run asks as usual.
- **It works right away, without saving the form,** and so does removing it, even in the middle of a run. When the instructions, the conversation or the computer change, it stops until you choose **Allow again**. Changing only the name or the time keeps it.
- **Only the owner,** signed in to the app, can allow or remove. An Agent never can.
- **Which Agents:** those that run on Claude Code. Other AIs do not follow this list, and the editor says so. It also does not count while the Agent has full access. Folders need an up-to-date Mexerica on the Agent's computer; with an older one, the step is skipped and the conversation says so.
- It is on **Desktop**. **Run now** and the schedule on any device follow the same list. The section is hidden when the server is too old to support it. Webhook and account event automations do not have it.

### What was left out

At the end of that section, **What was left out** shows the latest runs (up to 5, kept for 30 days) that skipped a step because nobody could allow it or nobody answered in time.

- A folder or site has **Allow**, which adds it to the list for the next runs, or says **Allowed now**.
- On Claude Code, commands, sending, deleting and connected apps appear as **An action that always needs you**, without saying which one; the conversation has the details. They cannot be allowed here.
- A step skipped after the Agent read something written by others, or after someone else spoke during the run, shows only its kind and **It cannot be allowed here**. The owner can still add the folder or site to the list by hand.
- **Another channel:** a run may only post, read and react in the channel that called it. On Pi and OpenCode, trying it in another one appears as **Post in another channel** or **Read or react in another channel**, with **Change access**. Turning on **Full Access** for that Agent lets it happen on its own. The conversation says the same, with the same button, whatever called the Agent. On iPhone, Android and older apps, the text is in the details of the step, without the button.
- **A command or a file on Pi and OpenCode:** these AIs have no list of what an automation can do alone, so without **Full Access** a run skips every command and file change that asks for approval. It appears as **Run a command** or **Edit a file**, with **Change access**, and the conversation says the same under the answer.
- What you denied yourself is not listed.
- **There is no way to redo only that step.** **Run now** repeats the whole job, including what already worked, so check first whether that would send or save something twice.

### Preview instructions on Desktop

In **Edit**, choose **Insert field** to insert the automation name or start time at the cursor. **View example** uses the draft and sample data without saving, reading an account, running the Agent or granting permissions. For new Gmail messages, insert **Message code** and compare **One message** with **Several messages together**. A group has no single message code. Underlined values are missing from the example. Close the preview to keep editing. **Run now** and **Rehearse** do real work.

### Rehearse an automation

**Rehearse**, in **Edit** next to **Run now**, runs a scheduled automation once with you there to answer. If the form has changes, it says **Save and rehearse** and saves first.

- **It is a real run, not a simulation:** files are saved and sites are opened. The app says so before it starts.
- **How to answer:** the conversation opens, and each step that needs your permission shows a card. Allow it once, deny it, or choose **Always in this automation**, which adds only the folder or site shown on the card to **What this automation can do alone**. A folder includes its subfolders. If the automation changed after the rehearsal started, **Always** is refused: allow the step once, or rehearse again. Each card waits up to 2 minutes; without an answer, that step is skipped.
- **When Always is missing:** the step is a command, a message, a deletion or something else that must always ask, or its folder cannot be allowed. It also goes away if someone writes in the conversation during the run.
- **If the Agent is busy,** the rehearsal starts when it is free.
- **Only the owner** can start it, on **Desktop**, for Agents that ask before acting. It is hidden when the server is too old or the Agent has full access.

### Email when a private routine finishes

On Desktop, open **Edit** on a private scheduled routine and find **Email when done**. **Enable** sends a one-time code to the address on your Mexerica account. Enter the code and **Confirm**. Use **Turn off** at any time. If the address changes, confirm it again. This choice is available on servers with email delivery configured.

The email only says the result is ready. Its link opens a page of the Mexerica server that takes the person to the conversation in the app, on the computer or the phone. Customer names, routine titles and the result itself stay in the app. A **Do not disturb** period postpones delivery, for up to one day. Each person gets up to 20 of these emails a day, for all routines together. The routine's editor shows whether the most recent notice is waiting, sent, failed or over the daily limit. A failed email is not sent again, and the result stays available in the app. The notice covers runs that finish: one that fails is told in the app only.

### Notify only when there is news

**Edit** has a switch, **Notify only when there is news**, one per automation and off by default. With it on, a run that finds nothing new since the earlier runs sends no notification and does not mark the conversation unread. It still ran: it counts as a good run and uses tokens as usual.

- **The Agent has to say so.** Only when the Agent records "nothing new" with a one-line reason is the run quiet. If it does not, you are notified as usual.
- **What always notifies you:** an error, the time limit, an approval request, a question or a plan waiting for you, and any run in which someone wrote to the Agent. In an Agent's chat, what the Agent posts stays there and notifies as usual.
- **Check recent runs on Desktop:** When there are run records, the row in the conversation's **Automations** panel or **Edit Agent → Automations** counts up to five recent runs. **Completed** includes runs with and without news. **Failed** means the run did not finish, and **Unconfirmed** means the result has yet to be recorded. Expand the row to see each run's date and result, newest first. **Edit** also shows the history. The automation's owner can see the Agent's reason when it was recorded.
- **Confirmed publication:** In the Desktop editor, **Latest runs** shows the first confirmed conversation post. Open the conversation while you still have access. An older run, a run that answered multiple requests together, or a post outside Mexerica may have no link. A linked post confirms publication, not that anyone read it or that the run finished.
- **With Check before waking:** the two add up. That check decides whether the Agent wakes at all; this switch decides whether a run that happened notifies you.
- **Phones:** iPhone and Android follow the switch, but it is changed on Desktop. It is hidden when the server is too old to support it.

### Safety rules & limits

- **Check the day before switching on (Desktop):** the confirmation you get when you switch an automation on from its card in the conversation names the next run with weekday, date, time and your time zone.
- **Draft off by default:** any trigger created by an Agent (or shipped with an Agent template) starts as a **disabled draft** (`enabled: false`). An Agent can **never** enable a trigger on its own, and once you arm a trigger it becomes read-only to Agents.
- **No user-editable gate scripts:** gating is declarative only (see also **Check before waking**, above):
  - **Payload filters** (webhook and connected account event triggers): `{ path, in, notIn }` dot-path exact string checks; non-matching payloads return `200 skipped`.
  - **Minimum interval (`minIntervalSeconds`, webhooks):** holds and coalesces up to **20 deliveries** into one run (`202 held`; returns `429 Retry-After` if the queue is unavailable).
  - **Held messages (webhooks, on by default; a server administrator can turn it off):** when what a webhook sends reads like an order planted to trick the Agent (for example “ignore all previous instructions”), the message is held **before** the Agent wakes. The conversation's owner gets a notice and a card in the Desktop **Inbox** and in the conversation, with the suspicious part and four choices: **Run anyway**, **Mark as read** (never runs; stays in the conversation's history for 30 days), **Edit** and **Reply** (both run the message once, as edited or together with the reply). An ordinary chat message does not release it, and an Agent cannot. If the automation is off, turn it on first: the held message waits. Up to **20 held messages per automation per hour**; past that the sender gets `429` with `Retry-After` and must send again. It catches common wording in English, Portuguese and Spanish, and is not a guarantee: a message that was not held is not proven safe. If the Agent's owner turned on **Hidden order check** (`Settings → Agents`), an AI also reads each message, on the owner's own keys. Phones show the notice; the card is only on Desktop for now. Account events, WhatsApp, Slack and email are not checked.
  - **Expiration (`expiresAt`):** disabled automatically on an hourly sweep.
  - **Credential scope:** `all` (owner's current access) or `selected` (pinned list).
- **Auto-pause after 5 consecutive failures:** 5 failures in a row pause the trigger, record the reason, and notify the owner once. A successful run or re-enabling resets the counter. Stopping a run yourself does not count as a failure, even when Stop closes the connection to its computer.
- **No stop for your decision:** a run started by a schedule or trigger, with nobody watching, never stops to ask you what to do when an Agent repeats itself; it keeps only the warning in the conversation (see "An Agent that stops and waits for you" in the Agents guide). This is about repeated steps only: the points you write in **Stop and ask me before…** still ask you.
- **Scheduled runs on a paused Box:** when a scheduled automation's conversation runs on a rented Box that is paused, the server wakes the Box about 2 minutes before the run, so the run starts on time. If it could not wake it early (the schedule was saved less than 2 minutes before, or the early wake was lost), the run wakes it when it fires, as before. Each run is woken once, also when the schedule is saved twice. Automations with a zero-token check or a precheck are not woken early, since the check may skip the run; their Box wakes only if the run goes ahead. The team's vCPU limit still applies: a Box the limit cannot start is not woken early. If another of the team's computers is using the room, the run waits up to 15 minutes for it; after that, or when the plan refuses for another reason, it does not run, the failure counts on the automation, and a line in its conversation says so. Your own computer is never woken: a run waits until it reconnects. The server does not pause the Box again after the run: a free Box pauses after 30 minutes without use, and a Box on a plan stays on until someone pauses it, as after any other message. Where the server administrator turned on automatic pause for Boxes on a plan (off by default), such a Box pauses after 10 minutes without use, never within 5 minutes of its next scheduled run.
- **Warm compaction between runs:** when a scheduled trigger or a Loop keeps a long Claude conversation and the next run comes after the model's prompt cache expires, the server compacts the conversation while the cache is still warm, so the next run starts lighter and cheaper. It only runs when the conversation is idle and is skipped if someone writes in it. It is on by default; the server administrator can turn it off.

## Loops

Loops let an Agent schedule a future check on itself when waiting for something external (a PR merge, an approval, a reply) so you do not have to ask again.

- **Backoff schedule:** `15 min → 1 hour → 4 hours → 1 day` (repeating every 1 day thereafter).
- **Limits:**
  - Minimum first interval: **10 min** (default **15 min**).
  - Deadline: **1 hour to 30 days** (default **7 days**).
  - Maximum checks: **1 to 20** (default **8**).
  - Active loops cap: **10 per Agent**, **30 per person**.
  - **Might be forgotten** badge appears after **3 checks** without resolution.
  - Ended loops are kept for **30 days**.
- **Controls & cost:** pause, resume, or remove any loop from the Loops panel, and view **This week** token usage and top spenders.
- **Change summaries (optional):** a Loop progress report or final note can end with a `## Verdict` (or `## Veredito`) section listing `- ITEM: STATE - short reason` lines; the server stores the previous snapshot (one level deep) and exposes what was added, removed, or changed to Agents and the API. Malformed sections are flagged as a contract violation instead of guessing.
- **Safety:** waking a loop never approves new actions; normal permission cards still apply. Proposals to pause, resume, or cancel a Loop require explicit confirmation and are refused if the Loop changed after the proposal card was created.

## Goals

On Desktop, open **Goals** in your Agent's details or in **Automation calendar → Loops**. Choose a number to reach, whether to be at or above it or at or below it, and a deadline. For example, choose “at most 5” and Friday evening to track how many orders are late. For the pilot, use your own list in **My tasks** or choose **Manual** and enter each measured value yourself.

- For a task list, the goal counts incomplete, unarchived tasks that have passed their due day or exact due time. You select the list before saving. With a deadline but no due time, a task is late after its due day in your selected time zone. Appointments are left out.
- The goal checks the list when you save it, at the frequency you chose, when you pick **Check now** and near its deadline. A manual goal waits for the value you enter. Its history keeps the target as it was for each check. You can immediately correct a manual reading to a different value. A missed check keeps the previous dated count without claiming success.
- **Pause** stops checks. If the list can no longer be read, its last confirmed count stays and the goal pauses. When the schedule was missed and the deadline passed, the final result is **Not verified**.
- In the **Control tower** overview, see goals that reached their target, stalled across three checks, lost their source or need a closer look after the deadline. Choose **Done** to close a reached goal. You can open **My tasks** to verify the source.
- Reading a goal wakes no Agent, consumes no AI and sends no messages. Other people in the team do not see the goal. The server switch for Loops also turns off Goals. Editing actions outside the goal still use their normal permissions and approvals.

## Workflows

A workflow is a short sequence of steps that runs inside one project, with an Agent doing the work and a person approving when needed. On the project page, open **Workflows** to create one from a template with **New workflow**, turn it on or off, start a run with **Start run**, approve a waiting step with **Approve** or **Ask for changes**, pause, resume or cancel runs, and remove a workflow.

- **Reuse instructions (Desktop workflow library):** Open **Start run** and choose **Reuse instructions** to fill the empty field with the latest instructions you can see on this workflow. Edit or clear them, then choose **Start run**. The workflow definition and previous runs stay the same.

- **Stages:** an **agent step** wakes the project conversation and asks the Agent to do a piece of work; a **human approval** waits for a person to approve or reject; a **gate check** watches an outside condition before moving on; and a **notice** posts a message in the conversation without waking the Agent.
- **After reading a plugin:** if you asked the Agent, in the same conversation, to read data through Mexerica Plugins and have not written to it since, its next agent steps can only read and say how they ended. The run moves on, but shows no summary from the Agent, because other people of the project can read it. Write to the Agent again to let the next steps work as usual.
- **Approval:** when a workflow reaches a human approval stage it waits until a person who can see the project and is not a Viewer approves, rejects or cancels the run. A waiting approval costs nothing and holds no running slot; it waits until someone answers or cancels the run.
- **Controls:** pause, resume or cancel a run at any time. Cancelling also cancels the work that had not started yet: the next steps will not start and the Agent is not woken for them. The step it was on says what happened: **Did not start**, **May still finish** when the Agent was already working, **Finished after the cancel** once it reports (the result and its token usage are kept, and the run stays cancelled), or **No answer** when the step's time runs out. To stop the Agent itself, use **Stop** in its conversation. Resuming a paused run starts its current step again: the Agent is called again right away, and what it reports about the earlier call does not count. Deleting a workflow is refused while it still has runs in progress.
- **When an agent step fails:** the run stops at that step and waits for a person, so what was already done is kept. This happens when the Agent says it cannot finish, when it used up its tries, or when its conversation is no longer available. If an Agent call may already have gone out and no answer arrives in time, the run waits for you even if tries remain. The run shows **A step failed**, the reason, what the Agent said and the steps already done. Choose one:
  - **Try again:** the Agent starts the step over, with all its tries back. Write up to **500 characters** in **Guidance for the Agent** to ask for something different, such as a smaller part. The field appears only for who can also write to that Agent's conversation; others can try again without it. If the step sends or publishes something, check whether it already went out first.
  - **Check before repeating:** when the previous attempt may have acted, check its original destination and select **I checked** before trying again or handing the step to another Agent. A different destination or a newer run version needs a new check. This is a manual check; Mexerica does not decide whether the earlier action went out.
  - **Hand to another Agent:** another of your own Agent conversations in the same project takes over that one step, with all the tries back; the next steps go back to the Agent of the workflow. The window shows the instructions the Agent will get, and you can add guidance. When someone else wrote the workflow, the step does not count as your own request, so the Agent cannot use your Chrome for it. The same goes for a run someone else started or moved on, and for an automation fired by a webhook or by an event of a connected account. The new Agent does not read the other conversation: it gets the instructions of the step, what the run started with and the last result, and is told that part of the step may already be done. Everyone who sees the project reads what it reports. The step says **Handed to another Agent**, and only you see which one. The Agent that had the step can no longer report on it. You cannot hand a step to someone else's Agent; they do that themselves. If the person who took the step can no longer see the project, or becomes a viewer, their Agent is not called: the step fails, and someone else chooses how to go on.
  - On a retry or handoff, the receiving Agent can use a short excerpt of the failed step only if everyone who can read that conversation can still read the original one. If the audience or destination changes before the Agent starts, the excerpt is left out.
  - Older Desktop versions that do not show the repeat check keep their previous controls and do not pass that excerpt. In an updated Desktop, if a step might have acted already, check what happened and confirm before repeating or handing it over.
  - **I checked it, go on:** the step is marked **Checked by a person** and the next one starts.
  - **Skip this step:** the next step is told that this one has no result.
  - **Cancel run:** ends the run.
  - A run that waits like this never ends by itself and counts toward the 20 open runs. An Agent can never make this choice.
- **Token limit:** retrying, resuming and handing over a step all use the same token budget. If the Agent uses the last tokens and cannot finish the step, or if the next step needs to wake an Agent and the budget is empty, the run ends as **Failed**. A successful result that uses exactly the remaining tokens still counts. A run that goes over its limit ends as **Failed**, as does a refused approval or a failed gate check, notice or repair.
- **Repairing a stopped automation:** the **Stopped automation** template helps when one of your own automations of the project turned itself off after failing several times in a row. **Start run** asks which stopped automation it is for. The Agent first reads its settings and latest runs and reports the likely cause; it changes nothing. Then the run waits for you and shows the automation, how it is now and how it will be. **Turn on** turns it back on with the failure count at zero, and **Leave off** ends the run without changing anything. If the automation was edited meanwhile, the change is shown again before anything happens.
  - **On does not mean fixed:** after you approve, the run waits up to **30 days** for the automation's next run. Only a run that goes to the end shows **Fixed**. If it fails again, you choose **Turn off again** or **Leave on**. If no run finishes in that time, the repair ends as **Not proved** and the automation stays on.
  - **Turning it off again** does not take back what the automation sent or changed meanwhile. If someone edited the automation after the repair, it is left as it is.
  - **When the result is uncertain,** such as after a server failure in the middle of the change, the server checks how the automation really is before anything else. It never repeats or undoes the change blindly.
  - **Who can do it:** only the person who created the workflow, and only for their own automations. Other people of the project see how far the repair got, without the name or details of the automation. An Agent can never approve it or turn an automation on by itself. Once the automation was turned on, only that person can cancel the run, unless they can no longer act on the project.
  - **It needs a conversation only you can read:** the Agent gets the automation's name and why it stopped in the workflow's conversation. If that conversation is shared with someone or linked to an outside channel, the repair does not start; create the workflow in a conversation only you can read. If it was shared while the run waited, the run is paused and says so. If you share the conversation later, whoever opens it reads what is already there.
  - The server owner can turn repairs off; the template then disappears and new repairs do not start.
- **Limits:** by default a workflow runs up to **2 runs at once**; a team runs up to **10** at once, and one workflow can have at most **20 open runs** waiting at once. Ended runs stay listed for **7 days** from the project list, and stored runs are cleaned up after **30 days**.
- **Who can do what:** people who see the project can read its workflows and runs; people who can edit the project create, enable or remove workflows; anyone who sees the project and is not a Viewer can start runs, pause, resume, approve or cancel them, and choose how to go on after a failed step. When the workflow repairs an automation, only the owner of that automation makes that choice.
- **When who created it loses access:** a workflow wakes the Agent of the person who created it, so it runs only while that person sees the project, is not a Viewer and keeps the Agent conversation in the project. After that, a run already open stops at its next agent step as a failed step, and someone else can hand it to an Agent of their own. A new run does not start; create another workflow.
- **When the project is deleted:** its open runs are cancelled, in about 30 seconds. The workflows are not erased, but none of them starts again.
- **Server switch:** the server owner can turn Workflows off for the whole server; when off, apps do not show them and their routes answer not found. Agents report finished agent stages and can start an enabled workflow only from the workflow's own conversation; a step handed to another Agent is reported from that Agent's conversation.


### Wait for a signed confirmation

- Choose **Wait for a confirmation** in Workflows when the server enables workflow confirmations. Choose a signed webhook that the workflow's owner owns in this team, the expected event, and a time limit. Use the exact order or request reference when starting the run. The same reference can belong to more than one run.
- The integration sends the order reference, run, step and attempt shown for that run. The first attempt and first round are zero in the delivery contract. Resuming the wait starts a new round. An old notice about order 482 stays with the old round and leaves the new deadline alone. A notice that cannot identify its attempt requires review. Pausing, skipping or cancelling still counts after an external notice arrives.
- The history shows when a notice arrived and when it was used. A notice can arrive before the step starts if it names the run and the exact upcoming attempt. It must still be valid when the wait starts. The Agent stays at rest during the wait. A separate human approval still needs a person.
- If the deadline passes, the workflow pauses. The creator receives one notice for that attempt in the private workflow conversation. If the workflow uses an Agent, the notice goes to the creator's private chat with it, not its **Work** tab. If there is no private chat with the Agent, or the workflow conversation is shared or archived, the notice goes to the creator's private Berga conversation. It waits if the creator has never opened Berga. If they lose access to the project, no notice is sent. Resuming, skipping, or cancelling closes the attempt and discards an undelivered notice. The notice contains the step name. Open the run to see the history and choose what happens next. The notice needs an updated server, not an app update.
- **Follow it in the conversation (Desktop):** while a run waits, the workflow creator sees a card above the message field of the workflow conversation and, when the workflow uses an Agent, of their private chat with it. A group or shared chat never shows it. The card shows the step, the workflow, the webhook name, the request reference, the deadline and the state: waiting, received, used, deadline passed, paused or under review. Several waits show the closest deadline first. The arrow on the card collapses it to one line with the step, state, deadline and link; that choice is remembered for the run on that computer, and the card opens again if the deadline passes or it goes under review. When creating the workflow, **What you need to do** adds a short instruction to the card. When starting a run, **Link to act on** adds an https address without a login in it, and the card shows its domain. Only the creator may set or see the instruction and the link; an Agent may pass the link only when the creator asked in that turn and wrote that whole address themselves in that conversation or their private chat with it. Opening the link confirms nothing and the card has no button to confirm: only the signed notice does. **Used** names the next step only after it starts, and the card leaves a day later. Pause, skip and cancel stay in **Workflows**, which the card opens. The card leaves if the creator loses access, the conversation is archived or leaves the project, or the workflow is turned off. A human approval keeps its own buttons. It needs an updated server and Desktop.
- Use **Resume** to begin a new wait, **Skip this step** after pausing to continue by decision, or **Cancel run** to end it. If a source changes or loses access, confirm its configuration before trying again. An accepted notice never starts a second continuation on retry. For an effect with an uncertain result in a later step, check what happened before repeating it.

- **Create once and reuse (Desktop):** In the project’s **Workflows** list, search by name or choose **New draft**. Add Agent or approval steps and use the arrows to order them. **Review changes** shows the sequence and a place to try an example without running anything. Saving leaves the workflow off. Review it, turn it on and choose **Start run**. Type the period or customer as input so the same sequence can run later with another value.
- **Ask in the conversation:** In your own conversation in a private project, ask the Agent to find a workflow before saving a new one. Then explicitly ask it to save a draft using only the steps and facts you want to reuse. Keep sensitive material out of the instructions. The draft is off when created and appears in the project’s **Workflows** list.
- **Edit and copy:** The creator can edit Agent and approval sequences in the project. Review both the previous and the new instructions, even when the step titles match. When starting a workflow, use the revision from the list. If someone changed it, show the current steps and ask the person to review them again. Do not automatically retry a different version. Existing runs keep their original steps. To copy a sequence choose **Duplicate**, then choose a conversation you own. The copy does not inherit the original conversation or its connections. Turn off a workflow to stop new runs. Cancel open runs individually.

## One-time checks

A one-time check looks at one web address once, at the time you choose, and writes the result in the conversation. It does not wake the Agent and uses no AI.

- **Where:** Desktop, **Automation calendar**, **One-time checks** tab, then **New check**. Fill in a name, an https address, an optional text to find, the conversation, the date and time, and tick the permission.
- **An Agent can only suggest one.** The suggestion shows as **Waiting for you** with the full address, and nothing runs until you choose **Accept**.
- **Read only:** the server makes a single request to a public https address, with no login and no redirect. It never sends, pays, changes or deletes anything.
- **Checked again at the set time:** if you left the team, became a viewer, archived the conversation or the feature was turned off, it does not run and you are told.
- **Runs at most once.** If it is cut short, the result is reported as unknown and it is not repeated. If the server was down for more than a day, it expires.
- **Cancel:** choose **Cancel check** any time before it runs.
- **Result:** says whether the address answered as expected. The start of a plain text or JSON answer (up to 600 characters) appears only when nobody else can read the conversation.
- **Limits:** from 30 seconds to 90 days ahead, up to **10 open per conversation** and **30 per person** in each team. Records are kept for 30 days after the set time.
- **Phones:** the result appears in the conversation on iPhone and Android; scheduling and cancelling are on Desktop.
- The server administrator can turn one-time checks off.

### Keep balance for urgent work

On Desktop, edit your own scheduled automation. For a flexible read, choose the balance to keep and maximum wait, then save. This is off by default. The editor shows the expected renewal time during a wait. Turn it off and save to cancel. Editing or disabling the schedule cancels a pending wait. Run now and requests you send yourself keep their regular timing.

The pilot covers local agents that ask before acting, with no automatic action grants. Automations that run private reports use the balance of their selected model, so the local reserve is unavailable there. It needs a fresh usage reading for the same account and a renewal before both your deadline and the next occurrence. Without that information the usual schedule applies. If the balance reading is unavailable or still low, the server checks again until the deadline. A change of account or settings cancels the wait. The editor shows a failed or cancelled result next to the original scheduled time. Review that result before retrying.

The server checks the deadline and permissions when it hands the read to the conversation and again before the Agent starts. If another turn holds the conversation past the deadline, the reserved read is skipped. Other messages keep their place.

## Open an event from your calendars

On Desktop, select a Google event to see its time, whether it repeats, the calendar and account it came from, and the guests with their answers and who organizes. An event from a calendar by link shows only the calendar name.

- **Join meeting** opens the video meeting that Google has on the event, and **Copy meeting link** copies it. A link typed only in the place or the description does not count.
- **Open in Google Calendar** opens the event on Google.
- **Busy** means the calendar only shows that the time is taken, so there are no guests, place or meeting to show.
- **Edit** and **Delete** appear only on events Google lets you change.

The account and guests also work with an older server. Joining the meeting and the **Busy** explanation need an updated server. This card is on Desktop only.

### Change an event without waiting (Desktop)

Saving a change to an existing Google event closes the dialog at once. The event moves to the new time with **Saving…** until Google answers. Creating and deleting work as before.

- **Not saved:** Google refused. The event is back at Google's time.
- **Not confirmed:** no answer came and reading the calendar did not show the change. Both the time on Google and the requested time stay on the calendar, so neither looks free. The app never sends the change again by itself.
- **Changed elsewhere:** someone changed the event meanwhile. Google's version holds.

**Changed elsewhere** and **Not confirmed** also show a notice. If the event was deleted or moved to another day on Google, the app says so and stops showing your change.

Open the event to see everything you asked for, then choose **Try again** or **Discard**. **Try again** reads the calendar before sending anything, keeps guests that others added, and asks before Google notifies guests. A new description replaces the one on Google only when you choose **Try again**. **Edit** and **Delete** wait while a change is being saved or checked. These signs last while the app stays open.

## Use a time range in a new Google Calendar event

With the Desktop app in Portuguese, type “Revisão sexta das 14h às 15h” as the new event title. You can also write a date, as in “Revisão 15/01 das 14h às 15h” or “Revisão dia 15 de janeiro das 14h às 15h”. A date that has gone by means next year. Check the proposed title, day and times. **Apply**, or Enter in the title, fills the form. **Dismiss** keeps your words and times. You can still edit, and nothing is created until you choose **Save**. A name in the title does not invite anyone.

The suggestion is for new, timed events that start and end on the same day. It stays quiet when the day is missing or unclear, when there are two dates, and for events that repeat.
