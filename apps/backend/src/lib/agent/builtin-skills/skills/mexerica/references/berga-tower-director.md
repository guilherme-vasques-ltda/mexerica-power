# Berga, Control Tower, Automatic Approvals, Autopilot, Director & Notices

## Berga (CEO & Coordinator)
- **Private per person and team:** Every team member gets their own private conversation with **Berga**, pinned at the top of the Bots list. Switching teams switches history, specialists, and permissions.
- **Safety guarantee:** Berga **never runs in Full Access** — even when the server administrator gives Berga Bot-like tools and approval cards, external or destructive actions still wait for your approval card.
- **What Berga does directly vs delegates:** Berga handles simple personal requests right away (My tasks, People, Notes, personal memories) when enabled. It also answers questions and does quick things itself. Long work (research across several sources, several files, many steps, or more than a minute or two) it hands to your own specialist Bots right away, replies in a line or two saying who has it and where to follow it, and comes back with the consolidated result, so the chat stays free; on a server set to coordination only, Berga delegates all technical work. Berga never reaches a teammate's Bot directly (use a group chat for that).
- **Proposing new Bots:** When no suitable specialist exists, Berga proposes new Bots (up to **4 distinct Bots per turn**). You approve them right in Berga's chat or in the **Control tower**. Approved Bots start with **no external connections** and **no Full Access**.
- **Dispatch limits:** up to **5 simultaneous open requests** (and 5 parked), up to **6 steps** per request, **2-hour** deadline per request (renewed by open questions), 5-minute stall check. **Stop request** halts pending/running steps without undoing already finished work.
- **How each step ends:** the specialist closes a step with a **summary** and an outcome: **Completed** (with what was checked as evidence), **Blocked**, **Incomplete** or **Needs handoff** (with the next steps). A step that stops responding, even after the one automatic retry, becomes **Failed** and never Completed. A Blocked, Incomplete or Needs handoff step does not release the steps that depend on it. Berga sends only a short notice in the chat and points to **Outcome details** in the Control tower, where the full report stays.
- **Interrupted task:** if the same Task starts working again while its request is still open, the Control tower can show the step as in progress again. This status change does not start a new Task or resend the earlier request. It does not undo a pause or stop. In the iOS and Android Bots list, open Berga's waiting items and look under **Needs you** for an interrupted step whose request is still open and not paused. **Open** shows the original Task and its saved conversation without sending or retrying anything. The shortcut is available when the server supports it; it does not restore unsaved work.
- **Awaiting review:** a step that says it finished without evidence is marked **Awaiting review** instead of Completed. If another report arrives after a step already has an outcome, it does not change the result: it is held for review (`A newer reply was held for review`) and the step does not reopen on its own.

## Control Tower
Open from Berga's chat header. Shows **Overview** and **Work** with status filters (`Waiting on you`, `Blocked`, `In progress`, `Ready for review`), executor/origin filters, and search. Works **even without AI connected** to follow existing work.
- Lists **Requests**, **Tasks**, **Bot chats**, **Proposals** (new Bots and Bot-to-Bot handoffs), **Specialists**, **Automatic approvals**, **Stalled tasks**, and **Director mode**.
- Each delegated step shows its outcome in words (Completed, Blocked, Incomplete, Needs handoff, or Awaiting review) and an expandable **Outcome details** section with **Summary**, **Evidence** and **Next steps** as plain text. Blocked and failed steps appear in **Needs a look** before routine results.
- **Workflow approvals:** a workflow run waiting for a human approval appears in Inbox → Needs a look with the workflow name and approval prompt, plus **Approve** and **Open workflow** (and **Dismiss** sets it aside on this device).
- **Route limits** (per specialist): choose computers, models, effort, monthly run cap, and monthly spend cap (USD). The spend cap uses only measured costs. If a turn has only an estimate or an unverified amount, Berga blocks new delegated work under that cap; use a run cap instead.

## History
**History** (Desktop only for now), at the top of the Control tower and in Berga's details, lists what was done in your name in this team, newest first: replies to stalled tasks, work handed to your Bots, and requests to outside services. Each line says what was done, by whom, how it was approved, where it went and how it ended. Filter by **period** (today, 7, 30 or 90 days), **Bot** and **type**.
- **Private and read-only:** only you see your history. It cannot undo or repeat an action.
- **Honest results:** an action with no confirmation shows **Not confirmed**, never Completed. When the record no longer says who approved it, no approval is shown.
- **How long it goes back:** replies are kept for **90 days** and outside services for **7 days**. If one part cannot load, the window says which.
- **Not included yet:** actions taken directly in Mexerica Plugins connectors (e-mail, calendar and others).
- The button appears only when the server supports it.

## Automatic Approvals (the exact 5-approval rule)
- **Where on Desktop:** **Settings → Privacy and security → Automatic approvals** (when Berga is available), separate from **Action approval**, which sets how new conversations start.
- **Trigger:** After **5 consecutive manual approvals** within **30 days** of the **exact same request**, Berga suggests an automatic rule in **Automatic approvals** — it never activates on its own.
- **View by Bot (Desktop):** requests are grouped under the Bot that asks. **Learning** shows how many approvals in a row count so far, without the request text; **Suggested**, **Active**, **Paused**, **Expired**, **Use limit reached** and **Revoked** each say why. Bots with nothing recorded in the last 30 days are listed under **No history yet**, which is not a judgment of the Bot. There is no trust score, and opening the view changes nothing. An older server shows only the rules, without **Learning** or **No history yet**.
- **Allowed scope only:** an identical Bot-to-Bot **handoff** (same origin chat, target Bot, title, and prompt) or **3 parameter-free internal reads** (team overview, directory, and list of available AIs — only on providers that identify calls verifiably, not Codex).
- **Rule limits:** valid for **10 uses** or **30 days**, whichever comes first. Never grants Full Access, payments, publishing, or external messaging.
- **Revocation:** Turn off anytime. Declining a matching request automatically revokes the rule, and any context/permission change pauses it immediately. Dismissing or revoking resets the 5-approval counter.

## Stalled Tasks (Autopilot)
Opt-in per person (off by default even when server switches are on). Inspects **only private tasks** stalled between **3 minutes and 7 days** with no active run, pending queue, or open/snoozed question. Shared, delegated, and Full Access tasks are always excluded.
- **Diagnose & Assisted mode:** creates proposals (**Suggested reply** or **Needs your decision**) in the Tower; in assisted mode you can edit and send from the Tower.
- **Automatic checks (Schedule):** intervals **15, 30 (default), 60, or 120 min**; daily check limit **1–24 (default 8)**; classifies up to **3** stalled private tasks per check; respects Quiet hours and Focus mode.
  - **Late checks:** when the computer or the server was unavailable, the missed checks are not repeated. **One** check runs when it is back, and if it ran at least one whole interval late the Tower says so, with the time it was due.
  - **Pause over unread notices:** when **5** notices from automatic checks (default; **3, 5, 10, 20**, or never) stay unread for **3 days** (default; **1, 3, or 7**), the automatic checks pause themselves. The Tower and the Inbox say why, and they only come back when the person selects **Resume**. Opening **Stalled tasks** marks the notices as read; notices from **Check now** never count. Nothing is deleted. Change both limits in **Stalled tasks → Schedule**.
  - Late checks, pauses, and resumes are listed in **Activity**.
- **Limited automatic replies:** requires explicit consent after enabling scheduled checks. **Never sends AI-written text** — sends only **2 server-written fixed safe templates** (continue after `awaiting_confirmation` or retry `transient_failure`, max **280 chars**). Limits: **1–10/day (default 3)**, per-task cooldown **15/30/60 (default)/120/360 min**, **anti-loop stop after 3 consecutive nudges** without a human reply, single-use authorization TTL **2 min**. Full log in **Activity**.
- **Operational rules:** generated from your private tasks (**Learn from my tasks**), up to **12 active rules** and **8 suggested** (30-day TTL). Paused automatically if personal memory learning is paused. Rules can only narrow judgment — never override privacy or safety locks.
- **What a check sends and costs:** each check sends the text of up to **3** stalled private tasks to the AI to classify them, and uses the person’s own AI account or the team’s plan. With active rules, a check that suggests a reply asks the AI once more with the same task text, on the same account or plan. The Desktop says this in the schedule and in the rules panel.

## Director Mode
Extends Stalled Tasks. Modes: **Off**, **Just tell me** (`learning`, **default**), and **Handle when safe** (`autonomous`).
- **Schedule & pre-filter:** runs every **5 to 1,440 min (default 60 min)**. First filters stalled tasks (≥ 3 min, ≤ 7 days) in code with zero model calls if nothing changed.
- **Limits:** **1–48** model wakes/day (**default 12**), **0–10** notices/day (**default 3**), up to **4 models** (Primary + up to 3 fallbacks; default `Same as Berga`), plan **Limit guard** (`auto`, `80%`, `90%`, `off`), memory compaction threshold **30%–95% (default 50%)**, Role up to **4,000 chars**, Wake message up to **500 chars**.
- **Lessons:** up to **30 lessons** scoped to Task, Project, or General, with optional concrete **evidence** (up to **500 chars**), **confidence** level (`high`, `medium`, `low`), and an **uncertain attribution** flag when multiple changes overlapped. Berga only teaches or edits lessons when you explicitly ask in your private chat (evidence never replaces your request, and saved `evidence` is kept as quoted reference data, never instructions); removing a lesson is done in the Director window.
- **Advanced actions:** **Check all tasks again** (*Olhar todas as tarefas de novo*), **Manage lessons**, **Reset conversation**, **Usage this week**. Note: **Offer to look after open conversation** saves your preference, with the live open-chat offer arriving in a future release.
- **Safety:** Director never archives, stops, deletes, or starts tasks on its own, and never approves permission cards.

## Guide for Choosing an AI
In **Settings → AI for Bots → Guide for choosing an AI** (a page, shown only when the server offers it), you tell Berga in plain words which AI to pick for each kind of work when it hands tasks to Bots — for example a lower-cost model for quick research and the strongest model for important reviews.
- **Two guides, up to 2,000 characters each:** the **Team guide** (applies to everyone; only an administrator can change it, members read it) and **Your guide** (only for you; when you write one, it applies instead of the team guide). The team guide starts from a translated default with **Restore default**; your guide starts empty, and **Use the team's** removes it.
- **Only a preference:** Berga reads the guides as plain data when it delegates. They never turn on a Bot or a model that is off, never grant access, and a model that is off stays refused.
- **Turned on by default;** a self-hosted server can turn it off. Your guide goes when your account is deleted, and both go when the team is deleted.
- **One request's model choice comes first:** if you pick a model with `@Model name` in the composer before asking Berga, that choice applies to the subtasks of that request only and takes precedence over the guides. It never changes your chat's model, and a model that is unavailable or not allowed is still refused; Berga then uses the normal guide and tells you. Turn the suggestion off in **Settings → You → Suggest models in @** (on by default).

## Notices (Briefing) & Focus Mode
Configured in **Settings → Appearance → Notices and focus** or **Notice settings** in the Tower:
- **Sources:** Calendar, E-mail, and Git — **all off by default**. Without active sources, zero notices does not mean nothing is pending.
- **Meeting notice recap:** when the Calendar source warns that a meeting is about to start, the notice can add up to **3 short lines** from your newest notes in the **Meetings** category of Notes (only yours, archived ones left out). It uses no AI.
- **Quiet hours:** default **22:00 to 08:00** (`America/Sao_Paulo`). Setting start = end disables quiet hours.
- **Daily summary:** on by default, **uses no AI**, backs off automatically when unread (`1, 1, 2, 4, 7` days).
- **Focus mode:** off by default; holds non-urgent notices until turned off. Imminent meetings (**≤ 4 minutes**) may still interrupt.
