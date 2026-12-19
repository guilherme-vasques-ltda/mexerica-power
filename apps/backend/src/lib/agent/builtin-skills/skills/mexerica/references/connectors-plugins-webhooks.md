# Connectors, Mexerica Plugins, MCP, Coding Plugins & Webhooks

## Mexerica Native vs Mexerica Plugins vs MCP
Open **Connectors** from the bottom of the sidebar. In Desktop it opens as its own page in the main area (like **Plugins**), with **Manage connections** at the top. A connector's details (including the official connectors, a Mexerica Plugins service and **Calendars**) and sub-pages (Manage connections, a service's personal account) open in place of the list with a "← Connectors › …" trail, and the app's Back button returns to the list. Old `/connectors` links open the page too; the **Add connector** picker and each connector's sign-in form still open as windows over the page. Badges identify the source:
- **Mexerica Native** (orange badge): direct built-in integrations across 11 categories — Communication (Slack, Discord, Lark/Feishu, Resend), Projects & tasks (Linear, Jira, Asana, Trello), Docs (Notion, Plaud), Design (Figma, Canva), Code (GitHub, GitLab), Cloud (GCP/Firebase, Cloudflare, Linode, Hetzner, Tencent, Aliyun, Volcengine, Huawei, Azure, Zeabur, Instabox, on-prem Kubernetes outbound tunnel), Monitoring (Better Stack, Uptime Kuma, Grafana, Sentry, PostHog), Databases (MongoDB, Upstash, PostgreSQL), Networking (Tailscale via OAuth client secret), Compliance (Vanta, Secureframe, SonarQube), and **Custom MCP server**, plus personal Google accounts (Gmail, Google Drive, Google Calendar).
  - Currently paused/hidden in the native catalog: **Supabase** and **Vercel** (paused), **AWS** (OIDC federation off), and native **WhatsApp** (replaced by the dedicated WhatsApp bridge plugin).
- **Mexerica Plugins** (green badge, when the server administrator turns it on): managed OAuth and personal-key toolkits. Limits: up to **50 connections per member** and **50 per team**, max 5 pending authorizations (10 min TTL). Team connections use an explicit member allowlist. On migrated Gmail, **permanent deletion is blocked** (moving to Trash works). `brave_search` is restricted to web search GET (up to 10 results).
- **Official Remote MCP** (when enabled on the server): strictly **read-only** OAuth proxy per person. Supported ready providers: **Titanos**, **Helium 10**, **Jungle Scout** (Otto, Visor, and Higgsfield remain blocked until read-tool classification is complete). Up to 100 Bots per assignment. When the server has not turned one on, its card says **An administrator needs to turn it on**, and its page explains that the server's administrator must enable it before you can sign in with your own account; nothing on the person's side fixes it.
- **Otto** (on by default; a server administrator can turn it off): posts for **X**, **LinkedIn** (profile and company pages) and **Threads**, written by Otto in your own voice. Open **Connectors → Otto** (a page, in the Social category), create a key in Otto (**Settings → MCP**, tick read, drafts and publishing; it starts with `otk_`) and paste it. The page has **How to get the key** with the steps. The key is checked with Otto, kept encrypted on the server and never shown again. Up to **10 Otto accounts** per person, each with its own name, its linked networks and their status (a network marked **Reconnect in Otto** is fixed inside Otto, under Integrations), a switch per Bot and its own **Disconnect** (the key stays valid in Otto until you delete it there).
  - What allowed Bots can do, only when you ask in your **direct chat** with that Bot: write a post or an X thread for a network, adjust it by instruction, list and delete drafts, see the posting calendar and suggested times, see the post radar (your own X posts ranked by performance; current trends are not available), schedule, unschedule and publish now.
  - **Publishing and scheduling always wait for your ok**: the Bot shows the final text, the network and the time, and only acts after you say yes in a new message. Changing the text in between asks again.
  - Costs: writing and adjusting posts use your **Otto plan's quota** (deleting a draft does not give it back); publishing on X also uses quota, LinkedIn and Threads do not. Limits from Otto: Threads takes one post of up to 500 characters; LinkedIn takes no threads.
  - Scheduled posts also show in **Automation calendar** under **Scheduled posts** (read only; open them in Otto from there).
- **Custom MCP servers:** connect your own remote MCP servers (admin-managed at team level).

### Per-Bot Connection Policies
Connections are **never** blindly shared with every Bot. For each Bot you control access per connection: **Nothing**, **Custom** (`read`, `create`, `edit`, `delete` where actions are classified), or **Everything** (requires explicit confirmation). Unclassified connections use all-or-nothing. MCP approval cards offer `Approve once` / `Deny`.

## Sidebar Plugins Page
The **Plugins** page (`Installed`, `Available`, `Updates`) groups three things:
1. **Personal areas:** toggle My tasks, People, Notes, and Automation calendar.
2. **On-demand Desktop components:** currently **WhatsApp** (`whatsapp-bridge`), installed/updated/uninstalled from signed checksummed releases.
3. **Coding plugins** (5 services: **Capy**, **Devin**, **Cursor**, **T3 Code**, **Paradev**): per-project access (`No access`, `Progress only`, or `Send after my confirmation`). Only private chats with an authorized Bot can send plans (up to 6 steps, 8,000 chars/instruction; drafts expire in 24 h, receipts in 7 days).

## Webhooks (`Settings → Webhooks`)

### Outbound Team Webhooks (Admin only)
- Triggered only on conversations started via the Bot ask API with a `webhook_id` (and non-Bot child tasks) — not a global broadcast of every chat.
- **4 events:** `session.turn.completed`, `session.turn.failed`, `session.input_required`, `task.reported` (plus `webhook.test`).
- Requires `https://` URL (SSRF-protected, 10 s timeout). **No HMAC body signature** — authenticate using encrypted custom headers (write-only; changing the URL clears headers).
- Retries exponentially for **24 hours**; HTTP `410 Gone` disables the webhook automatically. Delivery logs expire after **7 days**. Limits: **20 webhooks/team**, **10 headers/webhook**.

### Inbound Webhooks
- **Trigger webhooks** (`POST /webhooks/:triggerId`): secret in `X-Webhook-Secret` or `?secret=`, plus AWS SNS signature verification.
- **Mexerica Plugins events:** events from connected accounts reach the server signed and verified (max 1 MB body, 10 min replay window); nothing to set up on your side.
