# Bots, Sessions, Group Chats, Tasks, Inbox, Context & Archived

## Bots vs Tasks
- **Bot:** a persistent teammate with its own name, Mexeriquinha face, standing instructions, memory, private 1:1 chat, optional triggers, and connections. Best for ongoing roles (support, sales, scheduling, finance, content).
- **Task:** an isolated conversation for a single piece of work (started directly, delegated by a Bot/Berga, or fired by a trigger/webhook/CLI).
- **Converting:** from the conversation menu (**More actions**), you can convert between the two (**Turn into a Bot** / **Turn into a Task**), watch/unwatch, rename, change avatar, copy link/ID, fork, or archive.
- **Starter models:** **New Bot → Start from a template** offers ready-made Bots (such as Gentileza for customer care, Agendrica for daily routine/schedule, Vendoca for sales, Pixtache for billing/finance, Polpinha for content/social) with pre-written instructions and optional routines (routines arrive off by default).

## Group Chats & Adding People
- **Bot groups:** combine multiple people and Bots in one channel. Everyone in the group sees each message, and each Bot decides whether to reply. Supports targeted **Reply**, `@mentions`, group photo, and external Bots (private groups only, text-only when addressed).
- **Adding people & access levels:** click **Add people** (on a Task) or **Members** (in a group). Roles:
  - **Owner**
  - **Can view** (read-only)
  - **Can reply** — requires computer access on the machine where the conversation runs (granted via standing computer access or a per-conversation permission card).

## Subtasks, Fork, Task Plan, Background & Shared Tasks
- **Subtasks & background tasks:** Bots can delegate background work to child sessions that inherit their permissions and report back when done.
- **Fork (`/fork`):** from `/` slash commands or **More actions**, **Fork task** / **Fork Bot** (or **Fork into an isolated worktree** when applicable) branches a conversation without altering the original.
- **Task plan:** structured multi-step plan card with **Approve**, **Approve step**, **Request changes**, **Pause**, **Resume**, **Cancel plan**, **Evidence**, and **Expected outcome**. Everyone who can read the task sees its plan; approving a plan does not auto-trigger a Bot.
- **Shared tasks (human-to-human 1:1):** separate **Shared tasks** area to assign tasks directly between two people in a team (**Assigned to me**, **Assigned by me**, **Closed**, with Start, Complete, Cancel, and History). Visible only to the assigner and assignee.

## Inbox ("Needs your reply")
Centralizes everything waiting on you so nothing gets lost as chats scroll:
- **Decision cards:** multiple-choice or free-text questions (`Choose`, `Send`, `Dismiss`). Only a conversation's owner can approve connection requests.
- **Tool approval cards:** `Approve once` / `Deny` for protected actions.
- **Vault secret card (`Save secret to Vault`):** when a Bot requests a key, token, or password, you type it directly into the encrypted card — **it never appears in the chat or reaches the AI**. Requires Vault enabled on this computer (`Settings → Vault`).
- **Mentions** in shared channels and **Snooze** (`1 hour`, `Tomorrow, 9:00`, `Next Monday, 9:00`), plus **Dismiss all**.

## Context Usage & Automatic Pruning
- When idle, chats display **`{percent}% of context used`** when the AI reports it.
- **Automatic pruning:** once conversation payload exceeds **96 KB**, old tool outputs are trimmed automatically while protecting the latest **2 steps** (minimum savings thresholds apply). Summarization compaction is automatic (there is no manual "Compact now" button in the composer).

## Maps in Chat
Bots can show places on a **map in the chat**: a static map drawn by the Mexerica server from OpenStreetMap images (1 to 50 numbered places), with the list of places and an **Open in map** button that opens openstreetmap.org in your browser. Your device does not contact the map service when the message opens. A team administrator can turn it off in **Settings → General → Maps in chat** (on by default); when off, on an older server, or if the map cannot be drawn, only the list of places appears.

## Archived
In **Settings → Archived** (or sidebar **Archived**), view Bots and Tasks you archived manually **or that sat idle for a week**, grouped into Bots and Tasks, with search and one-click **Unarchive**.
