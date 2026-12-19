# Connectors, Mexerica Plugins, MCP, Coding Plugins & Webhooks

## Mexerica Native vs Mexerica Plugins vs MCP
Open **Connectors** from the bottom of the sidebar. In Desktop it opens as its own page in the main area (like **Plugins**), with **Manage connections** at the top. A connector's details (including the official connectors, a Mexerica Plugins service and **Calendars**) and sub-pages (Manage connections, a service's personal account) open in place of the list with a "← Connectors › …" trail, and the app's Back button returns to the list. Old `/connectors` links open the page too; the **Add connector** picker and each connector's sign-in form still open as windows over the page. Badges identify the source:
- **Mexerica Native** (orange badge): direct built-in integrations across 11 categories — Communication (Slack, Discord, Lark/Feishu, Resend), Projects & tasks (Linear, Jira, Asana, Trello), Docs (Notion, Plaud), Design (Figma, Canva), Code (GitHub, GitLab), Cloud (GCP/Firebase, Cloudflare, Linode, Hetzner, Tencent, Aliyun, Volcengine, Huawei, Azure, Zeabur, Instabox, on-prem Kubernetes outbound tunnel), Monitoring (Better Stack, Uptime Kuma, Grafana, Sentry, PostHog), Databases (MongoDB, Upstash, PostgreSQL), Networking (Tailscale via OAuth client secret), Compliance (Vanta, Secureframe, SonarQube), and **Custom MCP server**, plus personal Google accounts (Gmail, Google Drive, Google Calendar).
  - Currently paused/hidden in the native catalog: **Supabase** and **Vercel** (paused), **AWS** (OIDC federation off), and native **WhatsApp** (replaced by the dedicated WhatsApp bridge plugin).
- **Mexerica Plugins** (green badge, when the server administrator turns it on): managed OAuth and personal-key toolkits. Limits: up to **50 connections per member** and **50 per team**, max 5 pending authorizations (10 min TTL). Team connections use an explicit member allowlist. On migrated Gmail, **permanent deletion is blocked** (moving to Trash works). `brave_search` is restricted to web search GET (up to 10 results).
- **Official Remote MCP** (when enabled on the server): strictly **read-only** OAuth proxy per person. Supported ready providers: **Titanos**, **Helium 10**, **Jungle Scout** (Otto, Visor, and Higgsfield remain blocked until read-tool classification is complete). Up to 100 Bots per assignment. When the server has not turned one on, its card says **An administrator needs to turn it on**, and its page explains that the server's administrator must enable it before you can sign in with your own account; nothing on the person's side fixes it. Clicking an official connector always opens its page. The page lists **Connected accounts**: you can connect several accounts of the same service with **Connect another account** (up to 10 per service). Each account has its own name (click it or **Rename**; a repeated name gets a number, like "Titanos 2"; an empty name goes back to the service name), its own **Disconnect**, and **Bots that can use this account**, with one switch per Bot. Each account starts with no Bot allowed; a Bot only reads, and it can use only the accounts you switched on for it. Signing an account in again keeps its name but its Bots must be allowed again. In a Bot's conversation, each allowed account appears as its own tool set (the second account of a service gets a "-2" suffix, and so on).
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
