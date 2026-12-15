---
type: subsystem
title: Desktop infrastructure and integration panes
description: The professional GUI panes beside the chat in Mexerica Desktop — a multi-context Kubernetes client with logs, port-forward and pod shells, Grafana through the backend proxy, Mexerica dashboards whose panels run as scripts on agent runtimes, cloud, Git and database views — and how they reach accounts through main-process modules and the backend.
tags: [desktop, kubernetes, grafana, dashboards, cloud, browser]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-a3cbd27cf204cb9444a6377d
    resource: repo://apps/backend/src/middleware/auth/core.ts
  - id: openwiki-source-4f39dc6e7e57fbeb2f8b67c5
    resource: repo://apps/desktop/electron/atlas/grafana.ts
  - id: openwiki-source-b8da1b428051ad6dcd93d241
    resource: repo://apps/desktop/electron/k8s/follow-log.test.ts
  - id: openwiki-source-b7bc3502bd0660d393a70b8d
    resource: repo://apps/desktop/electron/k8s/kubeconfig.ts
  - id: openwiki-source-217fc6af2be0ff4206612c74
    resource: repo://apps/desktop/electron/k8s/log-stream-resume.test.ts
  - id: openwiki-source-af073efd9e5cf45b13e42d0d
    resource: repo://apps/desktop/electron/k8s/log-stream.ts
  - id: openwiki-source-1e150a426ec231ed7c8f663e
    resource: repo://apps/desktop/electron/main/browser-sessions.ts
  - id: openwiki-source-45d0dd09ee87c120a9eb19d5
    resource: repo://apps/desktop/electron/main/channels-k8s.ts
  - id: openwiki-source-4e0a7ebb03ffb816d3f1c41b
    resource: repo://apps/desktop/src/dashboards/schema.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop infrastructure and integration panes

Desktop puts real GUIs next to the conversation so people and agents look at the
same systems. Views live in `apps/desktop/src/views/` (cluster workloads,
Grafana, GitHub and GitLab, cloud consoles, databases, designs, the browser, …)
and open as tabs or split panes in the workspace (see
[agent chat UI](agent-chat-ui.md#workspace-and-split-panes)). The renderer never
calls clouds directly: each view calls `window.api`, which maps to a main-process
channel (see [Electron architecture](electron-architecture.md#ipc)).

Two main-process families back them:

| Family                     | Where                                                    | Talks to                                                                                   |
| -------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Kubernetes                 | `electron/k8s/`, `electron/pod-exec/`, `channels-k8s.ts` | the cluster API directly, with kubeconfigs from disk or fetched from Mexerica              |
| Backend-mediated ("atlas") | `electron/atlas/*.ts`                                    | the Mexerica backend's per-provider routes, which hold the team's bindings and credentials |

## Kubernetes

`electron/k8s/` wraps `@kubernetes/client-node`:

- **No global current context.** Every operation takes a `context` and resolves
  its clients through `getClients(context)`, so two tabs on different clusters
  share no mutable state (`k8s/kubeconfig.ts`).
- **Contexts** are the union of the on-disk kubeconfig and kubeconfigs registered
  at runtime with `loadKubeconfigYaml` — clusters Mexerica fetched for the team
  (on-prem clusters, cloud-managed clusters via the team's bindings). A kubeconfig
  without a current context is rejected rather than silently mis-routed, and
  short-lived credentials are refreshed (`context-refreshers.ts`).
- **Resources**: list and detail views for pods, deployments, replica/stateful/
  daemon sets, jobs and cron jobs, services and endpoint slices, config maps and
  secrets, nodes, RBAC and custom resources, with usage metrics
  (`list-*.ts`, `rows-*.ts`, `k8s-metrics*.ts`), YAML editing and mutations.
- **Logs** stream per container (`log-stream.ts`). A quiet container can stay
  connected. After a dropped stream, Desktop follows again from the last line
  and skips replayed lines. Closing the view aborts the stream without retrying.
- **Port-forwards** are tracked and all stopped on quit (`port-forward*.ts`).
- **Shells**: `electron/pod-exec/` opens exec sessions into pods and node shells
  through privileged node-shell pods, which are deleted when the session closes
  (quit waits briefly for that deletion).

`channels-k8s.ts` exposes these as `k8s:*` IPC channels (`k8s:listContexts`,
`k8s:listPods`, `k8s:listDeployments`, …).

## Backend-mediated views (`electron/atlas/`)

Everything that needs a team's connected account goes through the backend, which
owns bindings, credentials and access checks (see
[Connected accounts](../backend/integrations-and-credentials.md)).
`electron/atlas/client.ts` fetches a route on the signed-in account's backend,
retrying quick failures until the account changes, with longer timeouts for
multi-region sweeps. Modules per provider include AWS (ECS, Lambda, Lightsail,
CloudWatch, S3, networking), GCP and its monitoring, Azure, Cloudflare (DNS,
Workers, Pages, R2, D1/KV), Chinese clouds, GitHub, GitLab, Grafana, Better
Stack, databases, Boxes, Figma, Discord and compliance exports.

### Grafana

A team registers Grafana instances (`/teams/:teamId/grafana-instances`).
Dashboards, alerts, data sources, log and trace explorers in `src/grafana/` and the
Grafana views call Grafana through the backend proxy
`/teams/:teamId/grafana-instances/:id/proxy/<path>` (`atlas/grafana.ts`). The proxy
runs as the admin-bound service account, so `VIEWER`s may only read — GET/HEAD
and the data-source query POST — enforced by `requireGrafanaWriteRole` on the
backend. Panel rendering (time series, bar gauges, heatmaps, pie charts) is
implemented in `src/grafana/`.

### Mexerica dashboards

`src/dashboards/` implements Grafana-style blank canvases whose **panels are
stored JavaScript scripts**. Each panel re-executes on one of the team's agent
runtimes on a cadence (daily, weekly, monthly) and yields an immutable snapshot
(`src/dashboards/schema.ts`). Backend support is in
`apps/backend/src/lib/dashboards/` (execution service, panel runner, refresh
schedule, alerts, visibility); the runtime executes them through OpenAB's `panel`
job (see [Runtime image](../runtime/runtime-image.md)).

### Databases, Git and cloud consoles

Database connections (MongoDB and SQL engines) have query, schema and audit views
with change plans; GitHub and GitLab views list repositories, pull requests and
issues; cloud consoles list resources per bound account. Bind dialogs
(`Bind*Dialog.tsx`) create the team bindings these views use.

## Built-in browser

The workspace browser (`src/views/BrowserView.tsx`) uses Electron web contents
with their own history. `electron/main/browser-sessions.ts` installs a guard on
every guest and loads Chrome extensions into the user's browser session before
any window exists; downloads are handled in `browser-downloads.ts`. Agents can
use these tabs through the `local_browser` tool without a debugging port (see
[Desktop local runtime](local-runtime.md)).
