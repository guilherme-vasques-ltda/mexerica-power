// What the person wants of Calendly's booking notices, and what the app shows about them.
import { config } from '@/config'

import type { CalendlyFetch } from './api'
import type { CalendlyConnection, CalendlyNoticeKind, CalendlyNoticeSwitches } from './store'

export const NOTICE_KINDS: readonly CalendlyNoticeKind[] = ['booked', 'canceled', 'rescheduled']

export type HookDeps = { fetch?: CalendlyFetch; baseUrl?: string | null }

/** Where Calendly can reach this server: its public https address, or null when it has none. */
export function hookBaseUrl(deps: HookDeps = {}): string | null {
  const raw = deps.baseUrl === undefined ? config.agent.publicBackendUrl : deps.baseUrl

  if (!raw) return null
  try {
    const url = new URL(raw)

    return url.protocol === 'https:' ? url.origin + url.pathname.replace(/\/$/u, '') : null
  } catch {
    return null
  }
}

/** Each notice the person wants; one never set is on. */
export const switchesOf = (row: Pick<CalendlyConnection, 'notices'>): CalendlyNoticeSwitches => ({
  booked: row.notices?.booked ?? true,
  canceled: row.notices?.canceled ?? true,
  rescheduled: row.notices?.rescheduled ?? true,
})

export const wantsAny = (row: Pick<CalendlyConnection, 'notices'>) =>
  Object.values(switchesOf(row)).some(Boolean)

export type HookState = 'on' | 'off' | 'unavailable' | 'failed'

/** What the app shows about the account's notices, from the record alone. */
export function hookState(
  row: Pick<CalendlyConnection, 'notices' | 'hook' | 'hookFailedAt' | 'status'>,
  deps: HookDeps = {},
): HookState | 'pending' {
  if (!hookBaseUrl(deps)) return 'unavailable'
  if (!wantsAny(row)) return 'off'
  if (row.hook) return 'on'

  return row.hookFailedAt || row.status !== 'active' ? 'failed' : 'pending'
}
