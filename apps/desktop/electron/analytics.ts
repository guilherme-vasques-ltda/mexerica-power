// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Main-process PostHog (posthog-node). Captures app-lifecycle, auto-update,
// deep-link, and crash events, plus the outcome of privileged IPC operations
// (pod delete, deployment restart, …) where the main process — not the
// renderer — knows whether the action actually succeeded.
//
// The distinctId is unified with the renderer: the renderer calls
// analytics:identify after posthog-js identify(), so both sides attribute to
// the same person. Until then events use an anonymous device id.
//
// Team attribution rides the same channel: the renderer calls
// analytics:setTeam whenever the active tab's team changes, and every event
// captured from here carries that team_id. Attribution is per *event*, not per
// person — one user can belong to several teams, so a static person→team
// mapping would misattribute every operation done outside their "main" team.
import { randomUUID } from 'node:crypto'

import { redactDeep } from '../../../packages/redaction/src/redact.ts'

import type { PostHog } from 'posthog-node'

// No project key ships in the code: without POSTHOG_KEY, set when the app is
// built (vite.config.ts), nothing here is ever sent.
const KEY = process.env.POSTHOG_KEY || undefined
const HOST = process.env.POSTHOG_HOST || 'https://us.i.posthog.com'
const MAX_PENDING_ACTIONS = 64

let client: PostHog | null = null
let clientInit: Promise<void> | null = null
let shuttingDown = false
const pendingActions: ((ph: PostHog) => void)[] = []

function runWithClient(action: (ph: PostHog) => void): boolean {
  if (client) {
    action(client)

    return true
  }
  if (!KEY || !enabled || shuttingDown) return false
  if (ready && !clientInit) return false
  if (pendingActions.length < MAX_PENDING_ACTIONS) {
    pendingActions.push(action)

    return true
  }

  return false
}
// Per-instance anonymous id so pre-login events (app_launched, updater, deep
// links, crashes) don't all collapse onto one shared person; on login we
// alias() it onto the real user so those pre-login events merge into the
// user's profile (posthog-node needs an explicit alias; identify alone won't
// stitch the anonymous distinctId).
// Mutable so logout can rotate to a fresh anonymous identity (see
// resetAnonymousIdentity) — otherwise post-logout events would stay attributed
// to the just-aliased user, and the next user wouldn't get stitched.
let anonymousDistinctId: string = randomUUID()
let distinctId: string = anonymousDistinctId
let aliased = false
// The team the renderer is currently scoped to. Null before the workspace has
// a team (login screen, onboarding, no-team shell) and after logout.
let activeTeamId: string | null = null

function resetAnonymousIdentity(): void {
  anonymousDistinctId = randomUUID()
  distinctId = anonymousDistinctId
  aliased = false
}

// The "Send crash reports and usage data" setting (see crash-reporter.ts).
// The client is only built once the app is ready (initMainAnalytics), after
// fetch is routed through Chromium; a toggle before that only records it.
let enabled = false
let ready = false

export function setMainAnalyticsEnabled(on: boolean): void {
  enabled = on
  if (!on) pendingActions.length = 0
  if (client) void (on ? client.enable() : client.disable())
  else if (on && ready) void initMainAnalytics()
}

export function initMainAnalytics(): Promise<void> {
  ready = true
  if (client || !KEY || !enabled || shuttingDown) return Promise.resolve()
  clientInit ??= import('posthog-node')
    .then(({ PostHog }) => {
      if (client || !enabled || shuttingDown || !KEY) return
      const created = new PostHog(KEY, {
        host: HOST,
        flushAt: 1,
        flushInterval: 5_000,
        disableGeoip: false,
      })

      client = created
      const queued = pendingActions.splice(0)

      for (const action of queued) {
        try {
          action(created)
        } catch {
          // never let telemetry throw into the main process
        }
      }
    })
    .catch(() => {
      // never let telemetry import failures break the main process
    })
    .finally(() => {
      clientInit = null
    })

  return clientInit
}

/** Bind subsequent main-process events to the logged-in user (called via IPC
 *  from the renderer after posthog-js identify). */
export function setAnalyticsUser(userId: string, properties?: Record<string, unknown>): void {
  if (!userId) return
  try {
    // Stitch this instance's pre-login anonymous events onto the real user,
    // once, before we switch the active distinctId.
    if (!aliased) {
      const prevAnon = anonymousDistinctId

      if (runWithClient((ph) => ph.alias({ distinctId: userId, alias: prevAnon }))) {
        aliased = true
      }
    }
    runWithClient((ph) => ph.identify({ distinctId: userId, properties }))
  } catch {
    // never let telemetry throw into the main process
  }
  distinctId = userId
}

/** Bind subsequent main-process events to the team the renderer is scoped to
 *  (called via IPC whenever the active tab's team changes). */
export function setAnalyticsTeam(teamId: string | null): void {
  activeTeamId = teamId && teamId.length > 0 ? teamId : null
}

/** The team an operation is *starting* under. Callers that emit their event
 *  after an await must snapshot this first — see withCapture. */
export function currentAnalyticsTeam(): string | null {
  return activeTeamId
}

export function resetAnalyticsUser(): void {
  // Fresh anonymous identity per session so the previous user's alias doesn't
  // capture post-logout events and the next login can stitch again.
  resetAnonymousIdentity()
  // The next user may not be in this team at all — never carry it across.
  activeTeamId = null
}

// Event-time team stamping happens here rather than at the ~10 withCapture call
// sites so no event can be added without it, mirroring how the backend merges
// team_id inside its own capture() (apps/backend/src/lib/posthog.ts). Explicit
// props win, so a call site that knows a more specific team can override.
function withTeam(properties?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!activeTeamId) return properties

  return { team_id: activeTeamId, ...properties }
}

export function captureMain(event: string, properties?: Record<string, unknown>): void {
  try {
    const currentDistinctId = distinctId
    const stamped = redactDeep(withTeam(properties))

    runWithClient((ph) => ph.capture({ distinctId: currentDistinctId, event, properties: stamped }))
  } catch {
    // ignore
  }
}

export function captureMainException(error: unknown, properties?: Record<string, unknown>): void {
  try {
    const err = error instanceof Error ? error : new Error(String(error))
    const currentDistinctId = distinctId
    const stamped = withTeam(properties)

    runWithClient((ph) =>
      ph.captureException(redactDeep(err), currentDistinctId, redactDeep(stamped)),
    )
  } catch {
    // ignore
  }
}

export async function shutdownMainAnalytics(): Promise<void> {
  shuttingDown = true
  pendingActions.length = 0
  try {
    await clientInit
    await client?.shutdown(2_000)
  } catch {
    // ignore
  } finally {
    client = null
    clientInit = null
  }
}
