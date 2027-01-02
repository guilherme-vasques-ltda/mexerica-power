// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n/index.ts'

import type { RuntimeQuota, RuntimeQuotaWindow } from '../types/runtime'

export type QuotaTone = 'ok' | 'warning' | 'exhausted'

export function mostConstrainedWindow(quota: RuntimeQuota | undefined): RuntimeQuotaWindow | null {
  if (!quota?.available || quota.windows.length === 0) return null

  let worst = quota.windows[0]

  for (const window of quota.windows) if (window.usedPercent > worst.usedPercent) worst = window

  return worst
}

const labelParts = (window: RuntimeQuotaWindow) => window.label.split(' · ')
const isHourPart = (part: string) => /^\d+-hour$/u.test(part)
const WEEK_HOURS = 168

/** How long a window runs. A server from before `hours` says it only in the label. */
function windowHours(window: RuntimeQuotaWindow): number | undefined {
  if (window.hours !== undefined) return window.hours
  const parts = labelParts(window)
  const hourPart = parts.find(isHourPart)

  if (hourPart) return Number(hourPart.split('-')[0])

  return parts.includes('Weekly') ? WEEK_HOURS : undefined
}

/** What a window is metered for, when it is not the whole account: "Gemini" in "Gemini · 5-hour",
 *  "Opus" in "Weekly · Opus". The label is read only when the server sends no `hours`. */
function windowScope(window: RuntimeQuotaWindow): string | undefined {
  if (window.hours !== undefined || window.id === 'rolling') return window.scope

  return labelParts(window).find((part) => part !== 'Weekly' && !isHourPart(part))
}

export type QuotaRow = { name: string; scope?: string; window: RuntimeQuotaWindow }

/** The unscoped windows, or, when there are none, the scoped ones. */
const unscopedFirst = (windows: RuntimeQuotaWindow[]) => {
  const unscoped = windows.filter((window) => !windowScope(window))

  return unscoped.length > 0 ? unscoped : windows
}

const tightest = (windows: RuntimeQuotaWindow[]) =>
  windows.reduce<RuntimeQuotaWindow | undefined>(
    (worst, window) => (!worst || window.usedPercent > worst.usedPercent ? window : worst),
    undefined,
  )

/** The week a runtime's usage is read from: the account's own, else the tightest of its models'. */
export const weekWindow = (windows: RuntimeQuotaWindow[]) =>
  tightest(unscopedFirst(windows.filter((window) => windowHours(window) === WEEK_HOURS)))

/** The lines a runtime's usage is read from: the session window (the shortest hour-window, or
 *  OpenCode Go's rolling one) and the weekly one. A window metered per model (Antigravity's
 *  "Gemini · 5-hour") only fills a line the account has no general window for, as the tightest
 *  of its kind, and its row carries the model. Every other window stays in the tooltip.
 *  A runtime with neither (a monthly credit period, say) reads its one most constrained window
 *  under its own name. */
export function quotaRows(quota: RuntimeQuota | undefined): QuotaRow[] {
  if (!quota?.available) return []
  const rolling = quota.windows.find((window) => window.id === 'rolling')
  const hourly = unscopedFirst(quota.windows.filter((window) => (windowHours(window) ?? 24) < 24))
  const shortest = Math.min(...hourly.map((window) => windowHours(window) ?? 24))
  const session = tightest(hourly.filter((window) => windowHours(window) === shortest))
  const week = weekWindow(quota.windows)
  const rows: QuotaRow[] = []
  const add = (name: string, window: RuntimeQuotaWindow) => {
    const scope = windowScope(window)

    rows.push({ name: scope ? `${name} ${scope}` : name, ...(scope ? { scope } : {}), window })
  }

  if (session) add(t('{h}h', { h: windowHours(session) ?? '' }), session)
  if (!session && rolling) add(t('Roll'), rolling)
  if (week) add(t('Week'), week)
  if (rows.length > 0) return rows
  const only = mostConstrainedWindow(quota)
  const names: Record<string, string> = { Monthly: t('Month'), Daily: t('Day') }

  return only ? [{ name: names[only.label] ?? only.label, window: only }] : []
}

export function quotaWindowTone(window: RuntimeQuotaWindow): QuotaTone {
  if (window.usedPercent >= 100) return 'exhausted'

  return window.usedPercent >= 80 ? 'warning' : 'ok'
}

/** Where Claude itself shows plan usage, for a sign-in the computer does not read it with. */
export const CLAUDE_USAGE_URL = 'https://claude.ai/settings/usage'

/** Claude Code on a long-lived access code or an API key: Claude does not report plan usage. */
export const claudeUsageUnsupported = (quota: RuntimeQuota | undefined) =>
  quota?.provider === 'claude-code' && quota.usageUnavailable === 'unsupported-credential'

/** The server's own English reasons for a usage it could not read, as the person reads them. */
function serverReason(quota: RuntimeQuota): string | undefined {
  if (quota.reason === 'No usage windows reported')
    return claudeUsageUnsupported(quota)
      ? t('Claude doesn’t report plan usage for a long-lived access code or an API key.')
      : t('Not reported')
  if (quota.reason === 'Unrecognized usage response') return t('Not reported')
  if (quota.reason === 'Sign in required') return t('Sign in required')

  return undefined
}

/** With no figure to show, the agent's own reason is the whole answer. */
export function quotaNote(quota: RuntimeQuota | undefined): string | null {
  if (!quota || quota.available) return null

  return serverReason(quota) ?? quota.reason ?? null
}

/** The usage probe found no sign-in on the agent (the Agents page shows it as the
 *  Usage stat). Turns there fail until it is signed in again. A self-hosted agent
 *  signed in through `CLAUDE_CODE_OAUTH_TOKEN` reads the same, so this warns and
 *  never blocks. The reason is reported by the computer. */
export function quotaSignedOut(quota: RuntimeQuota | undefined): boolean {
  return quota?.available === false && quota.reason === 'Sign in required'
}

/** What is still unspent, floored so a nearly empty window never reads as more than it has. */
export function quotaLeftPercent(window: RuntimeQuotaWindow): number {
  return Math.max(0, Math.min(100, Math.floor(100 - window.usedPercent)))
}

export function quotaSummary(quota: RuntimeQuota | undefined): string | null {
  const worst = mostConstrainedWindow(quota)

  if (!worst) return null

  return t('{percent}% left', { percent: quotaLeftPercent(worst) })
}

/** "2d 5h", "3h 20m" or "12m" until the reset; nothing when it is unknown or
 *  already past. The composer chip shows it bare, everything else through
 *  formatResetsIn. */
export function formatResetsDuration(
  resetsAt: string | null | undefined,
  now: Date = new Date(),
): string | null {
  const ms = Date.parse(resetsAt ?? '') - now.getTime()

  // NaN, for an unknown or unreadable time, fails this as well as a past one.
  if (Number.isNaN(ms) || ms <= 0) return null
  const total = Math.ceil(ms / 60_000)
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const minutes = total % 60
  let time = t('{minutes}m', { minutes })

  if (days > 0) time = t('{days}d {hours}h', { days, hours })
  else if (hours > 0) time = t('{hours}h {minutes}m', { hours, minutes })

  return time
}

/** "resets in 2d 5h", "resets in 3h 20m" or "resets in 12m"; nothing when the
 *  reset is unknown or already past. Every usage bar and usage-limit notice uses it. */
export function formatResetsIn(
  resetsAt: string | null | undefined,
  now: Date = new Date(),
): string | null {
  const time = formatResetsDuration(resetsAt, now)

  return time && t('resets in {time}', { time })
}

/** A window's name as the person reads it: the server's English parts ("5-hour", "Weekly")
 *  in the app's language, a model's name ("Opus") as it is. Logic keeps reading `label`. */
export function quotaWindowLabel(window: RuntimeQuotaWindow): string {
  const words: Record<string, string> = {
    Weekly: t('Weekly'),
    Monthly: t('Monthly'),
    Daily: t('Daily'),
  }

  return labelParts(window)
    .map((part) => {
      const hours = isHourPart(part) ? part.split('-')[0] : undefined

      return hours ? t('{hours}-hour', { hours }) : (words[part] ?? part)
    })
    .join(' · ')
}

export function quotaWindowLine(window: RuntimeQuotaWindow, now: Date): string {
  const reset = formatResetsIn(window.resetsAt, now)
  const left = t('{name}: {percent}% left', {
    name: quotaWindowLabel(window),
    percent: quotaLeftPercent(window),
  })

  return reset ? `${left} · ${reset}` : left
}

/**
 * Usage of a runtime on a Vault token. Anthropic reports usage for a Claude login only: a
 * `claude setup-token` token lacks the `user:profile` scope its usage endpoint asks for.
 */
export const vaultUsage = (quota: RuntimeQuota | undefined, onVault: boolean) =>
  onVault && quota && !quota.available
    ? {
        ...quota,
        reason: t('Not reported for Vault tokens'),
        usageUnavailable: 'unsupported-credential' as const,
      }
    : quota
