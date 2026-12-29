// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The window's side of usage data: it hands events to the main process, the only one that sends
// (electron/analytics.ts), which drops all but the events and fields listed in
// shared/mexerica/usage-data.ts. Nothing here carries the person, the team or an error's text.
import { isUsageEvent } from '../../shared/mexerica/usage-data.ts'

import { setFrontendErrorReporter } from './frontendErrorReporter.ts'

import type { AnalyticsEvent, AnalyticsProps, RendererErrorReport } from './analyticsEvents'

export type { AnalyticsEvent, RendererErrorReport } from './analyticsEvents'

// The team the active tab is scoped to, for this window's own use. It is never sent.
let activeTeamId: string | null = null

export const activeTeam = (): string | null => activeTeamId

export function setActiveTeam(teamId: string | null): void {
  activeTeamId = teamId && teamId.length > 0 ? teamId : null
}

export function initAnalytics(): void {
  setFrontendErrorReporter(trackError)
}

/** Counting never gets in the way of what the person is doing: whatever goes wrong stays here. */
export function capture(event: string, props?: AnalyticsProps): void {
  if (!isUsageEvent(event)) return
  Promise.resolve()
    .then(() => window.api.usageDataCapture(event, props))
    .catch(() => {})
}

export function track(event: AnalyticsEvent, props?: AnalyticsProps): void {
  capture(event, props)
}

const ERROR_REPORT_THROTTLE_MS = 5_000
const recentErrorReports = new Map<string, number>()

/** Counts an error the person saw, by the part of the app it came from. Its text stays here. */
export const trackError: (report: RendererErrorReport, cause?: unknown) => void = ({ source }) => {
  const now = Date.now()
  const last = recentErrorReports.get(source)

  if (last !== undefined && now - last < ERROR_REPORT_THROTTLE_MS) return
  recentErrorReports.set(source, now)
  capture('renderer_error', { source })
}

/** Which screen, never its address or title: `team.drive` is `drive`. */
export function trackScreen(active: string): void {
  capture('screen_opened', { screen: active.replace(/^team\./u, '') })
}

export function captureRendererException(error: unknown, props?: AnalyticsProps): void {
  capture('app_error', {
    kind: props?.kind,
    type: error instanceof Error ? error.name : 'Error',
  })
}
