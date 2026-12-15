// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../i18n/index.ts'

import type { RuntimeQuota, RuntimeQuotaWindow } from '../types/runtime'

export type QuotaTone = 'ok' | 'warning' | 'exhausted'

/** An OpenRouter key's windows (MEP-794): its spending cap in dollars and today's free-model
 *  requests. Shown only; neither is the gifted Box credit (creditNotice). */
export const OPENROUTER_BUDGET_WINDOW = 'openrouter_budget'
export const OPENROUTER_FREE_DAILY_WINDOW = 'openrouter_free_daily'

export function openRouterWindowName(window: RuntimeQuotaWindow): string | null {
  if (window.id === OPENROUTER_BUDGET_WINDOW) return t('Budget')
  if (window.id === OPENROUTER_FREE_DAILY_WINDOW) return t('Free/day')

  return null
}

/** Dollars in the reader's own format; a positive balance under a cent never reads as nothing. */
export function formatUsd(usd: number): string {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })

  return usd > 0 && usd < 0.01 ? `<${format.format(0.01)}` : format.format(Math.max(0, usd))
}

const formatCount = (count: number) => new Intl.NumberFormat(locale).format(count)

/** The window's own figures, in dollars or requests, when it reports them. */
export function openRouterBalanceLine(window: RuntimeQuotaWindow): string | null {
  if (
    window.id === OPENROUTER_BUDGET_WINDOW &&
    window.remainingUsd !== undefined &&
    window.limitUsd !== undefined
  )
    return t('Key budget · {left} of {total} left', {
      left: formatUsd(window.remainingUsd),
      total: formatUsd(window.limitUsd),
    })
  if (
    window.id === OPENROUTER_FREE_DAILY_WINDOW &&
    window.remainingRequests !== undefined &&
    window.limitRequests !== undefined
  )
    return t('Free models · {left} of {total} requests left', {
      left: formatCount(window.remainingRequests),
      total: formatCount(window.limitRequests),
    })

  return null
}

/** The short form of an OpenRouter window, for the places with room for a few words only. */
function openRouterSummary(window: RuntimeQuotaWindow): string | null {
  if (window.id === OPENROUTER_BUDGET_WINDOW && window.remainingUsd !== undefined)
    return t('{amount} left', { amount: formatUsd(window.remainingUsd) })
  if (window.id === OPENROUTER_FREE_DAILY_WINDOW && window.remainingRequests !== undefined)
    return t('{count} free requests left today', { count: formatCount(window.remainingRequests) })

  return null
}

export function mostConstrainedWindow(quota: RuntimeQuota | undefined): RuntimeQuotaWindow | null {
  if (!quota?.available || quota.windows.length === 0) return null

  let worst = quota.windows[0]

  for (const window of quota.windows) if (window.usedPercent > worst.usedPercent) worst = window

  return worst
}

const labelParts = (window: RuntimeQuotaWindow) => window.label.split(' · ')
const isHourPart = (part: string) => /^\d+-hour$/u.test(part)
const windowHours = (window: RuntimeQuotaWindow) =>
  labelParts(window).find(isHourPart)?.split('-')[0]
const isWeekly = (window: RuntimeQuotaWindow) => labelParts(window).includes('Weekly')

/** What a window is metered for, when it is not the whole account: "Gemini" in "Gemini · 5-hour",
 *  "Opus" in "Weekly · Opus". */
const windowScope = (window: RuntimeQuotaWindow) =>
  window.label === 'Rolling window'
    ? undefined
    : labelParts(window).find((part) => part !== 'Weekly' && !isHourPart(part))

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

/** The lines a runtime's usage is read from: the session window (the shortest hour-window, or
 *  OpenCode Go's rolling one) and the weekly one. A window metered per model (Antigravity's
 *  "Gemini · 5-hour") only fills a line the account has no general window for, as the tightest
 *  of its kind, and its row carries the model. Every other window stays in the tooltip.
 *  A runtime with neither (a monthly credit period, say) reads its one most constrained window
 *  under its own name. */
export function quotaRows(quota: RuntimeQuota | undefined): QuotaRow[] {
  if (!quota?.available) return []
  // An OpenRouter key reads both of its windows, each under its own name, never just the tighter.
  const budget = quota.windows.find((window) => window.id === OPENROUTER_BUDGET_WINDOW)
  const freeDaily = quota.windows.find((window) => window.id === OPENROUTER_FREE_DAILY_WINDOW)

  if (budget || freeDaily)
    return [budget, freeDaily].flatMap((window) =>
      window ? [{ name: openRouterWindowName(window) ?? window.label, window }] : [],
    )
  const rolling = quota.windows.find((window) => window.label === 'Rolling window')
  const hourly = unscopedFirst(quota.windows.filter((window) => windowHours(window)))
  const shortest = Math.min(...hourly.map((window) => Number(windowHours(window))))
  const session = tightest(hourly.filter((window) => Number(windowHours(window)) === shortest))
  const week = tightest(unscopedFirst(quota.windows.filter(isWeekly)))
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
  if (
    window.usedPercent >= 100 &&
    !(window.id === OPENROUTER_BUDGET_WINDOW && (window.remainingUsd ?? 0) > 0) &&
    !(window.id === OPENROUTER_FREE_DAILY_WINDOW && (window.remainingRequests ?? 0) > 0)
  )
    return 'exhausted'

  return window.usedPercent >= 80 ? 'warning' : 'ok'
}

export function quotaTone(quota: RuntimeQuota | undefined): QuotaTone {
  const worst = mostConstrainedWindow(quota)

  return worst ? quotaWindowTone(worst) : 'ok'
}

/** Exclude display-only readings from runtime selection and sign-in or offline state. */
export function actionableQuota(quota: RuntimeQuota | undefined): RuntimeQuota | undefined {
  return quota?.source === 'openrouter' ? undefined : quota
}

/** With no figure to show, the agent's own reason is the whole answer. */
export function quotaNote(quota: RuntimeQuota | undefined): string | null {
  if (!quota || quota.available) return null

  if (quota.source !== 'openrouter') return quota.reason ?? null
  switch (quota.reason) {
    case undefined:
      return t('OpenRouter usage unavailable')
    case 'OpenRouter key unavailable':
      return t('OpenRouter key unavailable')
    case 'OpenRouter access denied':
      return t('OpenRouter access denied')
    case 'OpenRouter usage request timed out':
      return t('OpenRouter usage request timed out')
    default:
      return t('OpenRouter usage unavailable')
  }
}

/** The usage probe found no sign-in on the agent (the Agents page shows it as the
 *  Usage stat). Turns there fail until it is signed in again. A self-hosted agent
 *  signed in through `CLAUDE_CODE_OAUTH_TOKEN` reads the same, so this warns and
 *  never blocks. The reason is reported by the computer. */
export function quotaSignedOut(quota: RuntimeQuota | undefined): boolean {
  const live = actionableQuota(quota)

  return live?.available === false && live.reason === 'Sign in required'
}

/** What is still unspent, floored so a nearly empty window never reads as more than it has. */
export function quotaLeftPercent(window: RuntimeQuotaWindow): number {
  return Math.max(0, Math.min(100, Math.floor(100 - window.usedPercent)))
}

export function quotaSummary(quota: RuntimeQuota | undefined): string | null {
  const worst = mostConstrainedWindow(quota)

  if (!worst) return null
  // Both of an OpenRouter key's figures, in their own units: a bare percentage would not say which.
  const openRouter = (quota?.windows ?? []).flatMap((window) => openRouterSummary(window) ?? [])

  if (openRouter.length > 0) return openRouter.join(' · ')
  if (quota?.source === 'openrouter')
    return t('{name}: {percent}% left', { name: worst.label, percent: quotaLeftPercent(worst) })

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

export function quotaWindowLine(window: RuntimeQuotaWindow, now: Date): string {
  const reset = formatResetsIn(window.resetsAt, now)
  const left =
    openRouterBalanceLine(window) ??
    t('{name}: {percent}% left', {
      name: window.label,
      percent: quotaLeftPercent(window),
    })

  return reset ? `${left} · ${reset}` : left
}

export function quotaDetailLines(
  quota: RuntimeQuota | undefined,
  now: Date = new Date(),
): string[] {
  if (!quota?.available) return []

  return quota.windows.map((window) => quotaWindowLine(window, now))
}

/**
 * Usage of a runtime on a Vault token. Anthropic reports usage for a Claude login only: a
 * `claude setup-token` token lacks the `user:profile` scope its usage endpoint asks for.
 */
export const vaultUsage = (quota: RuntimeQuota | undefined, onVault: boolean) =>
  onVault && quota && !quota.available
    ? { ...quota, reason: t('Not reported for Vault tokens') }
    : quota
