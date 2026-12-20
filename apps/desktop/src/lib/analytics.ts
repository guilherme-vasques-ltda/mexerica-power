// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Renderer-side PostHog wrapper. Loads posthog-js lazily only when usage data
// is enabled and a project key is present, without click capture, exception
// autocapture or session replay, and exposes typed helpers for
// identify/reset, custom events, and pageviews. All calls are safe no-ops
// while usage data is not being sent, so callers never need to null-check.
import { setFrontendErrorReporter } from './frontendErrorReporter'
import { skipPersonProcessing } from './personlessEvents'
import { sanitizeReportText } from './reportRedaction'
import { redactErrorEvent } from '../mexerica/redaction/errorEvent'

import type { AnalyticsEvent, AnalyticsProps, RendererErrorReport } from './analyticsEvents'
import type { UserInfo } from '../types'
import type { PostHog } from 'posthog-js'

export type { AnalyticsEvent, RendererErrorReport } from './analyticsEvents'

// No project key ships in the code: without VITE_POSTHOG_KEY, set when the app
// is built, usage data is never sent.
const KEY = (import.meta.env.VITE_POSTHOG_KEY as string | undefined) || undefined
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://us.i.posthog.com'

// Usage data is being sent. While it is not, nothing here loads or calls posthog-js.
let sending = false
let wantSending = false
let subscribed = false
let posthog: PostHog | null = null
let loadPromise: Promise<void> | null = null

const MAX_PENDING = 64
const pending: ((ph: PostHog) => void)[] = []

// The team the active tab is scoped to. Attribution is per *event*, not per person.
let activeTeamId: string | null = null

export const activeTeam = (): string | null => activeTeamId

function withTeam(props?: AnalyticsProps): AnalyticsProps | undefined {
  if (!activeTeamId) return props

  return { team_id: activeTeamId, ...props }
}

async function mirrorTeamToMain(teamId: string | null): Promise<void> {
  await window.api?.analyticsSetTeam?.(teamId)
}

/**
 * Point analytics at the team the user is currently working in, and mirror it
 * to the Electron main process so its privileged-operation events attribute to
 * the same team. Pass null when there is no team scope (login, onboarding, logout).
 */
export function setActiveTeam(teamId: string | null): void {
  const next = teamId && teamId.length > 0 ? teamId : null

  if (next === activeTeamId) return
  activeTeamId = next
  mirrorTeamToMain(next).catch(() => {})
}

function configureClient(ph: PostHog, key: string): void {
  sending = true
  setFrontendErrorReporter(trackError)
  if (!ph.__loaded) {
    ph.init(key, {
      api_host: HOST,
      // Only the events named in AnalyticsEvent: clicks are not product events,
      // and the project's remote settings must not turn their capture back on.
      autocapture: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      // AppErrorBoundary already reports uncaught errors; the project's remote
      // setting must not turn on a second report of each one.
      capture_exceptions: false,
      // Custom tab/scope navigation isn't URL-driven; pageviews go via trackPageview().
      capture_pageview: false,
      capture_pageleave: true,
      // Window never scrolls; measuring scroll depth added a capture-phase layout listener.
      disable_scroll_properties: true,
      // Nothing records the page, and anything that ever does carries no element
      // text or attributes (titles, names, secrets).
      mask_all_text: true,
      mask_all_element_attributes: true,
      disable_session_recording: true,
      persistence: 'localStorage',
      // Prevent PostHog from fetching out-of-bundle scripts into the renderer.
      disable_external_dependency_loading: true,
      before_send: (event) => skipPersonProcessing(redactErrorEvent(event)),
    })
  }
  // An opt-out from an earlier session is persisted; the setting is on now.
  if (ph.has_opted_out_capturing()) ph.opt_in_capturing()
}

function flushPending(ph: PostHog): void {
  for (const action of pending.splice(0)) action(ph)
}

function ensureLoaded(key: string): void {
  if (posthog || loadPromise || !wantSending) return
  loadPromise = import('posthog-js')
    .then(({ default: ph }) => {
      posthog = ph
      if (!wantSending) {
        pending.length = 0
        if (ph.__loaded) ph.opt_out_capturing()

        return
      }
      configureClient(ph, key)
      flushPending(ph)
    })
    .catch(() => {
      pending.length = 0
    })
    .finally(() => {
      loadPromise = null
    })
}

function applyConsent(send: boolean): void {
  wantSending = send
  if (!send) {
    sending = false
    pending.length = 0
    if (posthog?.__loaded) posthog.opt_out_capturing()

    return
  }
  if (!KEY) return
  if (posthog) {
    if (!posthog.__loaded) configureClient(posthog, KEY)
    else {
      sending = true
      posthog.opt_in_capturing()
    }
    flushPending(posthog)

    return
  }
  ensureLoaded(KEY)
}

function runWhenReady(action: (ph: PostHog) => void): void {
  if (sending && posthog) {
    action(posthog)

    return
  }
  if (wantSending && loadPromise && pending.length < MAX_PENDING) {
    pending.push(action)
  }
}

export function initAnalytics(): void {
  if (!subscribed && window.api?.onSendUsageDataChanged) {
    subscribed = true
    window.api.onSendUsageDataChanged((send) => {
      applyConsent(send)
    })
  }
  applyConsent(window.api?.sendUsageData() ?? false)
}

async function mirrorIdentityToMain(user: UserInfo): Promise<void> {
  await window.api?.analyticsIdentify?.(user.id, {
    email: user.email,
    name: user.name,
    username: user.username,
  })
}

export function identifyUser(user: UserInfo): void {
  const traits = {
    email: user.email,
    name: user.name,
    username: user.username,
    language: user.language,
  }

  runWhenReady((ph) => ph.identify(user.id, traits))
  mirrorIdentityToMain(user).catch(() => {})
}

export function resetAnalytics(): void {
  // Unconditional: the next user may not be in this team, so the scope must
  // drop even when posthog itself is not in use (no key, or usage data off).
  setActiveTeam(null)
  pending.length = 0
  if (!sending || !posthog) return
  posthog.reset()
}

export function capture(event: string, props?: AnalyticsProps): void {
  const merged = withTeam(props)

  runWhenReady((ph) => ph.capture(event, merged))
}

export function track(event: AnalyticsEvent, props?: AnalyticsProps): void {
  capture(event, props)
}

const ERROR_REPORT_THROTTLE_MS = 5_000
const recentErrorReports = new Map<string, number>()

/**
 * Central funnel for every user-facing frontend error. Emits one `renderer_error`
 * event; these are handled failures, not crashes, so they do not go to Error
 * Tracking. Throws never escape.
 */
export function trackError(report: RendererErrorReport, cause?: unknown): void {
  if (!sending || !posthog) return
  try {
    const message = sanitizeReportText(report.message) ?? 'unknown error'
    const description = sanitizeReportText(report.description)
    const causeType = cause instanceof Error ? sanitizeReportText(cause.name) : undefined
    const safeReport: RendererErrorReport = {
      ...report,
      message,
      description,
      cause_type: causeType,
    }
    const key = `${safeReport.source}:${safeReport.phase ?? ''}:${message}:${description ?? ''}`
    const now = Date.now()
    const last = recentErrorReports.get(key)

    if (last !== undefined && now - last < ERROR_REPORT_THROTTLE_MS) return
    if (recentErrorReports.size > 200) {
      for (const [k, t] of recentErrorReports) {
        if (now - t > ERROR_REPORT_THROTTLE_MS) recentErrorReports.delete(k)
      }
    }
    recentErrorReports.set(key, now)
    posthog.capture('renderer_error', withTeam(safeReport))
  } catch {
    // Never let telemetry break an error path.
  }
}

export function trackPageview(
  location: { pathname: string; href: string },
  props?: AnalyticsProps,
): void {
  const merged = withTeam({
    $current_url: location.href,
    pathname: location.pathname,
    ...props,
  })

  runWhenReady((ph) => ph.capture('$pageview', merged))
}

export function captureRendererException(error: unknown, props?: AnalyticsProps): string | null {
  if (!sending || !posthog) return null

  return posthog.captureException(error, withTeam(props))?.uuid ?? null
}
